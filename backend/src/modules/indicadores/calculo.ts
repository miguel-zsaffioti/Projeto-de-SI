import type { CategoriaDiaria, MetodoDiaria, TipoHospedagem } from '@prisma/client'

export type MeioHospedagem = {
  id: string
  tipo: TipoHospedagem
  totalUh: number
  leitosMinPorUh: number
  leitosMaxPorUh: number
  // Leitos reais do inventário (coluna LEITOS da aba MH). Sem ele, a cobertura por leitos reais não é calculada.
  totalLeitos?: number | null
}

export type CapacidadeRhc = {
  totalUh: number
  leitosMinPorUh: number
  leitosMaxPorUh: number
  totalLeitos?: number | null
}

export type TaxaInformada = {
  estabelecimentoId: string
  taxaOcupacao: number
}

export type DiariaMedia = {
  categoria: CategoriaDiaria
  metodo: MetodoDiaria
  valor: number
}

export type EntradaCalculo = {
  diarias: number
  meiosHospedagem: MeioHospedagem[]
  rhc: CapacidadeRhc
  respostas: TaxaInformada[]
  percentualDayUse: number
  diariasMedias: DiariaMedia[]
}

export type NomeFaixa = 'EXCELENTE' | 'OTIMA' | 'BOA' | 'REGULAR' | 'RUIM'

export type ResultadoRevpar = {
  categoria: CategoriaDiaria
  metodo: MetodoDiaria
  taxaOcupacao: number
  diariaMedia: number
  revpar: number
  unidadesHabitacionais: number
  // Na planilha, a receita GERAL é a soma das receitas de HOTEL, RESORT e POUSADA. Fica null
  // quando falta a diária média de algum desses tipos no mesmo método.
  receitaEstimada: number | null
}

export type PendenciaRevpar = {
  categoria: CategoriaDiaria
  metodo: MetodoDiaria
}

export type ResultadoCalculo = {
  taxaOcupacaoPonderada: number
  turistas: {
    respondentes: number
    naoRespondentes: number
    meiosRegulares: number
    rhc: number
    dayUsePorDia: number
    dayUse: number
    total: number
    totalPorDia: number
  }
  cobertura: {
    estabelecimentosRespondentes: number
    estabelecimentosTotal: number
    percentualEstabelecimentos: number
    // Leitos pela média mínimo x máximo. O total soma meios de hospedagem e RHC, como a
    // linha "% LEITOS DOS RESPONDENTES – MÉDIA" da aba TABULAÇÃO.
    leitosRespondentes: number
    leitosMeiosHospedagem: number
    leitosRhc: number
    leitosTotal: number
    percentualLeitos: number
    // Leitos reais ("% DOS LEITOS RESPONDENTES – GERAL"). null quando algum meio de hospedagem
    // ativo ou o RHC não tem os leitos reais cadastrados.
    leitosReais: {
      respondentes: number
      total: number
      percentual: number
    } | null
  }
  faixasOcupacao: Record<NomeFaixa, number>
  // Percentual dos meios de hospedagem respondentes em cada faixa (bloco "% FAIXA DE OCUPAÇÃO").
  faixasOcupacaoPercentual: Record<NomeFaixa, number>
  // Percentual dos leitos reais respondentes em cada faixa; null sem os leitos reais.
  faixasLeitosPercentual: Record<NomeFaixa, number> | null
  taxaOcupacaoPorCategoria: Record<CategoriaDiaria, number>
  revpar: ResultadoRevpar[]
  revparPendentes: PendenciaRevpar[]
  receitaGeralPendente: MetodoDiaria[]
}

export class CalculoSemRespondentes extends Error {
  constructor() {
    super('Nenhum estabelecimento respondeu este período; não é possível calcular a taxa ponderada.')
  }
}

const CATEGORIAS: CategoriaDiaria[] = ['HOTEL', 'RESORT', 'POUSADA', 'GERAL']
const TIPOS_COM_DIARIA: CategoriaDiaria[] = ['HOTEL', 'RESORT', 'POUSADA']
const METODOS: MetodoDiaria[] = ['ARITMETICA', 'PONDERADA']

// Faixas da planilha: EXCELENTE 81 a 100%, ÓTIMA 61 a 80%, BOA 41 a 60%, REGULAR 21 a 40% e
// RUIM até 20%. Taxas com casas decimais entre duas faixas (ex.: 80,5%) ficam na faixa de baixo.
const FAIXAS: { nome: NomeFaixa; aPartirDe: number }[] = [
  { nome: 'EXCELENTE', aPartirDe: 81 },
  { nome: 'OTIMA', aPartirDe: 61 },
  { nome: 'BOA', aPartirDe: 41 },
  { nome: 'REGULAR', aPartirDe: 21 },
  { nome: 'RUIM', aPartirDe: -Infinity },
]

