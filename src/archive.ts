import { z } from 'zod'
import { db, hash, integrate, transaction, type Local, type Revision } from './db'
import { tools, penKinds } from './model'
import { builtinStickers } from './stickers'

const number = z.number().finite(),
  str = z.string(),
  page = number.int().min(1),
  key = str.min(1).max(256)
const original = str.regex(/^[0-9a-f]{64}$/)
const stickerPaths = new Set(builtinStickers.map((s) => s.src))
const image = str.refine(
  (src) => stickerPaths.has(src) || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src),
)
const chapter = z.object({ name: str, page, depth: number, y: number.optional() })
const point = { x: number, y: number },
  dims = { w: number.positive(), h: number.positive() }
const tool = z.enum(Object.keys(tools) as [string, ...string[]])
const style = {
  penKind: z.enum(penKinds).optional(),
  smoothing: number.min(0).max(100).optional(),
  color: str,
  fill: str,
  width: number.positive(),
  alpha: number.min(0).max(1),
  font: str,
  size: number.positive(),
  align: str,
  start: str,
  end: str,
  lock: z.boolean(),
  usePressure: z.boolean(),
}
const index = z.object({
  id: key,
  book: original,
  page,
  ...dims,
  words: z.array(z.object({ ...point, ...dims, s: str, line: number, angle: number.optional() })),
  ocr: z.boolean(),
  crop: z.object({ ...point, ...dims }).optional(),
})
const value = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('book'),
    title: str,
    author: str,
    cover: image,
    first: z.object(dims),
    count: page,
    size: number,
    scan: z.boolean(),
    outline: chapter.array(),
    labels: str.array(),
  }),
  z.object({
    kind: z.literal('mark'),
    ...point,
    w: number.nonnegative(),
    h: number.nonnegative(),
    ...style,
    rotation: number,
    tool,
    page,
    sheet: key.optional(),
    points: z.array(z.object({ ...point, pressure: number.optional() })).optional(),
    image: image.optional(),
    text: str.optional(),
    quote: str.optional(),
    markerGroup: str.optional(),
    author: str.optional(),
  }),
  z.object({
    kind: z.literal('sheet'),
    sections: page.optional(),
    page,
    font: str.optional(),
    text: str,
    size: number.positive(),
    name: str,
    paper: str,
    chapter: str.optional(),
  }),
  z.object({ kind: z.literal('bookmark'), page, y: number, name: str, color: str }),
  z.object({
    kind: z.literal('collection'),
    name: str,
    description: str.optional(),
    pages: page.array(),
    excludedSheets: key.array().optional(),
  }),
  z.object({
    kind: z.literal('sticker'),
    addedAt: number.nonnegative().optional(),
    name: str,
    src: image,
    ratio: number.positive(),
    set: str,
    favorite: z.boolean(),
  }),
  z.object({
    kind: z.literal('preset'),
    name: str,
    tool,
    set: str,
    order: number,
    favorite: z.boolean(),
    style: z.object(style),
  }),
  z.object({
    kind: z.literal('labels'),
    items: z.array(z.object({ page, first: number, format: str, prefix: str })),
  }),
  z.object({ kind: z.literal('toc'), items: chapter.array(), systematicPage: page.optional() }),
  z.object({ kind: z.literal('ocr'), index }),
  z.object({ kind: z.literal('position'), page, y: number }),
])
const version = z.object({
  key,
  book: z.union([original, z.literal('*')]),
  time: number,
  rev: key,
  clock: z.record(key, number.int().nonnegative()),
  value: value.nullable(),
})
export function revisions(data: unknown) {
  const out = version.array().safeParse(data)
  if (!out.success) throw Error('Unbekannte oder beschädigte Notizdaten. Lokaler Stand bleibt erhalten.')
  for (const r of out.data) {
    const v = r.value
    if (
      (v?.kind === 'book' && r.key !== r.book) ||
      (v?.kind === 'ocr' && (v.index.book !== r.book || v.index.id !== r.book + ':' + v.index.page))
    )
      throw Error('Falsche Buchzuordnung.')
  }
  return out.data as Revision[]
}
export async function archive(book: string, progress?: (s: string) => void) {
  const { ZipWriter, BlobWriter, BlobReader, TextReader } = await import('@zip.js/zip.js')
  const { file, edits, view, indexes } = await db.transaction(
    'r',
    [db.files, db.heads, db.pages, db.views],
    async () => ({
      file: await db.files.get(book),
      edits: (await db.heads.where('book').anyOf(book, '*').toArray()).flatMap((h) => h.versions),
      view: await db.views.get(book),
      indexes: (await db.pages.where('book').equals(book).toArray()).filter((i) => !i.ocr),
    }),
  )
  if (!file) throw Error('Original-PDF fehlt.')
  const manifest = { schema: 1, book, edits, view, indexes }
  const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false })
  await writer.add('Original.pdf', new BlobReader(file.blob), {
    level: 0,
    onprogress: (n, total) => progress?.('Original sichern · ' + Math.round((n / total) * 100) + ' %'),
  })
  progress?.('Notizen und Bilder sichern …')
  await writer.add('Buch.json', new TextReader(JSON.stringify(manifest)), { level: 4 })
  return writer.close()
}
async function extractArchive(file: Blob, progress?: (s: string) => void) {
  const { ZipReader, BlobReader, BlobWriter, TextWriter } = await import('@zip.js/zip.js')
  const reader = new ZipReader(new BlobReader(file), {
    useWebWorkers: false,
    checkSignature: true,
    checkOverlappingEntry: true,
  })
  try {
    const files = await reader.getEntries()
    const pdf = files.find((e) => e.filename === 'Original.pdf')
    const meta = files.find((e) => e.filename === 'Buch.json')
    if (
      !pdf ||
      !meta ||
      pdf.directory ||
      meta.directory ||
      meta.uncompressedSize >= 2 ** 31 ||
      files.length !== 2
    )
      throw Error()
    const data = JSON.parse(await meta.getData(new TextWriter()))
    const blob = await pdf.getData(new BlobWriter('application/pdf'), {
      onprogress: (n, total) =>
        progress?.('Original wiederherstellen · ' + Math.round((n / total) * 100) + ' %'),
    })
    return { data, blob }
  } catch {
    throw Error('Unvollständige oder beschädigte ZIP-Sicherung.')
  } finally {
    await reader.close()
  }
}
export async function restore(file: Blob, progress?: (s: string) => void) {
  const { data, blob } = await extractArchive(file, progress)
  const book = await hash(blob, (p) => progress?.('Original prüfen · ' + Math.round(100 * p) + ' %'))
  if (book !== data.book || data.schema !== 1)
    throw Error('Originaldatei oder Sicherungsversion stimmt nicht überein.')
  const edits = revisions(data.edits),
    pages = index.array().parse(data.indexes)
  if (
    !edits.some((r) => r.key === book && r.value?.kind === 'book') ||
    edits.some((r) => r.book !== book && r.book !== '*') ||
    pages.some((p) => p.book !== book || p.id !== book + ':' + p.page)
  )
    throw Error('Buchzuordnung ungültig.')
  const view = data.view as Local | undefined
  if (
    view &&
    (view.id !== book ||
      !['single', 'double', 'cover', 'grid'].includes(view.layout) ||
      ![0, 90, 180, 270].includes(view.rotate) ||
      !Number.isInteger(view.cols) ||
      view.cols < 1 ||
      view.cols > 8 ||
      !Array.isArray(view.edges))
  )
    throw Error('Ansicht ungültig.')
  await transaction(async () => {
    if (!(await db.files.get(book))) await db.files.put({ id: book, blob })
    for (const p of pages) if (!(await db.pages.get(p.id))) await db.pages.put(p)
    for (const v of edits) await integrate(v, true)
    if (view && !(await db.views.get(book))) await db.views.put(view)
  })
  return book
}
