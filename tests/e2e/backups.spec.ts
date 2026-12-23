import { expect, test } from '@playwright/test'
import { btn, field, load, stored } from './reader'

test('Sicherungsordner, Vorabprüfung und Wiederherstellung im leeren Tablet-Profil', async ({
  page: p,
  browser,
}) => {
  // A real, isolated Chromium directory. No real user folders or accounts.
  await p.addInitScript(() =>
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: () => navigator.storage.getDirectory(),
    }),
  )
  await load(p)
  await btn(p, 'Notizblatt').click()
  await field(p, 'Notizblatt-Text').fill('Meine Wiesenblumen')
  await btn(p, 'Blatt schließen').click()
  await expect
    .poll(() => stored(p, 'sheet'))
    .toContainEqual(expect.objectContaining({ text: 'Meine Wiesenblumen' }))
  await btn(p, 'Bibliothek').click()
  await btn(p, 'Sicherungen').click()
  await btn(p, 'Ordner wählen und sichern').click()
  await expect(p.getByText('Eine ZIP geprüft und gespeichert.')).toBeVisible({ timeout: 20000 })
  const list = p.locator('.backupList details')
  await expect(list).toHaveCount(1)
  await btn(p, 'Pausieren').click()
  await expect(btn(p, 'Fortsetzen')).toBeVisible()
  await p.reload()
  await btn(p, 'Sicherungen').click()
  await btn(p, 'Fortsetzen').click()
  await expect(btn(p, 'Pausieren')).toBeVisible()
  await btn(p, 'Vor Update sichern').click()
  await expect(list).toHaveCount(2, { timeout: 20000 })
  await expect(list.first()).toContainText('Vor App-Update')
  await list.first().locator('summary').click()
  const name = await list.first().locator(':scope > small').first().innerText()
  const content = await p.evaluate(async (name) => {
    const dir = await navigator.storage.getDirectory()
    const file = await (await dir.getFileHandle(name)).getFile()
    return Array.from(new Uint8Array(await file.arrayBuffer()))
  }, name)
  const tablet = await browser.newPage({ viewport: { width: 800, height: 1280 }, hasTouch: true })
  try {
    await tablet.goto('/')
    await btn(tablet, 'Sicherungen').tap()
    await field(tablet, 'ZIP zur Prüfung').setInputFiles({
      name,
      mimeType: 'application/zip',
      buffer: Buffer.from('falsche Datei'),
    })
    await expect(tablet.getByRole('alert')).toContainText('beschädigt')
    await field(tablet, 'ZIP zur Prüfung').setInputFiles({
      name,
      mimeType: 'application/zip',
      buffer: Buffer.from(content),
    })
    await expect(tablet.getByText('ZIP geprüft')).toBeVisible()
    await expect(tablet.getByRole('dialog')).toContainText('Notizblätter · 1')
    expect(await stored(tablet, 'sheet')).toHaveLength(0)
    await btn(tablet, 'Wiederherstellen').tap()
    await btn(tablet, 'Notizblatt').tap()
    await expect(field(tablet, 'Notizblatt-Text')).toHaveValue('Meine Wiesenblumen')
  } finally {
    await tablet.close()
  }
})

test('Abgebrochene und veränderte Buchkopien werden vor dem Import abgewiesen', async ({ page: p }) => {
  for (const fail of [true, false]) {
    await p.goto('/')
    await p.evaluate((fail) => {
      File.prototype.stream = function () {
        const size = this.size
        return new ReadableStream<Uint8Array<ArrayBuffer>>({
          start(controller) {
            if (fail) controller.error(new TypeError('Failed to fetch'))
            else {
              controller.enqueue(new Uint8Array(size))
              controller.close()
            }
          },
        })
      }
    }, fail)
    await field(p, 'PDF-Datei').setInputFiles('test-results/samples/Text.pdf')
    await expect(p.getByRole('dialog')).toContainText(
      fail
        ? 'freien Speicher und Dateizugriff prüfen'
        : 'stimmt nicht mit der ursprünglichen PDF überein',
    )
    expect(await stored(p, 'book')).toHaveLength(0)
  }
  await load(p)
  expect(await stored(p, 'book')).toHaveLength(1)
})
