import {
  getDocument,
  GlobalWorkerOptions,
  PDFDataRangeTransport,
  Util,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createWorker, OEM, type Worker } from 'tesseract.js'
import { pageAnchor } from './pageOrder'
import { db, hash, pageKey, save, addBook, type BookRef } from './db'
import { registeredBook } from './books'
import {
  type Word,
  type IndexPage,
  type Box,
  type Chapter,
  type Book,
  type View,
  type Size,
  clamp,
} from './model'
const assets = new URL('/engine/', location.href).href
GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs'
export type PDF = PDFDocumentProxy
export type Page = PDFPageProxy
export function loadPDF(file: Blob) {
  class Source extends PDFDataRangeTransport {
    cancelled = false
    async requestDataRange(begin: number, end: number) {
      try {
        const chunk = await file.slice(begin, end).arrayBuffer()
        if (!this.cancelled) this.onDataRange(begin, new Uint8Array(chunk))
      } catch {
        if (!this.cancelled) {
          this.abort()
          void task.destroy()
          window.dispatchEvent(new CustomEvent('reader-error', { detail: 'Datei nicht mehr lesbar.' }))
        }
      }
    }
    abort() {
      this.cancelled = true
    }
  }
  const task = getDocument({
    range: new Source(file.size, null),
    disableStream: true,
    disableAutoFetch: true,
    rangeChunkSize: 512 * 1024,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  })
  return task.promise
}
export async function destination(pdf: PDF, dest: unknown) {
  const a = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
  if (!Array.isArray(a)) return
  const page = typeof a[0] === 'number' ? a[0] + 1 : 1 + (await pdf.getPageIndex(a[0]))
  const top = a[1]?.name === 'XYZ' ? a[3] : a[1]?.name === 'FitH' ? a[2] : null
  const y =
    typeof top === 'number'
      ? (await pdf.getPage(page)).getViewport({ scale: 1 }).convertToViewportPoint(0, top)[1]
      : 0
  return { page, y }
}
async function outline(pdf: PDF) {
  const out: Chapter[] = []
  async function visit(node: Awaited<ReturnType<PDF['getOutline']>>[number], depth: number) {
    const pos = await destination(pdf, node.dest).catch(() => undefined)
    if (pos) out.push({ ...pos, name: node.title, depth })
    for (const child of node.items) await visit(child, depth + 1)
  }
  for (const node of (await pdf.getOutline()) || []) await visit(node, 0)
  return out
}
export function size(p: Page): Size {
  const v = p.getViewport({ scale: 1 })
  return { w: v.width, h: v.height }
}
export function render(
  p: Page,
  c: HTMLCanvasElement,
  zoom: number,
  config?: ReturnType<PDF['getOptionalContentConfig']>,
) {
  const s = size(p),
    scale = Math.min(zoom, Math.sqrt(10000000 / (s.w * s.h)), 7500 / Math.max(s.w, s.h))
  const viewport = p.getViewport({ scale })
  c.width = Math.ceil(viewport.width)
  c.height = Math.ceil(viewport.height)
  return p.render({ canvas: c, viewport, optionalContentConfigPromise: config })
}
export async function raster(p: Page, z: number, config?: ReturnType<PDF['getOptionalContentConfig']>) {
  const c = document.createElement('canvas')
  await render(p, c, z, config).promise
  return c
}
export function slice(c: HTMLCanvasElement, b: Box, s: Size) {
  const dst = document.createElement('canvas')
  const k = c.width / s.w,
    j = c.height / s.h
  dst.width = Math.max(1, b.w * k)
  dst.height = Math.max(1, b.h * j)
  dst.getContext('2d')!.drawImage(c, b.x * k, b.y * j, b.w * k, b.h * j, 0, 0, dst.width, dst.height)
  return dst
}
export function findCrop(c: HTMLCanvasElement, s: Size): Box {
  const { width: w, height: h } = c,
    data = c.getContext('2d')!.getImageData(0, 0, w, h).data
  let l = w,
    r = 0,
    t = h,
    b = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (data[i] + data[i + 1] + data[i + 2] < 680 && data[i + 3] > 100) {
        l = Math.min(l, x)
        r = Math.max(r, x)
        t = Math.min(t, y)
        b = Math.max(b, y)
      }
    }
  if (r <= l || b <= t) return { x: 0, y: 0, ...s }
  l = Math.max(0, l - 6)
  r = Math.min(w, r + 6)
  t = Math.max(0, t - 6)
  b = Math.min(h, b + 6)
  return { x: (l * s.w) / w, y: (t * s.h) / h, w: ((r - l) * s.w) / w, h: ((b - t) * s.h) / h }
}
export async function pdfWords(p: Page): Promise<Word[]> {
  const v = p.getViewport({ scale: 1 }),
    tc = await p.getTextContent(),
    words: Word[] = []
  const ctx = document.createElement('canvas').getContext('2d')!
  let line = 0,
    lastY = -1,
    breakLine = false
  for (const item of tc.items) {
    if (!('str' in item)) continue
    if (!item.str.trim()) {
      if (item.hasEOL) breakLine = true
      continue
    }
    const m = Util.transform(v.transform, item.transform)
    const h = Math.hypot(m[2], m[3]) || 12,
      angle = Math.atan2(m[1], m[0]),
      cs = Math.cos(angle),
      sn = Math.sin(angle)
    if (breakLine || Math.abs(lastY - m[5]) > h * 0.5) line++
    breakLine = item.hasEOL
    lastY = m[5]
    const style = tc.styles[item.fontName]
    ctx.font = h + 'px ' + (style?.fontFamily || 'serif')
    const ratio = (item.width * v.scale) / Math.max(ctx.measureText(item.str).width, 0.01)
    for (const match of item.str.matchAll(/\S+/gu)) {
      const dx = ctx.measureText(item.str.slice(0, match.index)).width * ratio,
        dy = -h * (style?.ascent || 0.82)
      words.push({
        s: match[0],
        x: m[4] + cs * dx - sn * dy,
        y: m[5] + sn * dx + cs * dy,
        w: Math.max(0.5, ctx.measureText(match[0]).width * ratio),
        h,
        line,
        angle,
      })
    }
  }
  return words
}
export async function importPDF(file: File, title: string, progress: (s: string) => void) {
  const id = await hash(file, (f) => progress('Datei prüfen · ' + Math.round(100 * f) + ' %'))
  const registered = await registeredBook(id)
  if (registered) return registered
  const pdf = await loadPDF(file)
  try {
    const p = await pdf.getPage(1)
    const meta = (await pdf.getMetadata().catch(() => null))?.info as
      { Title?: string; Author?: string } | undefined
    let scan = true
    for (const n of new Set([1, Math.min(pdf.numPages, 2), Math.ceil(pdf.numPages / 2)])) {
      if ((await pdfWords(await pdf.getPage(n))).length > 2) {
        scan = false
        break
      }
    }
    const book: Book = {
      kind: 'book',
      size: file.size,
      count: pdf.numPages,
      title: title.trim() || meta?.Title || file.name.replace(/\.pdf$/i, ''),
      author: meta?.Author || '',
      cover: (await raster(p, 260 / size(p).w)).toDataURL('image/jpeg', 0.84),
      first: size(p),
      scan,
      outline: await outline(pdf).catch(() => []),
      labels: (await pdf.getPageLabels()) || [],
    }
    // A sliced File can still point at the user's path in Chromium (including private profiles).
    // Stream to a standalone Blob before committing the library record.
    progress('Unabhängige Buchkopie speichern …')
    let snapshot: Blob
    try {
      snapshot = await new Response(file.stream(), {
        headers: { 'Content-Type': 'application/pdf' },
      }).blob()
    } catch {
      // Chromium can report a local disk-space failure as a network error here.
      throw Error(
        'Die PDF konnte nicht lokal kopiert werden. Bitte freien Speicher und Dateizugriff prüfen.',
      )
    }
    if (
      snapshot.size !== file.size ||
      (await hash(snapshot, (f) => progress('Buchkopie prüfen · ' + Math.round(100 * f) + ' %'))) !== id
    )
      throw Error(
        'Die Kopie stimmt nicht mit der ursprünglichen PDF überein. Bitte die Datei erneut öffnen.',
      )
    await addBook(id, book, snapshot)
    await navigator.storage?.persist?.().catch(() => false)
    return id
  } finally {
    await pdf.loadingTask.destroy()
  }
}
let ocr: Promise<Worker> | undefined,
  langUsed = ''
