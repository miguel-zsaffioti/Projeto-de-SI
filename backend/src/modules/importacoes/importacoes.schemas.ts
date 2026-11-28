import { z } from 'zod'

export const TAMANHO_MAXIMO_CSV = 5 * 1024 * 1024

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
})

export type DadosConfirmacao = z.infer<typeof confirmarImportacaoSchema>
