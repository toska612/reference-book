import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { btn, field, load, drag, stored, pageNo, layout, download, report, collect } from './reader'
import { type Mark } from '../../src/model'

const paper = (p: Page, n = 1) => p.locator('.surface[data-page="' + n + '"]')
const word = (p: Page, text: string, n = 2) =>
  paper(p, n).locator('.words span').filter({ hasText: text }).first()
const marks = (p: Page): Promise<Mark[]> => stored(p, 'mark')
const toggle = (p: Page) => p.locator('.bookmarkToggle')
const count = async (p: Page, kind: string, n: number) =>
  expect.poll(async () => (await stored(p, kind)).length).toBe(n)
async function openAgain(p: Page) {
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(p.locator('.surface .under').first()).toBeVisible()
}
async function point(p: Page, m: Mark, center = true) {
  return paper(p, m.page).evaluate(
    (surface, { m, center }) => {
      const matrix = new DOMMatrix(getComputedStyle(surface.querySelector('.layer')!).transform)
      const pos = matrix.transformPoint({
        x: m.x + (center ? m.w / 2 : 0),
        y: m.y + (center ? m.h / 2 : 0),
      })
      const box = surface.getBoundingClientRect()
      return { x: box.x + pos.x, y: box.y + pos.y }
    },
    { m, center },
  )
}
async function clickMark(p: Page, m: Mark) {
  const pos = await point(p, m)
  await p.mouse.click(pos.x, pos.y)
}
test('Anzeigename, Sonderzeichen und ursprünglicher Buchtitel', async ({ page: p }) => {
  await p.goto('/')
  const title = '+°ღ wiktoria¹⁷★'
  await expect(p).toHaveTitle(title)
  const name = p.locator('.brand .wordmark')
  await expect(name).toHaveText(title)
  await expect(name).toHaveCSS('color', 'rgb(158, 71, 104)')
  await expect(name.locator('path')).toHaveCSS('stroke', 'rgb(158, 71, 104)')
  await expect(name.locator('em')).toHaveCSS('font-style', 'italic')
  await expect(name.locator('em')).toHaveCSS('font-weight', '700')
  await expect(name.locator('sup')).toHaveText('¹⁷')
  await btn(p, 'Einstellungen').click()
  await p.getByText('Über die App', { exact: true }).click()
  await expect(p.locator('.about .wordmark')).toHaveText(title)
  await field(p, 'Dunkle Oberfläche').check()
  await expect(name).toHaveCSS('color', 'rgb(236, 156, 184)')
  await btn(p, 'Schließen').click()
  const file = p.waitForEvent('filechooser')
  await btn(p, 'VSV VAk importieren').click()
  await (await file).setFiles('test-results/samples/Text.pdf')
  await expect(p.locator('.docTitle')).toHaveText('VSV VAk')
  const readerName = p.locator('.readerBrand .wordmark')
  await expect(readerName).toHaveText(title)
  await expect(readerName).toHaveCSS('color', 'rgb(236, 156, 184)')
  await expect(readerName.locator('.star')).toHaveCSS('color', 'rgb(236, 156, 184)')
  const desk = p.locator('.document')
  await expect(desk).toHaveCSS('background-image', 'none')
  await expect(desk).toHaveCSS('background-color', 'rgb(59, 48, 46)')
  await btn(p, 'Scananzeige').click()
  await field(p, 'Hintergrund').fill('#113355')
  await expect(desk).toHaveCSS('background-image', 'none')
  await expect(desk).toHaveCSS('background-color', 'rgb(17, 51, 85)')
  await btn(p, 'Hintergrund zurücksetzen').click()
  await expect(desk).toHaveCSS('background-image', 'none')
  await expect(field(p, 'Hintergrund')).toHaveValue('#3b302e')
})
test('Bücherstapel und Vogelpaar bleiben nach dem Import und beim Suchen sichtbar', async ({
  page: p,
}) => {
  await p.goto('/')
  const art = p.locator('.library img.books')
  async function expectLibraryArt() {
    await expect(art).toBeVisible()
    await expect(art).toHaveAttribute('src', '/birds/library.png')
    await expect(art).toHaveCSS('object-fit', 'contain')
    await expect(art).toHaveCSS('pointer-events', 'none')
    await art.evaluate((image: HTMLImageElement) => image.decode())
  }
  await expectLibraryArt()
  await field(p, 'PDF-Datei').setInputFiles('test-results/samples/Text.pdf')
  await p.locator('.reader').waitFor()
  await btn(p, 'Bibliothek').click()
  await expect(p.locator('.recent .books')).toBeVisible()
  await expectLibraryArt()
  await field(p, 'Bibliothek durchsuchen').fill('Kein Treffer')
  await expect(p.locator('.cards .book')).toHaveCount(0)
  for (const width of [1366, 820, 390]) {
    await p.setViewportSize({ width, height: 900 })
    await expect(art).toBeVisible()
    const illustration = (await art.boundingBox())!
    const button = (await btn(p, 'Weiterlesen').boundingBox())!
    expect(illustration.x + illustration.width).toBeLessThanOrEqual(width)
    expect(
      button.x + button.width <= illustration.x || illustration.y + illustration.height <= button.y,
    ).toBe(true)
  }
  await btn(p, 'Weiterlesen').click()
  await expect(p.locator('.reader')).toBeVisible()
})
test('Eigene Vogelbilder für Lesezeichen, Notizexport und Bucherweiterung', async ({ page: p }) => {
  await p.goto('/')
  await btn(p, 'Lesezeichen').click()
  const bookmark = p.locator('.sectionBanner img.sectionArt')
  await expect(bookmark).toBeVisible()
  await expect(bookmark).toHaveAttribute('src', '/birds/bookmark.webp')
  await bookmark.evaluate((image: HTMLImageElement) => image.decode())
  for (const [section, file] of [
    ['Notizen als PDF', 'notes'],
    ['Buch erweitern', 'binder'],
  ]) {
    await btn(p, section).click()
    await expect(p.locator('.sectionArt image')).toHaveAttribute('href', '/birds/' + file + '.webp')
  }
})
test('Vogelsticker auf Buch und Blatt und ihr Favoritenstatus überstehen eine ZIP-Sicherung', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  const search = p.getByPlaceholder('Sticker durchsuchen …')
  const icons = p.locator('.stickers img')
  await search.fill('Vögel')
  await expect(icons).toHaveCount(20)
  await search.clear()
  await field(p, 'Set').selectOption('Vögel')
  await expect(icons).toHaveCount(20)
  await icons.evaluateAll((images) =>
    Promise.all(images.map((img) => (img as HTMLImageElement).decode())),
  )
  await btn(p, 'Lesestunde').click()
  await paper(p).click({ position: { x: 180, y: 220 } })
  await count(p, 'mark', 1)
  await btn(p, 'Auswahl aufheben').click()
  await btn(p, 'Notizblatt').click()
  await btn(p, 'Sticker').click()
  await field(p, 'Set').selectOption('Vögel')
  const flower = btn(p, 'Blumengruß')
  await flower.locator('..').getByRole('button', { name: 'Favorit', exact: true }).click()
  await count(p, 'sticker', 1)
  await flower.click()
  await p.locator('.sheetPane .surface').click({ position: { x: 120, y: 175 } })
  await count(p, 'mark', 2)
  await btn(p, 'Auswahl aufheben').click()
  const before = await marks(p)
  const book = before.find((m) => !m.sheet)!
  const sheet = before.find((m) => m.sheet)!
  expect(book).toMatchObject({ tool: 'sticker', image: '/birds/read.webp' })
  expect(book.w / book.h).toBeCloseTo(1.5)
  expect(sheet).toMatchObject({ tool: 'sticker', image: '/birds/mint.webp' })
  expect(sheet.w / sheet.h).toBeCloseTo(1)
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Menü').click()
  const zip = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  await clean.goto('/')
  await field(clean, 'Sicherungsdatei').setInputFiles(zip)
  await expect(clean.locator('.reader')).toBeVisible()
  expect(await marks(clean)).toEqual(before)
  await btn(clean, 'Sticker').click()
  await field(clean, 'Set').selectOption('Favoriten')
  await expect(clean.locator('.stickers img')).toHaveCount(1)
  await expect(btn(clean, 'Blumengruß')).toBeVisible()
  const notes = await report(clean, true)
  expect(notes.text).toContain('Zeichnungen und Markierungen')
  expect(notes.count).toBe(3)
  await clean.close()
})
test('Coquette-Sticker lassen sich im Buch und auf einem Notizblatt verwenden', async ({ page: p }) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  await field(p, 'Set').selectOption('Coquette')
  await expect(p.locator('.stickers img')).toHaveCount(12)
  await expect(btn(p, 'Schmetterling')).toHaveCount(0)
  await btn(p, 'Schwan mit Krone').click()
  await paper(p).click({ position: { x: 180, y: 200 } })
  await count(p, 'mark', 1)
  await btn(p, 'Auswahl aufheben').click()
  await btn(p, 'Notizblatt').click()
  await btn(p, 'Sticker').click()
  await p.getByPlaceholder('Sticker durchsuchen …').fill('Blumen')
  await btn(p, 'Tulpenstrauß').click()
  await p.locator('.sheetPane .surface').click({ position: { x: 120, y: 175 } })
  await count(p, 'mark', 2)
  await openAgain(p)
  const placed = await marks(p)
  expect(placed.find((m) => !m.sheet)?.image).toBe('/coquette/swan.webp')
  expect(placed.find((m) => m.sheet)?.image).toBe('/coquette/tulips.webp')
})

