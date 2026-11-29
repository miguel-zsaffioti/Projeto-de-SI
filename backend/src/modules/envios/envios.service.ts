import { CanalEnvio, Prisma } from '@prisma/client'
import { env } from '../../config/env'
import { ErroHttp } from '../../errors/ErroHttp'
import { enviarEmail } from '../../lib/email'
import { prisma } from '../../lib/prisma'
import { calcularHashToken, gerarTokenConviteDeterministico } from '../../lib/token'
import { criarLinkWhatsApp, criarMensagemWhatsApp } from '../respondentes/respondentes.formatacao'

// Envio dos links únicos (UC03 e UC07). Toda tentativa vira uma linha em tentativa_envio:
// e-mail ENVIADO ou FALHOU (com mensagem_erro), WhatsApp sempre PREPARADO (RN04).

export type ConviteParaEnvio = {
  id: bigint
  pesquisaId: bigint
  estabelecimentoId: bigint
  tokenHash: string
  estabelecimento: {
    nomeFantasia: string
    contatos: { canal: string; valor: string; principal: boolean }[]
  }
}

export type ResultadoEmail =
  | { status: 'ENVIADO'; para: string }
  | { status: 'FALHOU'; para: string; erro: string }
  | { status: 'SEM_CONTATO' }

export type ResultadoWhatsApp =
  | { status: 'PREPARADO'; numero: string; mensagem: string; linkWhatsApp: string }
  | { status: 'CONTATO_INVALIDO'; numero: string; erro: string }
  | { status: 'SEM_CONTATO' }

export function montarLink(token: string): string {
  return `${env.baseUrl}/responder/${token}`
}

// RN08: o reenvio usa o mesmo link. O token é refeito a partir de (pesquisa, estabelecimento) e conferido
// com o hash guardado; se não bater (segredo trocado ou convite criado com token aleatório), não há link para reenviar.
export function reconstruirLink(convite: ConviteParaEnvio): string | null {
  const token = gerarTokenConviteDeterministico(convite.pesquisaId, convite.estabelecimentoId, env.linkTokenSecret)
  return calcularHashToken(token) === convite.tokenHash ? montarLink(token) : null
}

export function contatoDoCanal(convite: ConviteParaEnvio, canal: CanalEnvio): string | null {
  const contatos = convite.estabelecimento.contatos.filter((contato) => contato.canal === canal)
  return (contatos.find((contato) => contato.principal) ?? contatos[0])?.valor ?? null
}

function textoDoEmail(nome: string, link: string, prazoResposta: Date, pesquisa: DadosPesquisaEnvio) {
  const prazo = prazoResposta.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
  return [
    `Olá, ${nome}.`,
    '',
    `O Observatório de Turismo de Olímpia (OTO) convida você a responder a pesquisa ${pesquisa.codigo} - ${pesquisa.titulo}.`,
    `Responda pelo link abaixo até ${prazo}:`,
    link,
    '',
    'O link é exclusivo do seu meio de hospedagem. Enquanto a pesquisa estiver aberta, você pode usá-lo para corrigir a resposta.',
  ].join('\n')
}

function mensagemDeErro(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message : String(erro)
  return texto.slice(0, 1000)
}

export type DadosPesquisaEnvio = { codigo: string; titulo: string }

type Opcoes = {
  administradorId?: bigint
  prazoResposta: Date
  pesquisa: DadosPesquisaEnvio
  db?: Prisma.TransactionClient | typeof prisma
}

export async function enviarConvitePorEmail(convite: ConviteParaEnvio, link: string, opcoes: Opcoes): Promise<ResultadoEmail> {
  const para = contatoDoCanal(convite, 'EMAIL')
  if (!para) return { status: 'SEM_CONTATO' }

  const db = opcoes.db ?? prisma
  try {
    const identificadorProvedor = await enviarEmail({
      para,
      assunto: `${opcoes.pesquisa.codigo} - Pesquisa Taxa de Ocupação - OTO`,
      texto: textoDoEmail(convite.estabelecimento.nomeFantasia, link, opcoes.prazoResposta, opcoes.pesquisa),
    })
    const agora = new Date()
    await db.tentativaEnvio.create({
      data: {
        conviteId: convite.id,
        canal: 'EMAIL',
        status: 'ENVIADO',
        iniciadoPor: opcoes.administradorId,
        tentadoEm: agora,
        identificadorProvedor,
      },
    })
    // Não rebaixa um convite que já foi respondido.
    await db.convitePesquisa.updateMany({
      where: { id: convite.id, status: { not: 'RESPONDIDO' } },
      data: { status: 'ENVIADO', ultimoEnvioEm: agora },
    })
    return { status: 'ENVIADO', para }
  } catch (erro) {
    // UC03 E2: a falha fica registrada e o administrador pode reenviar pelo UC07.
    const mensagem = mensagemDeErro(erro)
    await db.tentativaEnvio.create({
      data: { conviteId: convite.id, canal: 'EMAIL', status: 'FALHOU', iniciadoPor: opcoes.administradorId, mensagemErro: mensagem },
    })
    return { status: 'FALHOU', para, erro: mensagem }
  }
}

// Prepara a mensagem pronta de WhatsApp (RN04). marcarComoEnviado = true no reenvio, quando o administrador
// pediu explicitamente para cobrar pelo WhatsApp; na criação, o convite só muda de status com o e-mail.
export async function prepararWhatsApp(
  convite: ConviteParaEnvio,
  link: string,
  opcoes: Omit<Opcoes, 'prazoResposta' | 'pesquisa'> & { marcarComoEnviado: boolean },
): Promise<ResultadoWhatsApp> {
  const numero = contatoDoCanal(convite, 'WHATSAPP')
  if (!numero) return { status: 'SEM_CONTATO' }

  let linkWhatsApp: string
  const mensagem = criarMensagemWhatsApp(convite.estabelecimento.nomeFantasia, link)
  try {
    linkWhatsApp = criarLinkWhatsApp(numero, mensagem)
  } catch (erro) {
    if (erro instanceof ErroHttp) return { status: 'CONTATO_INVALIDO', numero, erro: erro.message }
    throw erro
  }

  const db = opcoes.db ?? prisma
  const agora = new Date()
  await db.tentativaEnvio.create({
    data: { conviteId: convite.id, canal: 'WHATSAPP', status: 'PREPARADO', iniciadoPor: opcoes.administradorId, tentadoEm: agora },
  })
  if (opcoes.marcarComoEnviado) {
    await db.convitePesquisa.updateMany({
      where: { id: convite.id, status: { not: 'RESPONDIDO' } },
      data: { status: 'ENVIADO', ultimoEnvioEm: agora },
    })
  }
  return { status: 'PREPARADO', numero, mensagem, linkWhatsApp }
}
