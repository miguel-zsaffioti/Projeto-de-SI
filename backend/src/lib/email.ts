import nodemailer, { Transporter } from 'nodemailer'
import { env } from '../config/env'

export type EmailConvite = {
  para: string
  assunto: string
  texto: string
}

let transportador: Transporter | null = null

export function smtpConfigurado(): boolean {
  return Boolean(env.smtp.host && env.smtp.user && env.smtp.pass)
}

function obterTransportador(): Transporter {
  if (!transportador) {
    transportador = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: { user: env.smtp.user, pass: env.smtp.pass },
      // Limites curtos: a criação da pesquisa envia um e-mail por estabelecimento e não pode travar
      // minutos esperando um servidor SMTP fora do ar.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    })
  }
  return transportador
}

// Envia o e-mail e devolve o id da mensagem no provedor (guardado em tentativa_envio.identificador_provedor).
// Lança erro se o SMTP não estiver configurado ou recusar o envio; quem chama decide como registrar a falha.
export async function enviarEmail({ para, assunto, texto }: EmailConvite): Promise<string | null> {
  if (!smtpConfigurado()) {
    throw new Error('SMTP não configurado (SMTP_HOST, SMTP_USER e SMTP_PASS)')
  }
  const info = await obterTransportador().sendMail({ from: env.smtp.from, to: para, subject: assunto, text: texto })
  return info.messageId ?? null
}