test('SEVENTEEN und neue Vögel auf Buchseite und Notizblatt nach einer ZIP-Wiederherstellung', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  const search = p.getByPlaceholder('Sticker durchsuchen …')
  const names = p.locator('.stickers > div > button > span')
  await field(p, 'Set').selectOption('SEVENTEEN')
  await expect(names).toHaveCount(16)
  await search.fill('svt tiger')
  await expect(names).toHaveText(['Hoshi'])
  await search.fill('CARAT')
  await expect(names).toHaveText(['Carat Bong', 'Diamant', 'Mixtape 17'])
  await search.fill('Kopfhörer')
  const portrait = btn(p, 'Woozi')
  await portrait.locator('..').getByRole('button', { name: 'Favorit', exact: true }).click()
  await count(p, 'sticker', 1)
  await portrait.click()
  await paper(p).click({ position: { x: 180, y: 200 } })
  await count(p, 'mark', 1)
  await btn(p, 'Auswahl aufheben').click()
  await btn(p, 'Notizblatt').click()
  await btn(p, 'Sticker').click()
  await search.clear()
  await field(p, 'Set').selectOption('Vögel')
  await btn(p, 'Schleifenspiel').click()
  await p.locator('.sheetPane .surface').click({ position: { x: 120, y: 175 } })
  await count(p, 'mark', 2)
  await btn(p, 'Auswahl aufheben').click()
  await btn(p, 'Blatt schließen').click()
  const before = await marks(p)
  expect(before.find((m) => !m.sheet)?.image).toBe('/seventeen/woozi.webp')
  const sheet = before.find((m) => m.sheet)!
  expect(sheet.image).toBe('/birds/bow.webp')
  expect(sheet.w / sheet.h).toBeCloseTo(574 / 422)
  await btn(p, 'Menü').click()
  const zip = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  try {
    await clean.goto('/')
    await field(clean, 'Sicherungsdatei').setInputFiles(zip)
    await expect(clean.locator('.reader')).toBeVisible()
    expect(await marks(clean)).toEqual(before)
    await btn(clean, 'Sticker').click()
    await field(clean, 'Set').selectOption('Favoriten')
    await expect(clean.locator('.stickers img')).toHaveAttribute('src', '/seventeen/woozi.webp')
    expect((await report(clean, true)).count).toBe(3)
  } finally {
    await clean.close()
  }
})
test('Sticker per Dropdown einem neuen oder vorhandenen Set zuordnen und wiederfinden', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  const filter = p.locator('.sidebar').getByLabel('Set', { exact: true })
  const dialog = p.getByRole('dialog', { name: 'Sticker bearbeiten' })
  const set = dialog.getByRole('combobox', { name: 'Set' })
  const save = dialog.getByRole('button', { name: 'Speichern' })
  const action = (name: string, label = 'Name und Set') =>
    btn(p, name).locator('..').getByRole('button', { name: label, exact: true }).click()

  await filter.selectOption('Vögel')
  await action('Lesestunde', 'Favorit')
  await count(p, 'sticker', 1)
  await action('Lesestunde')
  await expect(set).toHaveValue('Vögel')
  await expect(set.locator('option')).toHaveText(['Coquette', 'SEVENTEEN', 'Vögel', '＋ Neues Set …'])
  await set.selectOption('')
  const newName = field(p, 'Name des neuen Sets')
  await expect(newName).toBeFocused()
  await expect(save).toBeDisabled()
  await newName.fill('Alle')
  await expect(dialog.getByRole('alert')).toContainText('Filter')
  await expect(save).toBeDisabled()
  await newName.fill(' Sommer ')
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(filter).toHaveValue('Sommer')
  await expect(btn(p, 'Lesestunde')).toBeVisible()

  await filter.selectOption('Coquette')
  await action('Schleife')
  await set.selectOption('Sommer')
  await save.click()
  await expect(dialog).toBeHidden()
  await expect(filter).toHaveValue('Sommer')
  await expect(p.locator('.stickers img')).toHaveCount(2)
  await action('Lesestunde')
  await set.selectOption('Vögel')
  await dialog.getByRole('button', { name: 'Schließen' }).click()
  await openAgain(p)
  await btn(p, 'Sticker').click()
  await filter.selectOption('Sommer')
  await expect(p.locator('.stickers img')).toHaveCount(2)
  await expect(btn(p, 'Schleife')).toBeVisible()
  await expect(btn(p, 'Lesestunde').locator('img')).toHaveAttribute('src', '/birds/read.webp')
  await filter.selectOption('Favoriten')
  await expect(btn(p, 'Lesestunde')).toBeVisible()
})
test('Im Hochformat ist die unterste Stickerreihe auch über dem Notizblatt antippbar', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    isMobile: true,
    hasTouch: true,
  })
  await load(p)
  await btn(p, 'Notizblatt').tap()
  await field(p, 'Notizblatt-Text').fill('Meine Vögel')
  await btn(p, 'Sticker').tap()
  await field(p, 'Set').selectOption('Vögel')
  await btn(p, 'Schleifenspiel').tap()
  await expect(p.locator('.sidebar')).toBeHidden()
  await p.locator('.sheetPane .surface').tap({ position: { x: 150, y: 180 } })
  await count(p, 'mark', 1)
  expect((await marks(p))[0]).toMatchObject({
    sheet: expect.any(String),
    image: '/birds/bow.webp',
  })
  await expect.poll(async () => (await stored(p, 'sheet'))[0].text).toBe('Meine Vögel')
  await p.close()
})
test('Farbwechsel, direktes Umfärben, Export, ZIP und Löschen einzelner Textmarker', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await pageNo(p, 2)
  await word(p, 'Blumenwiese').dblclick()
  await expect(btn(p, 'Rosa')).toHaveAttribute('aria-pressed', 'true')
  await btn(p, 'Lavendel').click()
  await btn(p, 'Markieren').click()
  await count(p, 'mark', 1)
  await word(p, 'Klee').dblclick()
  await btn(p, 'Buttergelb').click()
  await field(p, 'Deckkraft').press('ArrowRight')
  await expect(field(p, 'Deckkraft')).toHaveValue('35')
  await btn(p, 'Markieren').click()
  await count(p, 'mark', 2)
  await openAgain(p)
  const list = await marks(p),
    first = list.find((m) => m.quote?.includes('Blumenwiese'))!,
    second = list.find((m) => m !== first)!
  expect(first).toMatchObject({ color: '#b199e9', alpha: 0.3 })
  expect(second).toMatchObject({ color: '#f7d855', alpha: 0.35 })
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Textmarker').click()
  await expect(btn(p, 'Buttergelb')).toHaveAttribute('aria-pressed', 'true')
  await btn(p, 'Auswahl').click()
  await clickMark(p, first)
  await btn(p, 'Salbei/Mint').click()
  await expect.poll(async () => (await marks(p)).map((m) => m.color)).toContain('#79c8a9')
  await field(p, 'Eigene Markerfarbe').fill('#419cd7')
  await expect.poll(async () => (await marks(p)).map((m) => m.color)).toContain('#419cd7')
  const updated = await marks(p)
  expect(updated).toContainEqual(second)
  expect(updated).toContainEqual({ ...first, color: '#419cd7' })
  await btn(p, 'Auswahl aufheben').click()
  await btn(p, 'Drucken und Export').click()
  await field(p, 'Ausgabe').selectOption('notes')
  await btn(p, 'Vorschau erstellen').click()
  const pdf = await getDocument({
    data: new Uint8Array(await readFile(await download(p, 'PDF speichern'))),
  }).promise
  const ops = await (await pdf.getPage(1)).getOperatorList()
  const values = (op: number) => ops.argsArray.filter((_, i) => ops.fnArray[i] === op)
  const colors = JSON.stringify(values(OPS.setFillRGBColor))
  expect(colors).toContain('#419cd7')
  expect(colors).toContain('#f7d855')
  const md = await readFile(await download(p, 'Markdown speichern'), 'utf8')
  expect(md).toContain('#419cd7 · 30 %')
  expect(md).toContain('#f7d855 · 35 %')
  expect(md).toContain('Blumenwiese')
  const alpha = JSON.stringify(values(OPS.setGState))
  expect(alpha).toContain('0.35')
  expect(alpha).toContain('0.3')
  await pdf.loadingTask.destroy()
  await btn(p, 'Schließen').click()
  await btn(p, 'Menü').click()
  const zip = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  await clean.goto('/')
  await field(clean, 'Sicherungsdatei').setInputFiles(zip)
  await expect(clean.locator('.reader')).toBeVisible()
  expect(await marks(clean)).toEqual(updated)
  await clean.close()
  await clickMark(p, second)
  await btn(p, 'Löschen').click()
  await count(p, 'mark', 1)
  expect((await marks(p))[0]).toMatchObject({ color: '#419cd7' })
})
test('Randkarte schließt sofort, bleibt außerhalb des Textes und folgt Zoom, Beschnitt und Drehung', async ({
  page: p,
}) => {
  await load(p)
  await layout(p, 'cover')
  await pageNo(p, 2)
  await word(p, 'Klee').dblclick()
  await btn(p, 'Kommentieren').click()
  const fieldText = field(p, 'Notiztext')
  await expect(fieldText).toHaveValue(/Klee/)
  await fieldText.fill('Anker am Klee')
  await btn(p, 'Kommentar schließen').click()
  const icon = p.locator('.marginComment')
  await expect(icon).toHaveCount(1)
  const m = (await marks(p))[0]
  const aligned = async (left: boolean) => {
    await expect
      .poll(async () => {
        const [a, btnBox, pageBox] = await Promise.all([
          point(p, m, false),
          icon.boundingBox(),
          paper(p, 2).boundingBox(),
        ])
        if (!btnBox || !pageBox) return false
        return (
          btnBox.width >= 44 &&
          btnBox.height >= 44 &&
          (left ? btnBox.x + btnBox.width <= pageBox.x : btnBox.x >= pageBox.x + pageBox.width) &&
          Math.abs(btnBox.y + 22 - a.y) < 1.5
        )
      })
      .toBe(true)
  }
  await aligned(true)
  await icon.click()
  await expect(fieldText).toHaveValue('Anker am Klee')
  await expect.poll(() => p.locator('.app').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  const text = 'Lange Karte\n' + 'Absatz mit Notizen und Umlauten.\n'.repeat(12) + 'SCHLUSSWORT'
  await fieldText.fill(text)
  await btn(p, 'Kommentar schließen').click()
  await btn(p, 'Vergrößern').click()
  await aligned(true)
  await btn(p, 'Scananzeige').click()
  await field(p, 'Randbeschnitt').selectOption('manual')
  await btn(p, 'Rechts drehen').click()
  await field(p, 'Helligkeit %').press('ArrowRight')
  await field(p, 'Kontrast %').press('ArrowLeft')
  await field(p, 'Lesefilter').selectOption('Dunkel')
  await btn(p, 'Fertig').click()
  await aligned(true)
  await layout(p, 'single')
  await aligned(false)
  await p.waitForTimeout(300)
  await openAgain(p)
  await aligned(false)
  await expect(paper(p, 2).locator('.under')).toHaveCSS(
    'filter',
    /invert.*brightness\(1.01\).*contrast\(0.99\)/,
  )
  await icon.click()
  await expect(fieldText).toHaveValue(text)
  await btn(p, 'Kommentar schließen').click()
  await btn(p, 'Notizen').click()
  await field(p, 'Art').selectOption('Kommentar')
  await p.getByPlaceholder('Notizen durchsuchen …').fill('SCHLUSSWORT')
  await expect(p.locator('.noteText')).toHaveText(text)
  await btn(p, 'Scananzeige').click()
  await btn(p, 'Originaldarstellung').click()
  await btn(p, 'Fertig').click()
  await expect(paper(p, 2).locator('.under')).toHaveCSS('filter', 'none')
  expect((await marks(p))[0]).toEqual({ ...m, text })
  const result = await report(p, true)
  expect(result.text).toContain('SCHLUSSWORT')
  await btn(p, 'Drucken und Export').click()
  await field(p, 'Umfang').selectOption('PDF-Bereich')
  await field(p, 'Druckbereich').fill('2')
  await btn(p, 'Vorschau erstellen').click()
  const file = await download(p, 'PDF speichern')
  const book = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  const [note] = await (await book.getPage(1)).getAnnotations()
  expect(note.contentsObj.str).toBe(text)
  expect(note.rect[0]).toBeGreaterThan(565)
  await book.loadingTask.destroy()
  await btn(p, 'Schließen').click()
  await btn(p, 'Drucken und Export').click()
  await field(p, 'Ausgabe').selectOption('notes')
  expect(await readFile(await download(p, 'Markdown speichern'), 'utf8')).toContain(text)
  await btn(p, 'Schließen').click()
  await icon.click()
  await btn(p, 'Kommentar löschen').click()
  await expect(icon).toHaveCount(0)
  await openAgain(p)
  await count(p, 'mark', 0)
})
test('Lesezeichensymbol, Abbruch, Auswahl, Liste und Texteingabe in einer Sammlung', async ({
  page: p,
}) => {
  await load(p)
  await collect(p, 'Lernen', [2, 3])
  await btn(p, 'Lesezeichen hinzufügen').click()
  await expect(toggle(p)).toHaveAttribute('aria-pressed', 'true')
  await toggle(p).click()
  await expect(p.getByRole('dialog', { name: 'Lesezeichen auf dieser Seite entfernen?' })).toBeVisible()
  await btn(p, 'Abbrechen').click()
  await count(p, 'bookmark', 1)
  await btn(p, 'Lesezeichen').click()
  await btn(p, 'Position merken').click()
  await count(p, 'bookmark', 2)
  const names = p.getByLabel('Umbenennen', { exact: true })
  await names.nth(1).fill('Zweite Stelle')
  await names.nth(1).press('Control+b')
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await names.nth(1).blur()
  await toggle(p).click()
  await expect(btn(p, 'Ja, entfernen')).toBeDisabled()
  await p.getByRole('radio', { name: /Zweite Stelle/ }).check()
  await btn(p, 'Ja, entfernen').click()
  await count(p, 'bookmark', 1)
  expect((await stored(p, 'bookmark'))[0].name).not.toBe('Zweite Stelle')
  await expect(toggle(p)).toHaveAttribute('aria-pressed', 'true')
  await btn(p, 'Lernen · Zum Original').click()
  await p.keyboard.press('Control+b')
  await btn(p, 'Ja, entfernen').click()
  await expect(toggle(p)).toHaveAttribute('aria-pressed', 'false')
  await openAgain(p)
  await count(p, 'bookmark', 0)
  await toggle(p).click()
  await p.getByRole('button', { name: /^Lesezeichen entfernen · / }).click()
  await btn(p, 'Ja, entfernen').click()
  await count(p, 'bookmark', 0)
  await toggle(p).click()
  await count(p, 'bookmark', 1)
  await btn(p, 'Bibliothek').click()
  await btn(p, 'Lesezeichen').click()
  await p.locator('.cards .book').click()
  await p.getByRole('button', { name: /^Lesezeichen entfernen · / }).click()
  await btn(p, 'Ja, entfernen').click()
  await count(p, 'bookmark', 0)
})
test('Radierer löscht im normalen Fenster und in gedrehter Doppelseite mit Sammlung, Undo und Redo', async ({
  page: p,
}) => {
  await load(p)
  await pageNo(p, 2)
  await word(p, 'Wiese').dblclick()
  await btn(p, 'Markieren').click()
  await count(p, 'mark', 1)
  const [m] = await marks(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Radierer').click()
  await clickMark(p, m)
  await count(p, 'mark', 0)
  await btn(p, 'Rückgängig').click()
  await count(p, 'mark', 1)
  await btn(p, 'Wiederholen').click()
  await count(p, 'mark', 0)
  await btn(p, 'Rückgängig').click()
  await collect(p, 'Lernen', [2, 3])
  await layout(p, 'double')
  await btn(p, 'Scananzeige').click()
  await btn(p, 'Rechts drehen').click()
  await field(p, 'Randbeschnitt').selectOption('manual')
  await btn(p, 'Fertig').click()
  await btn(p, 'Vergrößern').click()
  await expect(paper(p, 2).locator('.layer')).toHaveCSS('transform', /matrix\(0, /)
  await clickMark(p, m)
  await count(p, 'mark', 0)
  await btn(p, 'Lernen · Zum Original').click()
  await btn(p, 'Rückgängig').click()
  await count(p, 'mark', 1)
  expect((await marks(p))[0]).toEqual(m)
  await btn(p, 'Wiederholen').click()
  await count(p, 'mark', 0)
  await p.getByRole('banner').getByRole('button', { name: 'Lesen', exact: true }).click()
  await expect(word(p, 'Wiese')).toBeVisible()
  await expect(paper(p, 2).locator('.under')).toBeVisible()
})
test('Tablet · Gebündelte Randkarten im Hochformat, Touch und Stift auf dem Scan', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    isMobile: true,
    hasTouch: true,
  })
  await load(p, 'LangScan')
  await pageNo(p, 2)
  const surface = paper(p, 2)
  await expect(word(p, 'Klee')).toBeVisible()
  await btn(p, 'Bearbeiten').tap()
  for (const [x, text] of [
    [225, 'Erste Karte'],
    [302, 'Zweite Karte'],
  ] as const) {
    await btn(p, 'Kommentar').tap()
    await surface.tap({ position: { x, y: 280 } })
    await field(p, 'Notiztext').fill(text)
    await btn(p, 'Kommentar schließen').tap()
  }
  await count(p, 'mark', 2)
  const icon = p.locator('.marginComment')
  await expect(icon).toHaveText('2')
  await icon.tap()
  await expect(field(p, 'Notiztext')).toHaveValue('Erste Karte')
  await btn(p, 'Kommentar 2 von 2').tap()
  await expect(field(p, 'Notiztext')).toHaveValue('Zweite Karte')
  const pane = (await p.locator('.commentPane').boundingBox())!
  const doc = (await p.locator('.document').boundingBox())!
  expect(pane.y).toBeGreaterThanOrEqual(doc.y + doc.height - 1)
  await p.screenshot({ path: 'test-results/randkarte-tablet.png' })
  await btn(p, 'Kommentar schließen').tap()
  await btn(p, 'Textmarker').tap()
  await btn(p, 'Hellblau').tap()
  await drag(p, surface, 45, 160, 554, 125)
  await expect
    .poll(async () => (await marks(p)).filter((m) => m.tool === 'marker').length)
    .toBeGreaterThan(1)
  const lines = (await marks(p)).filter((m) => m.tool === 'marker')
  expect(lines[0].markerGroup).toBeTruthy()
  expect(lines.every((m) => m.markerGroup === lines[0].markerGroup && m.color === '#79bff2')).toBe(true)
  await btn(p, 'Radierer').tap()
  const pt = await point(p, lines[0])
  await p.touchscreen.tap(pt.x, pt.y)
  await count(p, 'mark', 2)
  await btn(p, 'Rückgängig').tap()
  await count(p, 'mark', lines.length + 2)
  const cdp = await p.context().newCDPSession(p)
  const pen = {
    pointerType: 'pen' as const,
    button: 'left' as const,
    clickCount: 1,
    ...(await point(p, lines[1])),
  }
  await cdp.send('Input.dispatchMouseEvent', { ...pen, type: 'mousePressed', buttons: 1, force: 0.6 })
  await cdp.send('Input.dispatchMouseEvent', { ...pen, type: 'mouseReleased' })
  await count(p, 'mark', 2)
  expect((await marks(p)).every((m) => m.tool === 'comment')).toBe(true)
  await p.close()
})
test('Radierzug entfernt nur getroffene Striche als einen rückgängig machbaren Schritt', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Stift').click()
  const surface = paper(p)
  for (const y of [195, 235, 290]) await drag(p, surface, 84, y, 190, 0)
  await count(p, 'mark', 3)
  await btn(p, 'Radierer').click()
  await drag(p, surface, 140, 170, 0, 88)
  await count(p, 'mark', 1)
  await btn(p, 'Rückgängig').click()
  await count(p, 'mark', 3)
  await btn(p, 'Wiederholen').click()
  await count(p, 'mark', 1)
})
test('Auf der rechten Buchseite wählt die Textstelle die aktuelle Lesezeichenseite', async ({
  page: p,
}) => {
  await load(p)
  await layout(p, 'cover')
  await pageNo(p, 2)
  await word(p, 'Rosengarten', 3).dblclick()
  await expect(field(p, 'Buchseite')).toHaveValue('3')
  await toggle(p).click()
  await count(p, 'bookmark', 1)
  expect((await stored(p, 'bookmark'))[0]).toMatchObject({ page: 3, name: 'Rosengarten' })
  await btn(p, 'Kommentieren').click()
  await field(p, 'Notiztext').fill('Rechte Seite')
  await btn(p, 'Kommentar schließen').click()
  await expect(p.locator('.marginComment.right')).toHaveCount(1)
  await expect(p.locator('.toolbar')).toHaveCount(0)
  await p.locator('.marginComment.right').click()
  await expect(field(p, 'Notiztext')).toHaveValue('Rechte Seite')
})
