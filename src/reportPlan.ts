import { tools, type Chapter, type Mark, type Item, type Sheet } from './model'
import { chapterAt } from './text'
import { sheetOrder } from './collectionNotes'
export type Note = Item<Mark> | Item<Sheet>
export const noteKind = (m: Note) => (m.kind === 'sheet' ? 'Notizblatt' : tools[m.tool])
export const titleOf = (m: Note) => (m.kind === 'sheet' ? m.name : m.text || m.quote || tools[m.tool])
export type PrintOptions = {
  mode: string
  sheetIds?: string[]
  pages: number[]
  withPages: boolean
  skip: string[]
  exclude: string[]
  ink: boolean
  plain: boolean
  paper: string
  scale: number
  crop: boolean
  filter: boolean
  chapterSort: boolean
}
export function plan(all: Note[], o: PrintOptions) {
  const selected = new Set(o.sheetIds)
  const pages = new Set(o.pages)
  const relevant = all.filter((m) => {
    if (!pages.has(m.page) || o.skip.includes(noteKind(m)) || o.exclude.includes(m.id)) return false
    const sheetId = m.kind === 'sheet' ? m.id : m.sheet
    if (o.mode === 'sheets') return !!sheetId && selected.has(sheetId)
    return !sheetId || !o.sheetIds || selected.has(sheetId)
  })
  const notes =
    o.mode === 'sheets'
      ? relevant.filter((m): m is Item<Sheet> => m.kind === 'sheet').sort(sheetOrder)
      : relevant.filter((m) => m.kind === 'sheet' || !m.sheet)
  const pageList = [...new Set(o.mode === 'book' ? o.pages : notes.map((m) => m.page))]
  if (o.mode !== 'book') pageList.sort((a, b) => a - b)
  return { relevant, notes, pageList }
}
export const context = (page: number, toc: Chapter[], label: (p: number) => string) =>
  [chapterAt(toc, page)?.name, 'S. ' + label(page) + ' (PDF ' + page + ')'].filter(Boolean).join(' · ')
export function markdown(title: string, list: Note[], toc: Chapter[], label: (p: number) => string) {
  return [
    '# ' + title,
    ...list
      .filter((m) => m.text || (m.kind === 'mark' && (m.quote || m.tool === 'marker')))
      .sort((a, b) => a.page - b.page)
      .map(
        (m) =>
          '## ' +
          context(m.page, toc, label) +
          ' · ' +
          (m.kind === 'sheet' ? m.name : noteKind(m)) +
          (m.kind === 'mark' && m.tool === 'marker'
            ? ' · ' + m.color + ' · ' + Math.round(m.alpha * 100) + ' %'
            : '') +
          '\n\n' +
          (m.kind === 'mark' ? m.text || m.quote || '' : m.text),
      ),
  ].join('\n\n')
}
