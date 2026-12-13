import { test, expect, type Page, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
async function load(p: Page, file = 'Text') {
  p.on('pageerror', (e) => console.error(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200))
  })
  await p.goto('/')
  await field(p, 'PDF-Datei').setInputFiles('test-results/samples/' + file + '.pdf')
  await expect(p.locator('.reader')).toBeVisible()
  await expect(p.locator('.surface[data-page="1"] .under')).toBeVisible()
  await p.waitForTimeout(300)
}
async function drag(page: Page, el: Locator, x: number, y: number, dx: number, dy: number) {
  const b = (await el.boundingBox())!
  await page.mouse.move(b.x + x, b.y + y)
  await page.mouse.down()
  await page.mouse.move(b.x + x + dx, b.y + y + dy, { steps: 10 })
  await page.mouse.up()
}
async function stored(p: Page, kind: string) {
  return p.evaluate(async (kind) => {
    const op = indexedDB.open('BuchApp')
    const d = await new Promise<IDBDatabase>((res) => (op.onsuccess = () => res(op.result)))
    const req = d.transaction('heads').objectStore('heads').index('kind').getAll(kind)
    const rows = await new Promise<any[]>((res) => (req.onsuccess = () => res(req.result)))
    d.close()
    return rows.map((r) => r.versions[0].value)
  }, kind)
}
async function pageNo(p: Page, n: number) {
  await field(p, 'Buchseite').fill(String(n))
  await field(p, 'Buchseite').press('Enter')
  await expect(p.locator('.surface[data-page="' + n + '"]')).toBeInViewport()
}
async function layout(page: Page, value: string) {
  await btn(page, 'Ansicht').click()
  await field(page, 'Layout').selectOption(value)
  await btn(page, 'Fertig').click()
}
async function download(p: Page, name: string) {
  const event = p.waitForEvent('download', { timeout: 15000 })
  await btn(p, name).click()
  return (await event).path()
}
async function report(p: Page, withPages: boolean) {
  await btn(p, 'Drucken und Export').click()
  await field(p, 'Ausgabe').selectOption('notes')
  if (withPages) await field(p, 'Zugehörige Buchseiten hinzufügen').check()
  await btn(p, 'Vorschau erstellen').click()
  await expect(btn(p, 'PDF speichern')).toBeVisible({ timeout: 20000 })
  const file = await download(p, 'PDF speichern')
  const pdf = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  let text = ''
  for (let i = 1; i <= pdf.numPages; i++) {
    const c = await (await pdf.getPage(i)).getTextContent()
    text += c.items.flatMap((x) => ('str' in x ? [x.str] : [])).join(' ')
  }
  const count = pdf.numPages
  await pdf.loadingTask.destroy()
  await btn(p, 'Schließen').click()
  return { text, count }
}
test('Anmerkung in geordneter Sammlung bleibt nach Layoutwechsel und Neustart erhalten', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Sammlungen').click()
  await btn(p, 'Neue Sammlung').click()
  await p.getByPlaceholder('Name der Sammlung').fill('Prüfung')
  await field(p, 'PDF-Seiten').fill('2, 5, 7')
  await btn(p, 'Sammlung öffnen').click()
  await expect(btn(p, 'Prüfung · Zum Original')).toBeVisible()
  await expect(field(p, 'Buchseite')).toHaveValue('2')
  await pageNo(p, 5)
  await btn(p, 'Zeichenwerkzeuge').click()
  await btn(p, 'Stift').click()
  await drag(p, p.locator('.surface[data-page="5"]'), 130, 175, 95, 48)
  await expect.poll(async () => (await stored(p, 'mark')).length).toBe(1)
  const original = (await stored(p, 'mark'))[0]
  expect(original.page).toBe(5)
  await btn(p, 'Prüfung · Zum Original').click()
  for (const kind of ['double', 'cover', 'grid', 'single']) {
    await layout(p, kind)
    await expect(field(p, 'Buchseite')).toHaveValue('5')
    await expect(p.locator('[data-page="5"]')).toBeInViewport()
  }
  await btn(p, 'Ansicht').click()
  await btn(p, 'Rechts drehen').click()
  await field(p, 'Randbeschnitt').selectOption('manual')
  await btn(p, 'Fertig').click()
  await btn(p, 'Vergrößern').click()
  await p.waitForTimeout(850)
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(field(p, 'Buchseite')).toHaveValue('5')
  await expect(p.locator('[data-page="5"]')).toBeInViewport()
  expect((await stored(p, 'mark'))[0]).toEqual(original)
  await expect(p.locator('[data-page="5"] .layer')).toHaveCSS('transform', /matrix\(0, /)
  await expect
    .poll(async () =>
      p.locator('[data-page="5"] .overlay').evaluate((c: HTMLCanvasElement) =>
        c
          .getContext('2d')!
          .getImageData(0, 0, c.width, c.height)
          .data.some((n) => !!n),
      ),
    )
    .toBeTruthy()
})
test('Import, proportionales Ziehen, Verschieben, Drehen und Rückgängig', async ({ page: p }) => {
  await load(p)
  await btn(p, 'Zeichenwerkzeuge').click()
  await btn(p, 'Sticker').click()
  await p.locator('input[accept="image/*"]').setInputFiles('test-results/samples/Siegel.png')
  await btn(p, 'Siegel').click()
  const surface = p.locator('.surface[data-page="1"]')
  await surface.click({ position: { x: 200, y: 270 } })
  const selected = p.getByTestId('selected')
  await expect(selected).toBeVisible()
  const before = (await selected.boundingBox())!
  const handle = selected.locator('.br')
  const b = (await handle.boundingBox())!
  await drag(p, handle, b.width / 2, b.height / 2, 80, 30)
  await expect.poll(async () => (await selected.boundingBox())!.width).toBeGreaterThan(before.width + 55)
  const after = (await selected.boundingBox())!
  expect(after.width / after.height).toBeCloseTo(2, 1)
  await drag(p, selected, after.width / 2, after.height / 2, 30, 30)
  await expect.poll(async () => (await selected.boundingBox())!.x).toBeGreaterThan(after.x + 22)
  await btn(p, 'Drehen').click()
  await expect.poll(async () => (await stored(p, 'mark'))[0].rotation).toBe(15)
  await btn(p, 'Rückgängig').click()
  await expect.poll(async () => (await stored(p, 'mark'))[0].rotation).toBe(0)
  await btn(p, 'Wiederholen').click()
  await expect.poll(async () => (await stored(p, 'mark'))[0].rotation).toBe(15)
})
test('Lange Karte, verborgenes Blatt, gemeinsamer Bericht und ZIP auf frischem Stand', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await btn(p, 'Zeichenwerkzeuge').click()
  await btn(p, 'Kommentar').click()
  await p.locator('.surface[data-page="1"]').click({ position: { x: 164, y: 180 } })
  await field(p, 'Notiztext').fill(
    'Anfang der Karte\n' + 'Lange Notiz mit äöü und Zeilenwechsel.\n'.repeat(112) + 'KARTENENDE',
  )
  await btn(p, 'Kommentar schließen').click()
  await btn(p, 'Schreiben').click()
  await field(p, 'Notizblatt-Text').fill('VERSTECKTES BLATT\nMerksatz für die Prüfung.')
  await btn(p, 'Blatt schließen').click()
  await expect(field(p, 'Notizblatt-Text')).toHaveCount(0)
  await expect.poll(async () => (await stored(p, 'sheet'))[0].text).toContain('VERSTECKTES')
  const notes = await report(p, false)
  expect(notes.count).toBeGreaterThan(3)
  expect(notes.text).toContain('KARTENENDE')
  expect(notes.text).toContain('VERSTECKTES BLATT')
  const full = await report(p, true)
  expect(full.count).toBe(notes.count + 1)
  expect(full.text.match(/Buchseite 1/g)).toHaveLength(1)
  await btn(p, 'Menü').click()
  const path = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  await clean.goto('/')
  await field(clean, 'Sicherungsdatei').setInputFiles(path)
  await expect(clean.locator('.reader')).toBeVisible()
  await btn(clean, 'Schreiben').click()
  await expect(field(clean, 'Notizblatt-Text')).toHaveValue(/VERSTECKTES/)
  await field(clean, 'Notizblatt-Text').fill('Weiterbearbeitet')
  await btn(clean, 'Blatt schließen').click()
  await expect.poll(async () => (await stored(clean, 'sheet'))[0].text).toBe('Weiterbearbeitet')
  await clean.close()
})
test('Lokale OCR, Wortsuche, Treffer und bearbeitbare Verzeichnisvorschläge', async ({ page: p }) => {
  await load(p, 'Scan')
  await btn(p, 'Menü').click()
  await btn(p, 'Lokale OCR').click()
  await field(p, 'Sprache').selectOption('deu')
  await btn(p, 'Fehlende Texte erkennen').click()
  await expect.poll(async () => (await stored(p, 'ocr')).length, { timeout: 50000 }).toBe(3)
  await btn(p, 'Suchen').click()
  const q = p.getByPlaceholder('Buchtext suchen …')
  await q.fill('Blumen')
  await expect(p.locator('.result').first()).toBeVisible()
  await q.press('Enter')
  await expect(p.locator('.hit.target').first()).toBeVisible()
  const scanned = p
    .locator('.words span')
    .filter({ hasText: /Blumen/i })
    .first()
  await scanned.dblclick()
  await btn(p, 'Markieren').click()
  await expect.poll(async () => (await stored(p, 'mark'))[0]?.tool).toBe('marker')
  await btn(p, 'Inhalt').click()
  await btn(p, 'Erstellen & bearbeiten').click()
  await field(p, 'Gedrucktes Verzeichnis auf PDF-Seiten').fill('1')
  await btn(p, 'Verzeichnis erkennen').click()
  await expect(field(p, 'Kapitelname').first()).toBeVisible()
  await field(p, 'Kapitelname').first().fill('Korrigiert')
  await btn(p, 'Kapitel').click()
  await field(p, 'Kapitelname').last().fill('Unterkapitel')
  await btn(p, 'Einrücken').last().click()
  await btn(p, 'Übernehmen').click()
  await expect.poll(async () => (await stored(p, 'toc'))[0].items.at(-1).depth).toBe(1)
})
test('Langes Buch mit Verzeichnis, getrennte Wörter, begrenzte Canvas-Zahl', async ({ page: p }) => {
  await load(p, 'Lang')
  await expect(p.locator('.sidebar')).toContainText('Blumenwiese')
  await btn(p, 'Suchen').click()
  await p.getByPlaceholder('Buchtext suchen …').fill('Blumengarten')
  await expect(p.locator('.result')).toHaveCount(1, { timeout: 16000 })
  await p.locator('.result').click()
  await expect(field(p, 'Buchseite')).toHaveValue('3')
  await btn(p, 'Ende').click()
  await expect(field(p, 'Buchseite')).toHaveValue(process.env.PAGES || '240')
  expect(await p.locator('.surface').count()).toBeLessThan(12)
})