export function leitosMedios(capacidade: { totalUh: number; leitosMinPorUh: number; leitosMaxPorUh: number }) {
  return capacidade.totalUh * ((capacidade.leitosMinPorUh + capacidade.leitosMaxPorUh) / 2)
}

export function contarDiarias(dataInicio: Date, dataFim: Date) {
  const UM_DIA_EM_MS = 24 * 60 * 60 * 1000
  return Math.round((dataFim.getTime() - dataInicio.getTime()) / UM_DIA_EM_MS) + 1
}

export function classificarFaixa(taxaOcupacao: number): NomeFaixa {
  return FAIXAS.find((faixa) => taxaOcupacao >= faixa.aPartirDe)!.nome
}

function somar(valores: number[]) {
  return valores.reduce((total, valor) => total + valor, 0)
}

function taxaPonderada(respondentes: { meio: MeioHospedagem; taxaOcupacao: number }[]) {
  const totalUh = somar(respondentes.map(({ meio }) => meio.totalUh))
  return somar(respondentes.map(({ meio, taxaOcupacao }) => taxaOcupacao * (meio.totalUh / totalUh)))
}

function pertenceACategoria(tipo: TipoHospedagem, categoria: CategoriaDiaria) {
  return categoria === 'GERAL' || tipo === categoria
}

// UH usadas no RevPAR. GERAL soma só HOTEL, RESORT e POUSADA (E117 = SUM(E114:E116) na planilha):
// flats, hostels e hotéis fazenda entram na taxa geral, mas não na receita estimada.
function uhDaCategoria(meios: MeioHospedagem[], categoria: CategoriaDiaria) {
  const tipos = categoria === 'GERAL' ? TIPOS_COM_DIARIA : [categoria]
  return somar(meios.filter((meio) => tipos.includes(meio.tipo as CategoriaDiaria)).map((meio) => meio.totalUh))
}

function temLeitosReais(capacidade: { totalLeitos?: number | null }): capacidade is { totalLeitos: number } {
  return capacidade.totalLeitos !== null && capacidade.totalLeitos !== undefined
}

function zerarFaixas() {
  return Object.fromEntries(FAIXAS.map(({ nome }) => [nome, 0])) as Record<NomeFaixa, number>
}

