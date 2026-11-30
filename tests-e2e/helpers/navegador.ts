import { Builder, By, until, WebDriver } from 'selenium-webdriver'
import chrome from 'selenium-webdriver/chrome'

export const FRONT_URL = process.env.FRONT_URL ?? 'http://localhost:5173'
export const API_URL = process.env.API_URL ?? 'http://localhost:3001'

export async function criarNavegador(opcoes: { mobile?: boolean } = {}): Promise<WebDriver> {
  const chromeOptions = new chrome.Options()

  if (process.env.CI === 'true' || process.env.HEADLESS === '1') {
    chromeOptions.addArguments('--headless=new')
  }

  chromeOptions.addArguments('--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu')

  if (opcoes.mobile) {
    chromeOptions.setMobileEmulation({
      deviceMetrics: { width: 360, height: 800, pixelRatio: 3 },
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    })
  } else {
    chromeOptions.addArguments('--window-size=1366,768')
  }

  const driver = await new Builder().forBrowser('chrome').setChromeOptions(chromeOptions).build()
  await driver.manage().setTimeouts({ implicit: 5000, pageLoad: 15000 })
  return driver
}

export async function loginAdminNaTela(driver: WebDriver) {
  await driver.get(`${FRONT_URL}/login`)
  const campoEmail = await driver.wait(until.elementLocated(By.id('email')), 5000)
  await campoEmail.sendKeys('admin@oto.local')
  await driver.findElement(By.id('senha')).sendKeys('Admin@123')
  await driver.findElement(By.css('button[type="submit"]')).click()
  await driver.wait(until.urlContains('/auditoria'), 8000)
}

export async function obterTokenApiAdmin(): Promise<string> {
  const resp = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@oto.local', senha: 'Admin@123' }),
  })
  const dados = await resp.json()
  return dados.token
}