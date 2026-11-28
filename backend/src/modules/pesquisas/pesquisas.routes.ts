import { Router } from 'express'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { rotaAsync } from '../../utils/rotaAsync'
import { criarPesquisaSchema } from './pesquisas.schemas'
import { ErroHttp } from '../../errors/ErroHttp'
import { lerId } from '../../utils/lerId'
import { criarPesquisa, detalharPesquisa, encerrarPesquisa, listarPesquisas, sugerirPrazo } from './pesquisas.service'

export const pesquisasRouter = Router()

const pesquisaNaoEncontrada = new ErroHttp(404, 'Pesquisa não encontrada', 'PESQUISA_NAO_ENCONTRADA')

pesquisasRouter.use(autenticarAdmin)

pesquisasRouter.get('/prazo-sugerido', (_req, res) => {
  res.json(sugerirPrazo())
})

pesquisasRouter.get(
  '/',
  rotaAsync(async (_req, res) => {
    res.json(await listarPesquisas())
  }),
)

pesquisasRouter.post(
  '/',
  rotaAsync(async (req, res) => {
    const dados = criarPesquisaSchema.parse(req.body)
    res.status(201).json(await criarPesquisa(req.administradorId!, dados))
  }),
)

pesquisasRouter.get(
  '/:pesquisaId',
  rotaAsync(async (req, res) => {
    res.json(await detalharPesquisa(lerId(req.params.pesquisaId, pesquisaNaoEncontrada)))
  }),
)

pesquisasRouter.post(
  '/:pesquisaId/encerrar',
  rotaAsync(async (req, res) => {
    res.json(await encerrarPesquisa(lerId(req.params.pesquisaId, pesquisaNaoEncontrada)))
  }),
)
