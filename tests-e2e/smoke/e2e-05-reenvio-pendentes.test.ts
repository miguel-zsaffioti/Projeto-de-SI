import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { By, until, WebDriver } from 'selenium-webdriver'
import { API_URL, criarNavegador, FRONT_URL, loginAdminNaTela, obterTokenApiAdmin } from '../helpers/navegador'

describe('E2E-05 — Controle de respondentes e reenvio de link aos pendentes (UC07)', () => {
  let driver: WebDriver
  let pesquisaId = ''
  let nomeRespondido = ''
  let nomePendente = ''

  beforeEach(async () => {
    const tokenAdmin = await obterTokenApiAdmin()

    // Gera código e período únicos para evitar colisão em execuções paralelas
    const codigoUnico = `${Math.floor(100 + Math.random() * 899)}/26`
    const resp = await fetch(`${API_URL}/api/pesquisas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenAdmin}`,
      },
      body: JSON.stringify({
        tipo: 'CONSOLIDADA',
        codigo: codigoUnico,
        titulo: `Pesquisa Reenvio E2E ${Date.now()}`,
        periodos: [
          {
            nome: `Dezembro/2026 ${codigoUnico}`,
            dataInicio: '2026-12-01',
            dataFim: '2026-12-31',
            tipoDado: 'REALIZADO',
          },
        ],
      }),
    })
    const criada = await resp.json()
    if (!resp.ok) {
      throw new Error(`Falha ao criar pesquisa (${resp.status}): ${JSON.stringify(criada)}`)
    }

    pesquisaId = String(criada.pesquisa.id)

    // Pega o periodoId do primeiro formulário
    const primeiroConvite = criada.convites[0]
    const segundoConvite = criada.convites[1]
    nomeRespondido = primeiroConvite.estabelecimento.nomeFantasia
    nomePendente = segundoConvite.estabelecimento.nomeFantasia

    const tokenPrimeiro = primeiroConvite.link.split('/responder/')[1]
    const respForm = await fetch(`${API_URL}/api/formulario/${tokenPrimeiro}`)
    const form = await respForm.json()
    const periodoId = form.periodos[0].id

    // Registra resposta apenas para o primeiro estabelecimento; os demais ficam pendentes
    const respEnvio = await fetch(`${API_URL}/api/formulario/${tokenPrimeiro}/resposta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ocupacoes: [{ periodoId, taxaOcupacao: 72 }],
        preferenciaBoletim: 'NAO_QUERO',
      }),
    })
    if (!respEnvio.ok) {
      throw new Error(`Falha ao registrar resposta inicial: ${await respEnvio.text()}`)
    }

    driver = await criarNavegador()
  })

  afterEach(async () => {
    await driver?.quit()
  })

  it('exibe respondente sem ação de reenvio, filtra pendente e reenvia link por WhatsApp', async () => {
    await loginAdminNaTela(driver)
    await driver.get(`${FRONT_URL}/respostas`)

    // Seleciona a pesquisa criada no filtro "Pesquisa / ciclo"
    const selectPesquisa = await driver.wait(
      until.elementLocated(By.css('select[aria-label="Pesquisa / ciclo"]')),
      8000,
    )
    const optionAlvo = await driver.wait(
      until.elementLocated(By.css(`select[aria-label="Pesquisa / ciclo"] option[value="${pesquisaId}"]`)),
      8000,
    )
    await optionAlvo.click()
    await driver.wait(async () => (await selectPesquisa.getAttribute('value')) === pesquisaId, 5000)

    // 1. Filtra pelo estabelecimento que JÁ respondeu e valida que não há botão de reenvio
    const campoBusca = await driver.findElement(By.css('input[type="search"]'))
    await campoBusca.sendKeys(nomeRespondido)

    await driver.wait(async () => {
      const celulas = await driver.findElements(By.css('.respostas-lista tbody tr td'))
      return celulas.length >= 4 && (await celulas[0].getText()).includes(nomeRespondido)
    }, 5000)

    const primeiraLinha = await driver.findElement(By.css('.respostas-lista tbody tr'))
    const textoStatus = await primeiraLinha.findElement(By.css('.status')).getText()
    const textoAcao = await primeiraLinha.findElement(By.css('td:last-child')).getText()

    assert.equal(textoStatus, 'Respondido')
    assert.equal(textoAcao.trim(), '—')

    // 2. Filtra pelo estabelecimento PENDENTE e reenvia o link pelo canal WhatsApp
    await campoBusca.clear()
    await campoBusca.sendKeys(nomePendente)

    await driver.wait(async () => {
      const celulas = await driver.findElements(By.css('.respostas-lista tbody tr td'))
      return celulas.length >= 4 && (await celulas[0].getText()).includes(nomePendente)
    }, 5000)

    const selectCanal = await driver.findElement(By.css('select[aria-label="Canal do reenvio"]'))
    await selectCanal.findElement(By.css('option[value="WHATSAPP"]')).click()

    const botaoReenviarLinha = await driver.findElement(By.css('button.respostas-reenviar'))
    await botaoReenviarLinha.click()

    // Valida retorno do reenvio na tela
    const avisoReenvio = await driver.wait(until.elementLocated(By.css('.respostas-aviso[role="status"]')), 8000)
    const textoAviso = await avisoReenvio.getText()
    assert.ok(
      textoAviso.includes('mensagem(ns) de WhatsApp pronta(s)') || textoAviso.includes('sem contato no canal'),
      `Retorno inesperado do reenvio: ${textoAviso}`,
    )
  })
})