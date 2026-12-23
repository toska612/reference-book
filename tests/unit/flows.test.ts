import 'fake-indexeddb/auto'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { beforeEach, expect, test, vi } from 'vitest'
import {
  db,
  save,
  items,
  current,
  hash,
  merge,
  type Revision,
  integrate,
  transaction,
} from '../../src/db'
import { archive, restore, revisions } from '../../src/archive'
import {
  builtinStickers,
  matchesSticker,
  removeStickers,
  renameStickerSet,
  sortStickers,
  stickerLibrary,
} from '../../src/stickers'
import { A4, sheetSlices, usedSections } from '../../src/sheetLayout'
import { reconcile, Drive, type Remote } from '../../src/sync'
import {
  styleFor,
  fresh,
  collectionPages,
  type Collection,
  range,
  rows,
  resize,
  geometry,
  type Word,
  type IndexPage,
  type Sheet,
  type Mark,
  type Book,
} from '../../src/model'
import { extract, label, matches, suggestions, defaultSearch } from '../../src/text'
import { plan, type PrintOptions } from '../../src/reportPlan'
import { assignSheet, collectionSheets, deleteCollection } from '../../src/collectionNotes'
import { readFileSync } from 'node:fs'

const file = new Blob([new Uint8Array(readFileSync('test-results/samples/Text.pdf'))], {
  type: 'application/pdf',
})
const id = await hash(file)
const book: Book = {
  kind: 'book',
  title: 'Test',
  cover: 'data:image/png;base64,QQ==',
  count: 8,
  author: '',
  size: file.size,
  scan: false,
  outline: [],
  labels: [],
  first: { w: 595, h: 842 },
}
const sheet: Sheet = {
  kind: 'sheet',
  page: 3,
  name: 'Blatt',
  text: 'Fassung 1',
  paper: 'Punktiert',
  size: 16,
}
let device = 'mac'
const reset = async () => {
  await Promise.all(db.tables.map((t) => t.clear()))
}
beforeEach(async () => {
  vi.unstubAllGlobals()
  device = 'mac'
  vi.stubGlobal('localStorage', { getItem: () => device, setItem: () => {} })
  await reset()
  await db.files.put({ id, blob: file })
  await save(id, id, book)
})
test('sticker paths in backups and sync stay limited to the shipped catalog and embedded images', async () => {
  expect(new Set(builtinStickers.map((s) => s.id)).size).toBe(builtinStickers.length)
  expect(builtinStickers.find((s) => s.id === 'builtin0')?.src).toBe('/bow.png')
  const first = builtinStickers[0]
  const saved = await save('*', first.id, first)
  for (const sticker of builtinStickers) {
    const revision = { ...saved, key: sticker.id, value: sticker }
    expect(revisions([revision])[0].value).toMatchObject({ src: sticker.src, set: sticker.set })
  }
  const embedded = { ...first, src: 'data:image/webp;base64,QQ==' }
  expect(revisions([{ ...saved, value: embedded }])[0].value).toMatchObject({ src: embedded.src })
  for (const src of ['/birds/unknown.webp', '/birds/../bow.png', 'https://example.org/image.webp']) {
    expect(() => revisions([{ ...saved, value: { ...first, src } }])).toThrow()
  }
})
test('Alle WebP-Sticker haben transparente Ränder und die richtigen Proportionen', async () => {
  const pictures = builtinStickers.filter((s) => s.src.endsWith('.webp'))
  expect(new Set(pictures.map((s) => s.src)).size).toBe(pictures.length)
  expect(pictures.filter((s) => s.set === 'Coquette')).toHaveLength(8)
  expect(pictures.filter((s) => matchesSticker(s, 'coquette post')).map((s) => s.name)).toEqual([
    'Rosenbrief',
  ])
  expect(pictures.filter((s) => s.set === 'Vögel')).toHaveLength(20)
  expect(pictures.filter((s) => matchesSticker(s, 'SVT'))).toHaveLength(16)
  expect(pictures.filter((s) => matchesSticker(s, '  Scoups   K-Pop ')).map((s) => s.name)).toEqual([
    'S.Coups',
  ])
  const ctx = createCanvas(48, 48).getContext('2d')
  for (const { src, ratio } of pictures) {
    const img = await loadImage(readFileSync('public' + src))
    expect(img.width / img.height, src).toBeCloseTo(ratio, 5)
    ctx.clearRect(0, 0, 48, 48)
    ctx.drawImage(img, 0, 0, 48, 48)
    const alpha = ctx.getImageData(0, 0, 48, 48).data.filter((_, i) => i % 4 === 3)
    expect(alpha.filter((a) => a < 30).length, src).toBeGreaterThan(100)
    expect(alpha.filter((a) => a > 210).length, src).toBeGreaterThan(100)
  }
})
test('extended sheets and sticker dates survive editing, revision validation and backup', async () => {
  const [bow] = builtinStickers
  const legacy = await save('*', 'old', { ...bow, name: 'Altes Bild' })
  const fresh = await save('*', 'new', { ...bow, name: 'Neues Bild', addedAt: legacy.time + 10 })
  const library = async () => stickerLibrary(await db.heads.where('book').equals('*').toArray())
  const old = (await library()).find((s) => s.id === 'old')!
  expect(old.addedAt).toBe(legacy.time)
  await removeStickers([old], 'Anderes Set')
  const value = { ...sheet, sections: 3 }
  const changed = await save(id, 'long-sheet', value)
  expect(revisions([changed, fresh]).map((r) => r.value)).toEqual([
    value,
    expect.objectContaining({ addedAt: legacy.time + 10 }),
  ])
  expect(() => revisions([{ ...changed, value: { ...value, sections: 1.5 } }])).toThrow()
  const zip = await archive(id)
  await reset()
  await restore(zip)
  expect(current(await db.heads.get('long-sheet'))).toEqual(value)
  const stickers = await library()
  const latest = sortStickers(stickers, 'newest')
  expect(latest.slice(0, 2).map((s) => s.id)).toEqual(['new', 'old'])
  expect(latest[1]).toMatchObject({ set: 'Anderes Set', addedAt: legacy.time })
  expect(sortStickers(stickers, 'oldest')[0].id).toBe(bow.id)
  expect(sortStickers(stickers, 'default')).toBe(stickers)
})
test('only occupied sheet sections print and a rotated sticker spanning a cut keeps both halves', () => {
  const sticker: Mark = {
    kind: 'mark',
    page: sheet.page,
    tool: 'sticker',
    x: 10,
    y: 802,
    w: 150,
    h: 20,
    rotation: 90,
    ...styleFor('sticker'),
  }
  expect(usedSections(170, [sticker])).toBe(2)
  expect(usedSections(A4.h + 1, [])).toBe(2)
  const lines = ['Start', ...Array(120).fill('  '), 'Schluss', ...Array(75).fill('')]
  const parts = sheetSlices(sheet, lines, [sticker])
  expect(parts.map((p) => p.top)).toEqual([0, A4.h, A4.h * 3])
  expect(parts.map((p) => p.marks.length)).toEqual([1, 1, 0])
  expect(parts.flatMap((p) => p.lines.map((l) => l.text))).toEqual(['Start', 'Schluss'])
  expect(sheetSlices(sheet, lines.slice(0, 100), [])).toHaveLength(1)
  expect(sheetSlices(sheet, [], [])).toHaveLength(1)
})
test('Sets umbenennen schützt vorhandene Namen und erhält importierte Sticker, Datumsangaben und Favoriten', async () => {
  const [bow, heart] = builtinStickers
  await save('*', 'import', { ...bow, addedAt: 123, src: 'data:image/png;base64,QQ==' })
  await save('*', bow.id, { ...bow, favorite: true })
  await removeStickers([heart])
  const members = async () => stickerLibrary(await db.heads.where('book').equals('*').toArray())
  const before = await members()
  for (const invalid of [' ', 'Alle', ' favoriten ', 'VÖGEL']) {
    await expect(renameStickerSet('Coquette', invalid)).rejects.toThrow()
    expect(await members()).toEqual(before)
  }
  await renameStickerSet('Coquette', '  Papier & Spitze  ')
  const after = await members()
  expect(after).toEqual(before.map((s) => (s.set === 'Coquette' ? { ...s, set: 'Papier & Spitze' } : s)))
})
test('sticker removals and set renames survive sync and ZIP while placed images stay intact', async () => {
  const files = new Map<string, Blob>()
  const remote: Remote = {
    list: async () => Array.from(files.keys(), (name) => ({ name, id: name })),
    get: async (f) => files.get(f.name)!,
    put: async (name, blob) => {
      files.set(name, blob)
    },
  }
  const library = async () => stickerLibrary(await db.heads.where('book').equals('*').toArray())
  const [bow, heart, ribbon] = builtinStickers
  const custom = { ...bow, id: 'my-sticker', src: 'data:image/png;base64,QQ==' }
  await save('*', custom.id, custom)
  await save('*', heart.id, { ...heart, favorite: true })
  const placed: Mark = {
    kind: 'mark',
    page: 1,
    tool: 'sticker',
    rotation: 0,
    x: 50,
    y: 120,
    w: 70,
    h: 80,
    image: custom.src,
    ...styleFor('sticker'),
  }
  await save(id, 'art', placed)
  await reconcile(remote)
  const before = await archive(id)
  await removeStickers([heart], 'Eigene')
  // An outdated set confirmation must roll back even the entries processed first.
  await expect(removeStickers([bow, heart])).rejects.toThrow('inzwischen geändert')
  expect(await db.heads.get(bow.id)).toBeUndefined()
  await removeStickers([bow, custom])
  await renameStickerSet('Eigene', 'Rosengarten')
  const check = async () => {
    const active = await library()
    expect(active.some((s) => s.id === bow.id || s.id === custom.id)).toBe(false)
    expect(active.find((s) => s.id === heart.id)).toMatchObject({ set: 'Rosengarten', favorite: true })
    expect(active).toContainEqual(ribbon)
    expect(current(await db.heads.get('art'))).toEqual(placed)
  }
  await check()
  await reconcile(remote)
  const after = await archive(id)
  await reset()
  device = 'tablet'
  await restore(before)
  await reconcile(remote)
  await check()
  await reset()
  await restore(after)
  await check()
})
test('keeps unsent changes and resumes after disconnection, transfers PDF once', async () => {
  const files = new Map<string, Blob>()
  let fails = true,
    uploads = 0
  const remote: Remote = {
    list: async () => Array.from(files.keys(), (name) => ({ name, id: name })),
    get: async (f) => files.get(f.name)!,
    put: async (name, blob) => {
      if (name.endsWith('pdf')) uploads++
      else if (fails) throw Error('offline')
      files.set(name, blob)
    },
  }
  await save(id, 'sheet', sheet)
  await expect(reconcile(remote)).rejects.toThrow('offline')
  expect(await db.pending.count()).toBe(2)
  fails = false
  await reconcile(remote)
  expect(await db.pending.count()).toBe(0)
  const snapshot = await archive(id)
  await save(id, 'sheet', { ...sheet, text: 'Auf dem Mac' })
  await save(id, 'noteA', { ...sheet, name: 'Neu auf Mac' })
  await reconcile(remote)
  expect(uploads).toBe(1)
  await reset()
  device = 'tablet'
  await restore(snapshot)
  await save(id, 'sheet', { ...sheet, text: 'Auf dem Tablet' })
  await save(id, 'noteB', { ...sheet, name: 'Neu auf Tablet' })
  await reconcile(remote)
  expect((await db.heads.get('sheet'))!.versions).toHaveLength(2)
  expect(await db.heads.where('kind').equals('sheet').count()).toBe(3)
  await reset()
  await reconcile(remote)
  expect(await db.heads.where('kind').equals('sheet').count()).toBe(3)
  expect((await db.heads.get('sheet'))!.versions).toHaveLength(2)
  await save(id, 'sheet', { ...sheet, text: 'Gelöst' }, true)
  await reconcile(remote)
  expect((await db.heads.get('sheet'))!.versions).toHaveLength(1)
  expect(await hash((await db.files.get(id))!.blob)).toBe(id)
  expect(uploads).toBe(1)
})
test('concurrent deletion is visible until deliberately resolved', async () => {
  const a = await save(id, 'k', sheet)
  const b = await save(id, 'k', null)
  const c: Revision = {
    ...a,
    rev: 'neu',
    clock: { mac: 1, tablet: 1 },
    value: { ...sheet, text: 'Wichtig' },
  }
  await transaction(() => integrate(c))
  const h = await db.heads.get('k')
  expect(h?.versions).toHaveLength(2)
  expect(current(h)).toEqual(c.value)
  expect(merge(merge([b], c), a)).toEqual(merge(merge([a], c), b))
  await save(id, 'k', null, true)
  expect(current(await db.heads.get('k'))).toBeNull()
})
test('resumable upload probes accepted range on retry and sends the missing bytes', async () => {
  const before = await db.state.toArray()
  const session = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=test'
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: { Location: session } }))
    .mockRejectedValueOnce(Error('Unterbrochen'))
    .mockResolvedValueOnce(new Response(null, { status: 308, headers: { Range: 'bytes=0-262143' } }))
    .mockResolvedValueOnce(new Response(null, { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  const d = new Drive('simuliert', 'person', new AbortController().signal),
    b = new Blob([new Uint8Array(300000)])
  await expect(d.put('abc', b)).rejects.toThrow('Unterbrochen')
  await d.put('abc', b)
  expect(fetchMock.mock.calls[2][1].headers.get('Content-Range')).toBe('bytes */300000')
  expect(fetchMock.mock.calls[3][1].headers.get('Content-Range')).toBe('bytes 262144-299999/300000')
  expect(await db.state.toArray()).toEqual(before)
})
test('restore rejects invalid data before replacing local work', async () => {
  await save(id, 'sheet', sheet)
  await expect(restore(new Blob(['kein Archiv']))).rejects.toThrow()
  expect(current(await db.heads.get('sheet'))).toEqual(sheet)
})
test('phrase search keeps positions over hyphenation, table layout, printed TOC and labels', () => {
  const w = (s: string, x: number, line: number): Word => ({
    s,
    x,
    line,
    y: line * 18,
    h: 10,
    w: s.length * 7,
  })
  const words = [w('Blumen-', 10, 1), w('garten', 10, 2), w('im', 55, 2), w('Juni', 78, 2)]
  const idx: IndexPage = { page: 1, words, ocr: true, book: id, id: id + ':1', w: 595, h: 842 }
  expect(matches(idx, { ...defaultSearch, q: 'blumengarten im' })[0].words).toEqual(words.slice(0, 3))
  expect(matches(idx, { ...defaultSearch, q: 'juni', sensitive: true })).toHaveLength(0)
  expect(matches(idx, { ...defaultSearch, q: 'Juni nie', mode: 'all' })).toHaveLength(0)
  expect(matches(idx, { ...defaultSearch, q: 'Juni nie', mode: 'any' })).toHaveLength(1)
  expect(extract([w('A', 1, 1), w('B', 80, 1), w('C', 1, 2)], true)).toBe('A\tB\nC')
  const maps = [
    { page: 1, first: 1, format: 'i', prefix: '' },
    { page: 5, first: 1, format: '1', prefix: '' },
  ]
  expect(label(4, [], maps)).toBe('iv')
  expect(label(6, [], maps)).toBe('2')
  expect(
    suggestions(
      { ...idx, words: [w('Rosen', 1, 1), w('.....', 60, 1), w('2', 180, 1)] },
      true,
      (s) => Number(s) + 4,
    ),
  ).toMatchObject([{ name: 'Rosen', page: 6 }])
})
test('collections sort numerically without rewriting older revisions or changing general page ranges', async () => {
  const parsed = range('10, 4-2, 4', 10)
  expect(collectionPages(parsed)).toEqual([2, 3, 4, 10])
  expect(parsed).toEqual([10, 4, 3, 2])
  const value: Collection = { kind: 'collection', name: 'Ältere Sammlung', pages: [7, 3, 5, 3] }
  await save(id, 'topic', value)
  const head = await db.heads.get('topic')
  expect(items<Collection>([head!], 'collection')[0].pages).toEqual([3, 5, 7])
  expect(current(head)).toEqual(value)
})
test('individual sheet links are local to a collection and survive sync and archive restore', async () => {
  const files = new Map<string, Blob>()
  const remote: Remote = {
    list: async () => Array.from(files.keys(), (name) => ({ name, id: name })),
    get: async (f) => files.get(f.name)!,
    put: async (name, blob) => {
      files.set(name, blob)
    },
  }
  const topic: Collection = { kind: 'collection', name: 'Wiese', description: 'Juni', pages: [3] }
  await save(id, 'topic', topic)
  await save(id, 'other', { ...topic, name: 'Gräser', pages: [1, 3] })
  await save(id, 'first', sheet)
  await save(id, 'second', { ...sheet, page: 1, name: 'Blatt 2' })
  await save(id, 'third', { ...sheet, page: 1, name: 'Blatt 10' })
  await expect(assignSheet('otherBook', { id: 'topic' }, 'first', false)).rejects.toThrow('Sammlung')
  await assignSheet(id, { id: 'topic' }, 'second', true)
  await assignSheet(id, { id: 'topic' }, 'first', false)
  await save(id, 'second', { ...sheet, page: 1, text: 'Aktualisiert', name: 'Blatt 2' })
  const check = async () => {
    const heads = await db.heads.where('book').equals(id).toArray()
    const sheets = items<Sheet>(heads, 'sheet')
    const topics = items<Collection>(heads, 'collection')
    const selected = topics.find((c) => c.id === 'topic')!
    expect(selected).toMatchObject({ description: 'Juni', pages: [1, 3] })
    expect(collectionSheets(selected, sheets)).toMatchObject([{ id: 'second', text: 'Aktualisiert' }])
    expect(
      collectionSheets(
        topics.find((c) => c.id === 'other')!,
        sheets,
      ).map((s) => s.id),
    ).toEqual(['second', 'third', 'first'])
    expect(sheets).toHaveLength(3)
  }
  await check()
  await reconcile(remote)
  const snapshot = await archive(id)
  await reset()
  device = 'tablet'
  await reconcile(remote)
  await check()
  await reset()
  await restore(snapshot)
  await check()
})
test('deleting a collection checks the confirmed revision and clears only its active view', async () => {
  const topic: Collection = { kind: 'collection', name: 'Wiese', pages: [3] }
  const old = await save(id, 'topic', topic)
  const changed = await save(id, 'topic', { ...topic, pages: [3, 5] })
  const other = await save(id, 'other', topic)
  const note = await save(id, 'note', sheet)
  const view = {
    ...fresh(1200, false),
    id,
    page: 3,
    collection: 'topic',
    sheet: 'note',
    followSheets: true,
  }
  await db.views.put(view)
  await expect(deleteCollection(old)).rejects.toThrow('geändert')
  await expect(deleteCollection(note)).rejects.toThrow('geändert')
  await expect(deleteCollection({ ...changed, book: 'another' })).rejects.toThrow('geändert')
  await deleteCollection(other)
  expect(await db.views.get(id)).toEqual(view)
  expect(current(await db.heads.get('topic'))).toEqual(changed.value)
  await deleteCollection(changed)
  expect(current(await db.heads.get('topic'))).toBeNull()
  expect(current(await db.heads.get('note'))).toEqual(sheet)
  expect(await db.views.get(id)).toEqual({ ...view, collection: '', sheet: '', followSheets: false })
  expect(await db.pending.where('key').equals('topic').first()).toMatchObject({ book: id, value: null })
})
test('removing the final page preserves the collection, its description and the original notes', async () => {
  const topic: Collection = {
    kind: 'collection',
    name: 'Wiesenblumen',
    description: 'Fundstellen im Juni',
    pages: [3],
  }
  await save(id, 'sheet', sheet)
  await save(id, 'topic', topic)
  const empty = { ...topic, pages: [] }
  const change = await save(id, 'topic', empty)
  expect(revisions([change])[0].value).toEqual(empty)
  expect(() => revisions([{ ...change, value: { ...topic, pages: [0] } }])).toThrow()
  const snapshot = await archive(id)
  await reset()
  await restore(snapshot)
  expect(current(await db.heads.get('topic'))).toEqual(empty)
  expect(current(await db.heads.get('sheet'))).toEqual(sheet)
  expect(await hash((await db.files.get(id))!.blob)).toBe(id)
})
test('four arrangements and four corner handles preserve original coordinates and ratio', () => {
  const pages = range('5, 1, 7-6', 8)
  expect(rows(pages, 'cover', 3, true)).toEqual([[5], [7, 1], [6]])
  expect(rows(pages, 'single', 3)).toHaveLength(4)
  expect(rows(pages, 'double', 3)).toHaveLength(2)
  expect(rows(pages, 'grid', 3)[0]).toEqual([5, 1, 7])
  for (const corner of ['bl', 'br', 'tl', 'tr']) {
    const box = resize({ x: 20, y: 25, w: 70, h: 35 }, { x: 130, y: 125 }, corner, true)
    expect(box.w / box.h).toBe(2)
  }
})
test('notes and sheets referencing the same book page print that page only once', () => {
  const m: Mark = {
    kind: 'mark',
    page: 3,
    x: 1,
    y: 2,
    w: 22,
    h: 26,
    rotation: 0,
    tool: 'comment',
    text: 'Lang',
    ...styleFor('comment'),
  }
  const all = [
    { ...m, id: 'a' },
    { ...m, id: 'b' },
    { ...sheet, id: 'c' },
    { ...m, id: 'd', sheet: 'c' },
  ]
  const o: PrintOptions = {
    mode: 'notes',
    pages: [3, 7],
    withPages: true,
    skip: [],
    exclude: [],
    ink: false,
    plain: false,
    paper: 'A4',
    scale: 100,
    crop: false,
    filter: false,
    chapterSort: false,
  }
  expect(plan(all, o).pageList).toEqual([3])
  expect(plan(all, o).notes).toHaveLength(3)
  expect(plan(all, { ...o, skip: ['Notizblatt'] }).notes).toHaveLength(2)
  const onlySheets = plan(
    [...all, { ...sheet, id: 'other' }, { ...m, id: 'otherInk', sheet: 'other' }],
    {
      ...o,
      mode: 'sheets',
      sheetIds: ['c'],
      withPages: false,
    },
  )
  expect(onlySheets.notes.map((n) => n.id)).toEqual(['c'])
  expect(onlySheets.relevant.map((n) => n.id)).toEqual(['c', 'd'])
  expect(plan(all, { ...o, sheetIds: [] }).relevant.map((n) => n.id)).toEqual(['a', 'b'])
})

test('resumes a PDF download at the first missing range after a client restart', async () => {
  const length = 4 * 1024 * 1024
  const source = { id: '2', name: 'buch-test.pdf', size: String(length + 3) }
  const get = vi
    .fn()
    .mockResolvedValueOnce(new Response(new Uint8Array(length), { status: 206 }))
    .mockRejectedValueOnce(Error('Verbindung verloren'))
    .mockResolvedValueOnce(new Response(new Uint8Array([5, 6, 7]), { status: 206 }))
  vi.stubGlobal('fetch', get)
  const client = () => new Drive('simuliert', 'person', new AbortController().signal)
  await expect(client().get(source)).rejects.toThrow('Verbindung verloren')
  expect(await db.parts.count()).toBe(1)
  const result = await client().get(source)
  expect(result.size).toBe(length + 3)
  expect(new Uint8Array(await result.slice(length).arrayBuffer())).toEqual(new Uint8Array([5, 6, 7]))
  expect(get.mock.calls[2][1].headers.get('Range')).toBe('bytes=4194304-4194306')
  expect(await db.parts.count()).toBe(0)
})

test('keeps the remote sheet revision received while an offline draft is open', async () => {
  const first = await save(id, 'draft', sheet)
  device = 'tablet'
  await save(id, 'draft', { ...sheet, text: 'Tablet' })
  device = 'mac'
  await save(id, 'draft', { ...sheet, text: 'Mac' }, false, first.clock)
  expect((await db.heads.get('draft'))!.versions.map((v) => (v.value as Sheet).text).sort()).toEqual([
    'Mac',
    'Tablet',
  ])
})

test('Drive reports a full storage quota without consuming a pending edit', async () => {
  await save(id, 'new', sheet)
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'storageQuotaExceeded' }), { status: 403 }),
      ),
  )
  const remote = new Drive('simuliert', 'person', new AbortController().signal)
  await expect(reconcile(remote)).rejects.toThrow('Google Drive ist voll')
  expect(await db.pending.count()).toBe(2)
})

