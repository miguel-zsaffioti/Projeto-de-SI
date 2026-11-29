import { PeriodoReferencia, Pesquisa, Prisma } from '@prisma/client'
import { env } from '../../config/env'
import { ErroHttp } from '../../errors/ErroHttp'
import { prisma } from '../../lib/prisma'
import { calcularPrazoPadrao, diaNoBrasil } from '../../lib/prazo'
import { encerrarPesquisasVencidas, pesquisaAceitaRespostas } from '../../lib/situacaoPesquisa'
import { calcularHashToken, gerarTokenConviteDeterministico } from '../../lib/token'
import { smtpConfigurado } from '../../lib/email'
import { enviarConvitePorEmail, montarLink, prepararWhatsApp } from '../envios/envios.service'
import { DadosCriarPesquisa } from './pesquisas.schemas'

function formatarData(data: Date): string {
  return data.toISOString().slice(0, 10)
}

function apresentarPesquisa(pesquisa: Pesquisa) {
  return {
    id: pesquisa.id.toString(),
    codigo: pesquisa.codigo,
    titulo: pesquisa.titulo,
    tipo: pesquisa.tipo,
    status: pesquisa.status,
    abertaEm: pesquisa.abertaEm,
    prazoResposta: pesquisa.prazoResposta,
  }
}

function apresentarPeriodo({ periodo, ordemExibicao }: { periodo: PeriodoReferencia; ordemExibicao: number }) {
  return {
    id: periodo.id.toString(),
    nome: periodo.nome,
    dataInicio: formatarData(periodo.dataInicio),
    dataFim: formatarData(periodo.dataFim),
    tipoDado: periodo.tipoDado,
    ordemExibicao,
  }
}

// Próximo número do ano de abertura (horário de Brasília): 001/26, 002/26...
async function proximoCodigo(tx: Prisma.TransactionClient, abertura: Date) {
  const ano = diaNoBrasil(abertura).slice(2, 4)
  const existentes = await tx.pesquisa.findMany({ where: { codigo: { endsWith: `/${ano}` } }, select: { codigo: true } })
  const maior = Math.max(0, ...existentes.map(({ codigo }) => Number(codigo.split('/')[0]) || 0))
  return `${String(maior + 1).padStart(3, '0')}/${ano}`
}

function listarNomes(nomes: string[]) {
  return nomes.length > 1 ? `${nomes.slice(0, -1).join(', ')} E ${nomes[nomes.length - 1]}` : nomes[0]
}

// Título padrão no estilo dos formulários do OTO: "PESQUISA TO CONSOLIDADA DEZEMBRO 2025 E NATAL 2025".
// Com períodos mistos: "PESQUISA TO CONSOLIDADA DEZEMBRO 2025, NATAL 2025 E EXPECTATIVA CARNAVAL 2026".
function tituloPadrao(dados: DadosCriarPesquisa) {
  const tipoDadoPrincipal = dados.tipo === 'CONSOLIDADA' ? 'REALIZADO' : 'ESPERADO'
  const outroTipo = dados.tipo === 'CONSOLIDADA' ? 'EXPECTATIVA' : 'CONSOLIDADA'
  const principais = dados.periodos.filter(({ tipoDado }) => tipoDado === tipoDadoPrincipal).map(({ nome }) => nome.toUpperCase())
  const outros = dados.periodos.filter(({ tipoDado }) => tipoDado !== tipoDadoPrincipal).map(({ nome }) => nome.toUpperCase())
  const titulo =
    outros.length === 0
      ? `PESQUISA TO ${dados.tipo} ${listarNomes(principais)}`
      : `PESQUISA TO ${dados.tipo} ${principais.join(', ')} E ${outroTipo} ${listarNomes(outros)}`
  return titulo.slice(0, 200)
}

export function sugerirPrazo() {
  const { data, prazo } = calcularPrazoPadrao()
  return { data, prazoResposta: prazo }
}