test('Textauswahl, Marker, Buchsuche, Lesezeichen und echte PDF-Ausgabe', async ({ page: p }) => {
  await load(p)
  await pageNo(p, 2)
  const word = p.locator('[data-page="2"] .words span').filter({ hasText: 'Blumenwiese' }).first()
  await word.dblclick()
  await btn(p, 'Markieren').click()
  await expect.poll(async () => (await stored(p, 'mark'))[0]?.tool).toBe('marker')
  await p.keyboard.press('Control+b')
  await expect.poll(async () => (await stored(p, 'bookmark')).length).toBe(1)
  await p.keyboard.press('Control+f')
  await p.getByPlaceholder('Buchtext suchen …').fill('Wiese wachsen')
  await expect(p.locator('.result').first()).toBeVisible()
  await p.getByPlaceholder('Buchtext suchen …').press('Enter')
  await expect(p.locator('.hit.target')).toHaveCount(2)
  const marked = await report(p, false)
  expect(marked.text).toContain('Textmarker')
  expect(marked.text).toContain('Blumenwiese')
  expect(marked.text).not.toContain('Buchseite 2')
  await btn(p, 'Drucken und Export').click()
  await field(p, 'Umfang').selectOption('PDF-Bereich')
  await field(p, 'Druckbereich').fill('2,4')
  await btn(p, 'Vorschau erstellen').click()
  const file = await download(p, 'PDF speichern')
  const pdf = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  expect(pdf.numPages).toBe(2)
  await pdf.loadingTask.destroy()
})
for (const [width, height] of [
  [820, 1180],
  [1180, 820],
]) {
  test('Tablet ' + width + ' · Finger navigiert, synthetischer Stift zeichnet', async ({ browser }) => {
    const p = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true })
    await load(p)
    await expect(p.locator('.sidebar')).toHaveCount(0)
    await btn(p, 'Zeichenwerkzeuge').tap()
    await btn(p, 'Stift').tap()
    const target = p.locator('[data-page="1"]')
    await target.tap({ position: { x: 120, y: 140 } })
    expect(await stored(p, 'mark')).toHaveLength(0)
    const cdp = await p.context().newCDPSession(p)
    const b = (await target.boundingBox())!
    const stylus = {
      pointerType: 'pen' as const,
      x: b.x + 110,
      y: b.y + 130,
      button: 'left' as const,
      clickCount: 1,
      force: 0.5,
    }
    await cdp.send('Input.dispatchMouseEvent', { ...stylus, type: 'mousePressed', buttons: 1 })
    await cdp.send('Input.dispatchMouseEvent', {
      ...stylus,
      type: 'mouseMoved',
      x: stylus.x + 80,
      y: stylus.y + 30,
      buttons: 1,
    })
    await cdp.send('Input.dispatchMouseEvent', {
      ...stylus,
      type: 'mouseReleased',
      x: stylus.x + 80,
      y: stylus.y + 30,
    })
    await expect.poll(async () => (await stored(p, 'mark')).length).toBe(1)
    await btn(p, 'Schreiben').tap()
    await expect(field(p, 'Notizblatt-Text')).toBeVisible()
    const pane = (await p.locator('.sheetPane').boundingBox())!
    if (height > width) expect(pane.width).toBe(width)
    else expect(pane.width).toBeCloseTo(360)
    await p.screenshot({ path: 'test-results/tablet-' + width + '.png' })
    await p.close()
  })
}

