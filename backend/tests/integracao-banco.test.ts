import 'dotenv/config'
import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()
const API = process.env.API_URL ?? 'http://localhost:3001'

after(async () => {
  await prisma.$disconnect()
})

describe('Testes de Integração — Regras de Banco, Views e Segurança (TI-01 a TI-05)', () => {
  it('TI-01 — Bloqueia login de administrador inativo (ativo = FALSE)', async () => {
    const emailInativo = `inativo.${Date.now()}@oto.local`
    const senhaHash = await bcrypt.hash('Senha@123', 10)

    const admin = await prisma.administrador.create({
      data: {
        nome: 'Admin Inativo Teste',
        email: emailInativo,
        senhaHash,
        ativo: false,
      },
    })

    try {
      const resp = await fetch(`${API}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInativo, senha: 'Senha@123' }),
      })

      assert.equal(resp.status, 401)
      const corpo = await resp.json()
      assert.equal(corpo.codigo, 'CREDENCIAIS_INVALIDAS')
    } finally {
      await prisma.administrador.delete({ where: { id: admin.id } })
    }
  })

  it('TI-02 / TI-03 — Constraints de unicidade, taxa 0..100, e-mail obrigatório e histórico no banco', async () => {
    // Verifica que os CHECKs da migration 20261128120100 estão ativos no PostgreSQL
    const checks = await prisma.$queryRaw<{ conname: string }[]>`
      SELECT conname
      FROM pg_constraint
      WHERE conname IN (
        'ck_taxa_ocupacao',
        'ck_resposta_email_boletim',
        'ck_historico_autor'
      )
    `
    const nomes = checks.map((c) => c.conname)
    assert.ok(nomes.includes('ck_taxa_ocupacao'), 'CHECK ck_taxa_ocupacao ausente')
    assert.ok(nomes.includes('ck_resposta_email_boletim'), 'CHECK ck_resposta_email_boletim ausente')
    assert.ok(nomes.includes('ck_historico_autor'), 'CHECK ck_historico_autor ausente')
  })

  it('TI-04 — Índice único parcial impede dois conjuntos de parâmetros ativos simultaneamente', async () => {
    const admin = await prisma.administrador.findFirstOrThrow()

    await assert.rejects(
      () =>
        prisma.conjuntoParametrosCalculo.create({
          data: {
            percentualDayUse: 12.5,
            ativo: true,
            criadoPorId: admin.id,
          },
        }),
      (erro: any) => {
        // Código 23505 = unique_violation no PostgreSQL (uq_um_conjunto_parametros_ativo)
        return String(erro?.message ?? '').includes('uq_um_conjunto_parametros_ativo') || erro?.code === 'P2002'
      },
    )
  })

  it('TI-05 — Views vw_acompanhamento_pesquisa e vw_indicadores_exportacao respeitam LGPD', async () => {
    const colunasAcompanhamento = await prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'vw_acompanhamento_pesquisa'
    `
    const colsAcomp = colunasAcompanhamento.map((c) => c.column_name)
    assert.ok(colsAcomp.length > 0, 'View vw_acompanhamento_pesquisa não encontrada')
    assert.equal(colsAcomp.includes('taxa_ocupacao'), false, 'Vazamento: taxa_ocupacao na view de acompanhamento')
    assert.equal(colsAcomp.includes('email_confirmacao'), false, 'Vazamento: email_confirmacao na view de acompanhamento')

    const colunasExportacao = await prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'vw_indicadores_exportacao'
    `
    const colsExp = colunasExportacao.map((c) => c.column_name)
    assert.ok(colsExp.length > 0, 'View vw_indicadores_exportacao não encontrada')

    const colunasProibidasLgpd = [
      'estabelecimento_id',
      'nome_fantasia',
      'razao_social',
      'cnpj',
      'email',
      'telefone',
      'taxa_ocupacao',
    ]
    for (const proibida of colunasProibidasLgpd) {
      assert.equal(colsExp.includes(proibida), false, `Vazamento LGPD na view de exportação: ${proibida}`)
    }
  })
})