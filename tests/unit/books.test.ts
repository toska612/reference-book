import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { current, db, save, displayHeads, addBook, hash, pageKey } from '../../src/db'
import { fresh, styleFor, type Book, type Item, type Sheet } from '../../src/model'
import {
  extendedBook,
  insertionPlan,
  pageAnchor,
  pageNumber,
  fileId,
  withoutSupplementPage,
} from '../../src/pageOrder'
import {
  activeFile,
  restoreVersion,
  renameBook,
  commitExtension,
  setTrashed,
  purgeBook,
  registeredBook,
} from '../../src/books'
import { mergePdf } from '../../src/mergePdf'
import { archive, restore, revisions } from '../../src/archive'
import { reconcile, type Remote } from '../../src/sync'
import { readPages } from '../../src/text'
import { builtinStickers } from '../../src/stickers'

const sample = (name: string) =>
  new Blob([new Uint8Array(readFileSync('test-results/samples/' + name + '.pdf'))], {
    type: 'application/pdf',
  })
const base = sample('Text'),
  supplement = sample('Scan'),
  id = await hash(base)
const chapter = { name: 'Kapitel', page: 4, depth: 0, y: 115 }
const data: Book = {
  kind: 'book',
  title: 'Test',
  author: '',
  size: base.size,
  cover: 'data:image/png;base64,QQ==',
  count: 8,
  first: { w: 595, h: 842 },
  scan: false,
  outline: [chapter],
  labels: ['i', 'ii', '1', '2', '3', '4', '5', '6'],
}
const original = { ...data, id }
const sheet: Sheet = {
  kind: 'sheet',
  page: 4,
  name: 'Blatt',
  paper: 'Punktiert',
  size: 16,
  text: 'Vor der Erweiterung',
}
const entries = [
  { from: 3, to: 3, after: 6 },
  { from: 1, to: 2, after: 2 },
]
const plan = insertionPlan(8, 3, entries)
const merged = await mergePdf({ base, supplement, count: 8, extra: 3, entries }, () => {})
const updated = extendedBook(data, await hash(merged), merged.size, plan, [])
const extended = { ...updated, id }
const reset = () => Promise.all(db.tables.map((t) => t.clear()))
const stored = async () => ({ ...current(await db.heads.get(id)), id }) as Item<Book>
let device = 'mac'
beforeEach(async () => {
  device = 'mac'
  vi.stubGlobal('localStorage', { getItem: () => device, setItem: () => {} })
  await reset()
  await addBook(id, data, base)
  await save(id, 'sheet', sheet)
})
test('all targets refer to the unchanged book, including boundaries and ties', () => {
  expect(plan.sequence).toEqual([1, 2, -1, -2, 3, 4, 5, 6, -3, 7, 8])
  expect(plan.positions).toEqual([9, 3])
  const p = insertionPlan(2, 5, [
    { from: 5, to: 5, after: 2 },
    { from: 2, to: 2, after: 0 },
    { from: 1, to: 1, after: 0 },
  ])
  expect(p.sequence).toEqual([-2, -1, 1, 2, -5])
  expect(p.missing).toEqual([3, 4])
  expect(() => insertionPlan(8, 3, [...entries, entries[0]])).toThrow('zweimal')
  for (const entry of [
    { from: 0 },
    { from: 4 },
    { to: 4 },
    { from: 1.2 },
    { after: -1 },
    { after: 9 },
    { after: NaN },
  ]) {
    expect(() => insertionPlan(8, 3, [{ from: 1, to: 2, after: 1, ...entry }])).toThrow()
  }
})
test('Entfernen einer Ergänzungsseite behält die Nachbarseiten und ihre Reihenfolge', () => {
  const entry = { from: 2, to: 4, after: 0, before: true }
  const first = { from: 5, to: 5, after: 0 }
  const last = { from: 1, to: 1, after: 0 }
  for (const n of [2, 3, 4]) {
    const rest = withoutSupplementPage(entry, n)
    expect(rest.every((e) => e.before && e.after === 0)).toBe(true)
    const plan = insertionPlan(2, 5, [first, ...rest, last])
    expect(plan.sequence).toEqual([-5, -2, -3, -4, -1, 1, 2].filter((page) => page !== -n))
    expect(plan.missing).toEqual([n])
  }
  expect(withoutSupplementPage(first, 5)).toEqual([])
  expect(() => withoutSupplementPage(entry, 1)).toThrow()
  expect(() => withoutSupplementPage(entry, 2.5)).toThrow()
})
test('merge keeps the identities and order of all old PDF pages and retains embedded annotations', async () => {
  const read = async (blob: Blob) => PDFDocument.load(await blob.arrayBuffer())
  const old = await read(base),
    next = await read(merged)
  expect(next.getPageCount()).toBe(11)
  expect(next.getTitle()).toBe(old.getTitle())
  for (const [i, page] of old.getPages().entries()) {
    const n = next.getPage(plan.moved.get(i + 1)! - 1)
    expect(n.ref.toString()).toBe(page.ref.toString())
    expect(n.node.Contents()?.toString()).toBe(page.node.Contents()?.toString())
    expect(n.node.Annots()?.toString()).toBe(page.node.Annots()?.toString())
  }
  expect(updated.outline).toEqual([{ ...chapter, page: 6 }])
  expect(updated.labels[5]).toBe('2')
})
test('notes, marks, collections, bookmarks, page index and reading position follow two insertions', async () => {
  await save(id, 'mark', {
    kind: 'mark',
    page: 4,
    tool: 'marker',
    rotation: 0,
    x: 12,
    y: 45,
    w: 120,
    h: 19,
    ...styleFor('marker'),
  })
  await save(id, 'bookmark', { kind: 'bookmark', page: 4, y: 33, name: 'Hier', color: '#abcdef' })
  await save(id, 'col', {
    kind: 'collection',
    name: 'Kapitel',
    pages: [1, 4, 7],
    excludedSheets: ['sheet'],
  })
  await save(id, 'toc', { kind: 'toc', items: [chapter], systematicPage: 7 })
  await save(id, id + ':pos', { kind: 'position', page: 4, y: 35 })
  await db.views.put({ ...fresh(1000, false), page: 4, id })
  await save(id, 'ocr:' + id + ':4', {
    kind: 'ocr',
    index: {
      id: pageKey(id, 4),
      book: id,
      page: 4,
      w: 595,
      h: 842,
      ocr: true,
      words: [{ s: 'Original', x: 10, y: 15, w: 10, h: 14, line: 1 }],
    },
  })
  const old = await db.heads.get('sheet')
  await commitExtension(original, updated, merged)
  const heads = displayHeads(await db.heads.toArray(), extended)
  const get = (k: string) => current(heads.find((h) => h.key === k))
  for (const k of ['mark', 'bookmark', 'sheet', id + ':pos']) expect(get(k)).toMatchObject({ page: 6 })
  expect(get('mark')).toMatchObject({ x: 12, y: 45 })
  expect(get('col')).toMatchObject({ pages: [1, 6, 10], excludedSheets: ['sheet'] })
  expect(get('toc')).toMatchObject({ items: [{ ...chapter, page: 6 }], systematicPage: 10 })
  expect(pageNumber(extended, (await db.views.get(id))!.page)).toBe(6)
  expect(await db.heads.get('sheet')).toEqual(old)
  const pages = await Array.fromAsync(readPages(extended, [3, 4, 6]))
  expect(pages).toMatchObject([{ page: 6, words: [{ s: 'Original' }] }])
  await save(extended, 'sheet', { ...sheet, page: 6, text: 'Nachher' })
  await save(extended, 'neu', { ...sheet, page: 3, name: 'Ergänzung' })
  await save(extended, 'col', { kind: 'collection', name: 'Kapitel', pages: [3, 6, 10] })
  expect(current(await db.heads.get('sheet'))).toMatchObject({ page: 4 })
  expect(current(await db.heads.get('neu'))).toMatchObject({ page: pageAnchor(extended, 3) })
  const second = await mergePdf(
    { base: merged, supplement, count: 11, extra: 3, entries: [{ from: 2, to: 2, after: 0 }] },
    () => {},
  )
  const latest = extendedBook(
    updated,
    await hash(second),
    second.size,
    insertionPlan(11, 3, [{ from: 2, to: 2, after: 0 }]),
    [],
  )
  await commitExtension(extended, latest, second)
  expect(current(await db.heads.get('col'), latest)).toMatchObject({ pages: [4, 7, 11] })
  expect(current(await db.heads.get('sheet'), latest)).toMatchObject({ page: 7, text: 'Nachher' })
  expect(current(await db.heads.get('neu'), latest)).toMatchObject({ page: 4 })
  expect(await db.files.get(fileId(extended))).toBeDefined()
  expect(await hash(await activeFile(original))).toBe(id)
  expect(await hash(await activeFile(await stored()))).toBe(latest.edition.file)
  const last = await stored()
  expect(last.history?.versions.map((v) => v.count)).toEqual([8, 11, 12])
  await restoreVersion(last, 1)
  expect(await hash(await activeFile(await stored()))).toBe(fileId(extended))
  expect(current(await db.heads.get('neu'), await stored())).toMatchObject({ page: 3 })
  await expect(restoreVersion(last, 0)).rejects.toThrow('inzwischen')
  await restoreVersion(await stored(), 0)
  expect(await hash(await activeFile(await stored()))).toBe(id)
  expect(current(await db.heads.get('sheet'), await stored())).toMatchObject({
    page: 4,
    text: 'Nachher',
  })
  expect(current(await db.heads.get('neu'), await stored())).toBeNull()
  expect(current(await db.heads.get('col'), await stored())).toMatchObject({ pages: [4, 7] })
  await save(await stored(), 'col', { kind: 'collection', name: 'Kapitel II', pages: [1, 4, 7] })
  await restoreVersion(await stored(), 2)
  expect(current(await db.heads.get('col'), await stored())).toMatchObject({
    pages: [2, 4, 7, 11],
    name: 'Kapitel II',
  })
  expect(current(await db.heads.get('neu'), await stored())).toMatchObject({ page: 4 })
  expect(current(await db.heads.get('toc'), await stored())).toMatchObject({
    items: [{ ...chapter, page: 7 }],
  })
  await setTrashed(await stored(), true)
  await purgeBook(await stored())
  expect(await db.files.count()).toBe(0)
})
test('a different placement after undo keeps both versions, including their private page notes, in the ZIP', async () => {
  await commitExtension(original, updated, merged)
  const first = await stored()
  await save(first, 'onlyOnInsert', { ...sheet, page: 3, name: 'Neue Seite' })
  await db.views.put({ ...fresh(1000, false), page: pageAnchor(first, 3), id, sheet: 'onlyOnInsert' })
  await restoreVersion(first, 0)
  const back = await stored()
  expect(await db.views.get(id)).toMatchObject({ page: 2, sheet: '' })
  expect(displayHeads(await db.heads.toArray(), back).some((h) => h.key === 'onlyOnInsert')).toBe(false)
  const alternate = [{ from: 1, to: 3, after: 8 }]
  const pdf = await mergePdf({ base, supplement, count: 8, extra: 3, entries: alternate }, () => {})
  const branch = extendedBook(back, await hash(pdf), pdf.size, insertionPlan(8, 3, alternate), [])
  await commitExtension(back, branch, pdf)
  await renameBook(await stored(), 'Neuer Titel')
  const zip = await archive(id)
  await reset()
  await restore(zip)
  const latest = await stored()
  expect(latest.history?.versions.map((v) => v.parent)).toEqual([undefined, 0, 0])
  expect(await db.files.count()).toBe(3)
  expect(current(await db.heads.get('onlyOnInsert'), latest)).toBeNull()
  await restoreVersion(latest, 1)
  const recovered = await stored()
  expect(recovered.title).toBe('Neuer Titel')
  expect(current(await db.heads.get('onlyOnInsert'), recovered)).toMatchObject({
    page: 3,
    name: 'Neue Seite',
  })
  expect(await hash(await activeFile(recovered))).toBe(fileId(first))
  expect(await registeredBook(fileId(latest))).toBe(id)
})

