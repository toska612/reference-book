import { expect, test, type Page } from '@playwright/test'
import { btn, drag, field, load, stored } from './reader'
import { bookmarkColor, scanDefaults, sheetDefaults, styleFor } from '../../src/model'

const page = (p: Page) => p.locator('.surface[data-page="1"]')
const text = (p: Page) => field(p, 'Notiztext')
const openCard = async (p: Page, tool: string, y = 160) => {
  await btn(p, tool).click()
  await page(p).click({ position: { x: 140, y } })
  await expect(text(p)).toBeVisible()
}

test('Freitext und Textfeld lassen sich am Kopf ziehen, ohne Text oder Buchposition zu ändern', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  for (const [label, tool, y] of [
    ['Freitext', 'free', 180],
    ['Textfeld', 'text', 315],
  ] as const) {
    await openCard(p, label, y)
    const handle = btn(p, label + ' verschieben')
    const initial = (await handle.boundingBox())!
    const original = (await stored(p, 'mark')).find((m) => m.tool === tool)
    await text(p).fill(label + ' mit Umlauten äöü')
    await drag(p, handle, 26, 20, -330, 95)
    const now = (await handle.boundingBox())!
    expect(now.x).toBeCloseTo(initial.x - 330, 0)
    expect(now.y).toBeCloseTo(initial.y + 95, 0)
    await expect(text(p)).toBeFocused()
    await handle.press('ArrowUp')
    expect((await handle.boundingBox())!.y).toBeCloseTo(now.y - 10, 0)
    await handle.press('Home')
    expect((await handle.boundingBox())!.x).toBeCloseTo(initial.x, 0)
    await drag(p, handle, 15, 20, -1600, 900)
    await expect(p.locator('.card')).toBeInViewport({ ratio: 0.99 })
    await btn(p, 'Kommentar schließen').click()
    await expect
      .poll(async () => (await stored(p, 'mark')).find((m) => m.tool === tool))
      .toEqual({ ...original, text: label + ' mit Umlauten äöü' })
  }
})

test('Randkarte bleibt beim Verschieben in ihrer Spalte und passt sich dem Tablet an', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await openCard(p, 'Kommentar')
  const icon = p.locator('.marginComment')
  const handle = btn(p, 'Kommentar verschieben')
  await expect(icon).toBeInViewport()
  await text(p).fill('Verschiebbare Karte')
  const anchor = (await icon.boundingBox())!
  const start = (await handle.boundingBox())!
  await drag(p, handle, 23, 18, -210, 94)
  const moved = (await handle.boundingBox())!
  expect(moved.x).toBeCloseTo(start.x, 0)
  expect(moved.y).toBeCloseTo(start.y + 94, 0)
  expect((await icon.boundingBox())!.y).toBeCloseTo(anchor.y, 0)
  await p.setViewportSize({ width: 820, height: 1180 })
  // The resize observer clears the desktop offset when the card becomes a drawer.
  await handle.click({ trial: true })
  const tablet = (await handle.boundingBox())!
  await drag(p, handle, 20, 20, -30, -85)
  const after = (await handle.boundingBox())!
  expect(after.y).toBeCloseTo(tablet.y - 85, 0)
  const doc = (await p.locator('.document').boundingBox())!
  expect(after.y).toBeGreaterThanOrEqual(doc.y + doc.height)
  await btn(p, 'Kommentar schließen').click()
  await icon.click()
  await expect(text(p)).toHaveValue('Verschiebbare Karte')
})

