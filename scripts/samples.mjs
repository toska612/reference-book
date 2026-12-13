import { PDFDocument, StandardFonts, rgb, PDFName, PDFString } from 'pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import { writeFileSync, mkdirSync } from 'node:fs'
const where = 'test-results/samples/'
mkdirSync(where, { recursive: true })
for (const [file, count] of [
  ['Text', 8],
  ['Scan', 3],
  ['Lang', Number(process.env.PAGES || 240)],
  ['LangScan', Number(process.env.PAGES || 240)],
]) {
  const doc = await PDFDocument.create()
  doc.setTitle('Beispiel · ' + file)
  doc.setAuthor('Botanik · Test')
  doc.setCreationDate(new Date(0))
  doc.setModificationDate(new Date(0))
  const regular = await doc.embedFont(StandardFonts.TimesRoman)
  const pages = Array.from({ length: count }, () => doc.addPage([595, 842]))
  const c = createCanvas(1190, 1684),
    g = c.getContext('2d')
  for (const [i, p] of pages.entries()) {
    const lines = [
      [i === 0 ? 'Inhaltsverzeichnis' : i === 1 ? '1 Die Blumenwiese' : '2 Der Rosengarten', 30],
      ...(i === 0
        ? [
            ['Die Blumenwiese .......................... 2', 19],
            ['Der Rosengarten .......................... 3', 19],
          ]
        : [
            ['Auf der Wiese wachsen Blumen und Klee.', 19],
            ['Ein kleines Beispiel zum Lesen und Markieren.', 19],
            ['Botanische Beobachtungen im Sommer.', 19],
          ]),
      ['Beispielseite ' + (i + 1), 14],
    ]
    if (file === 'Scan' || file === 'LangScan') {
      g.fillStyle = 'white'
      g.fillRect(0, 0, c.width, c.height)
      g.fillStyle = 'black'
      lines.forEach(([s, n], j) => {
        g.font = n * 2 + 'px sans-serif'
        g.fillText(s, 100, 200 + j * 130)
      })
      const img =
        file === 'LangScan'
          ? await doc.embedJpg(c.toBuffer('image/jpeg', 82))
          : await doc.embedPng(c.toBuffer('image/png'))
      p.drawImage(img, { x: 0, y: 0, width: 595, height: 842 })
      if (file === 'LangScan') {
        // Simulate the invisible text layer of an already recognised scan.
        lines.forEach(([s, n], j) =>
          p.drawText(s, { font: regular, size: n, x: 50, y: 742 - j * 65, opacity: 0 }),
        )
      }
    } else {
      lines.forEach(([s, n], j) =>
        p.drawText(s, { font: regular, size: n, x: 60, y: 744 - j * 54, color: rgb(0.21, 0.14, 0.18) }),
      )
      p.drawText('TESTDOKUMENT   /   ' + (i + 1), { font: regular, x: 60, y: 48, size: 11 })
      p.drawLine({ start: { x: 60, y: 780 }, end: { x: 535, y: 780 }, color: rgb(0.8, 0.55, 0.6) })
      if (i === 2) {
        p.drawText('Blumen-', { x: 60, y: 440, size: 18 })
        p.drawText('garten', { x: 60, y: 416, size: 18 })
      }
      if (i === 3) {
        for (let j = 0; j < 2; j++) {
          p.drawText('Rose', { x: 60, y: 460 - 32 * j, size: 18 })
          p.drawText('Rot', { x: 300, y: 460 - 32 * j, size: 18 })
        }
      }
    }
  }
  if (file === 'Text') {
    for (const [i, author] of ['Mira', 'Kim', 'Mira'].entries()) {
      const page = pages[i + 2]
      page.node.addAnnot(
        doc.context.register(
          doc.context.obj({
            Type: 'Annot',
            Subtype: 'Text',
            Rect: [495, 650, 515, 670],
            P: page.ref,
            T: PDFString.of(author),
            Contents: PDFString.of('Hinweis ' + (i + 1)),
          }),
        ),
      )
    }
  }
  if (file === 'Lang') {
    const o = doc.context.obj({ Type: 'Outlines', Count: 1 }),
      r = doc.context.register(o)
    const k = doc.context.register(
      doc.context.obj({
        Parent: r,
        Title: PDFString.of('Die Blumenwiese'),
        Dest: [pages[1].ref, 'Fit'],
      }),
    )
    o.set(PDFName.of('First'), k)
    o.set(PDFName.of('Last'), k)
    doc.catalog.set(PDFName.of('Outlines'), r)
  }
  writeFileSync(where + file + '.pdf', await doc.save())
}
const c = createCanvas(200, 100),
  g = c.getContext('2d')
g.fillStyle = '#be5580'
g.beginPath()
g.arc(100, 50, 45, 0, Math.PI * 2)
g.fill()
writeFileSync(where + 'Siegel.png', c.toBuffer('image/png'))