test('Ausschnitt, Tabellenübernahme, Bereichs-OCR und wiederholter Trackpad-Zoom', async ({
  page: p,
}) => {
  await load(p)
  await layout(p, 'single')
  await pageNo(p, 4)
  const surface = p.locator('[data-page="4"]')
  await expect(surface.locator('.words')).toContainText('Rose')
  await btn(p, 'Zeichenwerkzeuge').click()
  await btn(p, 'Weitere Werkzeuge').click()
  await btn(p, 'Tabelle').click()
  const b = (await surface.boundingBox())!,
    z = b.width / 595
  await drag(p, surface, 45 * z, 349 * z, 345 * z, 82 * z)
  await p.context().grantPermissions(['clipboard-write', 'clipboard-read'])
  await btn(p, 'Text / Tabelle kopieren').click()
  expect(await p.evaluate(() => navigator.clipboard.readText())).toBe('Rose\tRot\nRose\tRot')
  await btn(p, 'Schließen').click()
  await btn(p, 'Ausschnitt').click()
  await drag(p, surface, 40 * z, 55 * z, 355 * z, 138 * z)
  await btn(p, 'In Notizblatt').click()
  await expect(field(p, 'Notizblatt-Text')).toBeVisible()
  await expect.poll(async () => (await stored(p, 'mark'))[0]?.image).toMatch(/^data:image\/png/)
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Weitere Werkzeuge').click()
  await btn(p, 'OCR-Bereich').click()
  await drag(p, surface, 34 * z, 56 * z, 385 * z, 68 * z)
  await expect(btn(p, 'Als Kapitel hinzufügen')).toBeVisible({ timeout: 30000 })
  await btn(p, 'Auswahl aufheben').click()
  const zoom = () => p.locator('.document').dispatchEvent('wheel', { deltaY: -25, ctrlKey: true })
  await zoom()
  await expect.poll(async () => (await surface.boundingBox())!.width).toBeGreaterThan(b.width * 1.1)
  await zoom()
  await expect.poll(async () => (await surface.boundingBox())!.width).toBeGreaterThan(b.width * 1.4)
})

