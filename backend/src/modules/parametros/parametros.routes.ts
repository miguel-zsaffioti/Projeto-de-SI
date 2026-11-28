import { Router } from 'express'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { rotaAsync } from '../../utils/rotaAsync'
import { parametrosSchema } from './parametros.schemas'
import { consultarParametros, listarHistoricoParametros, salvarParametros } from './parametros.service'

export const parametrosRouter = Router()

parametrosRouter.use(autenticarAdmin)

parametrosRouter.get(
  '/',
  rotaAsync(async (_req, res) => {
    res.json(await consultarParametros())
  }),
)

parametrosRouter.get(
  '/historico',
  rotaAsync(async (_req, res) => {
    res.json(await listarHistoricoParametros())
  }),
)

parametrosRouter.put(
  '/',
  rotaAsync(async (req, res) => {
    const dados = parametrosSchema.parse(req.body)
    res.json(await salvarParametros(req.administradorId!, dados))
  }),
)
