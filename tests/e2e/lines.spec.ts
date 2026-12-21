import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { btn, field, load, pageNo, stored } from './reader'

async function shortLine(p: Page) {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([595, 842])
  const lines = [
    'Die obere Zeile ist deutlich breiter als die mittlere.',
    'Zarte blaue Blumen',
    'Die untere Zeile ist ebenfalls deutlich breiter.',
  ]
  lines.forEach((s, i) => page.drawText(s, { x: 65, y: 680 - i * 12, size: 11 }))
  await p.goto('/')
  await field(p, 'PDF-Datei').setInputFiles({
    name: 'Blumen.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  })
  const word = p.locator('.words span').filter({ hasText: 'Blumen' })
  await expect(word).toBeVisible()
  return word
}

test('Beim Lesen hinter einem kurzen Satz beginnen und trotz schrägem Zug nur seine Zeile markieren', async ({
  page: p,
}) => {
  const word = await shortLine(p)
  const b = (await word.boundingBox())!
  const y = b.y + b.height / 2
  await p.mouse.move(b.x + b.width + 90, y)
  await p.mouse.down()
  await p.mouse.move(b.x - 1, y + 0.63 * b.height, { steps: 12 })
  await expect.poll(() => p.evaluate(() => getSelection()?.toString().trim())).toBe('Blumen')
  await p.mouse.up()
  await btn(p, 'Markieren').click()
  await expect.poll(async () => (await stored(p, 'mark')).map((m) => m.quote)).toEqual(['Blumen'])
})

test('Die Textauswahl bleibt nach der Drehung in der angefangenen Zeile', async ({ page: p }) => {
  const word = await shortLine(p)
  await btn(p, 'Scananzeige').click()
  await btn(p, 'Rechts drehen').click()
  await btn(p, 'Fertig').click()
  await word.scrollIntoViewIfNeeded()
  const b = (await word.boundingBox())!
  expect(b.height).toBeGreaterThan(b.width)
  await p.mouse.move(b.x + b.width / 2, b.y - 1)
  await p.mouse.down()
  await p.mouse.move(b.x + b.width * 1.12, b.y + b.height + 70, { steps: 10 })
  await p.mouse.up()
  await expect.poll(() => p.evaluate(() => getSelection()?.toString().trim())).toBe('Blumen')
  await btn(p, 'Markieren').click()
  await expect.poll(async () => (await stored(p, 'mark')).map((m) => m.quote)).toEqual(['Blumen'])
})

test('Textmarker hält die Zeile bei kleinem Versatz und wechselt erst bei bewusstem Ziehen', async ({
  page: p,
}) => {
  const word = await shortLine(p)
  await btn(p, 'Bearbeiten').click()
  const { x, y } = await word.evaluate((el) => {
    const { left, top, height } = (el as HTMLElement).style
    return { x: parseFloat(left), y: parseFloat(top) + parseFloat(height) / 2 }
  })
  await btn(p, 'Textmarker').click()
  const surface = p.locator('[data-page="1"] .layer')
  const point = async () => {
    const b = (await surface.boundingBox())!
    const z = b.width / 595
    return { x: b.x + x * z, y: b.y + y * z, z }
  }
  const a = await point()
  await p.mouse.move(a.x + 105 * a.z, a.y)
  await p.mouse.down()
  await p.mouse.move(a.x - 1, a.y - 7 * a.z, { steps: 10 })
  await p.mouse.up()
  await expect.poll(async () => (await stored(p, 'mark')).map((m) => m.quote)).toEqual(['Blumen'])
  const b = await point()
  await p.mouse.move(b.x - 1, b.y)
  await p.mouse.down()
  await p.mouse.move(b.x + 35 * b.z, b.y + 12 * b.z, { steps: 10 })
  await p.mouse.up()
  await expect.poll(async () => (await stored(p, 'mark')).length).toBe(3)
  const group = (await stored(p, 'mark')).filter((m) => m.markerGroup)
  expect(group).toHaveLength(2)
  expect(group[0].markerGroup).toEqual(group[1].markerGroup)
})

test('Neue Lesezeichen öffnen die Liste und bleiben trotz Suche und langer Liste sichtbar', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Sammlungen').click()
  await expect(btn(p, 'Neue Sammlung')).toBeVisible()
  await expect(btn(p, 'Ganzes Buch')).toHaveCount(0)
  await btn(p, 'Seitenleiste schließen').click()
  await btn(p, 'Lesezeichen hinzufügen').click()
  const recent = p.locator('.sidebar .newBookmark')
  const plus = btn(p, 'Position merken')
  await expect(plus).toHaveText('')
  await expect(recent).toBeInViewport()
  await expect(btn(p, 'Lesezeichen')).toHaveAttribute('aria-pressed', 'true')
  const old = await recent.elementHandle()
  await plus.click()
  await expect(p.locator('.sidebar .entry')).toHaveCount(2)
  await expect(recent).toHaveCount(1)
  expect(await old!.evaluate((el) => el.classList.contains('newBookmark'))).toBe(false)
  for (const n of [2, 3, 4, 5]) {
    await pageNo(p, n)
    await plus.click()
    await expect(recent.locator('button').first()).toHaveText(new RegExp(n + '$'))
  }
  await expect(recent).toBeInViewport({ ratio: 0.99 })
  const search = p.getByPlaceholder('Lesezeichen durchsuchen …')
  await search.fill('keine Übereinstimmung')
  await expect(recent).toHaveCount(0)
  await plus.click()
  await expect(search).toHaveValue('')
  await expect(recent).toBeInViewport({ ratio: 0.99 })
  await btn(p, 'Notizen').click()
  await btn(p, 'Lesezeichen').click()
  await expect(recent).toHaveCount(0)
  await pageNo(p, 6)
  await btn(p, 'Seitenleiste schließen').click()
  await p.keyboard.press('Control+b')
  await expect(recent).toBeInViewport({ ratio: 0.99 })
  await expect(recent.locator('button').first()).toHaveText(/6$/)
})
