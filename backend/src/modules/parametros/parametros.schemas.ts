import { z } from 'zod'

const numero = (rotulo: string) =>
  z.preprocess(
    (valor) => (typeof valor === 'string' && valor.trim() !== '' ? Number(valor.replace(',', '.')) : valor),
    z.number({ required_error: `Informe ${rotulo}`, invalid_type_error: `Informe ${rotulo} como número` }).finite(),
  )

const duasCasas = (valor: number) => Math.abs(Math.round(valor * 100) - valor * 100) < 1e-6

// UC10 E1: % de day use fora de 0 a 99,99 ou diária média negativa → destaca o campo e não grava.
export const diariaSchema = z.object({
  categoria: z.enum(['HOTEL', 'RESORT', 'POUSADA', 'GERAL'], {
    required_error: 'Informe o tipo de hospedagem',
    invalid_type_error: 'Tipo de hospedagem inválido (HOTEL, RESORT, POUSADA ou GERAL)',
  }),
  metodo: z.enum(['ARITMETICA', 'PONDERADA'], {
    required_error: 'Informe o método',
    invalid_type_error: 'Método inválido (ARITMETICA ou PONDERADA)',
  }),
  // null apaga a diária desse tipo/método: o cálculo marca o RevPAR dele como pendente (UC09 E2).
  valor: numero('a diária média')
    .refine((valor) => valor >= 0, 'A diária média não pode ser negativa')
    .refine((valor) => valor < 1e10, 'Diária média muito alta')
    .refine(duasCasas, 'Use no máximo 2 casas decimais')
    .nullable(),
})

function semRepetir(diarias: { categoria: string; metodo: string }[], ctx: z.RefinementCtx) {
  const vistos = new Set<string>()
  diarias.forEach((diaria, indice) => {
    const chave = `${diaria.categoria}:${diaria.metodo}`
    if (vistos.has(chave)) {
      ctx.addIssue({ code: 'custom', path: ['diariasMedias', indice], message: 'Tipo e método repetidos' })
    }
    vistos.add(chave)
  })
}

export const parametrosSchema = z
  .object({
    percentualDayUse: numero('o % de day use')
      .refine((valor) => valor >= 0 && valor <= 99.99, 'O % de day use deve estar entre 0 e 99,99')
      .refine(duasCasas, 'Use no máximo 2 casas decimais'),
    diariasMedias: z.array(diariaSchema, { invalid_type_error: 'Diárias médias inválidas' }).default([]),
    observacao: z.string().trim().max(500, 'A observação deve ter no máximo 500 caracteres').optional(),
  })
  .superRefine((dados, ctx) => semRepetir(dados.diariasMedias, ctx))

export type DadosParametros = z.infer<typeof parametrosSchema>

// Diárias de um período: valor = diária daquele período; null = volta a usar a dos parâmetros ativos.
export const diariasPeriodoSchema = z
  .object({
    diariasMedias: z
      .array(diariaSchema, { required_error: 'Envie as diárias médias', invalid_type_error: 'Diárias médias inválidas' })
      .min(1, 'Envie ao menos uma diária média'),
  })
  .superRefine((dados, ctx) => semRepetir(dados.diariasMedias, ctx))

export type DadosDiariasPeriodo = z.infer<typeof diariasPeriodoSchema>
