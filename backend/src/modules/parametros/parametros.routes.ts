import { Router } from 'express'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { ErroHttp } from '../../errors/ErroHttp'
import { lerId } from '../../utils/lerId'
import { rotaAsync } from '../../utils/rotaAsync'
import { diariasPeriodoSchema, parametrosSchema } from './parametros.schemas'
import {
  consultarDiariasDoPeriodo,
  consultarParametros,
  listarHistoricoParametros,
  salvarDiariasDoPeriodo,
  salvarParametros,
} from './parametros.service'

export const parametrosRouter = Router()

const periodoNaoEncontrado = new ErroHttp(404, 'Período não encontrado', 'PERIODO_NAO_ENCONTRADO')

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

parametrosRouter.get(
  '/periodos/:periodoId',
  rotaAsync(async (req, res) => {
    res.json(await consultarDiariasDoPeriodo(lerId(req.params.periodoId, periodoNaoEncontrado)))
  }),
)

parametrosRouter.put(
  '/periodos/:periodoId',
  rotaAsync(async (req, res) => {
    const periodoId = lerId(req.params.periodoId, periodoNaoEncontrado)
    const dados = diariasPeriodoSchema.parse(req.body)
    res.json(await salvarDiariasDoPeriodo(req.administradorId!, periodoId, dados))
  }),
)
