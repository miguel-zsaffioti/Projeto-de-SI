import { z } from 'zod'
import { diaIsoValido, interpretarPrazo } from '../../lib/prazo'

const vazioParaUndefined = (valor: unknown) => (valor === '' || valor === null ? undefined : valor)

const campoData = (rotulo: string) =>
  z
    .string({ required_error: `Informe ${rotulo}`, invalid_type_error: `Informe ${rotulo}` })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD')
    .refine(diaIsoValido, 'Data inválida')

const periodoSchema = z
  .object({
    nome: z
      .string({ required_error: 'Informe o nome do período', invalid_type_error: 'Informe o nome do período' })
      .trim()
      .min(1, 'Informe o nome do período')
      .max(160, 'O nome deve ter no máximo 160 caracteres'),
    dataInicio: campoData('a data de início'),
    dataFim: campoData('a data de fim'),
    tipoDado: z.enum(['REALIZADO', 'ESPERADO'], {
      required_error: 'Informe se o dado é realizado ou esperado',
      invalid_type_error: 'Tipo de dado inválido',
    }),
  })
  .refine((periodo) => periodo.dataFim >= periodo.dataInicio, {
    path: ['dataFim'],
    message: 'A data de fim não pode ser anterior à data de início',
  })

const prazoRespostaSchema = z.preprocess(
  vazioParaUndefined,
  z
    .string({ invalid_type_error: 'Prazo inválido' })
    .trim()
    .transform((valor, ctx) => {
      const prazo = interpretarPrazo(valor)
      if (!prazo) {
        ctx.addIssue({ code: 'custom', message: 'Informe o prazo em AAAA-MM-DD ou em data e hora ISO' })
        return z.NEVER
      }
      if (prazo.getTime() <= Date.now()) {
        ctx.addIssue({ code: 'custom', message: 'O prazo de resposta deve ser uma data futura' })
        return z.NEVER
      }
      return prazo
    })
    .optional(),
)

// Número no padrão do OTO: "001/26" (aceita também "001-26" e "1/26").
const codigoSchema = z.preprocess(
  vazioParaUndefined,
  z
    .string({ invalid_type_error: 'Número inválido' })
    .trim()
    .regex(/^\d{1,3}[/-]\d{2}$/, 'Use o formato NNN/AA (ex.: 001/26)')
    .transform((valor) => {
      const [numero, ano] = valor.split(/[/-]/)
      return `${numero.padStart(3, '0')}/${ano}`
    })
    .optional(),
)

export const criarPesquisaSchema = z
  .object({
    codigo: codigoSchema,
    titulo: z.preprocess(
      vazioParaUndefined,
      z.string({ invalid_type_error: 'Título inválido' }).trim().max(200, 'O título deve ter no máximo 200 caracteres').optional(),
    ),
    tipo: z.enum(['CONSOLIDADA', 'EXPECTATIVA'], {
      required_error: 'Escolha o tipo da pesquisa',
      invalid_type_error: 'Tipo de pesquisa inválido',
    }),
    periodos: z
      .array(periodoSchema, {
        required_error: 'Adicione ao menos um período',
        invalid_type_error: 'Períodos inválidos',
      })
      .min(1, 'Adicione ao menos um período'),
    prazoResposta: prazoRespostaSchema,
  })
  .superRefine((dados, ctx) => {
    // O tipo é o rótulo principal da pesquisa e cada período tem o seu tipo de dado. Como no formulário
    // 001/26 do OTO, uma pesquisa Consolidada pode perguntar também a expectativa de um feriado próximo
    // (Dezembro, Natal e Ano Novo realizados + Carnaval esperado). Basta um período do tipo principal.
    const tipoDadoPrincipal = dados.tipo === 'CONSOLIDADA' ? 'REALIZADO' : 'ESPERADO'
    if (dados.periodos.length > 0 && !dados.periodos.some((periodo) => periodo.tipoDado === tipoDadoPrincipal)) {
      ctx.addIssue({
        code: 'custom',
        path: ['periodos', 0, 'tipoDado'],
        message:
          dados.tipo === 'CONSOLIDADA'
            ? 'Uma pesquisa Consolidada precisa de ao menos um período de dado realizado'
            : 'Uma pesquisa de Expectativa precisa de ao menos um período de dado esperado',
      })
    }

    const vistos = new Set<string>()

    dados.periodos.forEach((periodo, indice) => {
      const chave = JSON.stringify([periodo.nome, periodo.dataInicio, periodo.dataFim, periodo.tipoDado])
      if (vistos.has(chave)) {
        ctx.addIssue({ code: 'custom', path: ['periodos', indice], message: 'Período repetido nesta pesquisa' })
      }
      vistos.add(chave)
    })
  })

export type DadosCriarPesquisa = z.infer<typeof criarPesquisaSchema>
