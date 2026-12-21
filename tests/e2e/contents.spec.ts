import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { btn, field, load, pageNo, stored, drag, download, collect } from './reader'

test('Stiftfarbe und Strichstärke direkt ändern, auf Buch und Blatt verwenden und zurücksetzen', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Stift').click()
  await expect(btn(p, 'Handschrift erkennen')).toHaveCount(0)
  await field(p, 'Eigene Stiftfarbe').fill('#235781')
  await field(p, 'Strichstärke').fill('4.5')
  await drag(p, p.locator('[data-page="1"]'), 110, 150, 100, 25)
  await expect
    .poll(async () => (await stored(p, 'mark'))[0])
    .toMatchObject({ color: '#235781', width: 4.5 })
  await btn(p, 'Textmarker').click()
  await expect(field(p, 'Deckkraft')).toHaveValue('30')
  await btn(p, 'Notizblatt').click()
  await p.locator('.sheetPane').getByRole('button', { name: 'Stift', exact: true }).click()
  await expect(field(p, 'Eigene Stiftfarbe')).toHaveValue('#235781')
  await expect(field(p, 'Strichstärke')).toHaveValue('4.5')
  await btn(p, 'Altrosa').click()
  await field(p, 'Strichstärke').press('ArrowRight')
  await drag(p, p.locator('[data-sheet]'), 60, 130, 80, 30)
  await expect
    .poll(async () => (await stored(p, 'mark')).find((m) => m.sheet))
    .toMatchObject({ color: '#9e4768', width: 5 })
  await btn(p, 'Stift · Gestaltung zurücksetzen').click()
  await expect(field(p, 'Strichstärke')).toHaveValue('1.5')
  expect((await stored(p, 'mark')).find((m) => !m.sheet)).toMatchObject({ color: '#235781', width: 4.5 })
})

