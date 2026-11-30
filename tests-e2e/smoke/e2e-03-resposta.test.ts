import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { By, until, WebDriver } from 'selenium-webdriver'
import { API_URL, criarNavegador, FRONT_URL, obterTokenApiAdmin } from '../helpers/navegador'

describe('E2E-03 — Envio de resposta pelo link único do estabelecimento (UC04)', () => {
  let driver: WebDriver
  let tokenConvite = ''
  let nomeEstabelecimento = ''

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
        titulo: `Pesquisa Resposta E2E ${Date.now()}`,
        periodos: [
          {
            nome: 'Novembro/2026',
            dataInicio: '2026-11-01',
            dataFim: '2026-11-30',
            tipoDado: 'REALIZADO',
          },
        ],
      }),
    })
    const criada = await resp.json()
    if (!resp.ok) {
      throw new Error(`Falha ao criar pesquisa (${resp.status}): ${JSON.stringify(criada)}`)
    }

    const primeiro = criada.convites[0]
    tokenConvite = primeiro.link.split('/responder/')[1]
    nomeEstabelecimento = primeiro.estabelecimento.nomeFantasia

    driver = await criarNavegador()
  })

  afterEach(async () => {
    await driver?.quit()
  })

  it('abre formulário sem login, valida e-mail do boletim e registra resposta', async () => {
    await driver.get(`${FRONT_URL}/responder/${tokenConvite}`)

    const inputEstab = await driver.wait(until.elementLocated(By.id('nome-fantasia')), 8000)
    await driver.wait(async () => (await inputEstab.getAttribute('value')) === nomeEstabelecimento, 5000)

    const campoTaxa = await driver.findElement(By.css('input[aria-label="Ocupação de Novembro/2026"]'))
    await campoTaxa.sendKeys('75,5')

    const opcoesBoletim = await driver.findElements(By.css('button[role="radio"]'))
    await opcoesBoletim[2].click() // Seleciona "E-mail"

    const inputEmailBoletim = await driver.wait(until.elementLocated(By.id('email-boletim')), 5000)
    const botaoEnviar = await driver.findElement(By.css('button[type="submit"]'))
    await botaoEnviar.click()

    await driver.wait(async () => (await inputEmailBoletim.getAttribute('aria-invalid')) === 'true', 3000)

    await inputEmailBoletim.sendKeys('gerencia@hotelteste.com.br')
    await botaoEnviar.click()

    const tituloSucesso = await driver.wait(until.elementLocated(By.css('.resposta-secao-titulo')), 8000)
    assert.equal(await tituloSucesso.getText(), 'Resposta enviada')
  })
})