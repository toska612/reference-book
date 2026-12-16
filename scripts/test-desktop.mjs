import { _electron } from '@playwright/test'
import { resolve, join } from 'node:path'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const mac = process.platform === 'darwin'
const root = resolve('release', 'Buch-App-' + process.platform + '-' + process.arch)
const profile = await mkdtemp(join(tmpdir(), 'buch-test-'))
const app = await _electron.launch({
  executablePath: mac
    ? join(root, 'Buch-App.app', 'Contents', 'MacOS', 'Buch-App')
    : join(root, 'Buch-App'),
  args: ['--user-data-dir=' + profile, ...(mac ? [] : ['--ozone-platform=headless', '--disable-gpu'])],
  timeout: 30000,
})
try {
  const p = await app.firstWindow()
  p.setDefaultTimeout(30000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const pdf = p.getByLabel('PDF-Datei', { exact: true })
  await pdf.waitFor({ state: 'attached' })
  assert.equal(p.url(), 'buch://app/index.html')
  assert.equal(await p.title(), '+°ღ wiktoria¹⁷★')
  assert.equal(await app.evaluate(({ app }) => app.getName()), '+°ღ wiktoria¹⁷★')
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
  assert.equal(await p.evaluate(() => typeof window.mac?.call), 'function')
  await pdf.setInputFiles('test-results/samples/Scan.pdf')
  const pageNumber = p.getByLabel('Buchseite', { exact: true })
  await pageNumber.fill('2')
  await pageNumber.press('Enter')
  await button('Menü').click()
  await button('Lokale OCR').click()
  await p.getByLabel('Sprache', { exact: true }).selectOption('deu')
  await button('Fehlende Texte erkennen').click()
  const words = p.locator('[data-page="2"] .words')
  await words.locator('span').first().waitFor()
  assert.match(await words.textContent(), /Blumen/i)
  await button('Notizblatt').click()
  await p.getByLabel('Notizblatt-Text', { exact: true }).fill('Test mit lokaler Speicherung')
  await button('Blatt schließen').click()
  await button('Bibliothek').click()
  await p.reload()
  await button('Weiterlesen').click()
  await p.locator('.noteBadge').first().waitFor()
  await button('Notizblatt').click()
  assert.equal(
    await p.getByLabel('Notizblatt-Text', { exact: true }).inputValue(),
    'Test mit lokaler Speicherung',
  )
  console.log('App-Paket, lokale OCR und erneut geladenes Notizblatt geprüft.')
} catch (error) {
  const p = app.windows()[0]
  if (p) console.log((await p.locator('body').innerText()).slice(0, 700))
  throw error
} finally {
  await app.close()
}
