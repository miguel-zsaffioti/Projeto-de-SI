import { Router } from 'express'
import { ErroHttp } from '../../errors/ErroHttp'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { lerId } from '../../utils/lerId'
import { rotaAsync } from '../../utils/rotaAsync'
import { confirmarImportacaoSchema, enviarPlanilhaSchema } from './importacoes.schemas'
import { confirmarImportacao, consultarImportacao, criarPrevia, listarImportacoes } from './importacoes.service'

export const importacoesRouter = Router()

const importacaoNaoEncontrada = new ErroHttp(404, 'Importação não encontrada', 'IMPORTACAO_NAO_ENCONTRADA')

importacoesRouter.use(autenticarAdmin)

importacoesRouter.get(
  '/',
  rotaAsync(async (_req, res) => {
    res.json(await listarImportacoes())
  }),
)

importacoesRouter.post(
  '/',
  rotaAsync(async (req, res) => {
    const dados = enviarPlanilhaSchema.parse(req.body)
    res.status(201).json(await criarPrevia(req.administradorId!, dados))
  }),
)

importacoesRouter.get(
  '/:importacaoId',
  rotaAsync(async (req, res) => {
    res.json(await consultarImportacao(lerId(req.params.importacaoId, importacaoNaoEncontrada)))
  }),
)

importacoesRouter.post(
  '/:importacaoId/confirmar',
  rotaAsync(async (req, res) => {
    const importacaoId = lerId(req.params.importacaoId, importacaoNaoEncontrada)
    const dados = confirmarImportacaoSchema.parse(req.body ?? {})
    res.json(await confirmarImportacao(importacaoId, dados))
  }),
)
