import { collectionPages, pagesOf, type Book, type BookPages, type Item, type Value } from './model'

// Every "after" uses the same, unmodified PDF. Zero means before its first page.
export type Insertion = { from: number; to: number; after: number }

// Keep both neighbours at the same insertion point, including their before/after
// setting in the preview. Undo replaces these fragments with the original range.
export function withoutSupplementPage<T extends Insertion>(entry: T, page: number): T[] {
  if (!Number.isInteger(page) || page < entry.from || page > entry.to)
    throw Error('Diese Seite gehört nicht zur Einfügung.')
  const remaining: T[] = []
  if (page > entry.from) remaining.push({ ...entry, to: page - 1 })
  if (page < entry.to) remaining.push({ ...entry, from: page + 1 })
  return remaining
}

export function insertionPlan(count: number, extra: number, entries: Insertion[]) {
  const ranges = entries.map((entry, index) => ({ ...entry, index })).sort((a, b) => a.after - b.after)
  const used = new Set<number>()
  const sequence: number[] = []
  const positions: number[] = []
  let previous = 0
  for (const { from, to, after, index } of ranges) {
    if (![from, to].every(Number.isSafeInteger) || from < 1 || to < from || to > extra)
      throw Error(
        'Prüfe die Seiten der Ergänzung. Der Bereich muss zwischen 1 und ' + extra + ' liegen.',
      )
    if (!Number.isSafeInteger(after) || after < 0 || after > count)
      throw Error('Wähle eine Einfügestelle im bisherigen Buch.')
    while (previous < after) sequence.push(++previous)
    positions[index] = sequence.length + 1
    for (let n = from; n <= to; n++) {
      if (used.has(n)) throw Error('Seite ' + n + ' der Ergänzung ist zweimal ausgewählt.')
      used.add(n)
      // Negative numbers identify a page of the supplement in this temporary plan only.
      sequence.push(-n)
    }
  }
  while (previous < count) sequence.push(++previous)
  const moved = new Map<number, number>()
  sequence.forEach((source, i) => moved.set(source, i + 1))
  return { sequence, positions, moved, missing: pagesOf(extra).filter((n) => !used.has(n)) }
}

export const fileId = (book: Item<Book>) => book.edition?.file ?? book.id

// All these immutable files are still needed, even after undo or a new branch.
export function editionFiles(book: Book) {
  return new Set(
    [book, ...(book.history?.versions ?? [])].flatMap((b) => (b.edition ? [b.edition.file] : [])),
  )
}

export function keepsPages(before: BookPages, after: BookPages) {
  const order = after.edition?.order
  if (!order || after.count <= before.count || order.length !== after.count) return false
  let matched = 0
  for (const anchor of order)
    if (matched < before.count && anchor === pageAnchor(before, matched + 1)) matched++
  return matched === before.count
}

// Existing database records keep their page keys, even when a device is offline during an insertion.
export function pageAnchor(book: BookPages, page: number) {
  if (!book.edition) return page
  const anchor = book.edition.order[page - 1]
  if (!anchor) throw Error('Diese Seite ist in der aktuellen Buchfassung nicht vorhanden.')
  return anchor
}
const lookups = new WeakMap<number[], Map<number, number>>()
export function pageNumber(book: BookPages, anchor: number) {
  if (!book.edition) return anchor > 0 && anchor <= book.count ? anchor : 0
  const { order } = book.edition
  let cache = lookups.get(order)
  if (!cache) {
    cache = new Map(order.map((v, i) => [v, i + 1]))
    lookups.set(order, cache)
  }
  return cache.get(anchor) ?? 0
}

export function extendedBook(
  book: Book,
  file: string,
  size: number,
  plan: ReturnType<typeof insertionPlan>,
  extraLabels: string[],
) {
  const { sequence, moved } = plan
  // Use a separate range per insertion so concurrent editions cannot silently reuse the next page number.
  const start = (parseInt(file.slice(0, 9), 16) + 1) * 100000
  const order = sequence.map((n) => (n > 0 ? pageAnchor(book, n) : start - n))
  if (new Set(order).size !== order.length)
    throw Error('Die Seiten konnten nicht eindeutig zugeordnet werden.')
  const labels =
    book.labels.length || extraLabels.length
      ? sequence.map((n) => (n > 0 ? book.labels[n - 1] || '' : extraLabels[-n - 1] || ''))
      : []
  const outline = book.outline.map((c) => ({ ...c, page: moved.get(c.page) ?? c.page }))
  return { ...book, edition: { file, order }, labels, outline, count: order.length, size }
}

export function mapPages(value: Value, convert: (page: number) => number): Value {
  switch (value.kind) {
    case 'mark':
    case 'sheet':
    case 'bookmark':
    case 'position':
      return { ...value, page: convert(value.page) }
    case 'collection':
      return { ...value, pages: collectionPages(value.pages.map(convert).filter(Boolean)) }
    case 'toc':
      return {
        ...value,
        items: value.items.map((c) => ({ ...c, page: convert(c.page) })).filter((c) => c.page),
        systematicPage: value.systematicPage ? convert(value.systematicPage) || undefined : undefined,
      }
    case 'labels':
      return {
        ...value,
        items: value.items.map((c) => ({ ...c, page: convert(c.page) })).filter((c) => c.page),
      }
    default:
      return value
  }
}
