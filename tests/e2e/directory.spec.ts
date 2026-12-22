import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { btn, field, load, pageNo } from './reader'

const dir = 'Inhaltsverzeichnis als PDF'
const query = (p: Page) => field(p, 'Im Buch oder Verzeichnis suchen')
const hits = (p: Page) => p.locator('.directoryResults .result b')
async function example(p: Page, shortNumbers = false) {
  const pdf = await PDFDocument.create()
  for (const [i, title] of [
    'Einleitung',
    'Systematisches Inhaltsverzeichnis',
    'Fortsetzung',
    'Alphabetisches Inhaltsverzeichnis',
    'Erster Abschnitt',
    'Regel 1102 im Haupttext',
    'Anhang 1102',
  ].entries()) {
    const s = pdf.addPage([595, 842])
    s.drawText(title, { x: 40, y: 760, size: 18 })
    if (shortNumbers && i === 1) {
      s.drawText('22   Kulturelle Angelegenheiten', { x: 52, y: 540, size: 18 })
      s.drawText('122   Verwaltung', { x: 52, y: 487, size: 18 })
    }
    if (shortNumbers && i === 4) s.drawText('§ 22', { x: 52, y: 540, size: 18 })
    if (shortNumbers && i === 5) s.drawText('220', { x: 52, y: 540, size: 18 })
    if (i === 1 || i === 3) {
      s.drawText('1102', { x: i === 1 ? 52 : 470, y: 610, size: 18 })
      s.drawText('Der erste Abschnitt', { x: 155, y: 610, size: 18 })
    }
  }
  await p.goto('/')
  await field(p, 'PDF-Datei').setInputFiles({
    name: 'Register.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  })
  await expect(btn(p, dir)).toBeVisible()
}
async function extend(p: Page) {
  await btn(p, 'Bibliothek').click()
  await btn(p, 'Buch erweitern').click()
  await p.locator('.cards .book').click()
  await field(p, 'Ergänzungs-PDF').setInputFiles('test-results/samples/Scan.pdf')
  await expect(field(p, 'Ergänzungsseite')).toHaveValue('1')
}
test('Verzeichnis links scrollen, Text übernehmen, alle Buchtreffer ansehen und getrennt springen', async ({
  page: p,
}) => {
  await example(p)
  await btn(p, dir).click()
  await expect(p.locator('.sidebar')).toHaveCount(0)
  await expect(p.locator('.directoryPage small span')).toHaveText(['PDF 2', 'PDF 3', 'PDF 4'])
  await expect(p.locator('.directoryPage canvas').first()).toBeVisible()
  await p.locator('[data-directory-page="4"] [data-word]').filter({ hasText: '1102' }).click()
  const transfer = btn(p, 'Auswahl im Buch suchen')
  await expect(transfer).toContainText('„1102“')
  expect(await transfer.locator('span').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await transfer.click()
  await expect(query(p)).toHaveValue('1102')
  await expect(hits(p)).toHaveText(['S. 2', 'S. 4', 'S. 6', 'S. 7'])
  await expect(field(p, 'Buchseite')).toHaveValue('1')
  await field(p, 'Suchbereich').selectOption('directory')
  await expect(hits(p)).toHaveText(['S. 2', 'S. 4'])
  await hits(p).first().click()
  await expect(p.locator('[data-directory-page="2"] .hit.target')).toBeInViewport()
  await expect(field(p, 'Buchseite')).toHaveValue('1')
  await field(p, 'Suchbereich').selectOption('book')
  await hits(p).last().click()
  await expect(field(p, 'Buchseite')).toHaveValue('7')
  await expect(p.locator('.surface[data-page="7"] .hit.target')).toBeInViewport()
  await p.keyboard.press('Control+f')
  await expect(query(p)).toBeFocused()
  await query(p).fill('Erster Abschnitt')
  await expect(hits(p)).toHaveText(['S. 5'])
  await btn(p, 'Zurück zur Seitenleiste').click()
  await expect(btn(p, 'Seiten')).toHaveAttribute('aria-pressed', 'true')
})
test('Erweitern mit Notizen, Lesezeichen, Buchsuche und dem PDF-Verzeichnis erhält die Einfügeauswahl', async ({
  page: p,
}) => {
  await example(p)
  await pageNo(p, 5)
  await btn(p, 'Lesezeichen hinzufügen').click()
  await btn(p, 'Notizblatt').click()
  await field(p, 'Blatttitel').fill('Meine Gliederung')
  await btn(p, 'Blatt schließen').click()
  await pageNo(p, 1)
  await extend(p)
  await btn(p, 'Mehrere').click()
  await btn(p, 'Nächste Ergänzungsseite').click()
  await btn(p, 'Seitenleiste').click()
  const nav = p.locator('.placementNav')
  const tab = (name: string) => nav.getByRole('button', { name, exact: true })
  await tab('Notizen').click()
  await nav.getByText('Meine Gliederung').click()
  await expect(field(p, 'Buchseite')).toHaveValue('5')
  await tab('Lesezeichen').click()
  await expect(nav.locator('.jumpLink')).toHaveCount(1)
  await tab(dir).click()
  await query(p).fill('1102')
  await expect(hits(p)).toHaveText(['S. 2', 'S. 4', 'S. 6', 'S. 7'])
  await hits(p).nth(2).click()
  await expect(p.locator('.placementBook [data-page="6"] .hit.target')).toBeInViewport()
  await expect(field(p, 'Einfügen')).toContainText('Nach Seite 6')
  await btn(p, 'Zurück zur Seitenleiste').click()
  await p.keyboard.press('Control+f')
  const input = p.getByPlaceholder('Buchtext suchen …')
  await expect(input).toHaveValue('1102')
  await field(p, 'Suchbereich').selectOption('page')
  await expect(nav.locator('.result b')).toHaveText(['S. 6'])
  await expect(field(p, 'Ergänzungsseite')).toHaveValue('2')
  await btn(p, '2 Seiten einfügen').click()
  await btn(p, 'Reihenfolge prüfen').click()
  await expect(p.locator('.placementList')).toContainText('Nach Buchseite 6')
})
test('Manuelle PDF-Seiten bleiben zwischen Lesen und Erweitern verfügbar, auch auf dem Tablet', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, dir).click()
  await btn(p, 'Seiten auswählen').click()
  await field(p, 'Systematisches Inhaltsverzeichnis').fill('2–3')
  await field(p, 'Alphabetisches Inhaltsverzeichnis').fill('3')
  await btn(p, 'Übernehmen').click()
  await expect(p.getByRole('alert')).toContainText('überschneiden')
  await field(p, 'Alphabetisches Inhaltsverzeichnis').fill('6')
  await btn(p, 'Übernehmen').click()
  await expect(p.locator('.directoryPage')).toHaveCount(3)
  await extend(p)
  await p.setViewportSize({ width: 820, height: 1100 })
  await btn(p, 'Inhaltsverzeichnis').click()
  await expect(p.locator('.directoryPage small span')).toHaveText(['PDF 2', 'PDF 3', 'PDF 6'])
  for (const selector of ['.directoryPane', '.placementBook', '.supplement']) {
    await expect(p.locator(selector)).toBeInViewport()
  }
  await btn(p, 'Verzeichnisseiten festlegen').click()
  await btn(p, 'Automatisch erkennen').click()
  await expect(btn(p, 'Seiten auswählen')).toBeVisible()
})

test('Text mit der Maus markieren und den Verzeichnistreffer im Buch suchen', async ({ page: p }) => {
  await example(p)
  await btn(p, dir).click()
  const layer = p.locator('[data-directory-page="2"] .words')
  const box = async (text: string) => (await layer.getByText(text, { exact: true }).boundingBox())!
  const a = await box('erste'),
    b = await box('Abschnitt')
  await p.mouse.move(a.x + 0.2, a.y + a.height / 2)
  await p.mouse.down()
  await p.mouse.move(b.x + b.width + 0.2, b.y + b.height / 2, { steps: 10 })
  await p.mouse.up()
  await btn(p, 'Auswahl im Buch suchen').click()
  await expect(query(p)).toHaveValue('erste Abschnitt')
  await expect(hits(p)).toHaveText(['S. 2', 'S. 4'])
})

test('Ganze Zahlen in Buch, PDF-Verzeichnis und Ergänzungsansicht', async ({ page: p }) => {
  await example(p, true)
  const exact = field(p, 'Ganze Wörter und Zahlen')
  await btn(p, dir).click()
  await query(p).fill('22')
  await expect(hits(p)).toHaveText(['S. 2', 'S. 2', 'S. 5', 'S. 6'])
  await exact.check()
  await expect(hits(p)).toHaveText(['S. 2', 'S. 5'])
  await field(p, 'Suchbereich').selectOption('directory')
  await expect(hits(p)).toHaveText(['S. 2'])
  await p
    .locator('[data-directory-page="2"] [data-word]')
    .filter({ hasText: /^22\s*$/ })
    .click()
  await btn(p, 'Auswahl im Buch suchen').click()
  await expect(exact).toBeChecked()
  await expect(hits(p)).toHaveText(['S. 2', 'S. 5'])
  await btn(p, 'Zurück zur Seitenleiste').click()
  await btn(p, 'Suchen').click()
  await expect(exact).toBeChecked()
  await expect(p.locator('.result b')).toHaveText(['S. 2', 'S. 5'])
  await extend(p)
  await p.keyboard.press('Control+f')
  await p.getByPlaceholder('Buchtext suchen …').fill('22')
  await exact.check()
  await expect(p.locator('.result b')).toHaveText(['S. 2', 'S. 5'])
  await btn(p, dir).click()
  await field(p, 'Suchbereich').selectOption('directory')
  await expect(exact).toBeChecked()
  await expect(hits(p)).toHaveText(['S. 2'])
  await exact.uncheck()
  await expect(hits(p)).toHaveText(['S. 2', 'S. 2'])
})
