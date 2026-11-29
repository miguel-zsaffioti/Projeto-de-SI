import { Prisma } from '@prisma/client'
import { ErroHttp } from '../../errors/ErroHttp'
import { prisma } from '../../lib/prisma'

type FiltroExportacao = {
  periodoIds?: bigint[]
}

export type LinhaCsv = {
  pesquisaId: string
  periodoId: string
  periodo: string
  dataInicio: string
  dataFim: string
  codigo: string
  dimensao: string
  valor: number
  unidade: string
  origem: string
  referenciaEm: Date
}

const pesquisaParaExportacao = Prisma.validator<Prisma.PesquisaDefaultArgs>()({
  include: { periodos: { include: { periodo: true }, orderBy: { ordemExibicao: 'asc' } } },
})

function escaparCsv(valor: string | number): string {
  const texto = String(valor)
  return /[",\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto
}

function dataCsv(data: Date): string {
  return data.toISOString().slice(0, 10)
}

export function montarCsv(linhas: LinhaCsv[]): string {
  const cabecalho = [
    'pesquisa_id',
    'periodo_id',
    'periodo',
    'data_inicio',
    'data_fim',
    'codigo_indicador',
    'dimensao',
    'valor',
    'unidade',
    'origem',
    'referencia_em',
  ]
  const registros = linhas.map((linha) =>
    [
      linha.pesquisaId,
      linha.periodoId,
      linha.periodo,
      linha.dataInicio,
      linha.dataFim,
      linha.codigo,
      linha.dimensao,
      linha.valor,
      linha.unidade,
      linha.origem,
      linha.referenciaEm.toISOString(),
    ]
      .map(escaparCsv)
      .join(','),
  )

  return `\uFEFF${[cabecalho.join(','), ...registros].join('\r\n')}\r\n`
}

type Periodo = { id: bigint; nome: string; dataInicio: Date; dataFim: Date }

// Indicadores de um período: os do último cálculo concluído (da pesquisa informada, ou de qualquer pesquisa)
// e, se não houver cálculo, os importados do histórico (UC11).
async function linhasDoPeriodo(periodo: Periodo, pesquisaId?: bigint): Promise<LinhaCsv[]> {
  const execucao = await prisma.execucaoCalculo.findFirst({
    where: { ...(pesquisaId ? { pesquisaId } : {}), periodoId: periodo.id, status: 'CONCLUIDO' },
    include: { indicadores: { orderBy: { id: 'asc' } } },
    orderBy: [{ calculadoEm: 'desc' }, { id: 'desc' }],
  })

  const base = {
    periodoId: periodo.id.toString(),
    periodo: periodo.nome,
    dataInicio: dataCsv(periodo.dataInicio),
    dataFim: dataCsv(periodo.dataFim),
  }

  if (execucao && execucao.indicadores.length > 0) {
    return execucao.indicadores.map((indicador) => ({
      ...base,
      pesquisaId: execucao.pesquisaId.toString(),
      codigo: indicador.codigoIndicador,
      dimensao: indicador.chaveDimensao,
      valor: indicador.valor.toNumber(),
      unidade: indicador.unidade,
      origem: 'CALCULADO',
      referenciaEm: execucao.calculadoEm,
    }))
  }

  const historicos = await prisma.indicadorHistorico.findMany({
    where: { periodoId: periodo.id, importacao: { status: 'IMPORTADA' } },
    include: { importacao: { select: { importadaEm: true, enviadaEm: true } } },
    orderBy: [{ importacao: { importadaEm: 'desc' } }, { id: 'desc' }],
  })
  return historicos.map((indicador) => ({
    ...base,
    pesquisaId: pesquisaId?.toString() ?? '',
    codigo: indicador.codigoIndicador,
    dimensao: indicador.chaveDimensao,
    valor: indicador.valor.toNumber(),
    unidade: indicador.unidade,
    origem: 'IMPORTADO',
    referenciaEm: indicador.importacao.importadaEm ?? indicador.importacao.enviadaEm,
  }))
}

const semIndicadores = () => new ErroHttp(422, 'Não há indicadores para os períodos selecionados.', 'SEM_INDICADORES')

export async function exportarIndicadoresCsv(pesquisaId: bigint, filtro: FiltroExportacao = {}) {
  const pesquisa = await prisma.pesquisa.findUnique({ where: { id: pesquisaId }, ...pesquisaParaExportacao })
  if (!pesquisa) {
    throw new ErroHttp(404, 'Pesquisa não encontrada', 'PESQUISA_NAO_ENCONTRADA')
  }

  const periodos = filtro.periodoIds
    ? pesquisa.periodos.filter(({ periodoId }) => filtro.periodoIds!.includes(periodoId))
    : pesquisa.periodos

  if (filtro.periodoIds && periodos.length !== filtro.periodoIds.length) {
    throw new ErroHttp(400, 'Um ou mais períodos não pertencem à pesquisa.', 'PERIODO_INVALIDO')
  }

  const linhas: LinhaCsv[] = []
  for (const { periodo } of periodos) {
    linhas.push(...(await linhasDoPeriodo(periodo, pesquisa.id)))
  }

  if (linhas.length === 0) throw semIndicadores()
  return montarCsv(linhas)
}

// Filtro da exportação (UC12 passo 1): períodos que têm indicadores calculados e/ou importados.
export async function listarPeriodosComIndicadores(origem?: 'CALCULADO' | 'IMPORTADO') {
  const periodos = await prisma.periodoReferencia.findMany({
    where: {
      OR: [
        ...(origem !== 'IMPORTADO'
          ? [{ pesquisas: { some: { execucoesCalculo: { some: { status: 'CONCLUIDO' as const, indicadores: { some: {} } } } } } }]
          : []),
        ...(origem !== 'CALCULADO' ? [{ indicadoresHistoricos: { some: { importacao: { status: 'IMPORTADA' as const } } } }] : []),
      ],
    },
    include: {
      pesquisas: {
        where: { execucoesCalculo: { some: { status: 'CONCLUIDO' } } },
        select: { pesquisaId: true },
      },
      _count: { select: { indicadoresHistoricos: { where: { importacao: { status: 'IMPORTADA' } } } } },
    },
    orderBy: [{ dataInicio: 'desc' }, { nome: 'asc' }],
  })

  return periodos.map((periodo) => ({
    id: periodo.id.toString(),
    nome: periodo.nome,
    dataInicio: dataCsv(periodo.dataInicio),
    dataFim: dataCsv(periodo.dataFim),
    tipoDado: periodo.tipoDado,
    calculado: periodo.pesquisas.length > 0,
    importado: periodo._count.indicadoresHistoricos > 0,
    pesquisaIds: periodo.pesquisas.map(({ pesquisaId }) => pesquisaId.toString()),
  }))
}

// Exportação por período, sem escolher a pesquisa (inclui períodos só importados).
export async function exportarIndicadoresPorPeriodosCsv(periodoIds: bigint[]) {
  const periodos = await prisma.periodoReferencia.findMany({
    where: { id: { in: periodoIds } },
    orderBy: [{ dataInicio: 'asc' }, { nome: 'asc' }],
  })
  if (periodos.length !== new Set(periodoIds.map(String)).size) {
    throw new ErroHttp(400, 'Um ou mais períodos não existem.', 'PERIODO_INVALIDO')
  }

  const linhas: LinhaCsv[] = []
  for (const periodo of periodos) {
    linhas.push(...(await linhasDoPeriodo(periodo)))
  }

  if (linhas.length === 0) throw semIndicadores()
  return montarCsv(linhas)
}
