import { expect, test, type Page } from '@playwright/test'
import { btn, drag, field, layout, load, pageNo, stored } from './reader'

const page = (p: Page, n: number) => p.locator('.surface[data-page="' + n + '"]')
const badge = (p: Page, n: number) => page(p, n).locator('.bookmarkBadge')
const bookWidth = (p: Page) => page(p, 1).evaluate((el) => el.getBoundingClientRect().width)
const excess = (p: Page) => p.locator('.document').evaluate((el) => el.scrollWidth - el.clientWidth)

test('Bearbeiten schaltet die Zeichenleiste, der Notizblock neben dem Lesezeichen öffnet das Blatt', async ({
  page: p,
}) => {
  await load(p)
  const bar = p.locator('.mainbar')
  await expect(bar.locator('[aria-label="Lesen"] + button')).toHaveText('Lesetext')
  await expect(bar.locator('[aria-label="Lesetext"] + button')).toHaveText('Bearbeiten')
  await expect(bar.locator('.bookmarkToggle + button')).toHaveAccessibleName('Notizblatt')
  await btn(p, 'Bearbeiten').click()
  await expect(btn(p, 'Stift')).toBeVisible()
  await expect(p.locator('.sheetPane')).toHaveCount(0)
  await btn(p, 'Bearbeiten').click()
  await expect(p.locator('.toolbar')).toHaveCount(0)
  expect(await stored(p, 'sheet')).toHaveLength(0)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Meine Notiz')
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Notizblatt').click()
  await expect(field(p, 'Notizblatt-Text')).toHaveValue('Meine Notiz')
  expect(await stored(p, 'sheet')).toHaveLength(1)
})

test('Ein breites Notizblatt passt die Buchseiten in allen Layouts ein und erhält den Lesezoom', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1902, height: 900 })
  await load(p)
  await btn(p, 'Seitenleiste').click()
  await btn(p, 'Ansicht').click()
  await field(p, 'Layout').selectOption('double')
  await p.getByRole('combobox', { name: 'Zoom' }).selectOption('1')
  await btn(p, 'Fertig').click()
  await p.locator('.document').dispatchEvent('wheel', { ctrlKey: true, deltaY: -49 })
  await expect(btn(p, 'Zoom')).toHaveText('148 %')
  const before = await bookWidth(p)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Breite anpassen')
  const grip = p.locator('.sheetPane .grip')
  await drag(p, grip, 10, 120, -490, 0)
  await expect.poll(() => bookWidth(p)).toBeLessThan(before * 0.8)
  await expect.poll(() => excess(p)).toBe(0)
  await btn(p, 'Ansicht').click()
  await expect(p.getByRole('combobox', { name: 'Zoom' })).toHaveValue('width')
  await btn(p, 'Fertig').click()
  const narrow = await bookWidth(p)
  await drag(p, grip, 10, 120, 165, 0)
  await expect.poll(() => bookWidth(p)).toBeGreaterThan(narrow + 60)
  await expect.poll(() => excess(p)).toBe(0)
  await btn(p, 'Blatt schließen').click()
  await expect(btn(p, 'Zoom')).toHaveText('148 %')
  await expect.poll(() => bookWidth(p)).toBeCloseTo(before)
  await page(p, 1).locator('.noteBadge').click()
  await p.setViewportSize({ width: 1260, height: 840 })
  for (const kind of ['single', 'cover', 'grid', 'double']) {
    await layout(p, kind)
    await expect.poll(() => excess(p)).toBe(0)
    await expect(field(p, 'Notizblatt-Text')).toHaveValue('Breite anpassen')
  }
  await expect(page(p, 2)).toBeInViewport()
  await btn(p, 'Notizblatt vergrößern').click()
  await expect(p.locator('.sheetPane.big')).toBeVisible()
  await btn(p, 'Notizblatt verkleinern').click()
  await expect.poll(() => excess(p)).toBe(0)
  await p.locator('footer').getByRole('button', { name: 'Vergrößern' }).click()
  await expect.poll(() => excess(p)).toBeGreaterThan(0)
  await drag(p, grip, 10, 120, 120, 0)
  await expect.poll(() => excess(p)).toBe(0)
  await btn(p, 'Ansicht').click()
  await field(p, 'Durchgehend scrollen').uncheck()
  await btn(p, 'Rechts drehen').click()
  await field(p, 'Randbeschnitt').selectOption('manual')
  await btn(p, 'Fertig').click()
  await expect.poll(() => excess(p)).toBe(0)
  await expect(page(p, 2)).toBeInViewport()
})