test('marker edits, comments, collection descriptions and bookmark tombstones survive backup and two-way reconciliation', async () => {
  const files = new Map<string, Blob>()
  const remote: Remote = {
    list: async () => Array.from(files.keys(), (name) => ({ name, id: name })),
    get: async (f) => files.get(f.name)!,
    put: async (name, blob) => {
      files.set(name, blob)
    },
  }
  const marker: Mark = {
    kind: 'mark',
    page: 2,
    tool: 'marker',
    rotation: 0,
    x: 58,
    y: 88,
    w: 102,
    h: 18,
    quote: 'Erste Zeile',
    markerGroup: 'group',
    ...styleFor('marker'),
  }
  const other: Mark = { ...marker, markerGroup: undefined, color: '#f7d855', y: 155 }
  const note: Mark = {
    ...marker,
    ...styleFor('comment'),
    tool: 'comment',
    markerGroup: undefined,
    text: 'Absatz\n'.repeat(700) + 'ENDE',
  }
  await save(id, 'first', marker)
  await save(id, 'second', other)
  await save(id, 'comment', note)
  await save(id, 'bookmark', { kind: 'bookmark', page: 2, y: 96, name: 'Stelle', color: '#abcdef' })
  const topic: Collection = {
    kind: 'collection',
    name: 'Auswahl',
    description: 'Blüten im Frühling\n& im Sommer',
    pages: [2, 4],
  }
  await save(id, 'collection', topic)
  await reconcile(remote)
  const copy = await archive(id)
  await reset()
  device = 'tablet'
  await restore(copy)
  expect(current(await db.heads.get('collection'))).toEqual(topic)
  expect(current(await db.heads.get('comment'))).toEqual(note)
  expect(current(await db.heads.get('first'))).toEqual(marker)
  const edited = { ...marker, color: '#475acc', alpha: 0.4 }
  await save(id, 'first', edited)
  const revised = { ...topic, description: 'Neue Beobachtungen\nauf der Wiese' }
  await save(id, 'collection', revised)
  await save(id, 'bookmark', null)
  await reconcile(remote)
  await reset()
  device = 'mac'
  await restore(copy)
  await reconcile(remote)
  expect(current(await db.heads.get('first'))).toEqual(edited)
  expect(current(await db.heads.get('second'))).toEqual(other)
  expect(current(await db.heads.get('bookmark'))).toBeNull()
  expect(current(await db.heads.get('collection'))).toEqual(revised)
  expect(current(await db.heads.get('comment'))).toEqual(note)
  expect(await hash((await db.files.get(id))!.blob)).toBe(id)
})
