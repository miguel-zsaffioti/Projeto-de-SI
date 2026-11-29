import { Prisma } from '@prisma/client'
import { ErroHttp } from '../../errors/ErroHttp'
import { prisma } from '../../lib/prisma'
import { encerrarPesquisasVencidas, pesquisaAceitaRespostas } from '../../lib/situacaoPesquisa'
import { smtpConfigurado } from '../../lib/email'
import { DadosReenvio } from './respondentes.schemas'
import { contatoDoCanal, enviarConvitePorEmail, prepararWhatsApp, reconstruirLink } from '../envios/envios.service'

const pesquisaComConvites = Prisma.validator<Prisma.PesquisaDefaultArgs>()({
  include: {
    convites: {
      include: {
        estabelecimento: { include: { contatos: true } },
        resposta: { select: { id: true, enviadaEm: true } },
        tentativas: { orderBy: [{ tentadoEm: 'desc' }, { id: 'desc' }] },
      },
      orderBy: { estabelecimento: { nomeFantasia: 'asc' } },
    },
  },
})

type PesquisaComConvites = Prisma.PesquisaGetPayload<typeof pesquisaComConvites>

function ultimaTentativa(convite: PesquisaComConvites['convites'][number], canal?: 'EMAIL' | 'WHATSAPP') {
  const tentativa = convite.tentativas.find((item) => !canal || item.canal === canal)
  return tentativa
    ? { canal: tentativa.canal, status: tentativa.status, tentadoEm: tentativa.tentadoEm, erro: tentativa.mensagemErro }
    : null
}

function apresentarConvite(convite: PesquisaComConvites['convites'][number]) {
  const ultimoEmail = ultimaTentativa(convite, 'EMAIL')
  return {
    id: convite.id.toString(),
    estabelecimento: {
      id: convite.estabelecimento.id.toString(),
      codigoInterno: convite.estabelecimento.codigoInterno,
      nomeFantasia: convite.estabelecimento.nomeFantasia,
      tipoHospedagem: convite.estabelecimento.tipoHospedagem,
    },
    // Status gravado no banco: PENDENTE (nada saiu), ENVIADO (link enviado) ou RESPONDIDO.
    status: convite.status,
    respostaId: convite.resposta?.id.toString() ?? null,
    respondidoEm: convite.resposta?.enviadaEm ?? null,
    ultimoEnvioEm: convite.ultimoEnvioEm,
    ultimaTentativa: ultimaTentativa(convite),
    falhaNoEmail: convite.status !== 'RESPONDIDO' && ultimoEmail?.status === 'FALHOU',
    contatos: convite.estabelecimento.contatos.map(({ canal, valor, principal }) => ({ canal, valor, principal })),
  }
}

async function buscarPesquisa(pesquisaId: bigint): Promise<PesquisaComConvites> {
  const pesquisa = await prisma.pesquisa.findUnique({ where: { id: pesquisaId }, ...pesquisaComConvites })
  if (!pesquisa) throw new ErroHttp(404, 'Pesquisa não encontrada', 'PESQUISA_NAO_ENCONTRADA')
  return pesquisa
}

export type FiltroRespondentes = 'PENDENTES' | 'PENDENTE' | 'ENVIADO' | 'RESPONDIDO'

export async function listarRespondentes(pesquisaId: bigint, filtro?: FiltroRespondentes) {
  await encerrarPesquisasVencidas()
  const pesquisa = await buscarPesquisa(pesquisaId)
  const convites = pesquisa.convites.map(apresentarConvite)
  const contar = (condicao: (convite: (typeof convites)[number]) => boolean) => convites.filter(condicao).length

  // UC06 passo 4: "PENDENTES" = todos que ainda não responderam (enviados ou não).
  const filtrados = !filtro
    ? convites
    : convites.filter(({ status }) => (filtro === 'PENDENTES' ? status !== 'RESPONDIDO' : status === filtro))

  return {
    pesquisa: {
      id: pesquisa.id.toString(),
      codigo: pesquisa.codigo,
      titulo: pesquisa.titulo,
      tipo: pesquisa.tipo,
      status: pesquisa.status,
      prazoResposta: pesquisa.prazoResposta,
      encerradaEm: pesquisa.encerradaEm,
      aceitaRespostas: pesquisaAceitaRespostas(pesquisa),
    },
    resumo: {
      total: convites.length,
      respondentes: contar(({ status }) => status === 'RESPONDIDO'),
      pendentes: contar(({ status }) => status !== 'RESPONDIDO'),
      enviados: contar(({ status }) => status === 'ENVIADO'),
      naoEnviados: contar(({ status }) => status === 'PENDENTE'),
      comFalhaNoEmail: contar(({ falhaNoEmail }) => falhaNoEmail),
    },
    filtro: filtro ?? null,
    respondentes: filtrados,
  }
}

type Convite = PesquisaComConvites['convites'][number]
type Canal = DadosReenvio['canal']

