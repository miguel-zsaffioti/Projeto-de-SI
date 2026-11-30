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

    await driver.wait(until.elementLocated(By.id('email-boletim')), 5000)
    await driver.findElement(By.css('button[type="submit"]')).click()

    // Localiza o campo de novo a cada leitura: o React pode recriar o elemento ao exibir o erro.
    await driver.wait(async () => {
      try {
        return (await driver.findElement(By.id('email-boletim')).getAttribute('aria-invalid')) === 'true'
      } catch {
        return false
      }
    }, 5000)

    await driver.findElement(By.id('email-boletim')).sendKeys('gerencia@hotelteste.com.br')
    await driver.findElement(By.css('button[type="submit"]')).click()

    // O formulário também usa .resposta-secao-titulo nas seções; espera o título da confirmação.
    const tituloSucesso = await driver.wait(
      until.elementLocated(By.xpath("//*[contains(@class,'resposta-secao-titulo') and normalize-space()='Resposta enviada']")),
      8000
    )
    assert.equal(await tituloSucesso.getText(), 'Resposta enviada')
  })
})