test('Kartengestaltung einzeln und gemeinsam zurücksetzen, auch bei sofortigem Speichern und Rückgängig', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await openCard(p, 'Kommentar')
  await text(p).fill('Mein Kommentar')
  const modal = p.getByRole('dialog')
  await btn(p, 'Kartengestaltung').click()
  await field(p, 'Schrift').selectOption('Caveat')
  await field(p, 'Farbe').fill('#842341')
  await field(p, 'Füllung').fill('#ffffad')
  await btn(p, 'Füllung zurücksetzen').click()
  await expect(field(p, 'Füllung')).toHaveValue(styleFor('comment').fill)
  await expect(field(p, 'Farbe')).toHaveValue('#842341')
  await btn(p, 'Übernehmen').click()
  await expect(text(p)).toHaveCSS('font-family', /Caveat/)
  await btn(p, 'Kartengestaltung').click()
  await modal.getByRole('button', { name: 'Gestaltung zurücksetzen' }).click()
  await expect(field(p, 'Schrift')).toHaveValue('Inter')
  await btn(p, 'Schließen').click()
  await expect(text(p)).toHaveCSS('font-family', /Caveat/)
  await text(p).fill('Sofort speichern')
  await btn(p, 'Kommentar · Gestaltung zurücksetzen').click()
  await expect
    .poll(async () => (await stored(p, 'mark'))[0])
    .toMatchObject({
      ...styleFor('comment'),
      text: 'Sofort speichern',
    })
  await text(p).fill('Auch späterer Text bleibt')
  await btn(p, 'Kommentar schließen').click()
  await btn(p, 'Rückgängig').click()
  await expect
    .poll(async () => (await stored(p, 'mark'))[0])
    .toMatchObject({
      font: 'Caveat',
      color: '#842341',
      text: 'Auch späterer Text bleibt',
    })
  await btn(p, 'Wiederholen').click()
  await expect
    .poll(async () => (await stored(p, 'mark'))[0])
    .toMatchObject({
      ...styleFor('comment'),
      text: 'Auch späterer Text bleibt',
    })
})

test('Frühere automatische Schleifen werden schlicht, eine neue Auswahl bleibt gespeichert', async ({
  page: p,
}) => {
  await p.goto('/')
  await p.evaluate(() =>
    localStorage.setItem('desk-patterns', JSON.stringify({ light: 'bows', dark: 'moon' })),
  )
  await p.reload()
  await btn(p, 'Einstellungen').click()
  const current = p.locator('.deskChoices button[aria-pressed=true]')
  await expect(current).toHaveText('Schlicht')
  await btn(p, 'Schleifen').click()
  await field(p, 'Dunkle Oberfläche').check()
  await expect(current).toHaveText('Mondlicht')
  await btn(p, 'Alle 13').click()
  await p.reload()
  await btn(p, 'Einstellungen').click()
  await expect(current).toHaveText('Alle 13')
  await field(p, 'Dunkle Oberfläche').uncheck()
  await expect(current).toHaveText('Schleifen')
})