export async function criarPesquisa(administradorId: bigint, dados: DadosCriarPesquisa) {
  const estabelecimentos = await prisma.estabelecimento.findMany({
    where: { ativo: true },
    orderBy: { codigoInterno: 'asc' },
    select: { id: true, codigoInterno: true, nomeFantasia: true, contatos: true },
  })

  if (estabelecimentos.length === 0) {
    throw new ErroHttp(
      422,
      'Não há meios de hospedagem ativos no inventário para receber a pesquisa.',
      'INVENTARIO_VAZIO',
    )
  }

  const abertura = new Date()
  const prazoResposta = dados.prazoResposta ?? calcularPrazoPadrao(abertura).prazo

  const { pesquisa, periodos, convites, tokens } = await prisma.$transaction(async (tx) => {
    const periodos = []

    for (const [indice, dadosPeriodo] of dados.periodos.entries()) {
      const chave = {
        nome: dadosPeriodo.nome,
        dataInicio: new Date(dadosPeriodo.dataInicio),
        dataFim: new Date(dadosPeriodo.dataFim),
        tipoDado: dadosPeriodo.tipoDado,
      }

      const periodo = await tx.periodoReferencia.upsert({
        where: { uq_periodo_referencia: chave },
        update: {},
        create: chave,
      })

      periodos.push({ periodo, ordemExibicao: indice + 1 })
    }

    if (dados.codigo && (await tx.pesquisa.findUnique({ where: { codigo: dados.codigo } }))) {
      throw new ErroHttp(409, `Já existe uma pesquisa com o número ${dados.codigo}.`, 'CODIGO_DUPLICADO', [
        { campo: 'codigo', mensagem: 'Número já usado' },
      ])
    }

    const pesquisa = await tx.pesquisa.create({
      data: {
        codigo: dados.codigo ?? (await proximoCodigo(tx, abertura)),
        titulo: dados.titulo ?? tituloPadrao(dados),
        tipo: dados.tipo,
        criadaPor: administradorId,
        abertaEm: abertura,
        prazoResposta,
        periodos: {
          create: periodos.map(({ periodo, ordemExibicao }) => ({ periodoId: periodo.id, ordemExibicao })),
        },
      },
    })

    // O token depende do id da pesquisa; o banco guarda apenas o hash (RNF03).
    const tokens = estabelecimentos.map((estabelecimento) => {
      const token = gerarTokenConviteDeterministico(pesquisa.id, estabelecimento.id, env.linkTokenSecret)
      return { estabelecimento, token, tokenHash: calcularHashToken(token) }
    })

    await tx.convitePesquisa.createMany({
      data: tokens.map(({ estabelecimento, tokenHash }) => ({
        pesquisaId: pesquisa.id,
        estabelecimentoId: estabelecimento.id,
        tokenHash,
      })),
    })

    const convites = await tx.convitePesquisa.findMany({
      where: { pesquisaId: pesquisa.id },
      select: { id: true, pesquisaId: true, estabelecimentoId: true, tokenHash: true },
    })

    return { pesquisa, periodos, convites, tokens }
  })

  // UC03: com a pesquisa salva, envia o link por e-mail a cada estabelecimento e prepara a mensagem de WhatsApp.
  // Falhas de e-mail não desfazem a criação: ficam registradas (E2) e o admin pode reenviar pelo UC07.
  const envios = []
  for (const { estabelecimento, token } of tokens) {
    const convite = convites.find(({ estabelecimentoId }) => estabelecimentoId === estabelecimento.id)!
    const paraEnvio = { ...convite, estabelecimento }
    const link = montarLink(token)
    const email = await enviarConvitePorEmail(paraEnvio, link, { administradorId, prazoResposta, pesquisa })
    const whatsapp = await prepararWhatsApp(paraEnvio, link, { administradorId, marcarComoEnviado: false })
    envios.push({ convite, estabelecimento, link, email, whatsapp })
  }

  return {
    pesquisa: {
      ...apresentarPesquisa(pesquisa),
      periodos: periodos.map(apresentarPeriodo),
    },
    totalConvites: convites.length,
    envio: {
      smtpConfigurado: smtpConfigurado(),
      emailsEnviados: envios.filter(({ email }) => email.status === 'ENVIADO').length,
      emailsComFalha: envios.filter(({ email }) => email.status === 'FALHOU').length,
      semEmail: envios.filter(({ email }) => email.status === 'SEM_CONTATO').length,
      mensagensWhatsApp: envios.filter(({ whatsapp }) => whatsapp.status === 'PREPARADO').length,
    },
    convites: envios.map(({ convite, estabelecimento, link, email, whatsapp }) => ({
      id: convite.id.toString(),
      status: email.status === 'ENVIADO' ? 'ENVIADO' : 'PENDENTE',
      estabelecimento: {
        id: estabelecimento.id.toString(),
        codigoInterno: estabelecimento.codigoInterno,
        nomeFantasia: estabelecimento.nomeFantasia,
      },
      link,
      email,
      whatsapp,
    })),
  }
}

