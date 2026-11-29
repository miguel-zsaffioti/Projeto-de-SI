import { encerrarSessao, lerSessao } from './sessao'

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3001').replace(/\/$/, '')

export type CampoInvalido = {
  campo: string
  mensagem: string
}

type ErroResposta = {
  erro?: string
  codigo?: string
  campos?: CampoInvalido[]
}

export class ErroApi extends Error {
  codigo?: string
  campos?: CampoInvalido[]

  constructor(mensagem: string, codigo?: string, campos?: CampoInvalido[]) {
    super(mensagem)
    this.name = 'ErroApi'
    this.codigo = codigo
    this.campos = campos
  }
}

export async function api<T>(caminho: string, opcoes: RequestInit = {}): Promise<T> {
  let resposta: Response

  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      ...opcoes,
      headers: {
        'Content-Type': 'application/json',
        ...opcoes.headers,
      },
    })
  } catch {
    throw new ErroApi('Não foi possível conectar ao sistema. Tente novamente.', 'REDE')
  }

  const texto = await resposta.text()
  let corpo: (T & ErroResposta) | null = null
  if (texto) {
    try {
      corpo = JSON.parse(texto) as T & ErroResposta
    } catch {
      throw new ErroApi('Resposta inválida do sistema.', 'RESPOSTA_INVALIDA')
    }
  }

  if (!resposta.ok) {
    const erro = corpo?.erro ?? 'Não foi possível concluir a operação.'
    const mensagem = corpo?.campos?.[0]?.mensagem ?? erro
    throw new ErroApi(mensagem, corpo?.codigo, corpo?.campos)
  }

  return corpo as T
}

// Chamadas das telas do administrador: envia o token da sessão e, se ela expirou, volta para o login.
export async function apiAdmin<T>(caminho: string, opcoes: RequestInit = {}): Promise<T> {
  const token = lerSessao()?.token

  try {
    return await api<T>(caminho, {
      ...opcoes,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...opcoes.headers },
    })
  } catch (erro) {
    if (erro instanceof ErroApi && erro.codigo === 'NAO_AUTENTICADO') {
      encerrarSessao()
      window.location.assign('/login')
    }
    throw erro
  }
}

// Download de arquivo das rotas do administrador (ex.: exportações .csv), com o token da sessão.
export async function baixarArquivoAdmin(caminho: string): Promise<Blob> {
  const token = lerSessao()?.token
  let resposta: Response
  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
  } catch {
    throw new ErroApi('Não foi possível conectar ao sistema. Tente novamente.', 'REDE')
  }

  if (!resposta.ok) {
    let corpo: ErroResposta = {}
    try {
      corpo = (await resposta.json()) as ErroResposta
    } catch {
      // corpo vazio ou não JSON
    }
    if (corpo.codigo === 'NAO_AUTENTICADO') {
      encerrarSessao()
      window.location.assign('/login')
    }
    throw new ErroApi(corpo.campos?.[0]?.mensagem ?? corpo.erro ?? 'Não foi possível baixar o arquivo.', corpo.codigo, corpo.campos)
  }

  return resposta.blob()
}