test('PDF-Hintergründe wechseln je Buch und Oberfläche und folgen nach Zurücksetzen wieder dem Standard', async ({
  page: p,
}) => {
  await p.goto('/')
  const desk = p.locator('.document')
  const dark = field(p, 'Dunkle Oberfläche')
  const current = p.locator('.deskChoices button[aria-pressed=true]')
  await btn(p, 'Einstellungen').click()
  await expect(current).toHaveText('Schlicht')
  await btn(p, 'Rosen').click()
  await dark.check()
  await expect(current).toHaveText('Schlicht')
  await btn(p, 'Mondlicht').click()
  await dark.uncheck()
  await expect(current).toHaveText('Rosen')
  await btn(p, 'Schließen').click()
  await load(p)
  const image = () => desk.evaluate((el) => getComputedStyle(el).backgroundImage)
  const roses = await image()
  const size = await page(p).boundingBox()
  await btn(p, 'Ansicht').click()
  await expect(btn(p, 'Hell')).toHaveCount(0)
  await expect(btn(p, 'Dunkel')).toHaveCount(0)
  await btn(p, 'PDF-Hintergrund').click()
  await expect(current).toHaveText('Rosen')
  const illustrated = ['Lesepause', 'Rosentee', 'Mondtraum', 'CARAT', 'Mixtape', 'Alle 13']
  const images = new Set<string>()
  for (const name of [
    ...illustrated,
    'Rosen',
    'Schleifen',
    'Vichy-Karo',
    'Blumenwiese',
    'Mondlicht',
    'Schlicht',
  ]) {
    await btn(p, name).click()
    await expect(current).toHaveText(name)
    images.add(await image())
  }
  expect(images.size).toBe(12)
  await expect(desk).toHaveCSS('background-image', 'none')
  await expect(desk).toHaveCSS('background-color', 'rgb(243, 235, 233)')
  await btn(p, 'Fertig').click()
  expect(await page(p).boundingBox()).toEqual(size)
  const changeMode = async (on: boolean) => {
    await btn(p, 'Menü').click()
    await btn(p, 'Einstellungen').click()
    await dark.setChecked(on)
    await btn(p, 'Schließen').click()
  }
  await changeMode(true)
  await btn(p, 'Scananzeige').click()
  await expect(btn(p, 'Hell')).toHaveCount(0)
  await expect(btn(p, 'Dunkel')).toHaveCount(0)
  await btn(p, 'PDF-Hintergrund').click()
  await expect(current).toHaveText('Mondlicht')
  for (const name of illustrated) {
    await btn(p, name).click()
    await expect(current).toHaveText(name)
    images.add(await image())
  }
  expect(images.size).toBe(18)
  await btn(p, 'Schlicht').click()
  await expect(desk).toHaveCSS('background-image', 'none')
  await expect(desk).toHaveCSS('background-color', 'rgb(59, 48, 46)')
  await field(p, 'Hintergrund').fill('#203948')
  await expect(current).toHaveCount(0)
  await btn(p, 'Fertig').click()
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(desk).toHaveCSS('background-color', 'rgb(32, 57, 72)')
  await changeMode(false)
  await expect(desk).toHaveCSS('background-image', 'none')
  await btn(p, 'Scananzeige').click()
  await btn(p, 'Hintergrund zurücksetzen').click()
  await expect(desk).toHaveCSS('background-image', roses)
  await btn(p, 'Fertig').click()
  await changeMode(true)
  await expect(desk).toHaveCSS('background-color', 'rgb(32, 57, 72)')
  await btn(p, 'Bibliothek').click()
  await load(p, 'Scan')
  await btn(p, 'Scananzeige').click()
  await btn(p, 'PDF-Hintergrund').click()
  await expect(current).toHaveText('Mondlicht')
  await expect(btn(p, 'Hintergrund zurücksetzen')).toBeDisabled()
})

test('Auf schmalen Geräten sind alle Vorschaubilder und der Reset per Touch erreichbar', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  })
  try {
    await p.goto('/')
    await btn(p, 'Einstellungen').tap()
    const choices = p.locator('.deskChoices button')
    await expect(choices).toHaveCount(12)
    for (const tile of await choices.all()) {
      await tile.scrollIntoViewIfNeeded()
      await expect(tile).toBeInViewport({ ratio: 1 })
      await expect(tile.locator('.deskSample')).toBeVisible()
    }
    await btn(p, 'Alle 13').tap()
    await expect(btn(p, 'Alle 13')).toHaveAttribute('aria-pressed', 'true')
    await btn(p, 'PDF-Hintergrund zurücksetzen').tap()
    await expect(btn(p, 'Schlicht')).toHaveAttribute('aria-pressed', 'true')
    await btn(p, 'Schließen').tap()
    await load(p)
    await btn(p, 'Scananzeige').tap()
    await btn(p, 'PDF-Hintergrund').tap()
    await btn(p, 'Mondtraum').tap()
    await expect(p.locator('.document')).toHaveCSS('background-image', /dreams-.*webp/)
    await btn(p, 'Hintergrund zurücksetzen').tap()
    await expect(p.locator('.document')).toHaveCSS('background-image', 'none')
  } finally {
    await p.close()
  }
})

