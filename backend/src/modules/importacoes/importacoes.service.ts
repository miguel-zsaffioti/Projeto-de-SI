import { createHash } from 'crypto'
import { ImportacaoHistorica, Prisma } from '@prisma/client'
import { ErroHttp } from '../../errors/ErroHttp'
import { prisma } from '../../lib/prisma'
import { DadosConfirmacao, DadosPlanilha } from './importacoes.schemas'
import { IndicadorPlanilha, PeriodoPlanilha, lerPlanilhaHistorica } from './planilhaHistorica'

// UC11: importar indicadores já calculados no passado (RN21: não existe base bruta).
// 1) POST cria uma PRÉVIA (nada vai para indicador_historico ainda); 2) o admin confirma.
// A prévia fica em importacao_historica.detalhes, para a confirmação não depender de reenviar o arquivo.

type DetalhesPrevia = { periodos: PeriodoPlanilha[]; indicadores: IndicadorPlanilha[] }

function lerDetalhes(importacao: ImportacaoHistorica): DetalhesPrevia {
  const detalhes = importacao.detalhes as Partial<DetalhesPrevia> | null
  return { periodos: detalhes?.periodos ?? [], indicadores: detalhes?.indicadores ?? [] }
}

export function chavePeriodo(periodo: PeriodoPlanilha) {
  return {
    nome: periodo.nome,
    dataInicio: new Date(periodo.dataInicio),
    dataFim: new Date(periodo.dataFim),
    tipoDado: periodo.tipoDado,
  }
}

// UC11 A1: um período "já existe" quando já tem indicadores importados de outra planilha.
async function situacaoDoPeriodo(periodo: PeriodoPlanilha, importacaoId: bigint) {
  const existente = await prisma.periodoReferencia.findUnique({
    where: { uq_periodo_referencia: chavePeriodo(periodo) },
    select: { id: true },
  })
  if (!existente) {
    return { periodoId: null, indicadoresJaImportados: 0, temIndicadoresCalculados: false }
  }

  const [indicadoresJaImportados, calculos] = await Promise.all([
    prisma.indicadorHistorico.count({
      where: { periodoId: existente.id, importacao: { status: 'IMPORTADA', id: { not: importacaoId } } },
    }),
    prisma.execucaoCalculo.count({ where: { periodoId: existente.id, status: 'CONCLUIDO' } }),
  ])
  return { periodoId: existente.id.toString(), indicadoresJaImportados, temIndicadoresCalculados: calculos > 0 }
}

export function apresentarImportacao(importacao: ImportacaoHistorica & { administrador?: { id: bigint; nome: string } }) {
  return {
    id: importacao.id.toString(),
    nomeArquivo: importacao.nomeArquivo,
    status: importacao.status,
    enviadaEm: importacao.enviadaEm,
    importadaEm: importacao.importadaEm,
    administrador: importacao.administrador
      ? { id: importacao.administrador.id.toString(), nome: importacao.administrador.nome }
      : undefined,
  }
}

export async function montarPrevia(importacao: ImportacaoHistorica) {
  if (importacao.status === 'FALHOU') {
    return { importacao: apresentarImportacao(importacao), erros: (importacao.detalhes as { erros?: unknown })?.erros ?? [] }
  }

  const { periodos, indicadores } = lerDetalhes(importacao)
  const situacoes = await Promise.all(periodos.map((periodo) => situacaoDoPeriodo(periodo, importacao.id)))

  const linhas = new Map<string, { codigo: string; dimensao: string; unidade: string; linha: number; valores: Record<string, number> }>()
  for (const item of indicadores) {
    const chave = `${item.codigoIndicador}:${item.chaveDimensao}`
    const linha = linhas.get(chave) ?? {
      codigo: item.codigoIndicador,
      dimensao: item.chaveDimensao,
      unidade: item.unidade,
      linha: item.linha,
      valores: {},
    }
    linha.valores[item.coluna] = item.valor
    linhas.set(chave, linha)
  }

  const periodosDaPrevia = periodos.map((periodo, indice) => ({
    ...periodo,
    totalIndicadores: indicadores.filter(({ coluna }) => coluna === periodo.coluna).length,
    ...situacoes[indice],
    existente: situacoes[indice].indicadoresJaImportados > 0,
  }))

  return {
    importacao: apresentarImportacao(importacao),
    periodos: periodosDaPrevia,
    // Colunas que precisam de decisão (SUBSTITUIR ou IGNORAR) antes de confirmar.
    periodosParaDecidir: periodosDaPrevia.filter(({ existente }) => existente).map(({ coluna }) => coluna),
    indicadores: [...linhas.values()],
  }
}

export async function criarPrevia(administradorId: bigint, dados: DadosPlanilha) {
  const hashArquivoSha256 = createHash('sha256').update(dados.conteudo).digest('hex')
  const leitura = lerPlanilhaHistorica(dados.conteudo)

  if (!leitura.ok) {
    // UC11 E1: aponta linha e coluna e não importa nada. A tentativa fica registrada como FALHOU.
    await prisma.importacaoHistorica.create({
      data: {
        administradorId,
        nomeArquivo: dados.nomeArquivo,
        hashArquivoSha256,
        status: 'FALHOU',
        detalhes: { erros: leitura.erros } as Prisma.InputJsonValue,
      },
    })
    throw new ErroHttp(
      422,
      'A planilha não está no formato esperado. Nada foi importado.',
      'FORMATO_INVALIDO',
      leitura.erros.map(({ linha, coluna, mensagem }) => ({
        campo: [linha && `linha ${linha}`, coluna && `coluna ${coluna}`].filter(Boolean).join(', ') || 'arquivo',
        mensagem,
      })),
    )
  }

  const mesmoArquivo = await prisma.importacaoHistorica.findFirst({
    where: { hashArquivoSha256, status: 'IMPORTADA' },
    orderBy: { importadaEm: 'desc' },
  })

  const importacao = await prisma.importacaoHistorica.create({
    data: {
      administradorId,
      nomeArquivo: dados.nomeArquivo,
      hashArquivoSha256,
      status: 'PREVIA',
      detalhes: { periodos: leitura.periodos, indicadores: leitura.indicadores } as Prisma.InputJsonValue,
    },
  })

  return {
    ...(await montarPrevia(importacao)),
    aviso: mesmoArquivo
      ? `Este mesmo arquivo já foi importado em ${mesmoArquivo.importadaEm?.toISOString().slice(0, 10)} (importação ${mesmoArquivo.id}).`
      : null,
  }
}

