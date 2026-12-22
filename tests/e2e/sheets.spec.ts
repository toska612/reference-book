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
      titleGap: rect('.sheetTools').left - rect('.title').right,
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

test('Im Vollbild bleibt nur eine Zeile mit Titel, Werkzeugen und Fensteraktionen', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  const pane = p.locator('.sheetPane')
  const link = pane.getByRole('button', { name: /Zur Buchstelle/ })
  const remove = btn(p, 'Notizblatt löschen')
  await expect(link).toBeVisible()
  await expect(remove).toBeVisible()
  await btn(p, 'Notizblatt vergrößern').click()
  await expect(link).toHaveCount(0)
  await expect(remove).toHaveCount(0)
  const title = field(p, 'Blatttitel')
  await title.fill('Sommer auf der Wiese')
  await title.blur()
  for (const width of [1440, 820, 540]) {
    await p.setViewportSize({ width, height: 900 })
    const buttons = pane.locator('.sheetBar button, .sheetBar input')
    const boxes = await buttons.evaluateAll((list) =>
      list.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { name: el.getAttribute('aria-label'), left: x, right: x + width, mid: y + height / 2 }
      }),
    )
    expect(boxes.map((b) => b.name)).toEqual([
      'Papier und Schrift',
      'Blatttitel',
      'Text',
      'Stift',
      'Notizblatt zu Sammlungen hinzufügen oder entfernen',
      'Weiteres Blatt',
      'Notizblatt verkleinern',
      'Blatt schließen',
    ])
    for (const [i, b] of boxes.entries()) {
      expect(Math.abs(b.mid - boxes[0].mid)).toBeLessThan(1)
      expect(b.left).toBeGreaterThanOrEqual(i ? boxes[i - 1].right : 0)
      expect(b.right).toBeLessThanOrEqual(width)
    }
  }
  await btn(p, 'Notizblatt verkleinern').click()
  await expect(title).toHaveValue('Sommer auf der Wiese')
  await expect(link).toBeVisible()
  await expect(remove).toBeVisible()
})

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

test('Im Vollbild zoomt nur das Notizblatt und die PDF behält Zoom und Ausschnitt', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  await editor(p).fill('Die Schriftgröße bleibt erhalten.')
  const footer = p.locator('footer')
  const slider = footer.getByRole('slider', { name: 'Notizblatt-Zoom' })
  const pdfPlus = footer.getByRole('button', { name: 'Vergrößern', exact: true })
  const pdf = p.locator('.document')
  const view = () =>
    pdf.evaluate((el) => ({
      width: el.querySelector('.surface')!.getBoundingClientRect().width,
      x: el.scrollLeft,
      y: el.scrollTop,
    }))
  const width = async () => (await sheet(p).boundingBox())!.width
  await pdfPlus.click()
  await expect.poll(() => pdf.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(40)
  await pdf.evaluate((el) => {
    el.scrollLeft = 35
    el.scrollTop = 90
  })
  const before = await view()
  const side = await width()
  const percent = await btn(p, 'Zoom').innerText()
  await btn(p, 'Notizblatt vergrößern').click()
  await expect(pdfPlus).toHaveCount(0)
  await expect(btn(p, 'Zoom')).toHaveCount(0)
  await expect(slider).toHaveValue('155')
  await btn(p, 'Notizblatt heranzoomen').click()
  await expect(slider).toHaveValue('165')
  await expect.poll(width).toBeCloseTo(595 * 1.65, 0)
  await btn(p, 'Notizblatt herauszoomen').click()
  await expect(slider).toHaveValue('155')
  await slider.fill('300')
  await expect.poll(width).toBeCloseTo(1785, 0)
  await expect(btn(p, 'Notizblatt heranzoomen')).toBeDisabled()
  expect((await dimensions(p)).titleGap).toBeCloseTo(4)
  await slider.fill('40')
  await expect.poll(width).toBeCloseTo(238, 0)
  await expect(btn(p, 'Notizblatt herauszoomen')).toBeDisabled()
  expect((await dimensions(p)).tools).toBeLessThan(2)
  await btn(p, 'Notizblatt-Zoom zurücksetzen').click()
  await expect(slider).toHaveValue('155')
  await editor(p).press('Control+=')
  await expect(slider).toHaveValue('165')
  await editor(p).press('Control+0')
  await expect(slider).toHaveValue('155')
  await slider.fill('240')
  await paper(p).dispatchEvent('wheel', { ctrlKey: true, deltaY: -10, clientX: 600, clientY: 400 })
  await expect(slider).toHaveValue('260')
  await expect.poll(width).toBeCloseTo(595 * 2.6, 0)
  expect(await view()).toEqual(before)
  await btn(p, 'Notizblatt verkleinern').click()
  await expect(slider).toHaveCount(0)
  await expect.poll(width).toBeCloseTo(side, 0)
  await expect(btn(p, 'Zoom')).toHaveText(percent)
  expect(await view()).toEqual(before)
  await btn(p, 'Notizblatt vergrößern').click()
  await expect(slider).toHaveValue('260')
  await btn(p, 'Blatt schließen').click()
  await expect(pdfPlus).toBeVisible()
  await expect(slider).toHaveCount(0)
  expect(await stored(p, 'sheet')).toMatchObject([{ text: 'Die Schriftgröße bleibt erhalten.' }])
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Notizblatt').click()
  await expect(slider).toHaveCount(0)
  await btn(p, 'Notizblatt vergrößern').click()
  await expect(slider).toHaveValue('260')
  await btn(p, 'Notizblatt-Zoom zurücksetzen').click()
  await expect(slider).toHaveValue('155')
  await expect(editor(p)).toHaveValue('Die Schriftgröße bleibt erhalten.')
})