test('Marker, Scananzeige, Lesezeichen und Notizblatt kehren zu den Standardwerten zurück', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Textmarker').click()
  await btn(p, 'Lavendel').click()
  await field(p, 'Deckkraft').press('ArrowRight')
  await btn(p, 'Textmarker zurücksetzen').click()
  await expect(btn(p, 'Rosa')).toHaveAttribute('aria-pressed', 'true')
  await expect(field(p, 'Deckkraft')).toHaveValue('30')
  const desk = p.locator('.document')
  await expect(desk).toHaveCSS('background-image', 'none')
  await btn(p, 'Scananzeige').click()
  await field(p, 'Lesefilter').selectOption('Eigene')
  await field(p, 'Hintergrund').fill('#113355')
  await expect(desk).toHaveCSS('background-image', 'none')
  await field(p, 'Papier').fill('#facdcd')
  await btn(p, 'Papier zurücksetzen').click()
  await expect(field(p, 'Papier')).toHaveValue(scanDefaults().light)
  await expect(field(p, 'Hintergrund')).toHaveValue('#113355')
  await btn(p, 'Originaldarstellung').click()
  await expect(field(p, 'Hintergrund')).toHaveValue(scanDefaults().bg)
  await expect(desk).toHaveCSS('background-image', 'none')
  await btn(p, 'Fertig').click()
  await btn(p, 'Lesezeichen hinzufügen').click()
  await btn(p, 'Lesezeichen').click()
  await field(p, 'Lesezeichenfarbe').fill('#765432')
  await btn(p, 'Lesezeichenfarbe zurücksetzen').click()
  await expect(field(p, 'Lesezeichenfarbe')).toHaveValue(bookmarkColor)
  await btn(p, 'Notizblatt').click()
  await btn(p, 'Papier und Schrift').click()
  await field(p, 'Schrift').selectOption('Caveat')
  await field(p, 'Papier').selectOption('Kariert')
  await field(p, 'Schriftgröße').press('ArrowRight')
  await field(p, 'Notizblatt-Text').fill('Mein Blatt')
  await btn(p, 'Papier und Schrift zurücksetzen').click()
  await expect
    .poll(async () => (await stored(p, 'sheet'))[0])
    .toMatchObject({ ...sheetDefaults, text: 'Mein Blatt' })
})

test('Werkzeug und Blattschrift zurücksetzen und nach einem Neustart weiterverwenden', async ({
  page: p,
}) => {
  await p.goto('/')
  await btn(p, 'Einstellungen').click()
  await field(p, 'Neue Notizblätter · Schrift').selectOption('Caveat')
  await field(p, 'Dunkle Oberfläche').check()
  await btn(p, 'Oberfläche und Blattschrift zurücksetzen').click()
  await expect(field(p, 'Neue Notizblätter · Schrift')).toHaveValue(sheetDefaults.font)
  await expect(field(p, 'Dunkle Oberfläche')).not.toBeChecked()
  await btn(p, 'Schließen').click()
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Stift').click()
  await field(p, 'Schreibgerät').selectOption('Füller')
  await btn(p, 'Werkzeug einstellen').click()
  await field(p, 'Glättung').fill('85')
  await field(p, 'Farbe').fill('#9864bd')
  await btn(p, 'Gestaltung zurücksetzen').click()
  await expect(field(p, 'Stiftart')).toHaveValue('Kugelschreiber')
  await expect(field(p, 'Glättung')).toHaveValue('40')
  await btn(p, 'Übernehmen').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(page(p).locator('.under')).toBeVisible()
  if (!(await btn(p, 'Stift').isVisible())) await btn(p, 'Bearbeiten').click()
  await btn(p, 'Stift').click()
  await drag(p, page(p), 90, 150, 100, 25)
  await expect.poll(async () => (await stored(p, 'mark'))[0]).toMatchObject(styleFor('pen'))
})