const NOME_DO_CANAL: Record<Canal, string> = { EMAIL: 'e-mail', WHATSAPP: 'WhatsApp' }

function outroCanal(canal: Canal): Canal {
  return canal === 'EMAIL' ? 'WHATSAPP' : 'EMAIL'
}

// UC07 E1: sem o contato do canal escolhido, avisa e sugere o outro canal (se houver), sem travar o lote.
function semContato(convite: Convite, canal: Canal, motivo?: string) {
  const sugestao = contatoDoCanal(convite, outroCanal(canal)) ? outroCanal(canal) : null
  const nome = convite.estabelecimento.nomeFantasia
  const aviso = motivo ?? `${nome} não possui contato de ${NOME_DO_CANAL[canal]}.`
  return {
    status: 'SEM_CONTATO' as const,
    sugestaoCanal: sugestao,
    mensagem: sugestao ? `${aviso} Tente pelo ${NOME_DO_CANAL[sugestao]}.` : `${aviso} Não há outro contato cadastrado.`,
  }
}

async function reenviarConvite(convite: Convite, canal: Canal, administradorId: bigint, pesquisa: Pick<PesquisaComConvites, 'prazoResposta' | 'codigo' | 'titulo'>) {
  const base = {
    conviteId: convite.id.toString(),
    estabelecimento: convite.estabelecimento.nomeFantasia,
    canal,
    sugestaoCanal: null as Canal | null,
    link: null as string | null,
    linkWhatsApp: null as string | null,
  }

  if (convite.resposta) {
    return { ...base, status: 'JA_RESPONDEU' as const, mensagem: 'O estabelecimento já respondeu; nada foi enviado.' }
  }

  const link = reconstruirLink(convite)
  if (!link) {
    return {
      ...base,
      status: 'LINK_INDISPONIVEL' as const,
      mensagem: 'Não foi possível refazer o link deste convite (o segredo dos links mudou ou o convite não foi criado pela API).',
    }
  }

  if (canal === 'EMAIL') {
    const envio = await enviarConvitePorEmail(convite, link, { administradorId, prazoResposta: pesquisa.prazoResposta, pesquisa })
    if (envio.status === 'SEM_CONTATO') return { ...base, ...semContato(convite, canal) }
    if (envio.status === 'FALHOU') return { ...base, status: 'FALHOU' as const, mensagem: `Falha no envio para ${envio.para}: ${envio.erro}` }
    return { ...base, status: 'ENVIADO' as const, mensagem: `Link enviado para ${envio.para}` }
  }

  const whatsapp = await prepararWhatsApp(convite, link, { administradorId, marcarComoEnviado: true })
  if (whatsapp.status === 'SEM_CONTATO') return { ...base, ...semContato(convite, canal) }
  if (whatsapp.status === 'CONTATO_INVALIDO') {
    return { ...base, ...semContato(convite, canal, `O WhatsApp cadastrado (${whatsapp.numero}) é inválido.`) }
  }
  return { ...base, status: 'PREPARADO' as const, link, mensagem: whatsapp.mensagem, linkWhatsApp: whatsapp.linkWhatsApp }
}

export async function reenviarLinks(pesquisaId: bigint, administradorId: bigint, dados: DadosReenvio) {
  const pesquisa = await buscarPesquisa(pesquisaId)
  if (!pesquisaAceitaRespostas(pesquisa)) {
    throw new ErroHttp(
      422,
      'A pesquisa está encerrada ou com o prazo vencido; não é possível reenviar o link.',
      'PESQUISA_ENCERRADA',
    )
  }
  if (dados.canal === 'EMAIL' && !smtpConfigurado()) {
    throw new ErroHttp(
      503,
      'Envio de e-mail indisponível. Configure SMTP_HOST, SMTP_USER e SMTP_PASS.',
      'SMTP_NAO_CONFIGURADO',
    )
  }

  let convites: Convite[]
  if (dados.todosPendentes) {
    convites = pesquisa.convites.filter((convite) => !convite.resposta)
  } else {
    const ids = dados.conviteIds!.map((id) => BigInt(id))
    convites = pesquisa.convites.filter((convite) => ids.includes(convite.id))
    if (convites.length !== new Set(ids).size) {
      throw new ErroHttp(400, 'Um ou mais convites não pertencem a esta pesquisa.', 'CONVITE_INVALIDO')
    }
  }

  const resultados: Awaited<ReturnType<typeof reenviarConvite>>[] = []
  for (const convite of convites) {
    resultados.push(await reenviarConvite(convite, dados.canal, administradorId, pesquisa))
  }

  const contar = (status: string) => resultados.filter((item) => item.status === status).length
  return {
    resumo: {
      total: resultados.length,
      enviados: contar('ENVIADO'),
      preparados: contar('PREPARADO'),
      falhas: contar('FALHOU'),
      semContato: contar('SEM_CONTATO'),
      jaResponderam: contar('JA_RESPONDEU'),
      linkIndisponivel: contar('LINK_INDISPONIVEL'),
    },
    resultados,
  }
}
