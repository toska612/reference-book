import { expect, test, type Page } from '@playwright/test'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { btn, collect, download, field, load, pageNo, report, stored } from './reader'

async function shelf(p: Page, name: string) {
  await btn(p, 'Bibliothek').click()
  await btn(p, name).click()
  await p.locator('.cards .book').click()
}
async function prepare(p: Page) {
  await shelf(p, 'Buch erweitern')
  await field(p, 'Ergänzungs-PDF').setInputFiles('test-results/samples/Scan.pdf')
  await expect(field(p, 'Bis')).toHaveValue('1')
}
const apply = (p: Page) =>
  p.locator('dialog').getByRole('button', { name: 'Buch erweitern', exact: true })
const remove = (p: Page) => btn(p, 'Buch löschen · Beispiel · Text')

test('Ergänzung an zwei Stellen bewahrt PDF-Text, Notiz, Lesezeichen und Sammlung nach Neustart', async ({
  page: p,
}) => {
  await load(p)
  await pageNo(p, 4)
  const word = p.locator('[data-page="4"] .words span').filter({ hasText: 'Rosengarten' }).first()
  await word.dblclick()
  await btn(p, 'Markieren').click()
  await expect.poll(() => stored(p, 'mark')).toHaveLength(1)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Blatttitel').fill('Meine Beobachtung')
  await field(p, 'Notizblatt-Text').fill('Steht weiterhin auf der Rosenseite.')
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Lesezeichen hinzufügen').click()
  await expect.poll(() => stored(p, 'bookmark')).toHaveLength(1)
  await collect(p, 'Sommer', [1, 4, 7])
  await prepare(p)
  await field(p, 'Bis').fill('2')
  await field(p, 'Buchseite').fill('2')
  await btn(p, 'Nächste Ergänzungsseite').click()
  await btn(p, 'Ergänzung 2 vergrößern').click()
  await expect(p.locator('dialog canvas')).toBeVisible()
  await p.keyboard.press('Escape')
  await btn(p, 'Weitere Stelle hinzufügen').click()
  await expect(field(p, 'Von')).toHaveValue('3')
  await field(p, 'Buchseite').fill('6')
  await field(p, 'Von').fill('2')
  await expect(p.getByRole('alert')).toContainText('zweimal')
  await expect(btn(p, 'Reihenfolge prüfen')).toBeDisabled()
  await field(p, 'Von').fill('3')
  await btn(p, 'Reihenfolge prüfen').click()
  await expect(p.locator('.placementList')).toContainText('Neu 3–4')
  await expect(p.locator('.placementList')).toContainText('Neu 9')
  await apply(p).click()
  await expect(p.locator('.extensionResult')).toContainText('11 Seiten')
  const file = await download(p, 'Erweiterte PDF speichern')
  const doc = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  try {
    expect(doc.numPages).toBe(11)
    for (const [i, n] of [1, 2, 0, 0, 3, 4, 5, 6, 0, 7, 8].entries()) {
      const page = await doc.getPage(i + 1)
      const content = await page.getTextContent()
      const text = content.items.flatMap((x) => ('str' in x ? [x.str] : [])).join(' ')
      if (n) expect(text).toContain('Beispielseite ' + n)
      else expect(text).toBe('')
      if (n === 4)
        expect(await page.getAnnotations()).toContainEqual(expect.objectContaining({ subtype: 'Text' }))
    }
  } finally {
    await doc.loadingTask.destroy()
  }
  await p.reload()
  await shelf(p, 'Notizen')
  await expect(p.locator('.libraryEntry')).toContainText('PDF-Seite 6')
  await p.locator('.libraryEntry .entry').click()
  await expect(field(p, 'Buchseite')).toHaveValue('6')
  await expect(field(p, 'Notizblatt-Text')).toHaveValue('Steht weiterhin auf der Rosenseite.')
  await shelf(p, 'Lesezeichen')
  await p.locator('.libraryEntry .entry').click()
  await expect(field(p, 'Buchseite')).toHaveValue('6')
  await expect(p.locator('[data-page="6"] .bookmarkBadge')).toBeVisible()
  const notes = await report(p, false)
  expect(notes.text).toContain('PDF 6')
  expect(notes.text).toContain('Rosengarten')
  expect(notes.text).toContain('Steht weiterhin auf der Rosenseite.')
  await shelf(p, 'Sammlungen')
  await p.locator('.libraryEntry .entry').click()
  await expect(field(p, 'Buchseite')).toHaveValue('1')
  await btn(p, 'Nächste Seite').click()
  await expect(field(p, 'Buchseite')).toHaveValue('6')
  await expect(field(p, 'Notizblatt-Text')).toHaveValue('Steht weiterhin auf der Rosenseite.')
  await btn(p, 'Nächste Seite').click()
  await expect(field(p, 'Buchseite')).toHaveValue('10')
})