export async function buscarImportacao(importacaoId: bigint) {
  const importacao = await prisma.importacaoHistorica.findUnique({ where: { id: importacaoId } })
  if (!importacao) {
    throw new ErroHttp(404, 'Importação não encontrada', 'IMPORTACAO_NAO_ENCONTRADA')
  }
  return importacao
}

export async function consultarImportacao(importacaoId: bigint) {
  return montarPrevia(await buscarImportacao(importacaoId))
}

export async function listarImportacoes() {
  const importacoes = await prisma.importacaoHistorica.findMany({
    orderBy: [{ enviadaEm: 'desc' }, { id: 'desc' }],
    include: { administrador: { select: { id: true, nome: true } }, _count: { select: { indicadores: true } } },
  })
  return importacoes.map((importacao) => ({
    ...apresentarImportacao(importacao),
    totalPeriodos: lerDetalhes(importacao).periodos.length,
    totalIndicadoresGravados: importacao._count.indicadores,
  }))
}

export async function confirmarImportacao(importacaoId: bigint, dados: DadosConfirmacao) {
  const importacao = await buscarImportacao(importacaoId)
  if (importacao.status !== 'PREVIA') {
    throw new ErroHttp(422, 'Esta importação já foi processada.', 'IMPORTACAO_JA_PROCESSADA')
  }

  const previa = await montarPrevia(importacao)
  const periodos = previa.periodos ?? []
  const colunas = new Set(periodos.map(({ coluna }) => coluna))

  const desconhecidas = Object.keys(dados.decisoes).filter((coluna) => !colunas.has(coluna))
  const semDecisao = (previa.periodosParaDecidir ?? []).filter((coluna) => !dados.decisoes[coluna])
  if (desconhecidas.length > 0 || semDecisao.length > 0) {
    throw new ErroHttp(400, 'Decida o que fazer com os períodos que já existem.', 'DECISAO_PENDENTE', [
      ...semDecisao.map((coluna) => ({
        campo: `decisoes.${coluna}`,
        mensagem: `O período "${periodos.find((periodo) => periodo.coluna === coluna)?.nome}" já tem indicadores importados: SUBSTITUIR ou IGNORAR?`,
      })),
      ...desconhecidas.map((coluna) => ({ campo: `decisoes.${coluna}`, mensagem: 'Coluna sem período nesta planilha' })),
    ])
  }

  const { indicadores } = lerDetalhes(importacao)
  const resumo: { coluna: string; nome: string; acao: 'IMPORTADO' | 'SUBSTITUIDO' | 'IGNORADO'; indicadores: number }[] = []

  await prisma.$transaction(async (tx) => {
    for (const periodo of periodos) {
      const decisao = dados.decisoes[periodo.coluna]
      if (decisao === 'IGNORAR') {
        resumo.push({ coluna: periodo.coluna, nome: periodo.nome, acao: 'IGNORADO', indicadores: 0 })
        continue
      }

      const chave = chavePeriodo(periodo)
      const periodoReferencia = await tx.periodoReferencia.upsert({
        where: { uq_periodo_referencia: chave },
        update: {},
        create: chave,
      })

      if (decisao === 'SUBSTITUIR') {
        // Remove o que outras planilhas importaram para este período; os cálculos do sistema não são tocados.
        await tx.indicadorHistorico.deleteMany({
          where: { periodoId: periodoReferencia.id, importacao: { status: 'IMPORTADA' } },
        })
      }

      const doPeriodo = indicadores.filter(({ coluna }) => coluna === periodo.coluna)
      await tx.indicadorHistorico.createMany({
        data: doPeriodo.map((item) => ({
          importacaoId,
          periodoId: periodoReferencia.id,
          codigoIndicador: item.codigoIndicador,
          chaveDimensao: item.chaveDimensao,
          valor: item.valor.toFixed(6),
          unidade: item.unidade,
        })),
      })
      resumo.push({
        coluna: periodo.coluna,
        nome: periodo.nome,
        acao: decisao === 'SUBSTITUIR' ? 'SUBSTITUIDO' : 'IMPORTADO',
        indicadores: doPeriodo.length,
      })
    }

    // updateMany com status PREVIA evita confirmar a mesma importação duas vezes em paralelo.
    const { count } = await tx.importacaoHistorica.updateMany({
      where: { id: importacaoId, status: 'PREVIA' },
      data: { status: 'IMPORTADA', importadaEm: new Date() },
    })
    if (count === 0) {
      throw new ErroHttp(422, 'Esta importação já foi processada.', 'IMPORTACAO_JA_PROCESSADA')
    }
  })

  return {
    importacao: apresentarImportacao(await buscarImportacao(importacaoId)),
    totalIndicadoresGravados: resumo.reduce((soma, item) => soma + item.indicadores, 0),
    periodos: resumo,
  }
}