test('incomplete backups block activation and an invalid history is rejected', async () => {
  await db.files.delete(id)
  await expect(commitExtension(original, updated, merged)).rejects.toThrow('gesichert')
  expect((await stored()).count).toBe(8)
  expect(await db.files.count()).toBe(0)
  await db.files.put({ id, blob: base })
  await commitExtension(original, updated, merged)
  const latest = await stored()
  const rev = (await db.heads.get(id))!.versions[0]
  const versions = latest.history!.versions
  for (const history of [
    { active: 2, versions },
    { active: 1, versions: [versions[0], { ...versions[1], parent: 1 }] },
  ]) {
    expect(() => revisions([{ ...rev, value: { ...latest, history } }])).toThrow('Buchsicherung')
  }
  await db.files.put({ id, blob: new Blob([new Uint8Array(base.size)]) })
  await expect(restoreVersion(latest, 0)).rejects.toThrow('beschädigt')
  expect((await stored()).count).toBe(11)
  expect(await hash(await activeFile(await stored()))).toBe(fileId(latest))
})

test('ZIP restores the original and expanded PDF together and refuses invalid page maps', async () => {
  await commitExtension(original, updated, merged)
  await save(extended, 'neu', { ...sheet, page: 9 })
  const rev = (await db.heads.get(id))!.versions[0]
  for (const order of [[1], Array(11).fill(1)]) {
    expect(() =>
      revisions([{ ...rev, value: { ...updated, edition: { ...updated.edition, order } } }]),
    ).toThrow()
  }
  const zip = await archive(id)
  await reset()
  expect(await restore(zip)).toBe(id)
  const b = await stored()
  expect(b.edition).toEqual(updated.edition)
  expect(await hash(await activeFile(b))).toBe(fileId(extended))
  expect(await hash(await activeFile(original))).toBe(id)
  expect(current(await db.heads.get('neu'), b)).toMatchObject({ page: 9 })
  expect(current(await db.heads.get('sheet'), b)).toMatchObject({ page: 6 })
})
test('trash is reversible, stale confirmations are refused, purge is scoped and ZIP can recover it', async () => {
  const other = await hash(supplement)
  await addBook(other, { ...data, count: 3, size: supplement.size }, supplement)
  await save('*', 'sticker', builtinStickers[0])
  await commitExtension(original, updated, merged)
  await expect(setTrashed(original, true)).rejects.toThrow('inzwischen')
  await expect(purgeBook(extended)).rejects.toThrow('Papierkorb')
  const zip = await archive(id)
  await setTrashed(extended, true)
  const trashed = await stored()
  expect(trashed.trashedAt).toBeTruthy()
  await setTrashed(trashed, false)
  expect(current(await db.heads.get('sheet'), await stored())).toMatchObject({ page: 6 })
  await expect(purgeBook(trashed)).rejects.toThrow('inzwischen')
  await setTrashed(extended, true)
  await purgeBook(await stored())
  expect(current(await db.heads.get(id))).toBeNull()
  expect(current(await db.heads.get('sheet'))).toBeNull()
  expect(await db.files.toCollection().primaryKeys()).toEqual([other])
  expect(current(await db.heads.get('sticker'))?.kind).toBe('sticker')
  await restore(zip)
  expect(current(await db.heads.get('sheet'), await stored())).toMatchObject({ page: 6 })
})
test('sync verifies the new file before publishing its map and locates offline notes on their original page', async () => {
  const files = new Map<string, Blob>()
  const remote: Remote = {
    list: async () => Array.from(files.keys(), (name) => ({ name, id: name })),
    put: async (name, blob) => {
      files.set(name, blob)
    },
    get: async (f) => files.get(f.name)!,
  }
  await reconcile(remote)
  const before = await archive(id)
  await commitExtension(original, updated, merged)
  await save(extended, 'new', { ...sheet, page: 3 })
  await reconcile(remote)
  await reset()
  device = 'tablet'
  await restore(before)
  await save(id, 'offline', { ...sheet, page: 4 })
  const name = 'buch-' + updated.edition.file + '.pdf'
  files.set(name, new Blob(['incomplete']))
  await expect(reconcile(remote)).rejects.toThrow('Unvollständige PDF')
  expect((await stored()).count).toBe(8)
  files.set(name, merged)
  await reconcile(remote)
  const b = await stored()
  expect(b.count).toBe(11)
  expect(current(await db.heads.get('offline'), b)).toMatchObject({ page: 6 })
  expect(current(await db.heads.get('new'), b)).toMatchObject({ page: 3 })
  await restoreVersion(b, 0)
  await reconcile(remote)
  await reset()
  await reconcile(remote)
  expect((await stored()).count).toBe(8)
  expect(await db.files.count()).toBe(2)
  expect(current(await db.heads.get('new'), await stored())).toBeNull()
  await restoreVersion(await stored(), 1)
  expect(current(await db.heads.get('new'), await stored())).toMatchObject({ page: 3 })
  await setTrashed(await stored(), true)
  await reconcile(remote)
  await reset()
  await reconcile(remote)
  expect((await stored()).trashedAt).toBeTruthy()
  await purgeBook(await stored())
  await reconcile(remote)
  await reset()
  const get = vi.spyOn(remote, 'get')
  await reconcile(remote)
  expect(get.mock.calls.every(([f]) => !f.name.endsWith('.pdf'))).toBe(true)
  expect(current(await db.heads.get(id))).toBeNull()
  expect(await db.files.count()).toBe(0)
})

test('a stale or incomplete edition cannot alter the book, both PDF hashes reopen the same notes', async () => {
  const invalid = {
    ...updated,
    edition: { ...updated.edition, order: [...updated.edition.order].reverse() },
  }
  await expect(commitExtension(original, invalid, merged)).rejects.toThrow('Reihenfolge')
  expect(await db.files.count()).toBe(1)
  expect((await stored()).count).toBe(8)
  const zip = await archive(id)
  await setTrashed(original, true)
  await expect(commitExtension(original, updated, merged)).rejects.toThrow('inzwischen')
  await expect(restore(zip)).rejects.toThrow('Papierkorb')
  await setTrashed(await stored(), false)
  await commitExtension(original, updated, merged)
  expect(await registeredBook(id)).toBe(id)
  expect(await registeredBook(fileId(extended))).toBe(id)
  await setTrashed(extended, true)
  await expect(registeredBook(fileId(extended))).rejects.toThrow('Papierkorb')
})