test('Tablet steuert den Blattzoom mit zwei Fingern und der Fußleiste', async ({ browser }) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    await load(p)
    await btn(p, 'Notizblatt').tap()
    await btn(p, 'Notizblatt vergrößern').tap()
    const slider = field(p, 'Notizblatt-Zoom')
    await expect(slider).toBeInViewport()
    await expect(btn(p, 'Notizblatt-Zoom zurücksetzen')).toBeInViewport({ ratio: 1 })
    await slider.fill('100')
    const touch = await p.context().newCDPSession(p)
    const points = (d: number) => [
      { x: 410 - d, y: 500 },
      { x: 410 + d, y: 500 },
    ]
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(60) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(120) })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(slider).toHaveValue('200')
    await btn(p, 'Notizblatt herauszoomen').tap()
    await expect(slider).toHaveValue('190')
    await btn(p, 'Notizblatt-Zoom zurücksetzen').tap()
    await expect.poll(async () => (await sheet(p).boundingBox())!.width).toBeLessThan(820)
    await expect(editor(p)).toHaveValue('')
    await expect.poll(() => stored(p, 'mark')).toHaveLength(0)
  } finally {
    await p.close()
  }
})

test('Großes Blatt zentriert die Werkzeuge. Text, Papier und Sticker scrollen zusammen', async ({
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
        const { titleGap, tools, bar } = await dimensions(p)
        return Math.max(Math.abs(titleGap - 4), tools, bar)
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

test('Linksklick setzt die Schreibmarke auf dem ersten Blatt neben und unter Zeichnungen und Stickern', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  await editor(p).fill('Anfang')
  await btn(p, 'Sticker').click()
  await btn(p, 'Schleife').click()
  await sheet(p).click({ position: { x: 85, y: 97 } })
  await btn(p, 'Auswahl aufheben').click()
  await p.locator('.sheetTools').getByRole('button', { name: 'Stift' }).click()
  await drag(p, sheet(p), 50, 130, 105, 17)
  await expect.poll(() => stored(p, 'mark')).toHaveLength(2)
  const objects = await stored(p, 'mark')
  await type(p)
  const place = async (x: number, y: number) => {
    const scale = (await sheet(p).boundingBox())!.width / 595
    await editor(p).click({ position: { x: x * scale, y: y * scale } })
    await expect(editor(p)).toBeFocused()
  }
  await place(260, 200)
  await editor(p).blur()
  await expect(editor(p)).toHaveValue('Anfang')
  expect(await stored(p, 'sheet')).toMatchObject([{ text: 'Anfang' }])
  await place(260, 200)
  await editor(p).press('Backspace')
  await editor(p).blur()
  await expect(editor(p)).toHaveValue('Anfang')
  await place(300, 240)
  await editor(p).press('Control+Home')
  await editor(p).press('Shift+End')
  await p.keyboard.type('Titel')
  await expect(editor(p)).toHaveValue('Titel')
  await place(375, 155)
  await p.keyboard.type('Daneben')
  await editor(p).blur()
  await expect(editor(p)).toHaveValue(/^Titel\n{4,} {20,}Daneben$/)
  await btn(p, 'Notizblatt vergrößern').click()
  await field(p, 'Notizblatt-Zoom').fill('180')
  await paper(p).evaluate((el) => {
    el.scrollTop = 470
  })
  await place(350, 425)
  await place(30, 505)
  // The second click must reach row 20, even before typing commits the blank lines.
  await expect(editor(p)).toHaveValue(/Daneben\n{14}$/)
  await p.keyboard.type('Darunter')
  // Click into an already existing blank line, leaving the following text in place.
  await place(324, 336)
  await p.keyboard.type('Dazwischen')
  await editor(p).blur()
  const saved = await editor(p).inputValue()
  expect(saved).toMatch(/Daneben\n+ +Dazwischen\n+Darunter$/)
  // Measure where the characters landed on paper, independently of zoom and scroll.
  const positions = await sheet(p).evaluate((el) => {
    const copy = el.querySelector('.sheetMeasure')!
    const box = el.getBoundingClientRect()
    return ['Daneben', 'Darunter', 'Dazwischen'].map((word) => {
      const range = document.createRange()
      const at = copy.textContent!.indexOf(word)
      range.setStart(copy.firstChild!, at)
      range.setEnd(copy.firstChild!, at + 1)
      const rect = range.getBoundingClientRect()
      return [
        ((rect.x - box.x) * 595) / box.width,
        ((rect.y + rect.height / 2 - box.y) * 595) / box.width,
      ]
    })
  })
  expect(Math.abs(positions[0][0] - 375)).toBeLessThan(6)
  expect(Math.abs(positions[0][1] - 155)).toBeLessThan(14)
  expect(Math.abs(positions[1][1] - 505)).toBeLessThan(14)
  expect(Math.abs(positions[2][0] - 324)).toBeLessThan(6)
  expect(Math.abs(positions[2][1] - 336)).toBeLessThan(14)
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Notizblatt').click()
  await expect(editor(p)).toHaveValue(saved)
  expect(await stored(p, 'mark')).toEqual(objects)
})

test('Doppelklick wählt ein Wort, ein Klick ins leere Blatt lässt es stehen', async ({ page: p }) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  const input = editor(p)
  await input.fill('Meine Blumen')
  const z = (await sheet(p).boundingBox())!.width / 595
  const word = { position: { x: 100 * z, y: 42 * z } }
  await input.dblclick(word)
  const selected = () =>
    input.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))
  expect(await selected()).toBe('Blumen')
  await input.click({ position: { x: 100 * z, y: 210 * z } })
  expect(await selected()).toBe('')
  await expect(input).toHaveValue('Meine Blumen' + '\n'.repeat(7))
  await input.blur()
  await expect(input).toHaveValue('Meine Blumen')
  await input.dblclick(word)
  await p.keyboard.type('Rosen')
  await input.blur()
  await expect.poll(async () => (await stored(p, 'sheet'))[0].text).toBe('Meine Rosen')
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

test('Sofort nach Weiterlesen öffnet sich das vorhandene Blatt mit Sticker ohne leeres Duplikat', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Notizblatt').click()
  await editor(p).fill('Bereits gespeichert')
  await btn(p, 'Sticker').click()
  await field(p, 'Set').selectOption('SEVENTEEN')
  await btn(p, 'Wonwoo').click()
  await sheet(p).click({ position: { x: 120, y: 180 } })
  await btn(p, 'Auswahl aufheben').click()
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Bibliothek').click()
  await p.reload()
  // Trigger the very first possible click, before Playwright waits for a stable layout.
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      const button = document.querySelector<HTMLButtonElement>('.reader button[aria-label="Notizblatt"]')
      if (!button || button.disabled) return
      observer.disconnect()
      button.click()
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true })
  })
  await btn(p, 'Weiterlesen').click()
  await expect(editor(p)).toHaveValue('Bereits gespeichert')
  expect(await stored(p, 'sheet')).toHaveLength(1)
  expect(await stored(p, 'mark')).toMatchObject([{ image: '/seventeen/wonwoo.webp' }])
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
    const preview = await editor(p).inputValue()
    expect(preview).toMatch(/^Erste Zeile\n{34,}$/)
    await expect(editor(p)).toHaveJSProperty('selectionStart', preview.length)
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
