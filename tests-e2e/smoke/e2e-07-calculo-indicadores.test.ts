import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { By, until, WebDriver } from 'selenium-webdriver'
import { API_URL, criarNavegador, FRONT_URL, loginAdminNaTela, obterTokenApiAdmin } from '../helpers/navegador'

describe('E2E-07 — Cálculo dos indicadores na interface (UC09)', () => {
  let driver: WebDriver
  let pesquisaCriadaId = ''

  beforeEach(async () => {
    const tokenAdmin = await obterTokenApiAdmin()

    const resp = await fetch(`${API_URL}/api/pesquisas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenAdmin}`,
      },
      body: JSON.stringify({
        tipo: 'CONSOLIDADA',
        titulo: `Pesquisa Oráculo E2E ${Date.now()}`,
        periodos: [
          {
            nome: `Outubro/2026 E2E ${Date.now()}`,
            dataInicio: '2026-10-01',
            dataFim: '2026-10-31',
            tipoDado: 'REALIZADO',
          },
        ],
      }),
    })
    const criada = await resp.json()
    if (!resp.ok) {
      throw new Error(`Falha ao criar pesquisa (${resp.status}): ${JSON.stringify(criada)}`)
    }

    pesquisaCriadaId = String(criada.pesquisa.id)

    const primeiroToken = criada.convites[0].link.split('/responder/')[1]
    const respForm = await fetch(`${API_URL}/api/formulario/${primeiroToken}`)
    const form = await respForm.json()
    const periodoId = form.periodos[0].id

    const taxasOraculo: Record<string, number> = {
      'MH-001': 78,
      'MH-002': 65.5,
      'MH-004': 52,
      'MH-005': 60,
      'MH-007': 45,
      'MH-008': 85,
      'MH-009': 40,
      'MH-012': 70,
    }

    for (const convite of criada.convites) {
      const taxa = taxasOraculo[convite.estabelecimento.codigoInterno]
      if (taxa === undefined) continue
      const token = convite.link.split('/responder/')[1]
      const rResp = await fetch(`${API_URL}/api/formulario/${token}/resposta`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ocupacoes: [{ periodoId, taxaOcupacao: taxa }],
          preferenciaBoletim: 'NAO_QUERO',
        }),
      })
      if (!rResp.ok) {
        throw new Error(`Falha ao enviar resposta de ${convite.estabelecimento.codigoInterno}: ${await rResp.text()}`)
      }
    }

    driver = await criarNavegador()
  })

  afterEach(async () => {
    await driver?.quit()
  })

  it('calcula os indicadores da pesquisa e exibe valores fiéis à planilha', async () => {
    await loginAdminNaTela(driver)
    await driver.get(`${FRONT_URL}/indicadores`)

    // Seleciona explicitamente a pesquisa recém-criada no dropdown
    const selectPesquisa = await driver.wait(until.elementLocated(By.id('pesquisa-select')), 8000)
    const optionAlvo = await driver.wait(
      until.elementLocated(By.css(`#pesquisa-select option[value="${pesquisaCriadaId}"]`)),
      8000,
    )
    await optionAlvo.click()
    await driver.wait(async () => (await selectPesquisa.getAttribute('value')) === pesquisaCriadaId, 5000)

    const botaoCalcular = await driver.wait(until.elementLocated(By.css('.indicadores-btn-calcular')), 8000)
    await driver.wait(until.elementIsEnabled(botaoCalcular), 5000)
    await botaoCalcular.click()

    // Aguarda os cards de KPI aparecerem após o cálculo
    const valoresKpi = await driver.wait(
      async () => {
        const els = await driver.findElements(By.css('.indicadores-kpi-valor'))
        return els.length >= 4 ? els : false
      },
      15000,
    )

    const ocupacaoTexto = await valoresKpi[0].getText()
    const turistasTexto = await valoresKpi[1].getText()
    const revparTexto = await valoresKpi[2].getText()

    assert.equal(ocupacaoTexto, '68,0%')
    assert.equal(turistasTexto, '223.853')
    assert.equal(revparTexto, 'R$ 319,65')
  })
})