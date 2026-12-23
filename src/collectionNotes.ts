import { collectionPages, uid, type Collection, type Item, type Sheet } from './model'
import { current, db, items, save, transaction, type Revision } from './db'

type Selection = Pick<Collection, 'pages' | 'excludedSheets'>

export function deleteCollection({ book, key, rev }: Revision) {
  return transaction(async () => {
    const head = await db.heads.get(key)
    if (head?.book !== book || head.kind !== 'collection' || head.versions[0].rev !== rev)
      throw Error('Die Sammlung hat sich inzwischen geändert. Bitte wähle sie erneut aus.')
    if (head.versions.length > 1)
      throw Error('Bitte kläre zuerst den Konflikt für diese Sammlung unter Google Drive.')
    await save(book, key, null)
    // Keep the reading position, but don't reopen the book with a deleted search scope.
    const view = await db.views.get(book)
    if (view?.collection === key)
      await db.views.update(book, { collection: '', followSheets: false, sheet: '' })
  })
}

export function sheetOrder(a: Item<Sheet>, b: Item<Sheet>) {
  return (
    a.page - b.page || a.name.localeCompare(b.name, 'de', { numeric: true }) || a.id.localeCompare(b.id)
  )
}

// Old collections and newly created sheets need no migration or copied content.
export function collectionSheets(c: Selection, sheets: Item<Sheet>[]) {
  const pages = new Set(c.pages)
  const excluded = new Set(c.excludedSheets)
  return sheets.filter((s) => pages.has(s.page) && !excluded.has(s.id)).sort(sheetOrder)
}

// Adding an individual sheet also brings its page, without adding unselected siblings.
// Removing a sheet leaves the book, the page list and other collections untouched.
export function chooseSheets(c: Selection, sheets: Item<Sheet>[], chosen: Set<string>): Selection {
  const pages = new Set(c.pages)
  const excluded = new Set(c.excludedSheets)
  for (const s of sheets) if (chosen.has(s.id)) pages.add(s.page)
  for (const s of sheets) {
    if (chosen.has(s.id)) excluded.delete(s.id)
    else if (pages.has(s.page)) excluded.add(s.id)
  }
  return { pages: collectionPages([...pages]), excludedSheets: [...excluded] }
}

export function assignSheet(
  book: string,
  target: { id: string } | { name: string },
  sheetId: string,
  include: boolean,
) {
  return transaction(async () => {
    let c: Collection
    if ('id' in target) {
      const head = await db.heads.get(target.id)
      const stored = current(head)
      if (head?.book !== book || stored?.kind !== 'collection')
        throw Error('Sammlung nicht mehr verfügbar.')
      c = stored
    } else {
      if (!include || !target.name.trim()) throw Error('Bitte gib einen Namen ein.')
      c = { kind: 'collection', name: target.name.trim(), pages: [] }
    }
    const sheets = items<Sheet>(
      await db.heads.where('[book+kind]').equals([book, 'sheet']).toArray(),
      'sheet',
    )
    if (!sheets.some((s) => s.id === sheetId)) throw Error('Notizblatt nicht mehr verfügbar.')
    const chosen = new Set(collectionSheets(c, sheets).map((s) => s.id))
    if (include) chosen.add(sheetId)
    else chosen.delete(sheetId)
    await save(book, 'id' in target ? target.id : uid(), { ...c, ...chooseSheets(c, sheets, chosen) })
  })
}