test('Unvollständige Ergänzung erfordert Zustimmung, Abbrechen und falsche PDF ändern nichts', async ({
  page: p,
}) => {
  await load(p)
  await p.setViewportSize({ width: 820, height: 1030 })
  await prepare(p)
  await p.getByRole('combobox', { name: 'Einfügen' }).selectOption('start')
  await btn(p, 'Reihenfolge prüfen').click()
  await expect(apply(p)).toBeDisabled()
  await p.getByText('Nicht zugeordnete Seiten auslassen (2–3)').click()
  await expect(apply(p)).toBeEnabled()
  await btn(p, 'Zurück').click()
  await p.getByRole('combobox', { name: 'Einfügen' }).selectOption('end')
  await btn(p, 'Reihenfolge prüfen').click()
  await expect(apply(p)).toBeDisabled()
  await btn(p, 'Zurück').click()
  await btn(p, 'Datei wechseln').click()
  await field(p, 'Ergänzungs-PDF').setInputFiles({
    name: 'kaputt.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('ungueltig'),
  })
  await expect(p.locator('.extension [role=alert]')).toBeVisible()
  await btn(p, 'Alle Bücher').click()
  await expect(p.locator('.book')).toContainText('8 Seiten')
  expect(await stored(p, 'book')).toMatchObject([{ count: 8 }])
})

test('Bücher lassen sich mit allen Einträgen aus dem Papierkorb zurückholen und separat endgültig löschen', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Später wieder da')
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Bibliothek').click()
  await remove(p).click()
  await expect(p.locator('.bookTrash')).toContainText('Notizblätter · 1')
  await btn(p, 'Abbrechen').click()
  await remove(p).click()
  await btn(p, 'In den Papierkorb').click()
  await expect(p.locator('.book')).toHaveCount(0)
  await p.reload()
  await btn(p, 'Notizen').click()
  await expect(p.locator('.book')).toHaveCount(0)
  await btn(p, 'Bibliothek').click()
  await btn(p, 'Papierkorb').click()
  await btn(p, 'Wiederherstellen').click()
  await shelf(p, 'Notizen')
  await p.locator('.libraryEntry .entry').click()
  await expect(field(p, 'Notizblatt-Text')).toHaveValue('Später wieder da')
  await btn(p, 'Bibliothek').click()
  await remove(p).click()
  await btn(p, 'In den Papierkorb').click()
  await btn(p, 'Papierkorb').click()
  await btn(p, 'Endgültig löschen · Beispiel · Text').click()
  await btn(p, 'Abbrechen').click()
  await btn(p, 'Endgültig löschen · Beispiel · Text').click()
  await btn(p, 'Endgültig löschen').click()
  await expect(p.locator('dialog')).toHaveCount(0)
  expect(await stored(p, 'sheet')).toHaveLength(0)
  expect(await stored(p, 'book')).toHaveLength(0)
  await load(p)
  expect(await stored(p, 'sheet')).toHaveLength(0)
})

test('Die Bibliothek bleibt lesbar, wenn die externe Datei später ersetzt wird', async ({
  page: p,
}, testInfo) => {
  await mkdir(testInfo.outputDir, { recursive: true })
  const path = testInfo.outputPath('Meine-Kopie.pdf')
  await copyFile('test-results/samples/Text.pdf', path)
  await p.goto('/')
  await field(p, 'PDF-Datei').setInputFiles(path)
  await expect(p.locator('.reader')).toBeVisible()
  await btn(p, 'Bibliothek').click()
  await expect(btn(p, 'Weiterlesen')).toBeVisible()
  await copyFile('test-results/samples/Scan.pdf', path)
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(p.locator('.surface[data-page="1"] .words')).toContainText('Inhaltsverzeichnis')
  await pageNo(p, 8)
  await expect(p.locator('.surface[data-page="8"] .words')).toContainText('Beispielseite')
})