test('Set auch bei aktiver Suche komplett umbenennen und nach Neustart wiederfinden', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  const filter = p.locator('.stickerFilter select')
  const rename = btn(p, 'Sticker-Set umbenennen')
  await expect(rename).toHaveCount(0)
  await filter.selectOption('Vögel')
  const note = btn(p, 'Lieblingslied')
  await note.click()
  await page(p).click({ position: { x: 150, y: 170 } })
  await btn(p, 'Auswahl aufheben').click()
  const search = p.getByPlaceholder('Sticker durchsuchen …')
  await search.fill('Lieblingslied')
  await btn(p, 'Favorit').click()
  await rename.click()
  const input = field(p, 'Name des Sets')
  await input.fill(' ')
  await expect(btn(p, 'Speichern')).toBeDisabled()
  await input.fill('Coquette')
  await input.press('Enter')
  await expect(p.getByRole('alert')).toContainText('bereits')
  await btn(p, 'Abbrechen').click()
  await expect(filter).toHaveValue('Vögel')
  await rename.click()
  await input.fill('  Die Flauschis  ')
  await input.press('Enter')
  await expect(filter).toHaveValue('Die Flauschis')
  await expect(p.locator('.stickers img')).toHaveCount(20)
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Sticker').click()
  await expect(filter.locator('option')).not.toContainText(['Vögel'])
  await filter.selectOption('Die Flauschis')
  await expect(p.locator('.stickers img')).toHaveCount(20)
  await filter.selectOption('Favoriten')
  await expect(note).toBeVisible()
  expect(await stored(p, 'mark')).toMatchObject([{ image: '/birds/music.webp' }])
})
test('Sticker und Sets löschen, nur das Set entfernen und bereits platzierte Bilder behalten', async ({
  page: p,
}) => {
  await load(p)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Sticker').click()
  const filter = p.locator('.stickerFilter select')
  const edit = (name: string) =>
    btn(p, name).locator('..').getByRole('button', { name: 'Name und Set' }).click()
  const setDelete = btn(p, 'Sticker-Set löschen')
  await expect(setDelete).toHaveCount(0)
  await filter.selectOption('Favoriten')
  await expect(setDelete).toHaveCount(0)
  await p.locator('input[accept="image/*"]').setInputFiles('test-results/samples/Siegel.png')
  await btn(p, 'Siegel').click()
  await page(p).click({ position: { x: 140, y: 175 } })
  await btn(p, 'Auswahl aufheben').click()
  await filter.selectOption('Eigene')
  await edit('Siegel')
  await btn(p, 'Sticker löschen').click()
  await btn(p, 'Abbrechen').click()
  await expect(field(p, 'Name')).toHaveValue('Siegel')
  await btn(p, 'Sticker löschen').click()
  await btn(p, 'Ja, löschen').click()
  await expect(filter).toHaveValue('Alle')
  await expect(btn(p, 'Siegel')).toHaveCount(0)
  await filter.selectOption('Coquette')
  await setDelete.click()
  await btn(p, 'Nur Set löschen').click()
  await expect(filter).toHaveValue('Eigene')
  await expect(btn(p, 'Schleife')).toBeVisible()
  await filter.selectOption('Vögel')
  await btn(p, 'Lesestunde').click()
  await page(p).click({ position: { x: 245, y: 300 } })
  await btn(p, 'Auswahl aufheben').click()
  const placed = await stored(p, 'mark')
  expect(placed).toHaveLength(2)
  await p.getByPlaceholder('Sticker durchsuchen …').fill('Lesestunde')
  await setDelete.click()
  await expect(p.getByText('20 Sticker im Set')).toBeVisible()
  await expect(p.getByRole('radio').first()).toBeInViewport({ ratio: 1 })
  await expect(p.getByRole('radio').last()).toBeInViewport({ ratio: 1 })
  await btn(p, 'Abbrechen').click()
  await expect(filter).toHaveValue('Vögel')
  await setDelete.click()
  await p.getByRole('radio', { name: 'Zusammen mit dem Set löschen' }).check()
  await btn(p, 'Set und Sticker löschen').click()
  await expect(filter).toHaveValue('Alle')
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await btn(p, 'Sticker').click()
  await expect(filter.locator('option')).toHaveText(['Alle', 'Favoriten', 'Eigene', 'SEVENTEEN'])
  await expect(p.locator('.stickers img')).toHaveCount(28)
  await expect(btn(p, 'Dino')).toBeVisible()
  await filter.selectOption('Eigene')
  await expect(p.locator('.stickers img')).toHaveCount(12)
  expect(await stored(p, 'mark')).toEqual(placed)
})
