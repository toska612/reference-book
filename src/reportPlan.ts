import { tools, type Chapter, type Mark, type Item, type Sheet } from './model'
import { chapterAt } from './text'
export type Note = Item<Mark> | Item<Sheet>
export const noteKind = (m: Note) => (m.kind === 'sheet' ? 'Notizblatt' : tools[m.tool])
export const titleOf = (m: Note) => (m.kind === 'sheet' ? m.name : m.text || m.quote || tools[m.tool])
export type PrintOptions = {
  mode: string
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
  const relevant = all.filter(
    (m) => o.pages.includes(m.page) && !o.skip.includes(noteKind(m)) && !o.exclude.includes(m.id),
  )
  const notes = relevant.filter((m) => m.kind === 'sheet' || !m.sheet)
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
