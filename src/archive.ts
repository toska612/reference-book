import { z } from 'zod'
import { current, db, hash, integrate, transaction, save, type Local, type Revision } from './db'
import { editionFiles, keepsPages } from './pageOrder'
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
const bookPages = {
  edition: z.object({ file: original, order: page.array() }).optional(),
  cover: image,
  first: z.object(dims),
  count: page,
  size: number,
  outline: chapter.array(),
  labels: str.array(),
}
const versionIndex = number.int().nonnegative()
const value = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('book'),
    trashedAt: number.positive().optional(),
    ...bookPages,
    title: str,
    author: str,
    scan: z.boolean(),
    history: z
      .object({
        active: versionIndex,
        versions: z
          .object({ ...bookPages, at: number, parent: versionIndex.optional() })
          .array()
          .min(1),
      })
      .optional(),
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
    if (v?.kind === 'book') {
      const versions = v.history?.versions ?? []
      for (const { edition, count } of [v, ...versions])
        if (
          edition &&
          (edition.order.length !== count ||
            new Set(edition.order).size !== count ||
            edition.file === r.book)
        )
          throw Error('Ungültige Seitenzuordnung.')
      if (v.history) {
        const active = versions[v.history.active]
        if (
          !active ||
          active.edition?.file !== v.edition?.file ||
          active.count !== v.count ||
          active.size !== v.size ||
          active.edition?.order.some((n, i) => n !== v.edition?.order[i]) ||
          versions.some((ver, i) =>
            i === 0
              ? ver.parent !== undefined
              : ver.parent === undefined || ver.parent >= i || !keepsPages(versions[ver.parent], ver),
          )
        )
          throw Error('Ungültige Buchsicherung.')
      }
    }
    if (
      (r.key === r.book && v !== null && v.kind !== 'book') ||
      (v?.kind === 'book' && (r.key !== r.book || r.book === '*')) ||
      (v?.kind === 'ocr' && (v.index.book !== r.book || v.index.id !== r.book + ':' + v.index.page))
    )
      throw Error('Falsche Buchzuordnung.')
  }
  return out.data as Revision[]
}
function editions(edits: Revision[]) {
  return [...new Set(edits.flatMap(({ value: v }) => (v?.kind === 'book' ? [...editionFiles(v)] : [])))]
}
export async function archive(book: string, progress?: (s: string) => void, verify = false) {
  const { ZipWriter, BlobWriter, BlobReader, TextReader } = await import('@zip.js/zip.js')
  const { file, edits, view, indexes, copies } = await db.transaction(
    'r',
    [db.files, db.heads, db.pages, db.views],
    async () => {
      const edits = (await db.heads.where('book').anyOf(book, '*').toArray()).flatMap((h) => h.versions)
      return {
        file: await db.files.get(book),
        edits,
        copies: await db.files.bulkGet(editions(edits)),
        view: await db.views.get(book),
        indexes: (await db.pages.where('book').equals(book).toArray()).filter((i) => !i.ocr),
      }
    },
  )
  if (!file) throw Error('Original-PDF fehlt.')
  if (verify) {
    progress?.('Buchdaten prüfen …')
    revisions(edits)
    if (!edits.some((r) => r.key === book && r.value?.kind === 'book'))
      throw Error('Das Buch wurde inzwischen entfernt.')
    for (const pdf of [file, ...copies])
      if (!pdf || (await hash(pdf.blob)) !== pdf.id)
        throw Error('Eine PDF fehlt oder ist beschädigt. Die bisherige Sicherung bleibt erhalten.')
  }
  const manifest = { schema: copies.length ? 2 : 1, book, edits, view, indexes }
  const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false })
  await writer.add('Original.pdf', new BlobReader(file.blob), {
    level: 0,
    onprogress: (n, total) => progress?.('Original sichern · ' + Math.round((n / total) * 100) + ' %'),
  })
  for (const entry of copies) {
    if (!entry) throw Error('Erweiterte PDF fehlt.')
    await writer.add('Fassungen/' + entry.id + '.pdf', new BlobReader(entry.blob), {
      level: 0,
      onprogress: (n, total) =>
        progress?.('Erweiterte PDF sichern · ' + Math.round((n / total) * 100) + ' %'),
    })
  }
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
      files.length < 2
    )
      throw Error()
    const data = JSON.parse(await meta.getData(new TextWriter()))
    const blob = await pdf.getData(new BlobWriter('application/pdf'), {
      onprogress: (n, total) =>
        progress?.('Original wiederherstellen · ' + Math.round((n / total) * 100) + ' %'),
    })
    const edits = revisions(data.edits)
    const hashes = editions(edits)
    if (files.length !== hashes.length + 2 || data.schema !== (hashes.length ? 2 : 1)) throw Error()
    const copies = []
    for (const id of hashes) {
      const entry = files.find((e) => e.filename === 'Fassungen/' + id + '.pdf')
      if (!entry || entry.directory) throw Error()
      const extended = await entry.getData(new BlobWriter('application/pdf'))
      if ((await hash(extended)) !== id) throw Error()
      copies.push({ id, blob: extended })
    }
    return { data, blob, copies, edits }
  } catch {
    throw Error('Unvollständige oder beschädigte ZIP-Sicherung.')
  } finally {
    await reader.close()
  }
}
export async function inspectArchive(file: Blob, progress?: (s: string) => void) {
  const { data, blob, copies, edits } = await extractArchive(file, progress)
  const book = await hash(blob, (p) => progress?.('Original prüfen · ' + Math.round(100 * p) + ' %'))
  if (book !== data.book) throw Error('Originaldatei oder Sicherungsversion stimmt nicht überein.')
  const pages = index.array().parse(data.indexes)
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
  return { book, blob, copies, edits, pages, view }
}

export async function restore(file: Blob, progress?: (s: string) => void) {
  return restoreChecked(await inspectArchive(file, progress))
}

export type CheckedArchive = Awaited<ReturnType<typeof inspectArchive>>
export async function restoreChecked(
  { book, blob, copies, edits, pages, view }: CheckedArchive,
  recoverDeleted = false,
) {
  await transaction(async () => {
    const head = await db.heads.get(book)
    const previous = current(head)
    if (previous?.kind === 'book' && previous.trashedAt)
      throw Error(
        'Dieses Buch liegt im Papierkorb. Stelle es dort vor dem Einlesen der Sicherung wieder her.',
      )
    const removed = head?.kind === 'deleted'
    for (const entry of copies) if (!(await db.files.get(entry.id))) await db.files.put(entry)
    if (!(await db.files.get(book))) await db.files.put({ id: book, blob })
    for (const p of pages) if (!(await db.pages.get(p.id))) await db.pages.put(p)
    for (const v of edits) {
      const rescue =
        recoverDeleted && v.value && ['sheet', 'bookmark', 'collection', 'mark'].includes(v.value.kind)
      const old =
        v.book === book && v.value && (removed || rescue) ? await db.heads.get(v.key) : undefined
      if (old?.kind === 'deleted' && old.versions.length === 1) await save(book, v.key, v.value)
      else await integrate(v, true)
    }
    if (view && !(await db.views.get(book))) await db.views.put(view)
  })
  return book
}
