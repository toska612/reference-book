import { expect, test, type Page } from '@playwright/test'
import { PDFDocument, PDFHexString, PDFName, PDFOperator, PDFOperatorNames, rgb } from 'pdf-lib'
import { btn, collect, field, layout, load, pageNo } from './reader'

// Two pages with a coloured patch on the optional layer. No real book is needed.
async function openEditions(p: Page, separate = false) {
  const pdf = await PDFDocument.create()
  const { context } = pdf
  const layer = (name: string) =>
    context.register(context.obj({ Type: 'OCG', Name: PDFHexString.fromText(name) }))
  const title = 'Noto Serif · Lesefassung'
  const first = layer(title)
  const second = separate ? layer(title) : first
  const groups = [...new Set([first, second]), layer('Hinweise')]
  pdf.catalog.set(
    PDFName.of('OCProperties'),
    context.obj({ OCGs: groups, D: { Order: groups, OFF: separate ? [second] : [] } }),
  )
  for (const group of [first, second]) {
    const page = pdf.addPage([400, 600])
    page.drawText('Text auf der Buchseite', { x: 50, y: 540 })
    page.node.Resources()!.set(PDFName.of('Properties'), context.obj({ Schrift: group }))
    page.pushOperators(
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
        PDFName.of('OC'),
        PDFName.of('Schrift'),
      ]),
    )
    page.drawRectangle({ x: 100, y: 200, width: 200, height: 200, color: rgb(1, 0, 0) })
    page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent))
  }
  await p.goto('/')
  const file = {
    name: 'Beispiel mit mehreren Ebenen.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  }
  await field(p, 'PDF-Datei').setInputFiles(file)
  await expect(btn(p, 'Original')).toBeInViewport()
  return file
}

async function expectEdition(p: Page, n: number, reading: boolean) {
  const canvas = p.locator(`.surface[data-page="${n}"] canvas.under`)
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) =>
        Array.from(el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data),
      ),
    )
    .toEqual(reading ? [255, 0, 0, 255] : [255, 255, 255, 255])
}

test('Fassungswechsel in der Kopfzeile und unter Ansicht bleibt beim Wiederöffnen erhalten', async ({
  page: p,
}) => {
  await openEditions(p)
  await layout(p, 'double')
  await expect(btn(p, 'Lesefassung')).toHaveAttribute('aria-pressed', 'true')
  await expectEdition(p, 1, true)
  await btn(p, 'Bearbeiten').click()
  await btn(p, 'Original').click()
  await expectEdition(p, 1, false)
  await expectEdition(p, 2, false)
  await expect(btn(p, 'Bearbeiten')).toHaveAttribute('aria-pressed', 'true')
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(btn(p, 'Original')).toHaveAttribute('aria-pressed', 'true')
  await expectEdition(p, 1, false)
  await btn(p, 'Ansicht').click()
  const layer = field(p, 'Ebene · Noto Serif · Lesefassung')
  await expect(layer).not.toBeChecked()
  await layer.check()
  await btn(p, 'Fertig').click()
  await expect(btn(p, 'Lesefassung')).toHaveAttribute('aria-pressed', 'true')
  await expectEdition(p, 2, true)
  await btn(p, 'Lesetext').click()
  await btn(p, 'Original').press('Space')
  await expect(p.locator('.readingText')).toHaveCount(0)
  await expectEdition(p, 1, false)
})

test('Auf dem Tablet wechseln beide Buchteile zusammen, andere Ebenen bleiben erhalten', async ({
  browser,
}) => {
  const p = await browser.newPage({
    viewport: { width: 820, height: 980 },
    hasTouch: true,
    isMobile: true,
  })
  await openEditions(p, true)
  await layout(p, 'double')
  await expectEdition(p, 1, true)
  await expectEdition(p, 2, false)
  await btn(p, 'Lesefassung').tap()
  await expectEdition(p, 1, true)
  await expectEdition(p, 2, true)
  await btn(p, 'Original').tap()
  await expectEdition(p, 1, false)
  await expectEdition(p, 2, false)
  await btn(p, 'Ansicht').tap()
  await expect(field(p, 'Ebene · Hinweise')).toBeChecked()
  await btn(p, 'Fertig').tap()
  for (const width of [1366, 1024, 820, 390, 320]) {
    await p.setViewportSize({ width, height: 820 })
    for (const label of ['Original', 'Lesefassung']) {
      await expect(btn(p, label)).toBeInViewport({ ratio: 1 })
      expect((await btn(p, label).boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  }
  await p.close()
})

test('In der Sammlung und im Fokus bleibt die Auswahl auf derselben Buchseite', async ({ page: p }) => {
  await openEditions(p)
  await collect(p, 'Fundstellen', [2])
  await btn(p, 'Original').click()
  await expectEdition(p, 2, false)
  await btn(p, 'Ansicht').click()
  await btn(p, 'Fokus').click()
  await btn(p, 'Lesefassung').click()
  await expectEdition(p, 2, true)
  await btn(p, 'Beenden').click()
  await expect(btn(p, 'Fundstellen · Zum Original')).toBeVisible()
  await expect(field(p, 'Buchseite')).toHaveValue('2')
  await expect(btn(p, 'Lesefassung')).toHaveAttribute('aria-pressed', 'true')
})

test('PDFs ohne Lesefassung behalten die gewohnte Leiste', async ({ page: p }) => {
  await load(p)
  await expect(p.getByRole('group', { name: 'PDF-Fassung' })).toHaveCount(0)
})

test('Original und Lesefassung lassen sich nach dem Einfügen für alte und neue Seiten gemeinsam umschalten', async ({
  page: p,
}) => {
  const file = await openEditions(p)
  await btn(p, 'Bibliothek').click()
  await btn(p, 'Buch erweitern').click()
  await p.locator('.cards .book').click()
  await field(p, 'Ergänzungs-PDF').setInputFiles(file)
  await pageNo(p, 1)
  await btn(p, 'Mehrere').click()
  await btn(p, 'Alle 2 Seiten auswählen').click()
  await p.getByRole('combobox', { name: 'Einfügen' }).selectOption('before')
  await btn(p, '2 Seiten einfügen').click()
  await btn(p, 'Reihenfolge prüfen').click()
  await p.locator('dialog').getByRole('button', { name: 'Buch erweitern' }).click()
  await btn(p, 'Zur ersten Ergänzung').click()
  await expectEdition(p, 1, true)
  await btn(p, 'Original').click()
  await expectEdition(p, 1, false)
  await pageNo(p, 3)
  await expectEdition(p, 3, false)
  await btn(p, 'Bibliothek').click()
  await p.reload()
  await btn(p, 'Weiterlesen').click()
  await expect(btn(p, 'Original')).toHaveAttribute('aria-pressed', 'true')
  await expect(field(p, 'Buchseite')).toHaveValue('3')
  await expectEdition(p, 3, false)
  await btn(p, 'Lesefassung').click()
  await expectEdition(p, 3, true)
  await pageNo(p, 1)
  await expectEdition(p, 1, true)
})
