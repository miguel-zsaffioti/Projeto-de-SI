import { Router } from 'express'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { lerId } from '../../utils/lerId'
import { rotaAsync } from '../../utils/rotaAsync'
import { reenviarSchema } from './respondentes.schemas'
import { FiltroRespondentes, listarRespondentes, reenviarLinks } from './respondentes.service'
import { ErroHttp } from '../../errors/ErroHttp'

export const respondentesRouter = Router({ mergeParams: true })
const pesquisaNaoEncontrada = new ErroHttp(404, 'Pesquisa não encontrada', 'PESQUISA_NAO_ENCONTRADA')
respondentesRouter.use(autenticarAdmin)

const FILTROS = ['PENDENTES', 'PENDENTE', 'ENVIADO', 'RESPONDIDO'] as const

respondentesRouter.get('/', rotaAsync(async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined
  if (status && !FILTROS.includes(status as FiltroRespondentes)) {
    throw new ErroHttp(400, `Filtro inválido. Use: ${FILTROS.join(', ')}`, 'DADOS_INVALIDOS', [
      { campo: 'status', mensagem: 'Filtro de status inválido' },
    ])
  }
  res.json(await listarRespondentes(lerId(req.params.pesquisaId, pesquisaNaoEncontrada), status as FiltroRespondentes | undefined))
}))

respondentesRouter.post('/reenviar', rotaAsync(async (req, res) => {
  const dados = reenviarSchema.parse(req.body)
  res.json(await reenviarLinks(lerId(req.params.pesquisaId, pesquisaNaoEncontrada), req.administradorId!, dados))
}))
