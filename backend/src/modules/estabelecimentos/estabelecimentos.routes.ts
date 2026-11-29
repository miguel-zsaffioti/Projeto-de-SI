import { Router } from 'express'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { rotaAsync } from '../../utils/rotaAsync'
import { listarEstabelecimentos } from './estabelecimentos.service'

export const estabelecimentosRouter = Router()

estabelecimentosRouter.use(autenticarAdmin)

// ?incluirInativos=true lista também os inativos (por padrão, só os que recebem pesquisa).
estabelecimentosRouter.get(
  '/',
  rotaAsync(async (req, res) => {
    res.json(await listarEstabelecimentos({ incluirInativos: req.query.incluirInativos === 'true' }))
  }),
)