export async function stopOCR() {
  const w = ocr
  ocr = undefined
  langUsed = ''
  if (w) await (await w.catch(() => null))?.terminate()
}
export async function recognize(c: HTMLCanvasElement, lang: string, b: Box): Promise<Word[]> {
  if (lang !== langUsed || !ocr) {
    await stopOCR()
    langUsed = lang
    ocr = createWorker(lang, OEM.LSTM_ONLY, {
      workerPath: assets + 'worker.min.js',
      corePath: assets,
      langPath: assets.slice(0, -1),
      workerBlobURL: false,
      gzip: false,
      cacheMethod: 'none',
      errorHandler: () => {},
    })
  }
  try {
    const worker = await ocr!
    const { data } = await worker.recognize(c, {}, { blocks: true })
    const out: Word[] = []
    let line = 0
    for (const block of data.blocks || [])
      for (const para of block.paragraphs)
        for (const l of para.lines) {
          line++
          for (const word of l.words) {
            const { x0, y0, x1, y1 } = word.bbox
            if (word.text.trim())
              out.push({
                line,
                s: word.text.trim(),
                x: b.x + (x0 * b.w) / c.width,
                y: b.y + (y0 * b.h) / c.height,
                w: ((x1 - x0) * b.w) / c.width,
                h: ((y1 - y0) * b.h) / c.height,
              })
          }
        }
    return out
  } catch {
    ocr = undefined
    throw Error('Lokale OCR fehlgeschlagen. Sprachdaten prüfen und Erkennung erneut starten.')
  }
}
export async function indexOne(
  ref: BookRef,
  p: Page,
  lang?: string,
  force = false,
  signal?: AbortSignal,
) {
  const book = typeof ref === 'string' ? ref : ref.id,
    page = typeof ref === 'string' ? p.pageNumber : pageAnchor(ref, p.pageNumber),
    id = pageKey(book, page),
    known = await db.pages.get(id)
  if (known && !force && (!lang || known.words.length || known.ocr)) return known
  signal?.throwIfAborted()
  const s = size(p)
  const words = known?.words || (await pdfWords(p))
  signal?.throwIfAborted()
  const index: IndexPage = { ...s, id, book, page, words, ocr: false, crop: known?.crop }
  if (lang && (force || !words.length)) {
    const canvas = await raster(p, clamp(1950 / s.w, 1, 3.5))
    index.words = await recognize(canvas, lang, { x: 0, y: 0, ...s })
    index.ocr = true
    canvas.width = 0
    if (!signal?.aborted) await save(book, 'ocr:' + id, { kind: 'ocr', index })
  } else
    await db.transaction('rw', db.pages, async () => {
      if (!(await db.pages.get(id))) await db.pages.put(index)
    })
  return index
}
export async function optional(pdf: PDF, v: View) {
  const oc = await pdf.getOptionalContentConfig()
  for (const id of v.layers) {
    const g = oc.getGroup(id)
    if (g) oc.setVisibility(id, !g.visible)
  }
  return oc
}
