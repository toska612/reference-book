import { expect, test, type Page, type Locator } from '@playwright/test'
import { btn, load, stored, field, report, download, collect, drag, pageNo } from './reader'

test('Die drei Übersichten filtern zuerst Bücher und dann die Einträge des gewählten Buchs', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Lesezeichen hinzufügen').click()
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Schlüsselblumen')
  await btn(p, 'Blatt schließen').click()
  await collect(p, 'Anfang', [1, 3])
  await btn(p, 'Bibliothek').click()
  await field(p, 'PDF-Datei').setInputFiles('test-results/samples/Lang.pdf')
  await expect(p.locator('.reader')).toBeVisible()
  await btn(p, 'Bibliothek').click()
  for (const category of ['Sammlungen', 'Lesezeichen', 'Notizen']) {
    await btn(p, category).click()
    await expect(p.locator('.sectionArt')).toBeVisible()
    const books = p.locator('.cards .book')
    await expect(books).toHaveCount(2)
    await expect(p.locator('.libraryEntry')).toHaveCount(0)
    const empty = books.filter({ hasText: 'Lang' })
    await expect(empty.locator('.bookCount')).toHaveText(/^0 /)
    await empty.click()
    await expect(p.locator('.emptySlot')).toContainText('in diesem Buch')
    await btn(p, 'Alle Bücher').click()
    await field(p, 'Bibliothek durchsuchen').fill('text')
    await expect(books).toHaveCount(1)
    await expect(books.locator('.bookCount')).toHaveText(/^1 /)
    await books.click()
    await expect(p.locator('.libraryEntry')).toHaveCount(1)
    await expect(p.locator('.sectionBanner')).toContainText('Text')
    await expect(field(p, 'Bibliothek durchsuchen')).toHaveValue('')
  }
})

test('Freitext in der Leiste und die Blattschrift bleiben in Bericht und Sicherung erhalten', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await expect(btn(p, 'Rechteck')).toHaveCount(0)
  await btn(p, 'Weitere Werkzeuge').click()
  await expect(btn(p, 'Rechteck')).toBeVisible()
  await btn(p, 'Schließen').click()
  await btn(p, 'Freitext').click()
  await field(p, 'Schrift').selectOption('Caveat')
  await p.locator('[data-page="1"]').click({ position: { x: 140, y: 175 } })
  await expect(field(p, 'Notiztext')).toHaveCSS('font-family', /Caveat/)
  await field(p, 'Notiztext').fill('Wiesenrand')
  await btn(p, 'Kommentar schließen').click()
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Die Wiese blüht.')
  await btn(p, 'Papier und Schrift').click()
  await field(p, 'Schrift').selectOption('Dancing Script')
  await expect(field(p, 'Notizblatt-Text')).toHaveCSS('font-family', /Dancing Script/)
  await field(p, 'Notizblatt-Text').press('End')
  await field(p, 'Notizblatt-Text').pressSequentially(' Juni')
  await btn(p, 'Blatt schließen').click()
  await expect
    .poll(async () => (await stored(p, 'sheet'))[0])
    .toMatchObject({ text: 'Die Wiese blüht. Juni', font: 'Dancing Script' })
  const result = await report(p, false)
  expect(result.text).toContain('Wiesenrand')
  expect(result.text.replaceAll(' ', '')).toContain('DieWieseblüht.Juni')
  await btn(p, 'Menü').click()
  const zip = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  await clean.goto('/')
  await field(clean, 'Sicherungsdatei').setInputFiles(zip)
  await expect(clean.locator('.reader')).toBeVisible()
  await btn(clean, 'Notizblatt').click()
  await expect(field(clean, 'Notizblatt-Text')).toHaveValue('Die Wiese blüht. Juni')
  await expect(field(clean, 'Notizblatt-Text')).toHaveCSS('font-family', /Dancing Script/)
  expect((await stored(clean, 'mark'))[0]).toMatchObject({
    tool: 'free',
    text: 'Wiesenrand',
    font: 'Caveat',
  })
  await clean.close()
})

test('Lesetext nutzt die Sammlung, merkt sich die Schrift und wechselt zur gleichen Originalseite', async ({
  page: p,
}) => {
  await load(p)
  await collect(p, 'Garten', [2, 5])
  await btn(p, 'Lesetext').click()
  await expect(p.locator('.flowBody')).toContainText('Blumenwiese')
  await field(p, 'Leseschrift').selectOption('Cormorant Garamond')
  await field(p, 'Schriftgröße').selectOption('27')
  await field(p, 'Zeilenabstand').selectOption('2.0')
  await field(p, 'Hintergrund').selectOption('Salbei')
  await expect(p.locator('.flowBody')).toHaveCSS('line-height', '54px')
  await btn(p, 'Nächste Seite').click()
  await expect(p.locator('.textSource')).toContainText('PDF 5')
  await expect(p.locator('.flowBody')).toContainText('Rosengarten')
  await btn(p, 'Lesetext').click()
  await expect(p.locator('[data-page="5"]')).toBeInViewport()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(field(p, 'Buchseite')).toHaveValue('5')
  await expect(btn(p, 'Garten · Zum Original')).toBeVisible()
  await btn(p, 'Lesetext').click()
  await expect(field(p, 'Leseschrift')).toHaveValue('Cormorant Garamond')
  await expect(field(p, 'Hintergrund')).toHaveValue('Salbei')
  await expect(p.locator('.flowBody')).toHaveCSS('line-height', '54px')
  await btn(p, 'Lesetext zurücksetzen').click()
  await expect(field(p, 'Leseschrift')).toHaveValue('Lora')
  await btn(p, 'Lesen').click()
  await expect(p.locator('[data-page="5"]')).toBeInViewport()
})

