import { test, expect, type Page } from '@playwright/test'
import { btn, field, load, report, stored, drag, download } from './reader'
import { readFile } from 'node:fs/promises'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

// Headless Chromium normally hides the scrollbars, masking changes to the available paper width.
test.use({
  launchOptions: async ({ launchOptions }, use) => {
    await use({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] })
  },
})

const paper = (p: Page) => p.locator('.sheetBody')
const sheet = (p: Page) => p.locator('.sheetPane .surface')
const editor = (p: Page) => field(p, 'Notizblatt-Text')
const type = (p: Page) =>
  p.locator('.sheetPane').getByRole('button', { name: 'Text', exact: true }).click()
async function dimensions(p: Page) {
  return p.locator('.sheetPane').evaluate((pane) => {
    const rect = (css: string) => pane.querySelector(css)!.getBoundingClientRect()
    const center = (r: DOMRect) => r.x + r.width / 2
    const paper = rect('.surface')
    return {
      title: Math.abs(center(rect('.title')) - center(paper)),
      tools: Math.abs(
        (rect('.sheetTools button:first-child').left + rect('.sheetTools button:nth-child(2)').right) /
          2 -
          center(paper),
      ),
      bar: Math.abs(rect('.sheetBar').width - paper.width),
      left: paper.left,
    }
  })
}

test('Seitliches Notizblatt bleibt an der Scrollgrenze ruhig, auch nach dem Verkleinern', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1463, height: 898 })
  await load(p)
  await btn(p, 'Notizblatt').click()
  await editor(p).fill('Meine Notiz')
  await drag(p, p.locator('.sheetPane .grip'), 8, 80, -20, 0)
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Notizblatt').click()

  async function stableWidth() {
    const frames = await paper(p).evaluate(async (body) => {
      const sheet = body.querySelector('.surface')!
      const frames = []
      for (let i = 0; i < 20; i++) {
        await new Promise(requestAnimationFrame)
        if (i < 4) continue // Allow the initial resize and render to settle.
        const { x, y, width, height } = sheet.getBoundingClientRect()
        frames.push({ x, y, width, height, overflow: body.scrollWidth - body.clientWidth })
      }
      return frames
    })
    expect(frames[0].overflow).toBe(0)
    for (const frame of frames) expect(frame).toEqual(frames[0])
    return frames[0].width
  }

  const width = await stableWidth()
  await btn(p, 'Notizblatt vergrößern').click()
  await expect(sheet(p)).toBeVisible()
  await btn(p, 'Notizblatt verkleinern').click()
  expect(await stableWidth()).toBe(width)
  await btn(p, 'Blatt verlängern').click()
  await expect.poll(() => paper(p).evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await stableWidth()).toBe(width)
  await expect(editor(p)).toHaveValue('Meine Notiz')
})

