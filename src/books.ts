import { current, db, hash, save, transaction } from './db'
import { type Book, type BookPages, type Item } from './model'
import { editionFiles, fileId, keepsPages, pageAnchor, pageNumber } from './pageOrder'

export async function activeFile(book: Item<Book>) {
  const file = await db.files.get(fileId(book))
  if (!file) throw Error('Die PDF fehlt. Bitte prüfe den Drive-Abgleich oder deine ZIP-Sicherung.')
  return file.blob
}

// A downloaded copy of any retained edition belongs to this library book.
export async function registeredBook(hash: string) {
  const existing = await db.heads.get(hash)
  let head = existing?.kind === 'book' ? existing : undefined
  if (!head && (await db.files.get(hash)))
    head = await db.heads
      .where('kind')
      .equals('book')
      .filter((h) => {
        const book = current(h)
        return book?.kind === 'book' && editionFiles(book).has(hash)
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

function snapshot({ edition, count, size, cover, outline, labels, first }: BookPages): BookPages {
  return { edition, count, size, cover, outline, labels, first }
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
    if (!keepsPages(stored, updated))
      throw Error('Die bisherigen Seiten müssen vollständig in ihrer Reihenfolge erhalten bleiben.')
    // Pin the exact previous PDF and page map before publishing the replacement.
    // The entire change, including the backup, commits or fails together.
    const previous = await db.files.get(fileId(book))
    if (!previous || previous.blob.size !== stored.size || id === book.id)
      throw Error('Die bisherige PDF konnte nicht gesichert werden. Das Buch bleibt unverändert.')
    const at = Date.now()
    const { versions, active } = stored.history ?? { versions: [{ ...snapshot(stored), at }], active: 0 }
    const next = { ...snapshot(updated), at, parent: active }
    const history = { active: versions.length, versions: [...versions, next] }
    if (!(await db.files.get(id))) await db.files.put({ id, blob })
    await save(book.id, book.id, { ...stored, ...snapshot(updated), history })
  })
}

export async function restoreVersion(book: Item<Book>, index: number) {
  const target = book.history?.versions[index]
  if (!target || index === book.history!.active || book.trashedAt)
    throw Error('Bitte wähle eine andere Buchfassung aus.')
  const id = target.edition?.file ?? book.id
  // Hash outside Dexie's transaction. The PDF store is content-addressed and immutable.
  const file = await db.files.get(id)
  if (!file || file.blob.size !== target.size || (await hash(file.blob)) !== id)
    throw Error('Die Sicherung fehlt oder ist beschädigt. Das Buch bleibt unverändert.')
  await transaction(async () => {
    const stored = await checkedBook(book)
    const h = stored.history
    const version = h?.versions[index]
    if (
      !h ||
      !version ||
      version.at !== target.at ||
      version.edition?.file !== target.edition?.file ||
      h.active !== book.history?.active ||
      !(await db.files.get(id))
    )
      throw Error('Die Sicherung hat sich geändert. Bitte wähle sie erneut aus.')
    const next = { ...stored, ...snapshot(version), history: { ...h, active: index } }
    const view = await db.views.get(book.id)
    if (view && !pageNumber(next, view.page)) {
      // If the open page disappears, use the closest preceding page shared by both editions.
      let n = pageNumber(stored, view.page)
      while (n > 0 && !pageNumber(next, pageAnchor(stored, n))) n--
      const page = n ? pageAnchor(stored, n) : pageAnchor(next, 1)
      await db.views.update(book.id, { page, y: 0, sheet: '', collection: '', followSheets: false })
    }
    await save(book.id, book.id, next)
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
      if (value?.kind === 'book') for (const file of editionFiles(value)) unused.delete(file)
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
    await releaseUnused([book.id, ...editionFiles(data)])
  })
}
