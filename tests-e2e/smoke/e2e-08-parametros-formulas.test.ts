import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { By, until, WebDriver } from 'selenium-webdriver'
import { criarNavegador, FRONT_URL, loginAdminNaTela } from '../helpers/navegador'

describe('E2E-08 — Configuração e versionamento de parâmetros de cálculo (UC10)', () => {
  let driver: WebDriver

  beforeEach(async () => {
    driver = await criarNavegador()
  })

  afterEach(async () => {
    await driver?.quit()
  })

  it('valida limites do percentual de day use, salva novo conjunto ativo e registra no histórico', async () => {
    await loginAdminNaTela(driver)
    await driver.get(`${FRONT_URL}/parametros-e-formulas`)

    // Aguarda o formulário carregar
    const inputDayUse = await driver.wait(until.elementLocated(By.id('percentual-day-use')), 8000)
    const valorOriginal = await inputDayUse.getAttribute('value')

    try {
      // 1. Tenta informar valor inválido (>= 100%) e valida bloqueio
      await inputDayUse.clear()
      await inputDayUse.sendKeys('100')

      const botoesSalvar = await driver.findElements(By.css('button.parametros-btn-primario'))
      await botoesSalvar[0].click()

      const erroDayUse = await driver.wait(until.elementLocated(By.css('.parametros-erro-texto')), 5000)
      assert.equal(await erroDayUse.getText(), 'O % de day use deve estar entre 0 e 99,99')

      // 2. Informa percentual válido (22,5) e uma observação de auditoria
      await inputDayUse.clear()
      await inputDayUse.sendKeys('22,5')

      const observacaoTeste = `Ajuste E2E Selenium ${Date.now()}`
      const inputObs = await driver.findElement(By.css('input.parametros-observacao'))
      await driver.executeScript('arguments[0].scrollIntoView({block: "center"});', inputObs)
      await inputObs.sendKeys(observacaoTeste)

      // Salva pelo botão do rodapé
      await driver.executeScript('arguments[0].scrollIntoView({block: "center"});', botoesSalvar[1])
      await botoesSalvar[1].click()

      // Aguarda especificamente o toast de sucesso substituir o toast anterior de erro
      await driver.wait(async () => {
        const toasts = await driver.findElements(By.css('.parametros-toast[role="status"]'))
        if (toasts.length === 0) return false
        const texto = await toasts[0].getText()
        return texto.includes('Parâmetros salvos')
      }, 8000)

      // Confirma que a nova versão aparece no topo da tabela de histórico como "Ativo"
      await driver.wait(async () => {
        const corpo = await driver.findElement(By.tagName('body')).getText()
        return corpo.includes(observacaoTeste)
      }, 5000)
    } finally {
      // Restaura o valor original para não afetar outros testes (como o oráculo do E2E-07)
      await driver.get(`${FRONT_URL}/parametros-e-formulas`)
      const campoRestaurar = await driver.wait(until.elementLocated(By.id('percentual-day-use')), 8000)
      await campoRestaurar.clear()
      await campoRestaurar.sendKeys(valorOriginal || '20')
      const obsRestaurar = await driver.findElement(By.css('input.parametros-observacao'))
      await driver.executeScript('arguments[0].scrollIntoView({block: "center"});', obsRestaurar)
      await obsRestaurar.sendKeys('Restaurado após E2E-08')
      const botoes = await driver.findElements(By.css('button.parametros-btn-primario'))
      await driver.executeScript('arguments[0].scrollIntoView({block: "center"});', botoes[1])
      await botoes[1].click()
      await driver.wait(async () => {
        const toasts = await driver.findElements(By.css('.parametros-toast[role="status"]'))
        return toasts.length > 0 && (await toasts[0].getText()).includes('Parâmetros salvos')
      }, 8000)
    }
  })
})