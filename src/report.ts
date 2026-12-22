import { PDFDocument, PDFHexString, rgb, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import {
  type Book,
  type Mark,
  type Sheet,
  type Item,
  type View,
  type Chapter,
  tools,
  manualCrop,
} from './model'
import { type PDF, raster, size, findCrop, slice, optional } from './pdf'
import { db, items, pageKey, displayHeads } from './db'
import { chapterAt, extract, inside } from './text'
import { wrap, prepare, paint, paper } from './art'
import { A4, sheetLines, sheetSlices, sheetInset, type SheetSlice } from './sheetLayout'
import { png } from './native'
import { family } from './fonts'

import { context, plan, type PrintOptions } from './reportPlan'
function tint(c: HTMLCanvasElement, v: View, o: PrintOptions) {
  if (!o.ink && (!o.filter || (v.filter === 'Original' && v.brightness === 100 && v.contrast === 100)))
    return
  const ctx = c.getContext('2d')!,
    data = ctx.getImageData(0, 0, c.width, c.height)
  const colors = (s: string) => [1, 3, 5].map((i) => parseInt(s.substring(i, i + 2), 16))
  const light = colors(v.light),
    dark = colors(v.dark)
  for (let i = 0; i < data.data.length; i += 4) {
    const a = data.data,
      l = (0.21 * a[i] + 0.72 * a[i + 1] + 0.07 * a[i + 2]) / 255
    for (let k = 0; k < 3; k++) {
      const val = a[i + k]
      const filtered = o.ink
        ? 255 * l * 0.8 + 51
        : v.filter === 'Schwarzweiß'
          ? l * 255
          : v.filter === 'Umkehr'
            ? 255 - val
            : v.filter === 'Dunkel'
              ? 230 - val * 0.8
              : v.filter === 'Kontrast'
                ? (val - 128) * 1.6 + 128
                : v.filter === 'Eigene'
                  ? dark[k] + (light[k] - dark[k]) * l
                  : v.filter === 'Original'
                    ? val
                    : val * (v.filter === 'Blush' ? [1, 0.9, 0.94] : [1, 0.965, 0.91])[k]
      a[i + k] = o.ink
        ? filtered
        : (((filtered * v.brightness) / 100 - 127.5) * v.contrast) / 100 + 127.5
    }
  }
  ctx.putImageData(data, 0, 0)
}
export async function makeReport(
  book: Item<Book>,
  pdf: PDF | null,
  title: string,
  v: View,
  toc: Chapter[],
  label: (p: number) => string,
  o: PrintOptions,
  progress: (t: string) => void,
  signal: AbortSignal,
  sheetStart?: (id: string, page: number) => void,
) {
  const id = book.id
  const records = displayHeads(
    await db.heads
      .where('[book+kind]')
      .anyOf([
        [id, 'mark'],
        [id, 'sheet'],
      ])
      .toArray(),
    book,
  )
  const all = [...items<Mark>(records, 'mark'), ...items<Sheet>(records, 'sheet')]
  const { pageList, notes, relevant } = plan(all, o)
  if (!pageList.length) throw Error('Keine Inhalte für diese Auswahl.')
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.registerFontkit(fontkit)
  const font = await doc.embedFont(await (await fetch('/engine/inter.woff')).arrayBuffer(), {
    subset: true,
  })
  const typefaces = new Map([['Inter', font]])
  async function reportFont(name?: string) {
    const f = family(name)
    if (f === 'serif' || f === 'monospace') return font
    if (!typefaces.has(f)) {
      const file = f.toLowerCase().replaceAll(' ', '-')
      const bytes = await (await fetch('/engine/' + file + '.woff')).arrayBuffer()
      typefaces.set(f, await doc.embedFont(bytes, { subset: true }))
    }
    return typefaces.get(f)!
  }
  const ink = rgb(0.2, 0.15, 0.17),
    accent = o.ink || o.plain ? ink : rgb(0.62, 0.28, 0.41)
  const [w, h] = o.paper === 'Letter' ? [612, 792] : o.paper === 'A5' ? [420, 595] : [595, 842]
  const factor = o.scale / 100
  const bow = o.plain || o.ink ? null : await doc.embedPng(await (await fetch('/bow.png')).arrayBuffer())
  const oc = pdf ? optional(pdf, v) : undefined
  function sourcePage(page: number) {
    if (!pdf) throw Error('Das Original für die Buchseite fehlt.')
    return pdf.getPage(page)
  }
  async function place(out: PDFPage, c: HTMLCanvasElement, box: number[], jpg = false) {
    const image = jpg
      ? await doc.embedJpg(c.toDataURL('image/jpeg', 0.92))
      : await doc.embedPng(await (await png(c)).arrayBuffer())
    const [x, y, bw, bh] = box,
      k = Math.min(bw / c.width, bh / c.height) * factor
    const width = c.width * k,
      height = c.height * k
    out.drawImage(image, { x: x + (bw - width) / 2, y: y + (bh - height) / 2, width, height })
    c.width = 0
  }
  const measure = (s: string, n: number) => font.widthOfTextAtSize(s, n)
  function draw(out: PDFPage, t: string, x: number, y: number, n: number, color = ink) {
    out.drawText(t.replace(/\t/g, '    '), { x, y, size: n, font, color })
  }
  function header(page: number, name: string) {
    const out = doc.addPage([w, h])
    if (bow) out.drawImage(bow, { x: 34, y: h - 58, width: 32, height: 24 })
    const a = context(page, toc, label)
    draw(out, a, 72, h - 48, Math.min(11, (w - 110) / Math.max(1, measure(a, 1))), accent)
    out.drawLine({
      start: { x: 36, y: h - 66 },
      end: { x: w - 36, y: h - 66 },
      thickness: 0.6,
      color: accent,
    })
    draw(out, name, 36, h - 90, Math.min(14, (w - 72) / Math.max(measure(name, 1), 1)), accent)
    draw(out, title.slice(0, 56), 36, 23, 9)
    draw(out, String(doc.getPageCount()), w - 52, 23, 9)
    return out
  }
  function paragraph(page: number, name: string, text: string) {
    let out = header(page, name),
      y = h - 117
    const size = 12 * factor
    for (const line of wrap(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    '), w - 80, (s) =>
      font.widthOfTextAtSize(s, size),
    )) {
      if (y < 46) {
        out = header(page, name + ' · Fortsetzung')
        y = h - 117
      }
      out.drawText(line, { x: 40, y, size, font, color: ink })
      y -= size * 1.52
    }
  }
  async function notesForPage(page: number, original: Mark[]) {
    const markup = ['marker', 'wave', 'underline', 'strike']
    const legacy = original.some((m) => markup.includes(m.tool) && !m.quote)
    const words = legacy ? (await db.pages.get(pageKey(book, page)))?.words : []
    const drawings: Mark[] = []
    const name = 'Notizen und Textstellen'
    let out: PDFPage | undefined
    let y = 0
    const size = 12 * factor
    function space(lines: number) {
      if (!out || y - lines * size * 1.52 < 40) {
        out = header(page, out ? name + ' · Fortsetzung' : name)
        y = h - 117
      }
      return out
    }
    for (const m of [...original].sort((a, b) => a.y - b.y || a.x - b.x)) {
      const quote = markup.includes(m.tool)
        ? m.quote || extract(words?.filter((word) => inside(word, m)) || [])
        : ''
      const text = m.text || quote
      if (!text) {
        drawings.push(m)
        continue
      }
      const c = /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#9e4768'
      const channel = (i: number) => parseInt(c.slice(i, i + 2), 16) / 255
      const color = o.ink ? ink : rgb(channel(1), channel(3), channel(5))
      const face = quote ? font : await reportFont(m.font)
      const start = space(2)
      start.drawCircle({ x: 44, y: y + 3, size: 3.3, color })
      draw(start, tools[m.tool], 54, y, 10, accent)
      y -= size * 1.55
      for (const line of wrap(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    '), w - 86, (s) =>
        face.widthOfTextAtSize(s, size),
      )) {
        const target = space(1)
        if (quote && line) {
          const width = measure(line, size)
          if (m.tool === 'marker')
            target.drawRectangle({
              x: 40,
              y: y - size * 0.23,
              width: width + 4,
              height: size * 1.2,
              color,
              opacity: o.ink ? 0.09 : m.alpha,
            })
          else {
            const level = m.tool === 'strike' ? y + size * 0.3 : y - size * 0.14
            target.drawLine({
              start: { x: 42, y: level },
              end: { x: 42 + width, y: level },
              color,
              thickness: 1,
            })
          }
        }
        target.drawText(line, { x: 42, y, size, font: face, color: ink })
        y -= size * 1.52
      }
      y -= 9
    }
    return drawings
  }
  async function artwork(page: number, list: Mark[], sheet?: Sheet, slice?: SheetSlice) {
    const dims = sheet ? A4 : size(await sourcePage(page))
    const c = document.createElement('canvas'),
      z = Math.min(2, Math.sqrt(6000000 / (dims.w * dims.h)))
    c.width = dims.w * z
    c.height = dims.h * z
    const g = c.getContext('2d')!
    g.scale(z, z)
    if (sheet) paper(g, sheet, false, o.plain || o.ink)
    if (slice) {
      g.beginPath()
      g.rect(0, 0, A4.w, slice.height)
      g.clip()
      g.translate(0, -slice.top)
    }
    await prepare(list)
    for (const m of list) paint(g, m)
    if (o.ink) tint(c, v, o)
    return c
  }
  if (o.chapterSort && o.mode !== 'book') {
    const pos = (n: number) => toc.findIndex((t) => t === chapterAt(toc, n))
    pageList.sort((a, b) => pos(a) - pos(b) || a - b)
  }
  for (const [i, page] of pageList.entries()) {
    signal.throwIfAborted()
    progress('Seite ' + (i + 1) + ' von ' + pageList.length)
    const original = notes.filter((m): m is Item<Mark> => m.kind === 'mark' && m.page === page)
    if (o.mode !== 'book') {
      const drawings = await notesForPage(page, original)
      if (drawings.length) {
        const out = header(page, 'Zeichnungen und Markierungen')
        await place(out, await artwork(page, drawings), [36, 46, w - 72, h - 150])
      }
      for (const s of notes) {
        if (s.kind !== 'sheet' || s.page !== page) continue
        signal.throwIfAborted()
        const attached = relevant.filter((m): m is Item<Mark> => m.kind === 'mark' && m.sheet === s.id)
        const face = await reportFont(s.font)
        const slices = sheetSlices(s, await sheetLines(s), attached)
        const k = Math.min((w - 72) / A4.w, (h - 152) / A4.h) * factor
        for (const [part, section] of slices.entries()) {
          signal.throwIfAborted()
          const out = header(page, part ? s.name + ' · Fortsetzung' : s.name)
          if (!part) sheetStart?.(s.id, doc.getPageCount())
          const canvas = await artwork(page, section.marks, s, section)
          await place(out, canvas, [36, 46, w - 72, h - 152])
          for (const line of section.lines) {
            out.drawText(line.text, {
              x: (w - A4.w * k) / 2 + sheetInset.x * k,
              y: (h - 60 + A4.h * k) / 2 - (line.y - section.top + 2 + s.size) * k,
              size: s.size * k,
              font: face,
              color: ink,
            })
          }
        }
        const text = attached.filter((m) => m.text?.trim())
        if (text.length)
          paragraph(
            page,
            s.name + ' · Anmerkungen',
            text.map((m) => tools[m.tool] + ' · ' + m.text!.trimEnd()).join('\n\n'),
          )
      }
    }
    if (o.mode === 'book' || o.withPages) {
      const p = await sourcePage(page),
        s = size(p)
      let c = await raster(p, 2, oc)
      const crop =
        o.crop && v.crop !== 'off'
          ? v.crop === 'manual'
            ? manualCrop(s, v.edges)
            : findCrop(c, s)
          : undefined
      tint(c, v, { ...o, ink: false })
      await prepare(original)
      const g = c.getContext('2d')!
      g.scale(c.width / s.w, c.height / s.h)
      const comments = original.filter((m) => m.tool === 'comment').sort((a, b) => a.y - b.y)
      for (const m of original) if (m.tool !== 'comment') paint(g, m)
      if (o.ink) tint(c, v, o)
      if (crop) c = slice(c, crop, s)
      const [width, height] = c.width > c.height ? [h, w] : [w, h]
      const out = doc.addPage([width, height])
      // Keep book text unobstructed. A PDF reader can also open the complete Unicode note.
      const contentWidth = width - (comments.length ? 30 : 0)
      const imageHeight = c.height * Math.min(contentWidth / c.width, height / c.height) * factor
      await place(out, c, [0, 0, contentWidth, height], true)
      if (comments.length) {
        const groups = new Map<number, string[]>()
        for (const m of comments) {
          const relative = (m.y - (crop?.y || 0)) / (crop?.h || s.h)
          const y = Math.max(14, Math.min(height - 26, height / 2 + (0.5 - relative) * imageHeight))
          const previous = Array.from(groups.keys()).at(-1)
          const anchor = previous !== undefined && previous - y < 25 ? previous : y
          groups.set(anchor, [...(groups.get(anchor) || []), m.text || ''])
        }
        for (const [y, notes] of groups) {
          const ref = doc.context.register(
            doc.context.obj({
              Type: 'Annot',
              Subtype: 'Text',
              Name: 'Comment',
              Open: false,
              Rect: [contentWidth + 4, y - 8, contentWidth + 22, y + 10],
              C: o.ink ? [0.35, 0.35, 0.35] : [0.97, 0.78, 0.85],
              Contents: PDFHexString.fromText(notes.join('\n\n')),
              F: 4,
            }),
          )
          out.node.addAnnot(ref)
        }
      }
      if (o.mode !== 'book') draw(out, 'Buchseite ' + label(page) + ' · PDF ' + page, 12, 8, 8, accent)
      p.cleanup()
    }
  }
  signal.throwIfAborted()
  return new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' })
}