test('Scan direkt im Lesetext lokal erkennen, danach zur PDF und zurück', async ({ page: p }) => {
  await load(p, 'Scan')
  await pageNo(p, 2)
  await btn(p, 'Lesetext').click()
  await btn(p, 'Text dieser Seite erkennen').click()
  await expect(p.locator('.flowBody')).toContainText(/Blumen/i, { timeout: 35000 })
  await expect(p.locator('.textSource')).toContainText('OCR 2')
  await btn(p, 'Originalseite').click()
  await expect(p.locator('[data-page="2"]')).toBeInViewport()
  await btn(p, 'Lesetext').click()
  await expect(p.locator('.flowBody')).toContainText(/Blumen/i)
  expect(await stored(p, 'ocr')).toHaveLength(1)
})

async function handwrite(p: Page, paper: Locator) {
  // Eight real pointer strokes. No mocked OCR or prefilled recognition result.
  const b = (await paper.boundingBox())!
  const x = b.x + 53,
    y = b.y + 68
  const tracks = [
    [
      [4, 1],
      [3, 40],
    ],
    [
      [5, 18],
      [26, 18],
    ],
    [
      [27, 1],
      [26, 40],
    ],
    [
      [37, 40],
      [52, 1],
      [68, 40],
    ],
    [
      [43, 26],
      [63, 26],
    ],
    [
      [78, 1],
      [78, 40],
      [101, 40],
    ],
    [
      [111, 1],
      [111, 40],
      [134, 40],
    ],
    Array.from({ length: 19 }, (_, i) => [
      159 - 16 * Math.cos((i * Math.PI) / 9),
      20 + 20 * Math.sin((i * Math.PI) / 9),
    ]),
  ]
  for (const [start, ...rest] of tracks) {
    await p.mouse.move(x + start[0], y + start[1])
    await p.mouse.down()
    for (const [a, b] of rest) await p.mouse.move(x + a, y + b, { steps: 4 })
    await p.mouse.up()
  }
  await expect.poll(() => stored(p, 'mark')).toHaveLength(tracks.length)
  await btn(p, 'Weitere Werkzeuge').click()
  await btn(p, 'Handschrift erkennen').click()
  await drag(p, paper, 34, 52, 219, 75)
  await expect(field(p, 'Erkannter Text')).toHaveValue('HALLO')
}

test('Füller und Glättung, Erkennung im Buch mit Korrektur, Abbrechen und gemeinsamem Undo/Redo', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Stift').click()
  await field(p, 'Schreibgerät').selectOption('Füller')
  await btn(p, 'Werkzeug einstellen').click()
  await field(p, 'Glättung').fill('55')
  await btn(p, 'Übernehmen').click()
  const paper = p.locator('[data-page="1"]')
  await handwrite(p, paper)
  await field(p, 'Erkannter Text').fill('Meine Korrektur')
  await field(p, 'Erkennung').selectOption('digits')
  await expect(field(p, 'Erkannter Text')).toHaveValue(/^\d{5}$/)
  await field(p, 'Erkennung').selectOption('ocr')
  await expect(field(p, 'Erkannter Text')).toBeEnabled({ timeout: 30000 })
  await expect(p.locator('dialog [role="status"]')).toContainText('Prüfe den Vorschlag')
  await field(p, 'Erkennung').selectOption('mixed')
  await expect(field(p, 'Erkannter Text')).toHaveValue('Meine Korrektur')
  await btn(p, 'Abbrechen').click()
  const before = await stored(p, 'mark')
  expect(before).toHaveLength(8)
  for (const entry of before)
    expect(entry).toMatchObject({ penKind: 'Füller', smoothing: 55, tool: 'pen' })
  await drag(p, paper, 34, 52, 219, 75)
  await expect(field(p, 'Erkannter Text')).toHaveValue('HALLO')
  await field(p, 'Erkannter Text').fill('Hallo!')
  await field(p, 'Schrift').selectOption('Playfair Display')
  await btn(p, 'Als Freitext übernehmen').click()
  await expect(p.getByTestId('selected')).toBeVisible()
  const converted = await stored(p, 'mark')
  expect(converted).toHaveLength(1)
  expect(converted[0]).toMatchObject({ page: 1, tool: 'free', text: 'Hallo!', font: 'Playfair Display' })
  await btn(p, 'Rückgängig').click()
  await expect.poll(() => stored(p, 'mark')).toEqual(before)
  await btn(p, 'Wiederholen').click()
  await expect.poll(() => stored(p, 'mark')).toEqual(converted)
  await btn(p, 'Lesetext').click()
  await expect(p.locator('.flowBody')).toContainText('Blumenwiese')
  await expect(p.locator('.flowBody')).not.toContainText('Hallo!')
})

