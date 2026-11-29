export type TipoPesquisaTela = 'CONSOLIDADA' | 'EXPECTATIVA'
export type TipoCampo = 'percentual' | 'boletim' | 'email' | 'texto'

export type CampoAuditoria = {
  id: string
  periodoId?: string
  rotulo: string
  tipo: TipoCampo
  valor: string | null
  excluido: boolean
  valorRestauracao?: string | null
}

export type RespostaAuditoria = {
  id: string
  estabelecimento: string
  pesquisa: TipoPesquisaTela
  campos: CampoAuditoria[]
}

export type RegistroHistorico = {
  id: string
  quando: string
  usuario: string
  papel: string
  respostaId: string
  estabelecimento: string
  campo: string
  valorAnterior: string
  valorNovo: string
  acao: string
}

const BOLETINS: Record<string, string> = {
  NAO_QUERO: 'Não quero receber',
  WHATSAPP: 'WhatsApp',
  EMAIL: 'E-mail',
  OUTRO: 'Outro',
}

export function rotuloPesquisa(tipo: TipoPesquisaTela) {
  return tipo === 'CONSOLIDADA' ? 'Consolidado' : 'Expectativa'
}

export function formatarValor(campo: Pick<CampoAuditoria, 'tipo' | 'valor' | 'excluido'>) {
  if (campo.excluido) return 'Excluído'
  if (!campo.valor) return 'Não informado'
  if (campo.tipo === 'percentual') {
    const numero = Number(campo.valor.replace(',', '.'))
    if (Number.isNaN(numero)) return campo.valor
    return `${numero.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
  }
  if (campo.tipo === 'boletim') return BOLETINS[campo.valor] ?? campo.valor
  return campo.valor
}

export function ocupacaoResumo(resposta: RespostaAuditoria) {
  const taxa = resposta.campos.find((campo) => campo.tipo === 'percentual' && !campo.excluido && campo.valor)
  return taxa ? formatarValor(taxa) : '—'
}

export function validarCampo(campo: CampoAuditoria) {
  if (campo.excluido) return null
  if (campo.tipo === 'percentual') {
    if (!campo.valor?.trim()) return 'Informe a taxa ou exclua o campo'
    const numero = Number(campo.valor.replace(',', '.'))
    if (Number.isNaN(numero) || numero < 0 || numero > 100) return 'A taxa deve ficar entre 0 e 100'
  }
  if (campo.tipo === 'boletim' && !campo.valor) return 'Informe a preferência'
  if (campo.tipo === 'email' && campo.valor && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(campo.valor)) {
    return 'Informe um e-mail válido'
  }
  return null
}