test('Inhaltsverzeichnis springt aus Sammlung und Buch gezielt zur systematischen Übersicht', async ({
  page: p,
}) => {
  const pdf = await PDFDocument.create()
  for (const [i, title] of [
    'Inhaltsverzeichnis',
    'Vorwort',
    'Systematisches Inhaltsverzeichnis',
    'Register',
    'Gesetze',
    'Anhang',
  ].entries()) {
    const page = pdf.addPage([595, 842])
    page.drawText(title, { x: 40, y: 760, size: 24 })
    if (!i) page.drawText('Systematisches Inhaltsverzeichnis .... 3', { x: 40, y: 620, size: 14 })
  }
  await p.goto('/')
  await field(p, 'PDF-Datei').setInputFiles({
    name: 'Verzeichnisse.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  })
  await expect(p.locator('.reader')).toBeVisible()
  await collect(p, 'Anhang', [5, 6])
  await btn(p, 'Ende').click()
  await expect(field(p, 'Buchseite')).toHaveValue('6')
  await btn(p, 'Inhaltsverzeichnis').click()
  await expect(field(p, 'Buchseite')).toHaveValue('3')
  await expect(p.locator('[data-page="3"]')).toBeInViewport()
  await btn(p, 'Zurück im Verlauf').click()
  await expect(field(p, 'Buchseite')).toHaveValue('6')
  await expect(btn(p, 'Anhang · Zum Original')).toBeVisible()
})

test('Fehlendes Sprungziel pro Buch setzen, mit Verzeichnis sichern und wieder öffnen', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await btn(p, 'Inhaltsverzeichnis').click()
  await expect(p.getByRole('dialog', { name: 'Systematisches Inhaltsverzeichnis' })).toBeVisible()
  await field(p, 'PDF-Seite').fill('4')
  await btn(p, 'Speichern & öffnen').click()
  await expect(field(p, 'Buchseite')).toHaveValue('4')
  await btn(p, 'Inhalt').click()
  await btn(p, 'Erstellen & bearbeiten').click()
  await btn(p, 'Kapitel').click()
  await field(p, 'Kapitelname').fill('Register')
  await btn(p, 'Übernehmen').click()
  await btn(p, 'Anfang').click()
  await btn(p, 'Menü').click()
  const zip = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  await clean.goto('/')
  await field(clean, 'Sicherungsdatei').setInputFiles(zip)
  await expect(field(clean, 'Buchseite')).toHaveValue('1')
  await btn(clean, 'Inhaltsverzeichnis').click()
  await expect(field(clean, 'Buchseite')).toHaveValue('4')
  await btn(clean, 'Inhalt').click()
  await btn(clean, 'Sprungziel festlegen').click()
  await btn(clean, 'Automatisch erkennen').click()
  await expect
    .poll(async () => (await stored(clean, 'toc'))[0])
    .toEqual({ kind: 'toc', items: [expect.objectContaining({ name: 'Register' })] })
  await clean.close()
})

async function heading(p: Page, page: number, word: string, sub = false) {
  await pageNo(p, page)
  await p
    .locator('[data-page="' + page + '"] .words span')
    .filter({ hasText: word })
    .first()
    .dblclick()
  const menu = p.locator('.context')
  await expect(menu.getByRole('button', { name: 'Als Kapitel hinzufügen' })).toBeVisible()
  if (sub && !(await menu.getByRole('button', { name: 'Unterkapitel' }).isVisible()))
    await menu.getByRole('button', { name: 'Mehr', exact: true }).click()
  await menu
    .getByRole('button', { name: sub ? 'Unterkapitel' : 'Als Kapitel hinzufügen', exact: true })
    .click()
  await expect(p.locator('.newChapter input').first()).toHaveValue(word)
  await btn(p, 'Übernehmen').click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
}
test('Textauswahl wird seiten- und höhengenau eingefügt, Griff verschiebt in beide Richtungen', async ({
  page: p,
}) => {
  await load(p)
  await heading(p, 3, 'Rosengarten')
  await heading(p, 2, 'Blumenwiese')
  await heading(p, 2, 'Sommer', true)
  await heading(p, 2, 'Klee', true)
  const names = async () => (await stored(p, 'toc'))[0]?.items.map((c: { name: string }) => c.name)
  await expect.poll(names).toEqual(['Blumenwiese', 'Klee', 'Sommer', 'Rosengarten'])
  const data = (await stored(p, 'toc'))[0].items
  expect(data.map((c: { depth: number }) => c.depth)).toEqual([0, 1, 1, 0])
  expect(data[1].y).toBeLessThan(data[2].y)
  await btn(p, 'Erstellen & bearbeiten').click()
  await expect(btn(p, 'Nach oben')).toHaveCount(0)
  await expect(btn(p, 'Nach unten')).toHaveCount(0)
  const grip = (n: number) => p.locator('.chapterGrip').nth(n)
  await grip(2).dragTo(grip(1))
  await expect(field(p, 'Kapitelname').nth(1)).toHaveValue('Sommer')
  await grip(1).dragTo(grip(2))
  await expect(field(p, 'Kapitelname').nth(1)).toHaveValue('Klee')
  await grip(2).press('ArrowUp')
  await expect(grip(1)).toBeFocused()
  await btn(p, 'Übernehmen').click()
  await expect.poll(names).toEqual(['Blumenwiese', 'Sommer', 'Klee', 'Rosengarten'])
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Inhalt').click()
  await btn(p, 'Erstellen & bearbeiten').click()
  await expect(field(p, 'Kapitelname').nth(1)).toHaveValue('Sommer')
  expect((await stored(p, 'toc'))[0].items[1]).toEqual(data[2])
  await btn(p, 'Schließen').click()
  await collect(p, 'Wiese', [2])
  await btn(p, 'Inhalt').click()
  const contents = p.locator('.sidebar .line')
  await expect(contents.filter({ hasText: 'Sommer' })).toBeVisible()
  await contents.filter({ hasText: 'Klee' }).getByRole('button').click()
  await expect(contents.filter({ hasText: 'Klee' }).getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})