test('Großes Blatt zentriert Titel und Werkzeuge. Text, Papier und Sticker scrollen zusammen', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1912, height: 904 })
  await load(p)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Blatttitel').fill('Wikis Corner')
  await editor(p).fill('Erste Zeile\n\n' + 'Feldnotiz\n'.repeat(14) + 'Unter dem Bild')
  await btn(p, 'Sticker').click()
  await btn(p, 'Schleife').click()
  await sheet(p).click({ position: { x: 140, y: 138 } })
  await expect(sheet(p).locator('.handle.br')).toBeVisible()
  await drag(p, sheet(p).locator('.handle.br'), 9, 9, 65, 58)
  await btn(p, 'Auswahl aufheben').click()
  await type(p)
  const saved = await stored(p, 'mark')
  await btn(p, 'Notizblatt vergrößern').click()
  for (const width of [1912, 1280]) {
    await p.setViewportSize({ width, height: 904 })
    await expect
      .poll(async () => {
        const { title, tools, bar } = await dimensions(p)
        return Math.max(title, tools, bar)
      })
      .toBeLessThan(3)
    const panel = (await p.locator('.sidebar').boundingBox())!
    expect((await dimensions(p)).left).toBeGreaterThanOrEqual(panel.x + panel.width)
  }
  await btn(p, 'Seitenleiste schließen').click()
  const originalHeight = (await sheet(p).boundingBox())!.height
  await editor(p).focus()
  await editor(p).press('Control+End')
  for (let n = 0; n < 27; n++) await editor(p).press('Enter')
  await expect
    .poll(async () => (await sheet(p).boundingBox())!.height)
    .toBeGreaterThan(originalHeight * 1.9)
  await expect.poll(() => paper(p).evaluate((el) => el.scrollTop)).toBeGreaterThan(500)
  expect(await editor(p).evaluate((el) => el.scrollTop)).toBe(0)
  await editor(p).blur()
  await paper(p).evaluate((el) => {
    el.scrollTop = 0
  })
  await paper(p).hover()
  await p.mouse.wheel(0, 240)
  await expect.poll(() => paper(p).evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(239)
  await expect(editor(p)).toHaveJSProperty('scrollTop', 0)
  const before = await paper(p).screenshot()
  await btn(p, 'Auswahl').click()
  await expect(editor(p)).toHaveJSProperty('readOnly', true)
  const after = await paper(p).screenshot()
  expect(before.equals(after)).toBe(true)
  await type(p)
  await expect(editor(p)).toHaveJSProperty('scrollTop', 0)
  expect(await stored(p, 'mark')).toEqual(saved)
  await btn(p, 'Notizblatt verkleinern').click()
  const pdf = await report(p, false)
  expect(pdf.count).toBe(1)
  expect(pdf.text).toContain('Unter dem Bild')
  expect(pdf.text).not.toContain('Fortsetzung')
  expect((await stored(p, 'sheet'))[0].text.endsWith('\n'.repeat(27))).toBe(true)
})

test('Blatt manuell verlängern, unten zeichnen und Sticker nach Neustart und im Export wiederfinden', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  await editor(p).fill('Oben')
  const h = (await sheet(p).boundingBox())!.height
  await btn(p, 'Blatt verlängern').click()
  await expect.poll(async () => (await sheet(p).boundingBox())!.height).toBeCloseTo(2 * h, 0)
  await btn(p, 'Leeren Abschnitt entfernen').click()
  await expect.poll(async () => (await sheet(p).boundingBox())!.height).toBeCloseTo(h, 0)
  await btn(p, 'Blatt verlängern').click()
  await expect.poll(() => stored(p, 'sheet')).toMatchObject([{ sections: 2 }])
  await btn(p, 'Sticker').click()
  await btn(p, 'Herzsiegel').click()
  await sheet(p).click({ position: { x: 80, y: h + 95 } })
  await btn(p, 'Auswahl aufheben').click()
  await p.locator('.sheetPane').getByRole('button', { name: 'Stift', exact: true }).click()
  await drag(p, sheet(p), 90, h + 168, 90, 35)
  await expect.poll(() => stored(p, 'mark')).toHaveLength(2)
  const objects = await stored(p, 'mark')
  expect(objects.every((m) => m.y > 842 && m.sheet)).toBe(true)
  await expect(btn(p, 'Leeren Abschnitt entfernen')).toHaveCount(0)
  await btn(p, 'Blatt verlängern').click()
  await expect.poll(() => stored(p, 'sheet')).toMatchObject([{ sections: 3 }])
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Notizblatt').click()
  await expect.poll(async () => (await sheet(p).boundingBox())!.height).toBeCloseTo(h * 3, 0)
  expect(await stored(p, 'mark')).toEqual(objects)
  await btn(p, 'Drucken und Export').click()
  await field(p, 'Ausgabe').selectOption('notes')
  await btn(p, 'Vorschau erstellen').click()
  await expect(btn(p, 'PDF speichern')).toBeVisible({ timeout: 20000 })
  const file = await download(p, 'PDF speichern')
  const pdf = await getDocument({ data: new Uint8Array(await readFile(file)) }).promise
  expect(pdf.numPages).toBe(2)
  const second = await pdf.getPage(2)
  const content = await second.getTextContent()
  expect(content.items.flatMap((x) => ('str' in x ? [x.str] : [])).join(' ')).toContain('Fortsetzung')
  const ops = await second.getOperatorList()
  const i = ops.fnArray.lastIndexOf(OPS.paintImageXObject)
  expect(i).toBeGreaterThanOrEqual(0)
  const img = await new Promise<{ data: Uint8Array }>((res) => second.objs.get(ops.argsArray[i][0], res))
  expect(img.data.some((value) => value < 160)).toBe(true)
  await pdf.loadingTask.destroy()
})

