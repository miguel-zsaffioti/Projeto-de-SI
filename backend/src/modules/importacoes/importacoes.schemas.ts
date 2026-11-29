import { z } from 'zod'

export const TAMANHO_MAXIMO_CSV = 5 * 1024 * 1024

const DATA = /^\d{4}-\d{2}-\d{2}$/
const dataValida = (texto: string) => {
  const data = new Date(`${texto}T00:00:00Z`)
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === texto
}

// O front lê o arquivo .csv (FileReader.readAsText) e envia o texto: não há upload multipart.
export const enviarPlanilhaSchema = z.object({
  nomeArquivo: z
    .string({ required_error: 'Informe o nome do arquivo', invalid_type_error: 'Nome do arquivo inválido' })
    .trim()
    .min(1, 'Informe o nome do arquivo')
    .max(255, 'O nome do arquivo deve ter no máximo 255 caracteres')
    .refine((nome) => /\.csv$/i.test(nome), 'Envie a planilha salva como .csv'),
  conteudo: z
    .string({ required_error: 'Envie o conteúdo do arquivo', invalid_type_error: 'Conteúdo inválido' })
    .min(1, 'O arquivo está vazio')
    .max(TAMANHO_MAXIMO_CSV, 'O arquivo deve ter no máximo 5 MB'),
})

export type DadosPlanilha = z.infer<typeof enviarPlanilhaSchema>

// Decisão por coluna do período (ex.: { "D": "SUBSTITUIR", "E": "IGNORAR" }), obrigatória para os
// períodos que já têm indicadores importados (UC11 A1). Colunas sem decisão e sem conflito são importadas.
export const confirmarImportacaoSchema = z.object({
  decisoes: z
    .record(
      z.string().regex(/^[A-Z]{1,3}$/, 'Use a letra da coluna do período (ex.: D)'),
      z.enum(['SUBSTITUIR', 'IGNORAR'], { invalid_type_error: 'Use SUBSTITUIR ou IGNORAR' }),
    )
    .default({}),
  // Datas dos períodos que a planilha não traz (feriados e eventos da aba ACUMULADO), por coluna:
  // { "F": { "dataInicio": "2025-12-24", "dataFim": "2025-12-28" } }. Também corrige as datas de um mês.
  datas: z
    .record(
      z.string().regex(/^[A-Z]{1,3}$/, 'Use a letra da coluna do período (ex.: F)'),
      z
        .object({
          dataInicio: z.string({ required_error: 'Informe a data de início' }).regex(DATA, 'Use a data no formato AAAA-MM-DD'),
          dataFim: z.string({ required_error: 'Informe a data de fim' }).regex(DATA, 'Use a data no formato AAAA-MM-DD'),
        })
        .refine((datas) => dataValida(datas.dataInicio) && dataValida(datas.dataFim), 'Data inexistente')
        .refine((datas) => datas.dataFim >= datas.dataInicio, 'A data de fim não pode ser anterior à de início'),
    )
    .default({}),
})

export type DadosConfirmacao = z.infer<typeof confirmarImportacaoSchema>