test('Seitensymbole links und rechts bleiben in einer Doppelseite ihrer Buchseite zugeordnet', async ({
  page: p,
}) => {
  await load(p)
  await layout(p, 'double')
  await btn(p, 'Lesezeichen hinzufügen').click()
  await pageNo(p, 2)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Rechte Seite')
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Lesezeichen hinzufügen').click()
  await btn(p, 'Lesezeichen').click()
  await btn(p, 'Position merken').click()
  await expect(badge(p, 2)).toHaveText('2')
  await expect(badge(p, 1)).toHaveText('1')
  const right = page(p, 2)
  const box = (await right.boundingBox())!
  const tag = (await badge(p, 2).boundingBox())!
  const note = (await right.locator('.noteBadge').boundingBox())!
  expect(tag.x - box.x).toBeLessThanOrEqual(10)
  expect(tag.y).toBeCloseTo(box.y)
  expect(note.y).toBeCloseTo(tag.y)
  expect(box.x + box.width - note.x - note.width).toBeLessThanOrEqual(10)
  await pageNo(p, 1)
  await badge(p, 2).click()
  await expect(p.getByRole('radio')).toHaveCount(2)
  await btn(p, 'Abbrechen').click()
  await badge(p, 2).click()
  await p.getByRole('radio').first().check()
  await btn(p, 'Ja, entfernen').click()
  await expect(badge(p, 2)).toHaveText('1')
  await expect(badge(p, 1)).toHaveText('1')
  await right.locator('.noteBadge').click()
  await expect(field(p, 'Buchseite')).toHaveValue('2')
  await expect(field(p, 'Notizblatt-Text')).toHaveValue('Rechte Seite')
  await expect(p.locator('.sheetPane .bookmarkBadge')).toHaveCount(0)
  await btn(p, 'Blatt schließen').click()
  await btn(p, 'Überblick').click()
  await badge(p, 2).click()
  await btn(p, 'Ja, entfernen').click()
  await expect(badge(p, 2)).toHaveCount(0)
  await expect(page(p, 2).locator('.gridPick')).toBeVisible()
  await expect(badge(p, 1)).toHaveCount(1)
  await expect(p.locator('.bookmarkToggle')).toHaveAttribute('aria-pressed', 'false')
})

test('Einzelseite bleibt bei Fensterwechsel der Standard, gewählte Doppelseiten bleiben erhalten', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1840, height: 900 })
  await load(p)
  const row = p.locator('.spread:has([data-page="2"]) [data-page]')
  await pageNo(p, 2)
  await expect(row).toHaveCount(1)
  await p.setViewportSize({ width: 870, height: 900 })
  await expect(row).toHaveCount(1)
  await p.setViewportSize({ width: 1600, height: 900 })
  await btn(p, 'Ansicht').click()
  await expect(field(p, 'Layout')).toHaveValue('single')
  await field(p, 'Layout').selectOption('double')
  await btn(p, 'Fertig').click()
  await expect(row).toHaveCount(2)
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Ansicht').click()
  await expect(field(p, 'Layout')).toHaveValue('double')
  await btn(p, 'Ansicht zurücksetzen').click()
  await expect(field(p, 'Layout')).toHaveValue('single')
})

test('Im Tablet-Querformat bleibt das gewählte Seitenpaar neben dem Blatt erhalten', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 1180, height: 820 },
    hasTouch: true,
    isMobile: true,
  })
  await load(p)
  await layout(p, 'cover')
  await pageNo(p, 2)
  await btn(p, 'Lesezeichen hinzufügen').tap()
  await expect(p.locator('.sidebar .newBookmark')).toBeInViewport()
  await expect(p.locator('.spread:has([data-page="2"]) [data-page="3"]')).toBeInViewport()
  await btn(p, 'Notizblatt').tap()
  await expect(p.locator('.spread:has([data-page="2"]) [data-page="3"]')).toBeInViewport()
  await expect.poll(() => excess(p)).toBe(0)
  const mark = badge(p, 2)
  const rect = (await mark.boundingBox())!
  expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44)
  await mark.tap()
  await btn(p, 'Abbrechen').tap()
  await expect(mark).toBeVisible()
  await btn(p, 'Blatt schließen').tap()
  await expect.poll(() => excess(p)).toBe(0)
  await p.close()
})