test('Stickersortierung merkt sich die Importreihenfolge trotz Bearbeitung, Favorit und Neustart', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  const order = field(p, 'Sortierung')
  const names = p.locator('.stickers > div > button > span')
  const source = await readFile('test-results/samples/Siegel.png')
  for (const name of ['Zimt', 'Anis', 'Mohn']) {
    await p
      .locator('input[accept="image/*"]')
      .setInputFiles({ name: name + '.png', mimeType: 'image/png', buffer: source })
    await expect(btn(p, name)).toBeVisible()
  }
  await order.selectOption({ label: 'Neueste zuerst' })
  await expect(names.first()).toHaveText('Mohn')
  await field(p, 'Set').selectOption('Eigene')
  await expect(names).toHaveText(['Mohn', 'Anis', 'Zimt'])
  await btn(p, 'Zimt').locator('..').getByRole('button', { name: 'Favorit' }).click()
  await btn(p, 'Anis').locator('..').getByRole('button', { name: 'Name und Set' }).click()
  await field(p, 'Name').fill('Vanille')
  await btn(p, 'Speichern').click()
  await expect(names).toHaveText(['Mohn', 'Vanille', 'Zimt'])
  await order.selectOption({ label: 'Älteste zuerst' })
  await expect(names).toHaveText(['Zimt', 'Vanille', 'Mohn'])
  await order.selectOption({ label: 'Name (A–Z)' })
  await expect(names).toHaveText(['Mohn', 'Vanille', 'Zimt'])
  await order.selectOption({ label: 'Neueste zuerst' })
  await p.getByPlaceholder('Sticker durchsuchen …').fill('m')
  await expect(names).toHaveText(['Mohn', 'Zimt'])
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Sticker').click()
  await expect(order).toHaveValue('newest')
  await expect(names.first()).toHaveText('Mohn')
  await field(p, 'Set').selectOption('Favoriten')
  await expect(names).toHaveText(['Zimt'])
})

test('Auf dem Tablet angetippte Zeile der Verlängerung wird erst beim Tippen gespeichert', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    await load(p)
    await btn(p, 'Notizblatt').tap()
    await editor(p).fill('Erste Zeile')
    await btn(p, 'Notizblatt vergrößern').tap()
    await expect.poll(async () => (await dimensions(p)).tools).toBeLessThan(3)
    const h = (await sheet(p).boundingBox())!.height
    await btn(p, 'Blatt verlängern').tap()
    await expect.poll(() => stored(p, 'sheet')).toMatchObject([{ sections: 2, text: 'Erste Zeile' }])
    await expect.poll(() => paper(p).evaluate((el) => el.scrollTop)).toBeGreaterThan(h * 0.6)
    const tap = () => editor(p).tap({ position: { x: 120, y: h + 165 } })
    await tap()
    await editor(p).blur()
    expect(await stored(p, 'sheet')).toMatchObject([{ text: 'Erste Zeile' }])
    await tap()
    await p.keyboard.insertText('Zweite Hälfte')
    await editor(p).blur()
    await expect
      .poll(async () => (await stored(p, 'sheet'))[0].text)
      .toMatch(/^Erste Zeile\n{34,}Zweite Hälfte$/)
    await expect(editor(p)).toHaveJSProperty('scrollTop', 0)
    await btn(p, 'Notizblatt verkleinern').tap()
    const pdf = await report(p, false)
    expect(pdf.count).toBe(2)
    expect(pdf.text).toContain('Zweite Hälfte')
  } finally {
    await p.close()
  }
})
