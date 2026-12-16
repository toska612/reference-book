import { expect, type Page, type Locator } from '@playwright/test'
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
export async function collect(p: Page, name: string, pages: number[]) {
  await pageNo(p, pages[0])
  await btn(p, 'Sammlungen').click()
  await btn(p, 'Neue Sammlung').click()
  await field(p, 'Name der Sammlung').fill(name)
  for (const n of pages.slice(1)) {
    await pageNo(p, n)
    await btn(p, 'Diese Seite hinzufügen').click()
  }
  await btn(p, 'Sammlung öffnen').click()
  await expect(btn(p, name + ' · Zum Original')).toBeVisible()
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
export { btn, field, load, drag, stored, pageNo, layout, download, report }
