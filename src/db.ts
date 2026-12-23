import { mapPages, pageAnchor, pageNumber } from './pageOrder'
import Dexie, { type Table } from 'dexie'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import {
  collectionPages,
  uid,
  type Book,
  type IndexPage,
  type Item,
  type Value,
  type View,
} from './model'

export type Clock = Record<string, number>
export type Revision = {
  rev: string
  key: string
  book: string
  time: number
  clock: Clock
  value: Value | null
}
export type Head = { key: string; book: string; kind: string; versions: Revision[] }
export type FileData = { id: string; blob: Blob }
export type Local = View & { id: string }
class Library extends Dexie {
  heads!: Table<Head, string>
  files!: Table<FileData, string>
  views!: Table<Local, string>
  pages!: Table<IndexPage, string>
  pending!: Table<Revision, string>
  parts!: Table<{ id: string; start: number; data: Blob }, [string, number]>
  state!: Table<{ id: string; data: string; directory?: FileSystemDirectoryHandle }, string>
  constructor() {
    super('BuchApp')
    this.version(1).stores({
      heads: 'key,book,kind,[book+kind]',
      files: 'id',
      views: 'id',
      pages: 'id,book,[book+page]',
      pending: 'rev,key',
      state: 'id',
    })
    this.version(2).stores({ parts: '[id+start],id' })
  }
}
export const db = new Library()
export type BookRef = string | Item<Book>
export const pageKey = (book: BookRef, page: number) =>
  typeof book === 'string' ? book + ':' + page : book.id + ':' + pageAnchor(book, page)
export function displayHeads(heads: Head[], book?: Book) {
  if (!book?.edition && !book?.history) return heads
  return heads
    .map((h) => ({
      ...h,
      versions: h.versions.map((v) => ({
        ...v,
        value: v.value ? mapPages(v.value, (n) => pageNumber(book, n)) : null,
      })),
    }))
    .filter((h) => {
      const v = current(h)
      return !v || !('page' in v) || !!v.page
    })
}
export async function hash(file: Blob, progress?: (p: number) => void) {
  const h = sha256.create(),
    step = 4 * 1024 * 1024
  for (let i = 0; i < file.size; i += step) {
    h.update(new Uint8Array(await file.slice(i, i + step).arrayBuffer()))
    progress?.(Math.min(1, (i + step) / file.size))
  }
  return bytesToHex(h.digest())
}
export function device() {
  const d = localStorage.getItem('device') || uid()
  localStorage.setItem('device', d)
  return d
}
export function join(clocks: Clock[]) {
  const result: Clock = Object.create(null)
  for (const c of clocks) for (const [k, n] of Object.entries(c)) result[k] = Math.max(result[k] || 0, n)
  return result
}
const includes = (a: Clock, b: Clock) => Object.entries(b).every(([k, n]) => (a[k] || 0) >= n)
// Retain the maximal causal versions. A concurrent delete must not hide a surviving note.
export function merge(prior: Revision[], next: Revision) {
  if (prior.some((v) => v.rev === next.rev || includes(v.clock, next.clock))) return prior
  return [...prior.filter((v) => !includes(next.clock, v.clock)), next].sort(
    (a, b) => Number(!a.value) - Number(!b.value) || b.time - a.time || a.rev.localeCompare(b.rev),
  )
}
export function items<T extends Value>(heads: Head[], kind: T['kind']): Item<T>[] {
  return heads
    .filter((h) => h.kind === kind)
    .map((h) => {
      const item = { ...(h.versions[0].value as T), id: h.key }
      // Older backups and synced revisions may still contain manually ordered pages.
      if (item.kind === 'collection') item.pages = collectionPages(item.pages)
      return item
    })
}
export function current(h?: Head, book?: Book) {
  const v = h?.versions[0]?.value ?? null
  if (!v || (!book?.edition && !book?.history)) return v
  const projected = mapPages(v, (n) => pageNumber(book, n))
  return 'page' in projected && !projected.page ? null : projected
}
export function valueOf(v: Item): Value {
  const { id, ...value } = v
  return value
}
export async function integrate(v: Revision, local = false) {
  const h = await db.heads.get(v.key)
  if (h && h.book !== v.book) throw Error('Ein Eintrag gehört bereits zu einem anderen Buch.')
  const versions = merge(h?.versions ?? [], v)
  if (versions === h?.versions) return
  const active = versions[0].value
  await db.heads.put({ book: v.book, key: v.key, kind: active?.kind || 'deleted', versions })
  // Local and remote edits, including deletions, mark the book in the same transaction.
  // Reading alone does not require another full copy of the PDF.
  if (v.value?.kind !== 'position') await setState('changed:' + v.book, v.rev)
  if (active?.kind === 'ocr') await db.pages.put(active.index)
  if (local) {
    // A replacement may supersede only versions it has actually observed.
    for (const old of h?.versions || []) if (!versions.includes(old)) await db.pending.delete(old.rev)
    await db.pending.put(v)
  }
}
export const transaction = <T>(fn: () => Promise<T>) =>
  db.transaction('rw', [db.heads, db.pages, db.pending, db.files, db.views, db.state], fn)
export function save(ref: BookRef, key: string, data: Value | null, resolve = false, base?: Clock) {
  const book = typeof ref === 'string' ? ref : ref.id
  let value =
    typeof ref !== 'string' && data && ref.edition ? mapPages(data, (n) => pageAnchor(ref, n)) : data
  return transaction(async () => {
    const h = await db.heads.get(key)
    // A user editing an older edition cannot see links to newer pages.
    // Keep those links when saving so they return on redo.
    if (typeof ref !== 'string' && ref.history && !resolve) {
      const old = current(h)
      const hidden = (n: number) => !pageNumber(ref, n)
      if (old?.kind === 'collection' && value?.kind === 'collection')
        value = { ...value, pages: collectionPages([...value.pages, ...old.pages.filter(hidden)]) }
      if (old?.kind === 'toc' && value?.kind === 'toc')
        value = {
          ...value,
          items: [...value.items, ...old.items.filter((c) => hidden(c.page))],
          systematicPage:
            value.systematicPage ??
            (old.systematicPage && hidden(old.systematicPage) ? old.systematicPage : undefined),
        }
      if (old?.kind === 'labels' && value?.kind === 'labels')
        value = { ...value, items: [...value.items, ...old.items.filter((c) => hidden(c.page))] }
    }
    const seen = resolve ? h?.versions : base ? [{ clock: base }] : h?.versions.slice(0, 1)
    const clock = join((seen || []).map((v) => v.clock)),
      d = device()
    clock[d] = Math.max(clock[d] || 0, ...(h?.versions || []).map((v) => v.clock[d] || 0)) + 1
    const rev = { book, key, clock, time: Date.now(), rev: uid(), value }
    await integrate(rev, true)
    return rev
  })
}
export async function addBook(id: string, book: Book, blob: Blob) {
  await transaction(async () => {
    if (!(await db.files.get(id))) await db.files.put({ id, blob })
    if (!current(await db.heads.get(id))) await save(id, id, book)
  })
}
export const state = async (id: string) => (await db.state.get(id))?.data
export const setState = (id: string, data: string) => db.state.put({ id, data })
export const relevant = (book: string) =>
  db.heads
    .where('book')
    .anyOf(book, '*')
    .filter((h) => h.kind !== 'ocr')
    .toArray()
