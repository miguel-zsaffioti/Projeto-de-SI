import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { By, until, WebDriver } from 'selenium-webdriver'
import { criarNavegador, FRONT_URL } from '../helpers/navegador'

describe('E2E-01 — Login e proteção de rotas (UC01)', () => {
  let driver: WebDriver

  beforeEach(async () => {
    driver = await criarNavegador()
  })

  afterEach(async () => {
    await driver?.quit()
  })

  it('redireciona para /login ao tentar acessar rota privada sem sessão', async () => {
    await driver.get(`${FRONT_URL}/nova-pesquisa`)
    await driver.wait(until.urlContains('/login'), 5000)
    assert.ok((await driver.getCurrentUrl()).includes('/login'))
  })

  it('impede envio com campos vazios, exibe erro genérico para senha inválida e abre o painel com login válido', async () => {
    await driver.get(`${FRONT_URL}/login`)

    const campoEmail = await driver.wait(until.elementLocated(By.id('email')), 5000)
    const campoSenha = await driver.findElement(By.id('senha'))
    const botaoEntrar = await driver.findElement(By.css('button[type="submit"]'))

    // 1. Submissão com campos vazios
    await botaoEntrar.click()
    const erroEmail = await driver.wait(until.elementLocated(By.id('email-erro')), 3000)
    assert.equal(await erroEmail.getText(), 'Informe o e-mail')

    // 2. Credenciais inválidas -> erro genérico
    await campoEmail.sendKeys('admin@oto.local')
    await campoSenha.sendKeys('SenhaErrada@999')
    await botaoEntrar.click()

    const alertaGeral = await driver.wait(until.elementLocated(By.css('.login-erro[role="alert"]')), 5000)
    const textoErro = await alertaGeral.getText()
    assert.ok(textoErro.includes('E-mail ou senha inválidos'), `Mensagem inesperada: ${textoErro}`)

    // 3. Credenciais válidas -> redireciona para /auditoria
    await campoSenha.clear()
    await campoSenha.sendKeys('Admin@123')
    await botaoEntrar.click()

    await driver.wait(until.urlContains('/auditoria'), 8000)
    assert.ok((await driver.getCurrentUrl()).includes('/auditoria'))
  })
})