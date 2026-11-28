import { CategoriaDiaria, MetodoDiaria, Prisma } from '@prisma/client'
import { ErroHttp } from '../../errors/ErroHttp'
import { prisma } from '../../lib/prisma'
import { DadosDiariasPeriodo, DadosParametros } from './parametros.schemas'

const CATEGORIAS: CategoriaDiaria[] = ['HOTEL', 'RESORT', 'POUSADA', 'GERAL']
const METODOS: MetodoDiaria[] = ['ARITMETICA', 'PONDERADA']

const conjuntoCompleto = Prisma.validator<Prisma.ConjuntoParametrosCalculoDefaultArgs>()({
  include: { parametrosDiaria: true, administrador: { select: { id: true, nome: true } } },
})

type ConjuntoCompleto = Prisma.ConjuntoParametrosCalculoGetPayload<typeof conjuntoCompleto>

// Sempre devolve as 8 combinações (tipo × método); valor null = diária não informada.
function apresentarConjunto(conjunto: ConjuntoCompleto) {
  const valorDe = (categoria: CategoriaDiaria, metodo: MetodoDiaria) =>
    conjunto.parametrosDiaria.find((item) => item.categoria === categoria && item.metodo === metodo)?.valorDiariaMedia.toNumber() ?? null

  return {
    id: conjunto.id.toString(),
    ativo: conjunto.ativo,
    percentualDayUse: conjunto.percentualDayUse.toNumber(),
    diariasMedias: CATEGORIAS.flatMap((categoria) =>
      METODOS.map((metodo) => ({ categoria, metodo, valor: valorDe(categoria, metodo) })),
    ),
    observacao: conjunto.observacao,
    criadoEm: conjunto.criadoEm,
    criadoPor: { id: conjunto.administrador.id.toString(), nome: conjunto.administrador.nome },
  }
}

async function buscarAtivo(db: Prisma.TransactionClient | typeof prisma = prisma) {
  return db.conjuntoParametrosCalculo.findFirst({
    where: { ativo: true },
    orderBy: { criadoEm: 'desc' },
    ...conjuntoCompleto,
  })
}

export async function consultarParametros() {
  const ativo = await buscarAtivo()
  if (!ativo) {
    throw new ErroHttp(404, 'Nenhum conjunto de parâmetros ativo. Rode o seed do banco.', 'PARAMETROS_AUSENTES')
  }
  return apresentarConjunto(ativo)
}

// Cada gravação cria um conjunto novo e desativa o anterior: as execuções de cálculo já feitas continuam
// apontando para os parâmetros que usaram (auditoria). Diárias não enviadas são mantidas do conjunto atual;
// valor null apaga a diária daquele tipo/método.
export async function salvarParametros(administradorId: bigint, dados: DadosParametros) {
  const novo = await prisma.$transaction(async (tx) => {
    const atual = await buscarAtivo(tx)

    const diarias = new Map<string, { categoria: CategoriaDiaria; metodo: MetodoDiaria; valor: number | null }>()
    for (const item of atual?.parametrosDiaria ?? []) {
      diarias.set(`${item.categoria}:${item.metodo}`, {
        categoria: item.categoria,
        metodo: item.metodo,
        valor: item.valorDiariaMedia.toNumber(),
      })
    }
    for (const item of dados.diariasMedias) {
      diarias.set(`${item.categoria}:${item.metodo}`, item)
    }

    // Desativa antes de criar: o índice único parcial permite só um conjunto ativo.
    await tx.conjuntoParametrosCalculo.updateMany({ where: { ativo: true }, data: { ativo: false } })

    return tx.conjuntoParametrosCalculo.create({
      data: {
        percentualDayUse: dados.percentualDayUse.toFixed(2),
        ativo: true,
        criadoPor: administradorId,
        observacao: dados.observacao || null,
        parametrosDiaria: {
          create: [...diarias.values()]
            .filter((item) => item.valor !== null)
            .map((item) => ({ categoria: item.categoria, metodo: item.metodo, valorDiariaMedia: item.valor!.toFixed(2) })),
        },
      },
      ...conjuntoCompleto,
    })
  })

  return apresentarConjunto(novo)
}

export async function listarHistoricoParametros() {
  const conjuntos = await prisma.conjuntoParametrosCalculo.findMany({
    orderBy: [{ criadoEm: 'desc' }, { id: 'desc' }],
    ...conjuntoCompleto,
  })
  return conjuntos.map(apresentarConjunto)
}

// Diária média por período (a planilha do OTO usa a diária pesquisada em cada mês ou feriado).
// Cada combinação tipo × método mostra o valor do período, o padrão dos parâmetros ativos e qual vale.
async function buscarPeriodo(periodoId: bigint) {
  const periodo = await prisma.periodoReferencia.findUnique({
    where: { id: periodoId },
    include: { diariasMedias: { include: { administrador: { select: { id: true, nome: true } } } } },
  })
  if (!periodo) {
    throw new ErroHttp(404, 'Período não encontrado', 'PERIODO_NAO_ENCONTRADO')
  }
  return periodo
}

export async function consultarDiariasDoPeriodo(periodoId: bigint) {
  const [periodo, ativo] = await Promise.all([buscarPeriodo(periodoId), buscarAtivo()])

  return {
    periodo: {
      id: periodo.id.toString(),
      nome: periodo.nome,
      dataInicio: periodo.dataInicio.toISOString().slice(0, 10),
      dataFim: periodo.dataFim.toISOString().slice(0, 10),
      tipoDado: periodo.tipoDado,
    },
    diariasMedias: CATEGORIAS.flatMap((categoria) =>
      METODOS.map((metodo) => {
        const doPeriodo = periodo.diariasMedias.find((item) => item.categoria === categoria && item.metodo === metodo)
        const padrao =
          ativo?.parametrosDiaria.find((item) => item.categoria === categoria && item.metodo === metodo)?.valorDiariaMedia.toNumber() ??
          null
        const valorPeriodo = doPeriodo?.valorDiariaMedia.toNumber() ?? null
        return {
          categoria,
          metodo,
          valorPeriodo,
          valorPadrao: padrao,
          valorUsado: valorPeriodo ?? padrao,
          origem: valorPeriodo !== null ? 'PERIODO' : padrao !== null ? 'PARAMETROS' : null,
          atualizadoEm: doPeriodo?.atualizadoEm ?? null,
          atualizadoPor: doPeriodo
            ? { id: doPeriodo.administrador.id.toString(), nome: doPeriodo.administrador.nome }
            : null,
        }
      }),
    ),
  }
}

// Grava só as combinações enviadas; valor null apaga a do período (volta ao padrão). Não recalcula:
// o admin recalcula a pesquisa quando quiser, e a execução registra as diárias que usou.
export async function salvarDiariasDoPeriodo(administradorId: bigint, periodoId: bigint, dados: DadosDiariasPeriodo) {
  await buscarPeriodo(periodoId)

  await prisma.$transaction(
    dados.diariasMedias.map(({ categoria, metodo, valor }) => {
      const where = { periodoId_categoria_metodo: { periodoId, categoria, metodo } }
      if (valor === null) {
        return prisma.diariaMediaPeriodo.deleteMany({ where: { periodoId, categoria, metodo } })
      }
      const campos = { valorDiariaMedia: valor.toFixed(2), atualizadoPor: administradorId, atualizadoEm: new Date() }
      return prisma.diariaMediaPeriodo.upsert({ where, update: campos, create: { periodoId, categoria, metodo, ...campos } })
    }),
  )

  return consultarDiariasDoPeriodo(periodoId)
}
