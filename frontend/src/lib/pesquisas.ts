import { apiAdmin } from './api'

export type TipoPesquisa = 'CONSOLIDADA' | 'EXPECTATIVA'
export type StatusPesquisa = 'ABERTA' | 'ENCERRADA'
export type TipoDado = 'REALIZADO' | 'ESPERADO'

export type PeriodoPesquisa = {
  id: string
  nome: string
  dataInicio: string
  dataFim: string
  tipoDado: TipoDado
  ordemExibicao: number
}

export type PesquisaResumo = {
  id: string
  codigo: string
  titulo: string | null
  tipo: TipoPesquisa
  status: StatusPesquisa
  abertaEm: string
  prazoResposta: string
  encerradaEm: string | null
  prazoVencido: boolean
  totalPeriodos: number
  periodos: PeriodoPesquisa[]
  totalConvites: number
  totalRespondidos: number
}

export function listarPesquisas() {
  return apiAdmin<PesquisaResumo[]>('/api/pesquisas')
}

export function rotuloTipo(tipo: TipoPesquisa) {
  return tipo === 'CONSOLIDADA' ? 'Consolidada' : 'Expectativa'
}

export function nomeDaPesquisa(pesquisa: Pick<PesquisaResumo, 'codigo' | 'titulo'>) {
  return pesquisa.titulo ? `${pesquisa.codigo} · ${pesquisa.titulo}` : pesquisa.codigo
}
