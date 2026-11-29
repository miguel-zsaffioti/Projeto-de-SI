import { Router } from 'express'
import { ErroHttp } from '../../errors/ErroHttp'
import { autenticarAdmin } from '../../middlewares/autenticarAdmin'
import { lerId } from '../../utils/lerId'
import { rotaAsync } from '../../utils/rotaAsync'
import { exportarIndicadoresPorPeriodosCsv, listarPeriodosComIndicadores } from './exportacao.service'

// Rotas de indicadores que não dependem de uma pesquisa (filtro e exportação por período, UC12).
export const indicadoresGeraisRouter = Router()

indicadoresGeraisRouter.use(autenticarAdmin)

indicadoresGeraisRouter.get(
  '/periodos',
  rotaAsync(async (req, res) => {
    const origem = typeof req.query.origem === 'string' ? req.query.origem.toUpperCase() : undefined
    if (origem && origem !== 'CALCULADO' && origem !== 'IMPORTADO') {
      throw new ErroHttp(400, 'Origem inválida. Use CALCULADO ou IMPORTADO.', 'DADOS_INVALIDOS', [
        { campo: 'origem', mensagem: 'Use CALCULADO ou IMPORTADO' },
      ])
    }
    res.json(await listarPeriodosComIndicadores(origem as 'CALCULADO' | 'IMPORTADO' | undefined))
  }),
)

indicadoresGeraisRouter.get(
  '/exportar.csv',
  rotaAsync(async (req, res) => {
    const valor = typeof req.query.periodoIds === 'string' ? req.query.periodoIds : ''
    if (!valor) {
      throw new ErroHttp(400, 'Escolha ao menos um período (periodoIds=1,2).', 'DADOS_INVALIDOS', [
        { campo: 'periodoIds', mensagem: 'Escolha ao menos um período' },
      ])
    }
    const periodoIds = valor.split(',').map((id) => lerId(id.trim(), new ErroHttp(400, 'Período inválido', 'PERIODO_INVALIDO')))
    const csv = await exportarIndicadoresPorPeriodosCsv(periodoIds)

    res
      .status(200)
      .type('text/csv')
      .setHeader('Content-Disposition', 'attachment; filename="indicadores-periodos.csv"')
      .send(csv)
  }),
)
