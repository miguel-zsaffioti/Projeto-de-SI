import { z } from 'zod'

// O link não vem mais do cliente: o servidor refaz o mesmo link único de cada convite (RN08).
export const reenviarSchema = z
  .object({
    conviteIds: z.array(z.string().regex(/^\d+$/, 'Convite inválido')).optional(),
    todosPendentes: z.boolean().optional(),
    canal: z.enum(['EMAIL', 'WHATSAPP'], {
      required_error: 'Escolha o canal: EMAIL ou WHATSAPP',
      invalid_type_error: 'Canal inválido',
    }),
  })
  .refine((dados) => dados.todosPendentes === true || (dados.conviteIds?.length ?? 0) > 0, {
    path: ['conviteIds'],
    message: 'Selecione ao menos um estabelecimento ou envie todosPendentes: true',
  })

export type DadosReenvio = z.infer<typeof reenviarSchema>