test('Im Hochformat lässt sich das Blatt am Griff verschieben, die letzte Seite bleibt erreichbar', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: true,
  })
  await load(p)
  await layout(p, 'double')
  await btn(p, 'Ende').tap()
  await btn(p, 'Notizblatt').tap()
  await field(p, 'Notizblatt-Text').fill('Letzte Seite')
  const grip = p.getByRole('separator', { name: 'Höhe ändern' })
  const pane = p.locator('.sheetPane')
  await expect(grip).toBeVisible()
  const before = (await pane.boundingBox())!.height
  const bar = (await grip.boundingBox())!
  const touch = await p.context().newCDPSession(p)
  const point = { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ ...point, y: point.y - 90 }],
  })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(async () => (await pane.boundingBox())!.height).toBeGreaterThan(before + 60)
  const after = (await pane.boundingBox())!
  await p.locator('.document').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect
    .poll(() => page(p, 8).evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(after.y)
  await btn(p, 'Blatt schließen').tap()
  await expect(pane).toHaveCount(0)
  await btn(p, 'Notizblatt').tap()
  await expect(field(p, 'Notizblatt-Text')).toHaveValue('Letzte Seite')
  expect((await pane.boundingBox())!.height).toBeCloseTo(after.height, 0)
  await btn(p, 'Notizblatt').tap()
  await expect(pane).toHaveCount(0)
  await p.close()
})

test('Lesezeichen zeigen den Papieranfang auch im Zoom, auf der rechten Seite und am Buchende', async ({
  page: p,
}) => {
  await load(p)
  await layout(p, 'single')
  await pageNo(p, 8)
  const doc = p.locator('.document')
  await doc.evaluate((el) => (el.scrollTop += 410))
  await expect.poll(async () => (await page(p, 8).boundingBox())!.y).toBeLessThan(0)
  await btn(p, 'Lesezeichen hinzufügen').click()
  const jump = p.locator('.sidebar .entry > button').first()
  await expect(jump).toBeVisible()
  expect((await stored(p, 'bookmark'))[0].y).toBeGreaterThan(50)
  async function checkTop() {
    await expect(badge(p, 8)).toBeInViewport({ ratio: 0.99 })
    await expect
      .poll(async () => Math.round((await page(p, 8).boundingBox())!.y - (await doc.boundingBox())!.y))
      .toBe(16)
  }
  await jump.click()
  await checkTop()
  await layout(p, 'double')
  await pageNo(p, 1)
  await doc.dispatchEvent('wheel', { ctrlKey: true, deltaY: -180 })
  await expect.poll(() => excess(p)).toBeGreaterThan(250)
  await jump.click()
  await checkTop()
  await p.setViewportSize({ width: 1150, height: 950 })
  await btn(p, 'Ansicht').click()
  await p.getByRole('combobox', { name: 'Zoom' }).selectOption('width')
  await btn(p, 'Fertig').click()
  await pageNo(p, 1)
  await btn(p, 'Nächstes Lesezeichen').click()
  await checkTop()
  await p.setViewportSize({ width: 820, height: 900 })
  await pageNo(p, 1)
  await jump.click()
  await expect(p.locator('.sidebar')).toBeHidden()
  await checkTop()
})

test('Buchreiter liegen in der Kopfzeile und lassen sich wechseln und einzeln schließen', async ({
  page: p,
}) => {
  await load(p, 'Lang')
  await pageNo(p, 2)
  await btn(p, 'Notizen').click()
  await expect(btn(p, 'Blatt zur Seite')).toBeVisible()
  await expect(btn(p, 'Blatt zum Kapitel')).toHaveCount(0)
  await field(p, 'PDF-Datei').setInputFiles('test-results/samples/Text.pdf')
  const tabs = p.locator('.mainbar .bookTabs')
  await expect(tabs.locator('.docTitle')).toHaveText('Beispiel · Text')
  await expect(tabs.locator('.tabTitle')).toHaveText('Beispiel · Lang')
  await expect(p.locator('.work > .tabs')).toHaveCount(0)
  await expect(tabs.getByRole('button', { name: 'Hinzufügen' })).toBeVisible()
  await tabs.getByRole('button', { name: 'Beispiel · Lang', exact: true }).click()
  await expect(tabs.locator('.docTitle')).toHaveText('Beispiel · Lang')
  await expect(field(p, 'Buchseite')).toHaveValue('2')
  for (const width of [1150, 1024, 820, 390]) {
    await p.setViewportSize({ width, height: 768 })
    await expect(tabs.locator('.tabTitle')).toBeInViewport({ ratio: 0.99 })
    await expect(tabs.locator('.docTitle')).toBeInViewport({ ratio: 0.99 })
  }
  await tabs.getByRole('button', { name: 'Beispiel · Text schließen' }).click()
  await expect(tabs.locator('.bookTab')).toHaveCount(1)
  await expect(tabs.locator('.docTitle')).toHaveText('Beispiel · Lang')
  expect(await stored(p, 'book')).toHaveLength(2)
})