test('PDF-Kommentare nach Autor gruppieren, suchen und zum Anker springen', async ({ page: p }) => {
  await load(p)
  await btn(p, 'Notizen').click()
  await field(p, 'Anmerkungen im PDF').check()
  const grouped = p.locator('section.entry').filter({ hasText: 'Mira' })
  await expect(grouped.getByRole('button')).toHaveCount(2)
  await p.getByPlaceholder('Notizen durchsuchen …').fill('Hinweis 3')
  await expect(grouped.getByRole('button')).toHaveCount(1)
  await grouped.getByRole('button').click()
  await expect(field(p, 'Buchseite')).toHaveValue('5')
})

test('Langer Bildscan mit Textebene und Stickerbibliothek in einem zweiten Tablet-Profil', async ({
  page: p,
  browser,
}) => {
  await load(p, 'LangScan')
  await expect(p.locator('[data-page="1"] .words')).toContainText('Inhaltsverzeichnis')
  await btn(p, 'Ende').click()
  const last = process.env.PAGES || '240'
  await expect(field(p, 'Buchseite')).toHaveValue(last)
  await expect(p.locator('[data-page="' + last + '"] .words')).toContainText('Beispielseite ' + last)
  await btn(p, 'Zeichenwerkzeuge').click()
  await btn(p, 'Sticker').click()
  await p.locator('input[accept="image/*"]').setInputFiles('test-results/samples/Siegel.png')
  await expect(btn(p, 'Siegel')).toBeVisible()
  await btn(p, 'Menü').click()
  const path = await download(p, 'ZIP-Sicherung')
  const tablet = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: true,
  })
  await tablet.goto('/')
  await field(tablet, 'Sicherungsdatei').setInputFiles(path)
  await expect(field(tablet, 'Buchseite')).toHaveValue(last, { timeout: 16000 })
  const surface = tablet.locator('[data-page="' + last + '"]')
  await expect(surface.locator('.words')).toContainText('Beispielseite ' + last)
  await btn(tablet, 'Sticker').tap()
  await btn(tablet, 'Siegel').tap()
  await surface.tap({ position: { x: 230, y: 380 } })
  await expect(tablet.getByTestId('selected')).toBeVisible()
  await expect.poll(async () => (await stored(tablet, 'mark'))[0]?.page).toBe(+last)
  await tablet.close()
})
