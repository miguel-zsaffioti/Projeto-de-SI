import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { ZodError } from 'zod'
import { adicionarDiasUteis, ehDiaUtil } from '../src/lib/diasUteis'
import { calcularPrazoPadrao, fimDoDiaNoBrasil } from '../src/lib/prazo'
import {
  calcularHashToken,
  gerarTokenConvite,
  gerarTokenConviteDeterministico,
} from '../src/lib/token'
import { criarPesquisaSchema } from '../src/modules/pesquisas/pesquisas.schemas'

describe('TU-06 — Prazo de 5 dias úteis e validação de períodos (RN01, RN02)', () => {
  it('identifica sábados e domingos como dias não úteis', () => {
    // 2026-10-02 = sexta-feira, 2026-10-03 = sábado, 2026-10-04 = domingo, 2026-10-05 = segunda-feira
    assert.equal(ehDiaUtil('2026-10-02'), true)
    assert.equal(ehDiaUtil('2026-10-03'), false)
    assert.equal(ehDiaUtil('2026-10-04'), false)
    assert.equal(ehDiaUtil('2026-10-05'), true)
  })

  it('soma 5 dias úteis pulando finais de semana', () => {
    // Abertura na quarta-feira 2026-10-07 -> +5 dias úteis = quarta-feira 2026-10-14 (pula sab 10 e dom 11)
    assert.equal(adicionarDiasUteis('2026-10-07', 5), '2026-10-14')

    // Abertura na sexta-feira 2026-10-09 -> +5 dias úteis = sexta-feira 2026-10-16 (pula 2 fins de semana)
    assert.equal(adicionarDiasUteis('2026-10-09', 5), '2026-10-16')
  })

  it('calcula o prazo padrão terminando às 23:59:59 no fuso de Brasília', () => {
    const abertura = new Date('2026-10-07T14:00:00.000Z')
    const resultado = calcularPrazoPadrao(abertura)

    assert.equal(resultado.data, '2026-10-14')
    assert.equal(resultado.prazo.getTime(), fimDoDiaNoBrasil('2026-10-14').getTime())
  })

  it('aceita período quando dataFim é igual ou posterior a dataInicio', () => {
    const mesmoDia = criarPesquisaSchema.parse({
      tipo: 'CONSOLIDADA',
      periodos: [
        {
          nome: 'Feriado de 1 dia',
          dataInicio: '2026-11-02',
          dataFim: '2026-11-02',
          tipoDado: 'REALIZADO',
        },
      ],
    })
    assert.equal(mesmoDia.periodos.length, 1)

    const intervalo = criarPesquisaSchema.parse({
      tipo: 'CONSOLIDADA',
      periodos: [
        {
          nome: 'Outubro/2026',
          dataInicio: '2026-10-01',
          dataFim: '2026-10-31',
          tipoDado: 'REALIZADO',
        },
      ],
    })
    assert.equal(intervalo.periodos[0].dataFim, '2026-10-31')
  })

  it('rejeita período quando dataFim é anterior a dataInicio', () => {
    assert.throws(
      () =>
        criarPesquisaSchema.parse({
          tipo: 'CONSOLIDADA',
          periodos: [
            {
              nome: 'Período Inválido',
              dataInicio: '2026-10-31',
              dataFim: '2026-10-01',
              tipoDado: 'REALIZADO',
            },
          ],
        }),
      (erro: unknown) =>
        erro instanceof ZodError &&
        erro.issues.some((i) => i.message.includes('A data de fim não pode ser anterior à data de início')),
    )
  })
})

describe('TU-07 — Geração de token único e hash SHA-256 (RNF03, RN08)', () => {
  const segredo = 'segredo_teste_oto_2026'

  it('gera tokens aleatórios distintos a cada chamada', () => {
    const t1 = gerarTokenConvite()
    const t2 = gerarTokenConvite()
    assert.notEqual(t1, t2)
    assert.ok(t1.length >= 32)
  })

  it('gera token determinístico único por par (pesquisaId, estabelecimentoId)', () => {
    const tokenP1E1 = gerarTokenConviteDeterministico(1n, 10n, segredo)
    const tokenP1E1Reenvio = gerarTokenConviteDeterministico(1n, 10n, segredo)
    const tokenP1E2 = gerarTokenConviteDeterministico(1n, 11n, segredo)
    const tokenP2E1 = gerarTokenConviteDeterministico(2n, 10n, segredo)

    // Mesmo par gera o mesmo token para reenvio (RN08)
    assert.equal(tokenP1E1, tokenP1E1Reenvio)
    // Pares diferentes geram tokens diferentes
    assert.notEqual(tokenP1E1, tokenP1E2)
    assert.notEqual(tokenP1E1, tokenP2E1)
  })

  it('exige segredo configurado para gerar token determinístico', () => {
    assert.throws(() => gerarTokenConviteDeterministico(1n, 10n, ''), /Segredo dos links não definido/)
  })

  it('calcula o hash SHA-256 em hexadecimal (64 chars) diferente do token puro', () => {
    const token = gerarTokenConviteDeterministico(1n, 10n, segredo)
    const hash = calcularHashToken(token)

    assert.notEqual(hash, token)
    assert.match(hash, /^[a-f0-9]{64}$/)
    assert.equal(hash, calcularHashToken(token))
  })
})