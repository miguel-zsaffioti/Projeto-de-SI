import type { TipoPesquisa } from './pesquisas'

export type TipoCampo = 'percentual' | 'boletim' | 'boletimOutro' | 'email'
export type CampoApi = 'taxaOcupacao' | 'preferenciaBoletim' | 'preferenciaBoletimOutro' | 'emailConfirmacao'

export type CampoAuditoria = {
  id: string
  campo: CampoApi
  periodoId?: string
  rotulo: string
  tipo: TipoCampo
  valor: string | null
  excluido: boolean
}

export type RespostaAuditoria = {
  id: string
  estabelecimento: string
  pesquisa: { id: string; codigo: string; tipo: TipoPesquisa }
  status: 'COMPLETA' | 'EXCLUIDO'
  campos: CampoAuditoria[]
}

// Formato de GET /api/respostas/:id; a lista (GET /api/respostas, UC08) traz também a pesquisa.
export type RespostaApi = {
  id: string
  pesquisaId: string
  estabelecimento: { id: string; nomeFantasia: string; tipoHospedagem: string }
  enviadaEm: string
  atualizadaEm: string
  preferenciaBoletim: string
  preferenciaBoletimOutro: string | null
  emailConfirmacao: string | null
  ocupacoes: { periodoId: string; periodo: string; taxaOcupacao: number | null }[]
}

export type RespostaListaApi = RespostaApi & {
  pesquisa: { id: string; codigo: string; tipo: TipoPesquisa; status: string }
  status: 'COMPLETA' | 'EXCLUIDO'
  camposExcluidos: number
  totalAlteracoes: number
}

export type HistoricoApi = {
  id: string
  alteradoEm: string
  autor: 'ESTABELECIMENTO' | 'ADMINISTRADOR'
  administrador: { id: string; nome: string } | null
  acao: 'RETIFICACAO_ESTABELECIMENTO' | 'CAMPO_EXCLUIDO' | 'CORRECAO_ADMINISTRADOR'
  respostaId: string
  pesquisa: { id: string; codigo: string; tipo: TipoPesquisa }
  estabelecimento: { id: string; nomeFantasia: string }
  campo: CampoApi | string
  periodo: { id: string; nome: string | null } | null
  valorAnterior: string | null
  valorNovo: string | null
}

const BOLETINS: Record<string, string> = {
  NAO_QUERO: 'Não quero receber',
  WHATSAPP: 'WhatsApp',
  EMAIL: 'E-mail',
  OUTRO: 'Outro',
}

const ROTULOS: Record<string, string> = {
  taxaOcupacao: 'Taxa de ocupação',
  preferenciaBoletim: 'Preferência do boletim',
  preferenciaBoletimOutro: 'Preferência do boletim · Outro',
  emailConfirmacao: 'E-mail de confirmação',
}

const ACOES: Record<HistoricoApi['acao'], string> = {
  RETIFICACAO_ESTABELECIMENTO: 'Retificação do estabelecimento',
  CAMPO_EXCLUIDO: 'Campo excluído',
  CORRECAO_ADMINISTRADOR: 'Correção do administrador',
}

export function deApi(resposta: RespostaApi, pesquisa: RespostaAuditoria['pesquisa']): RespostaAuditoria {
  const campos: CampoAuditoria[] = [
    ...resposta.ocupacoes.map((ocupacao) => ({
      id: `taxa-${ocupacao.periodoId}`,
      campo: 'taxaOcupacao' as const,
      periodoId: ocupacao.periodoId,
      rotulo: `Taxa de ocupação · ${ocupacao.periodo}`,
      tipo: 'percentual' as const,
      valor: ocupacao.taxaOcupacao === null ? null : String(ocupacao.taxaOcupacao).replace('.', ','),
      excluido: ocupacao.taxaOcupacao === null,
    })),
    {
      id: 'boletim',
      campo: 'preferenciaBoletim',
      rotulo: ROTULOS.preferenciaBoletim,
      tipo: 'boletim',
      valor: resposta.preferenciaBoletim,
      excluido: false,
    },
    {
      id: 'boletimOutro',
      campo: 'preferenciaBoletimOutro',
      rotulo: ROTULOS.preferenciaBoletimOutro,
      tipo: 'boletimOutro',
      valor: resposta.preferenciaBoletimOutro,
      excluido: false,
    },
    {
      id: 'email',
      campo: 'emailConfirmacao',
      rotulo: ROTULOS.emailConfirmacao,
      tipo: 'email',
      valor: resposta.emailConfirmacao,
      excluido: false,
    },
  ]

  return {
    id: resposta.id,
    estabelecimento: resposta.estabelecimento.nomeFantasia,
    pesquisa: { id: pesquisa.id, codigo: pesquisa.codigo, tipo: pesquisa.tipo },
    status: resposta.ocupacoes.some((ocupacao) => ocupacao.taxaOcupacao === null) ? 'EXCLUIDO' : 'COMPLETA',
    campos,
  }
}

export function rotuloPesquisa(pesquisa: RespostaAuditoria['pesquisa']) {
  return `${pesquisa.tipo === 'CONSOLIDADA' ? 'Consolidado' : 'Expectativa'} · ${pesquisa.codigo}`
}

// O texto de "Outro" só aparece quando a preferência (no rascunho) é Outro.
export function camposVisiveis(resposta: RespostaAuditoria) {
  const boletim = resposta.campos.find((campo) => campo.tipo === 'boletim')?.valor
  return resposta.campos.filter((campo) => campo.tipo !== 'boletimOutro' || boletim === 'OUTRO')
}