test('Notizblatt behält auf Wunsch die ursprünglichen Stiftstriche neben dem erkannten Text', async ({
  page: p,
  browser,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Eigene Notiz')
  await p.locator('.sheetPane').getByRole('button', { name: 'Stift', exact: true }).click()
  await field(p, 'Schreibgerät').selectOption('Kalligrafiestift')
  await handwrite(p, p.locator('[data-sheet]'))
  await field(p, 'Ausgewählte Striche durch Text ersetzen').uncheck()
  await btn(p, 'Als Freitext übernehmen').click()
  await expect.poll(() => stored(p, 'mark')).toHaveLength(9)
  const rows = await stored(p, 'mark')
  expect(rows.every((row) => row.sheet === rows[0].sheet && !!row.sheet)).toBe(true)
  expect(rows.filter((row) => row.penKind === 'Kalligrafiestift')).toHaveLength(8)
  expect(rows.find((row) => row.tool === 'free').text).toBe('HALLO')
  await btn(p, 'Blatt schließen').click()
  const result = await report(p, false)
  expect(result.text).toContain('HALLO')
  expect(result.text).toContain('Eigene Notiz')
  await btn(p, 'Menü').click()
  const zip = await download(p, 'ZIP-Sicherung')
  const clean = await browser.newPage()
  await clean.goto('/')
  await field(clean, 'Sicherungsdatei').setInputFiles(zip)
  await expect(clean.locator('.reader')).toBeVisible()
  expect(await stored(clean, 'mark')).toEqual(rows)
  await clean.close()
})

test('Textfeld und Randkommentar können unabhängig nachträglich eine Schrift bekommen', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  for (const [label, font, x] of [
    ['Textfeld', 'Playfair Display', 140],
    ['Kommentar', 'Cormorant Garamond', 250],
  ] as const) {
    await btn(p, label).click()
    await p.locator('[data-page="1"]').click({ position: { x, y: 200 } })
    await field(p, 'Notiztext').fill('Meine Blumenwiese')
    await btn(p, 'Kartengestaltung').click()
    await p.locator('dialog').getByLabel('Schrift', { exact: true }).selectOption(font)
    await btn(p, 'Übernehmen').click()
    await expect(field(p, 'Notiztext')).toHaveCSS('font-family', new RegExp(font))
    await btn(p, 'Kommentar schließen').click()
  }
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(p.locator('[data-page="1"]')).toBeVisible()
  const entries = await stored(p, 'mark')
  expect(entries.find((m) => m.tool === 'text')).toMatchObject({
    font: 'Playfair Display',
    text: 'Meine Blumenwiese',
  })
  expect(entries.find((m) => m.tool === 'comment')).toMatchObject({
    font: 'Cormorant Garamond',
    text: 'Meine Blumenwiese',
  })
  const result = await report(p, false)
  expect(result.text.replaceAll(' ', '').match(/MeineBlumenwiese/g)).toHaveLength(2)
})

test('Tablet zeigt Freitext, Stiftoptionen und Lesetext ohne seitliches Schieben', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    isMobile: true,
    hasTouch: true,
  })
  await load(p)
  await btn(p, 'Bearbeiten').tap()
  for (const name of ['Freitext', 'Stift', 'Handschrift erkennen']) {
    if (name === 'Handschrift erkennen') await btn(p, 'Weitere Werkzeuge').tap()
    await btn(p, name).tap()
    expect(await p.locator('.toolbar').evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBe(0)
  }
  await btn(p, 'Lesetext').tap()
  await expect(p.locator('.flowBody')).toBeVisible()
  expect(await p.locator('.readingControls').evaluate((bar) => bar.scrollWidth - bar.clientWidth)).toBe(
    0,
  )
  await btn(p, 'Originalseite').tap()
  await expect(p.locator('[data-page="1"]')).toBeInViewport()
  await p.close()
})

test('Auf einer gedrehten Buchseite bleibt der erkannte Freitext in Schreibrichtung', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Ansicht').click()
  await btn(p, 'Rechts drehen').click()
  await field(p, 'Randbeschnitt').selectOption('manual')
  await btn(p, 'Fertig').click()
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Stift').click()
  await field(p, 'Schreibgerät').selectOption('Bleistift')
  const paper = p.locator('[data-page="1"]')
  await expect
    .poll(() =>
      paper.locator('.layer').evaluate((el) => {
        const m = new DOMMatrix(getComputedStyle(el).transform)
        return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI)
      }),
    )
    .toBe(90)
  await handwrite(p, paper)
  await btn(p, 'Als Freitext übernehmen').click()
  await expect(p.getByTestId('selected')).toBeVisible()
  expect((await stored(p, 'mark'))[0]).toMatchObject({
    tool: 'free',
    page: 1,
    rotation: 270,
    text: 'HALLO',
  })
  await btn(p, 'Rückgängig').click()
  await expect.poll(() => stored(p, 'mark')).toHaveLength(8)
})