export function calcularIndicadores(entrada: EntradaCalculo): ResultadoCalculo {
  const { diarias, meiosHospedagem, rhc, percentualDayUse } = entrada
  const meiosPorId = new Map(meiosHospedagem.map((meio) => [meio.id, meio]))

  const respondentes = entrada.respostas
    .filter(({ estabelecimentoId }) => meiosPorId.has(estabelecimentoId))
    .map(({ estabelecimentoId, taxaOcupacao }) => ({ meio: meiosPorId.get(estabelecimentoId)!, taxaOcupacao }))

  if (respondentes.length === 0) {
    throw new CalculoSemRespondentes()
  }

  const taxaGeral = taxaPonderada(respondentes)

  const leitosMeiosHospedagem = somar(meiosHospedagem.map(leitosMedios))
  const leitosRhc = leitosMedios(rhc)
  const leitosRespondentes = somar(respondentes.map(({ meio }) => leitosMedios(meio)))
  const leitosTotal = leitosMeiosHospedagem + leitosRhc

  const turistasRespondentes = somar(
    respondentes.map(({ meio, taxaOcupacao }) => leitosMedios(meio) * (taxaOcupacao / 100) * diarias),
  )
  const turistasNaoRespondentes = (leitosMeiosHospedagem - leitosRespondentes) * (taxaGeral / 100) * diarias
  const turistasMeiosRegulares = turistasRespondentes + turistasNaoRespondentes
  const turistasRhc = leitosRhc * (taxaGeral / 100) * diarias

  const hospedadosPorDia = (turistasMeiosRegulares + turistasRhc) / diarias
  const dayUsePorDia = hospedadosPorDia / (1 - percentualDayUse / 100) - hospedadosPorDia
  const dayUse = dayUsePorDia * diarias
  const total = turistasMeiosRegulares + turistasRhc + dayUse

  const comLeitosReais = meiosHospedagem.every(temLeitosReais) && temLeitosReais(rhc)
  const leitosReaisRespondentes = somar(respondentes.map(({ meio }) => meio.totalLeitos ?? 0))
  const leitosReais = comLeitosReais
    ? (() => {
        const total = somar(meiosHospedagem.map((meio) => meio.totalLeitos ?? 0)) + (rhc.totalLeitos ?? 0)
        return { respondentes: leitosReaisRespondentes, total, percentual: (leitosReaisRespondentes / total) * 100 }
      })()
    : null

  const faixasOcupacao = zerarFaixas()
  const leitosPorFaixa = zerarFaixas()
  respondentes.forEach(({ meio, taxaOcupacao }) => {
    const faixa = classificarFaixa(taxaOcupacao)
    faixasOcupacao[faixa] += 1
    leitosPorFaixa[faixa] += meio.totalLeitos ?? 0
  })
  const faixasOcupacaoPercentual = Object.fromEntries(
    Object.entries(faixasOcupacao).map(([faixa, quantidade]) => [faixa, (quantidade / respondentes.length) * 100]),
  ) as Record<NomeFaixa, number>
  const faixasLeitosPercentual =
    comLeitosReais && leitosReaisRespondentes > 0
      ? (Object.fromEntries(
          Object.entries(leitosPorFaixa).map(([faixa, leitos]) => [faixa, (leitos / leitosReaisRespondentes) * 100]),
        ) as Record<NomeFaixa, number>)
      : null

  const taxaOcupacaoPorCategoria = Object.fromEntries(
    CATEGORIAS.map((categoria) => {
      const daCategoria = respondentes.filter(({ meio }) => pertenceACategoria(meio.tipo, categoria))
      return [categoria, daCategoria.length > 0 ? taxaPonderada(daCategoria) : taxaGeral]
    }),
  ) as Record<CategoriaDiaria, number>

  const revpar: ResultadoRevpar[] = []
  const revparPendentes: PendenciaRevpar[] = []

  for (const categoria of CATEGORIAS) {
    const unidadesHabitacionais = uhDaCategoria(meiosHospedagem, categoria)

    for (const metodo of METODOS) {
      const diariaMedia = entrada.diariasMedias.find((item) => item.categoria === categoria && item.metodo === metodo)

      if (!diariaMedia) {
        revparPendentes.push({ categoria, metodo })
        continue
      }

      const taxaOcupacao = taxaOcupacaoPorCategoria[categoria]
      const revparDaCategoria = diariaMedia.valor * (taxaOcupacao / 100)

      revpar.push({
        categoria,
        metodo,
        taxaOcupacao,
        diariaMedia: diariaMedia.valor,
        revpar: revparDaCategoria,
        unidadesHabitacionais,
        receitaEstimada: categoria === 'GERAL' ? null : revparDaCategoria * unidadesHabitacionais * diarias,
      })
    }
  }

  // Receita GERAL = soma das receitas por tipo (F117 = SUM(F114:F116) e F124 = SUM(F121:F123)).
  const receitaGeralPendente: MetodoDiaria[] = []
  for (const metodo of METODOS) {
    const geral = revpar.find((item) => item.categoria === 'GERAL' && item.metodo === metodo)
    const porTipo = revpar.filter((item) => item.metodo === metodo && TIPOS_COM_DIARIA.includes(item.categoria))

    if (!geral) {
      continue
    }
    if (porTipo.length < TIPOS_COM_DIARIA.length) {
      receitaGeralPendente.push(metodo)
      continue
    }
    geral.receitaEstimada = somar(porTipo.map((item) => item.receitaEstimada ?? 0))
  }

  return {
    taxaOcupacaoPonderada: taxaGeral,
    turistas: {
      respondentes: turistasRespondentes,
      naoRespondentes: turistasNaoRespondentes,
      meiosRegulares: turistasMeiosRegulares,
      rhc: turistasRhc,
      dayUsePorDia,
      dayUse,
      total,
      totalPorDia: total / diarias,
    },
    cobertura: {
      estabelecimentosRespondentes: respondentes.length,
      estabelecimentosTotal: meiosHospedagem.length,
      percentualEstabelecimentos: (respondentes.length / meiosHospedagem.length) * 100,
      leitosRespondentes,
      leitosMeiosHospedagem,
      leitosRhc,
      leitosTotal,
      percentualLeitos: (leitosRespondentes / leitosTotal) * 100,
      leitosReais,
    },
    faixasOcupacao,
    faixasOcupacaoPercentual,
    faixasLeitosPercentual,
    taxaOcupacaoPorCategoria,
    revpar,
    revparPendentes,
    receitaGeralPendente,
  }
}