export function formatarValor(campo: Pick<CampoAuditoria, 'tipo' | 'valor' | 'excluido'>) {
  if (campo.excluido) return 'Excluído'
  if (!campo.valor) return 'Não informado'
  if (campo.tipo === 'percentual') {
    const numero = lerTaxa(campo.valor)
    if (Number.isNaN(numero)) return campo.valor
    return `${numero.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
  }
  if (campo.tipo === 'boletim') return BOLETINS[campo.valor] ?? campo.valor
  return campo.valor
}

export function lerTaxa(valor: string) {
  return Number(valor.trim().replace(',', '.'))
}

export function ocupacaoResumo(resposta: RespostaAuditoria) {
  const taxas = resposta.campos.filter((campo) => campo.tipo === 'percentual' && !campo.excluido && campo.valor)
  if (!taxas.length) return '—'
  return taxas.map((campo) => formatarValor(campo)).join(' · ')
}

export function validarCampo(campo: CampoAuditoria, resposta: RespostaAuditoria) {
  if (campo.excluido) return null
  const boletim = resposta.campos.find((item) => item.tipo === 'boletim')?.valor
  if (campo.tipo === 'percentual') {
    if (!campo.valor?.trim()) return 'Informe a taxa ou exclua o campo'
    const numero = lerTaxa(campo.valor)
    if (Number.isNaN(numero) || numero < 0 || numero > 100) return 'A taxa deve ficar entre 0 e 100'
  }
  if (campo.tipo === 'email') {
    if (campo.valor && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(campo.valor.trim())) return 'Informe um e-mail válido'
    if (!campo.valor?.trim() && boletim === 'EMAIL') return 'Com a preferência E-mail, informe o e-mail de confirmação'
  }
  if (campo.tipo === 'boletimOutro') {
    if (!campo.valor?.trim()) return 'Informe como prefere receber o boletim'
    if (campo.valor.trim().length > 200) return 'Use no máximo 200 caracteres'
  }
  return null
}

function mesmoValor(antes: CampoAuditoria, depois: CampoAuditoria) {
  if (antes.excluido !== depois.excluido) return false
  if (antes.tipo === 'percentual' && antes.valor && depois.valor) return lerTaxa(antes.valor) === lerTaxa(depois.valor)
  return (antes.valor?.trim() || null) === (depois.valor?.trim() || null)
}

export type Correcao =
  | { campo: 'taxaOcupacao'; periodoId: string; valor: number | null }
  | { campo: 'preferenciaBoletim'; valor: string }
  | { campo: 'preferenciaBoletimOutro' | 'emailConfirmacao'; valor: string | null }

// Monta as correções (PATCH /api/respostas/:id) na ordem que respeita a regra do e-mail do boletim:
// o e-mail novo entra antes de a preferência virar E-mail, e só é apagado depois que ela muda.
export function montarCorrecoes(salva: RespostaAuditoria, rascunho: RespostaAuditoria): Correcao[] {
  const mudou = rascunho.campos.filter((campo, indice) => !mesmoValor(salva.campos[indice], campo))
  const boletimNovo = rascunho.campos.find((campo) => campo.tipo === 'boletim')?.valor
  const ordem = (campo: CampoAuditoria) => {
    if (campo.tipo === 'email') return campo.valor?.trim() ? 0 : 3
    if (campo.tipo === 'boletimOutro') return 1
    if (campo.tipo === 'boletim') return 2
    return 4
  }

  return mudou
    .filter((campo) => campo.tipo !== 'boletimOutro' || boletimNovo === 'OUTRO')
    .sort((a, b) => ordem(a) - ordem(b))
    .map((campo): Correcao => {
      if (campo.tipo === 'percentual') {
        return { campo: 'taxaOcupacao', periodoId: campo.periodoId!, valor: campo.excluido ? null : lerTaxa(campo.valor ?? '') }
      }
      if (campo.tipo === 'boletim') return { campo: 'preferenciaBoletim', valor: campo.valor ?? 'NAO_QUERO' }
      return { campo: campo.campo as 'preferenciaBoletimOutro' | 'emailConfirmacao', valor: campo.valor?.trim() || null }
    })
}

export function houveMudanca(salva: RespostaAuditoria, rascunho: RespostaAuditoria) {
  return montarCorrecoes(salva, rascunho).length > 0
}

function formatarHistorico(campo: string, valor: string | null) {
  if (valor === null) return campo === 'taxaOcupacao' ? 'Excluído' : 'Não informado'
  if (campo === 'taxaOcupacao') return `${Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
  if (campo === 'preferenciaBoletim') return BOLETINS[valor] ?? valor
  return valor
}

export function apresentarHistorico(item: HistoricoApi) {
  const rotulo = ROTULOS[item.campo] ?? item.campo
  return {
    id: item.id,
    alteradoEm: item.alteradoEm,
    usuario: item.administrador?.nome ?? item.estabelecimento.nomeFantasia,
    papel: item.autor === 'ADMINISTRADOR' ? 'Administrador' : 'Estabelecimento',
    respostaId: item.respostaId,
    estabelecimento: item.estabelecimento.nomeFantasia,
    campo: item.periodo?.nome ? `${rotulo} · ${item.periodo.nome}` : rotulo,
    valorAnterior: formatarHistorico(item.campo, item.valorAnterior),
    valorNovo: formatarHistorico(item.campo, item.valorNovo),
    acao: ACOES[item.acao] ?? item.acao,
  }
}
