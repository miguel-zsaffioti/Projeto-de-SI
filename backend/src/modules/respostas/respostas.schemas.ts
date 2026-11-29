import { z } from 'zod'
import { periodoIdSchema, preferenciaBoletimSchema, taxaOcupacaoSchema } from '../formulario/formulario.schemas'

const vazioParaNulo = (valor: unknown) => (valor === '' ? null : valor)

export const correcaoSchema = z.discriminatedUnion(
  'campo',
  [
    z.object({
      campo: z.literal('taxaOcupacao'),
      periodoId: periodoIdSchema,
      valor: taxaOcupacaoSchema.nullable(),
    }),
    z.object({
      campo: z.literal('preferenciaBoletim'),
      valor: preferenciaBoletimSchema,
    }),
    z.object({
      campo: z.literal('preferenciaBoletimOutro'),
      valor: z.preprocess(vazioParaNulo, z.string().trim().max(200, 'Use no máximo 200 caracteres').nullable()),
    }),
    z.object({
      campo: z.literal('emailConfirmacao'),
      valor: z.preprocess(vazioParaNulo, z.string().trim().toLowerCase().email('Informe um e-mail válido').nullable()),
    }),
  ],
  {
    errorMap: () => ({ message: 'O campo deve ser taxaOcupacao, preferenciaBoletim, preferenciaBoletimOutro ou emailConfirmacao' }),
  },
)

export type Correcao = z.infer<typeof correcaoSchema>

const opcional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((valor) => (valor === '' || valor === 'TODAS' || valor === 'TODOS' ? undefined : valor), schema.optional())

const idOpcional = opcional(z.string().regex(/^\d{1,18}$/, 'Id inválido'))

const paginacao = {
  pagina: z.coerce.number().int().min(1, 'Página deve ser 1 ou mais').default(1),
  limite: z.coerce.number().int().min(1).max(200, 'No máximo 200 por página').default(50),
}

// Auditoria (UC08): COMPLETA = nenhum campo apagado; EXCLUIDO = ao menos uma taxa apagada pelo admin.
export const filtroRespostasSchema = z.object({
  pesquisaId: idOpcional,
  tipo: opcional(z.enum(['CONSOLIDADA', 'EXPECTATIVA'], { errorMap: () => ({ message: 'Use CONSOLIDADA ou EXPECTATIVA' }) })),
  status: opcional(z.enum(['COMPLETA', 'EXCLUIDO'], { errorMap: () => ({ message: 'Use COMPLETA ou EXCLUIDO' }) })),
  busca: opcional(z.string().trim().max(200)),
  ...paginacao,
})

export const filtroHistoricoSchema = z.object({
  pesquisaId: idOpcional,
  respostaId: idOpcional,
  tipo: opcional(z.enum(['CONSOLIDADA', 'EXPECTATIVA'], { errorMap: () => ({ message: 'Use CONSOLIDADA ou EXPECTATIVA' }) })),
  autor: opcional(z.enum(['ESTABELECIMENTO', 'ADMINISTRADOR'], { errorMap: () => ({ message: 'Use ESTABELECIMENTO ou ADMINISTRADOR' }) })),
  ...paginacao,
})

export type FiltroRespostas = z.infer<typeof filtroRespostasSchema>
export type FiltroHistorico = z.infer<typeof filtroHistoricoSchema>