export async function listarPesquisas() {
  await encerrarPesquisasVencidas()

  const [pesquisas, respondidos] = await Promise.all([
    prisma.pesquisa.findMany({
      orderBy: { criadaEm: 'desc' },
      include: {
        _count: { select: { periodos: true, convites: true } },
        periodos: { include: { periodo: true }, orderBy: { ordemExibicao: 'asc' } },
      },
    }),
    prisma.convitePesquisa.groupBy({
      by: ['pesquisaId'],
      where: { status: 'RESPONDIDO' },
      _count: { _all: true },
    }),
  ])

  const agora = new Date()

  return pesquisas.map((pesquisa) => ({
    ...apresentarPesquisa(pesquisa),
    encerradaEm: pesquisa.encerradaEm,
    prazoVencido: pesquisa.prazoResposta < agora,
    totalPeriodos: pesquisa._count.periodos,
    periodos: pesquisa.periodos.map(apresentarPeriodo),
    totalConvites: pesquisa._count.convites,
    totalRespondidos: respondidos.find(({ pesquisaId }) => pesquisaId === pesquisa.id)?._count._all ?? 0,
  }))
}

async function buscarPesquisaDetalhada(pesquisaId: bigint) {
  const pesquisa = await prisma.pesquisa.findUnique({
    where: { id: pesquisaId },
    include: {
      administrador: { select: { id: true, nome: true } },
      periodos: { include: { periodo: true }, orderBy: { ordemExibicao: 'asc' } },
    },
  })

  if (!pesquisa) {
    throw new ErroHttp(404, 'Pesquisa não encontrada', 'PESQUISA_NAO_ENCONTRADA')
  }

  return pesquisa
}

export async function detalharPesquisa(pesquisaId: bigint) {
  await encerrarPesquisasVencidas()
  const pesquisa = await buscarPesquisaDetalhada(pesquisaId)

  const [porStatus, falhasEmail] = await Promise.all([
    prisma.convitePesquisa.groupBy({ by: ['status'], where: { pesquisaId }, _count: { _all: true } }),
    prisma.convitePesquisa.count({
      where: { pesquisaId, status: { not: 'RESPONDIDO' }, tentativas: { some: { canal: 'EMAIL', status: 'FALHOU' } } },
    }),
  ])
  const contar = (status: string) => porStatus.find((item) => item.status === status)?._count._all ?? 0
  const total = porStatus.reduce((soma, item) => soma + item._count._all, 0)

  return {
    ...apresentarPesquisa(pesquisa),
    encerradaEm: pesquisa.encerradaEm,
    criadaEm: pesquisa.criadaEm,
    criadaPor: { id: pesquisa.administrador.id.toString(), nome: pesquisa.administrador.nome },
    aceitaRespostas: pesquisaAceitaRespostas(pesquisa),
    periodos: pesquisa.periodos.map(apresentarPeriodo),
    resumo: {
      totalConvites: total,
      pendentes: contar('PENDENTE'),
      enviados: contar('ENVIADO'),
      respondidos: contar('RESPONDIDO'),
      comFalhaDeEmail: falhasEmail,
    },
  }
}

// Encerramento manual pelo administrador. Depois dele o formulário deixa de aceitar respostas
// e retificações (UC04 E2 / UC05 E1); o admin continua podendo corrigir campos (UC08 / RN10).
export async function encerrarPesquisa(pesquisaId: bigint) {
  const pesquisa = await buscarPesquisaDetalhada(pesquisaId)

  if (pesquisa.status !== 'ABERTA') {
    throw new ErroHttp(422, 'Esta pesquisa já está encerrada.', 'PESQUISA_JA_ENCERRADA')
  }

  // updateMany com status ABERTA evita encerrar duas vezes se houver duas chamadas ao mesmo tempo.
  const agora = new Date()
  const { count } = await prisma.pesquisa.updateMany({
    where: { id: pesquisaId, status: 'ABERTA' },
    data: { status: 'ENCERRADA', encerradaEm: pesquisa.prazoResposta < agora ? pesquisa.prazoResposta : agora },
  })

  if (count === 0) {
    throw new ErroHttp(422, 'Esta pesquisa já está encerrada.', 'PESQUISA_JA_ENCERRADA')
  }

  return detalharPesquisa(pesquisaId)
}
