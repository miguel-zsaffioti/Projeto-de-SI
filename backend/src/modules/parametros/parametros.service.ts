import { CategoriaDiaria, MetodoDiaria, Prisma } from '@prisma/client'
import { ErroHttp } from '../../errors/ErroHttp'
import { prisma } from '../../lib/prisma'
import { DadosParametros } from './parametros.schemas'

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
