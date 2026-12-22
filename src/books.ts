import { current, db, save, transaction } from './db'
import { type Book, type Item } from './model'
import { fileId, pageAnchor } from './pageOrder'

export async function activeFile(book: Item<Book>) {
  const file = await db.files.get(fileId(book))
  if (!file) throw Error('Die PDF fehlt. Bitte prüfe den Drive-Abgleich oder deine ZIP-Sicherung.')
  return file.blob
}

// Opening a downloaded copy of the current edition must lead back to the same notes.
export async function registeredBook(hash: string) {
  const existing = await db.heads.get(hash)
  let head = existing?.kind === 'book' ? existing : undefined
  if (!head && (await db.files.get(hash)))
    head = await db.heads
      .where('kind')
      .equals('book')
      .filter((h) => {
        const book = current(h)
        return book?.kind === 'book' && book.edition?.file === hash
      })
      .first()
  const data = current(head)
  if (data?.kind !== 'book') return
  if (data.trashedAt)
    throw Error('Das Buch liegt im Papierkorb. Du kannst es dort mit allen Notizen wiederherstellen.')
  if (await db.files.get(hash)) return head!.key
}

async function checkedBook(book: Item<Book>) {
  const h = await db.heads.get(book.id)
  const stored = current(h)
  if (
    stored?.kind !== 'book' ||
    stored.trashedAt !== book.trashedAt ||
    stored.edition?.file !== book.edition?.file
  )
    throw Error('Das Buch wurde inzwischen geändert. Bitte wähle es erneut aus.')
  if (h!.versions.length !== 1)
    throw Error('Dieses Buch hat mehrere Fassungen. Bitte kläre den Konflikt zuerst unter Google Drive.')
  return stored
}

// Use the original hash as the permanent library ID. The actual merged PDF has a separate verified hash.
export function commitExtension(book: Item<Book>, updated: Book, blob: Blob) {
  return transaction(async () => {
    const stored = await checkedBook(book)
    const { file: id, order } = updated.edition ?? {}
    if (
      stored.trashedAt ||
      !id ||
      !order ||
      updated.count <= stored.count ||
      blob.size !== updated.size ||
      order.length !== updated.count ||
      new Set(order).size !== updated.count
    )
      throw Error('Die Erweiterung passt nicht zum Buch.')
    let matched = 0
    for (const anchor of order)
      if (matched < stored.count && anchor === pageAnchor(stored, matched + 1)) matched++
    if (matched !== stored.count)
      throw Error('Die bisherigen Seiten müssen vollständig in ihrer Reihenfolge erhalten bleiben.')
    if (!(await db.files.get(id))) await db.files.put({ id, blob })
    await save(book.id, book.id, { ...updated, title: stored.title, author: stored.author })
    if (stored.edition) await releaseUnused([stored.edition.file])
  })
}

export function renameBook(book: Item<Book>, title: string) {
  return transaction(async () => {
    const data = await checkedBook(book)
    if (title && title !== data.title) await save(book.id, book.id, { ...data, title })
  })
}

export function setTrashed(book: Item<Book>, remove: boolean) {
  return transaction(async () => {
    const data = await checkedBook(book)
    await save(book.id, book.id, { ...data, trashedAt: remove ? Date.now() : undefined })
  })
}

export async function releaseUnused(ids: string[]) {
  const unused = new Set(ids)
  const books = await db.heads.where('kind').equals('book').toArray()
  for (const head of books) {
    unused.delete(head.key)
    for (const { value } of head.versions)
      if (value?.kind === 'book' && value.edition) unused.delete(value.edition.file)
  }
  await db.files.bulkDelete([...unused])
}

export function purgeBook(book: Item<Book>) {
  return transaction(async () => {
    const data = await checkedBook(book)
    if (!data.trashedAt) throw Error('Das Buch liegt nicht im Papierkorb.')
    const records = await db.heads.where('book').equals(book.id).toArray()
    if (records.some((h) => h.versions.length > 1 && h.kind !== 'position' && h.kind !== 'ocr'))
      throw Error('Bitte kläre die offenen Konflikte zuerst unter Google Drive.')
    // Keep causal deletion records so an older sync cannot recreate the book.
    for (const record of records)
      if (record.kind !== 'deleted') await save(book.id, record.key, null, true)
    await db.views.delete(book.id)
    await db.pages.where('book').equals(book.id).delete()
    await releaseUnused([book.id, fileId(book)])
  })
}
