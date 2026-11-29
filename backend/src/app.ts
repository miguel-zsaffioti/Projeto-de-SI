import express, { Request, Response } from 'express'
import cors from 'cors'
import { prisma } from './lib/prisma'
import { tratarErros } from './middlewares/tratarErros'
import { authRouter } from './modules/auth/auth.routes'
import { formularioRouter } from './modules/formulario/formulario.routes'
import { pesquisasRouter } from './modules/pesquisas/pesquisas.routes'
import { indicadoresRouter } from './modules/indicadores/indicadores.routes'
import { respostasRouter } from './modules/respostas/respostas.routes'
import { respondentesRouter } from './modules/respondentes/respondentes.routes'
import { estabelecimentosRouter } from './modules/estabelecimentos/estabelecimentos.routes'
import { parametrosRouter } from './modules/parametros/parametros.routes'
import { importacoesRouter } from './modules/importacoes/importacoes.routes'
import { indicadoresGeraisRouter } from './modules/indicadores/indicadores-gerais.routes'

export const app = express()

app.use(cors())
// 6 MB: a importação do histórico (UC11) envia o CSV no corpo, com até 5 MB.
app.use(express.json({ limit: '6mb' }))

app.get('/health', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() })
  } catch (err) {
    res.status(503).json({ status: 'error', db: 'disconnected', error: String(err) })
  }
})

app.use('/api/auth', authRouter)
app.use('/api/formulario', formularioRouter)
app.use('/api/pesquisas', pesquisasRouter)
app.use('/api/pesquisas/:pesquisaId/indicadores', indicadoresRouter)
app.use('/api/respostas', respostasRouter)
app.use('/api/pesquisas/:pesquisaId/respondentes', respondentesRouter)
app.use('/api/estabelecimentos', estabelecimentosRouter)
app.use('/api/parametros', parametrosRouter)
app.use('/api/importacoes', importacoesRouter)
app.use('/api/indicadores', indicadoresGeraisRouter)

app.use((_req: Request, res: Response) => {
  res.status(404).json({ erro: 'Rota não encontrada', codigo: 'ROTA_NAO_ENCONTRADA' })
})

app.use(tratarErros)
