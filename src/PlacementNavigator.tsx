import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { db, displayHeads, items } from './db'
import {
  clamp,
  pagesOf,
  tools,
  type Book,
  type Item,
  type Mark,
  type Sheet,
  type Bookmark,
  type Collection,
  type Value,
} from './model'
import { chapterAt, defaultSearch, label, searchSelection } from './text'
import { usePageSearch } from './usePageSearch'
import { type PDF } from './pdf'
import { Thumbnail } from './Surface'
import { DirectoryButton, NavigationTabs, panels, SearchPanel, type JumpPanel } from './Sidebar'
import { Btn, Field, Grip } from './ui'

type Mode = JumpPanel | 'directory'
type Go = (n: number, y?: number, x?: number) => void
const empty: never[] = []
export function usePlacementNavigation(book: Item<Book>, pdf: PDF, page: number, go: Go) {
  const [visible, show] = useState(false)
  const [mode, select] = useState<Mode>('toc')
  const last = useRef<JumpPanel>('toc')
  function open(next: Mode) {
    if (next !== 'directory') last.current = next
    select(next)
    show(true)
  }
  const heads =
    useLiveQuery(
      () =>
        db.heads
          .where('[book+kind]')
          .anyOf(['sheet', 'bookmark', 'collection', 'mark', 'toc', 'labels'].map((k) => [book.id, k]))
          .toArray(),
      [book.id],
    ) ?? empty
  const data = useMemo(() => {
    const live = displayHeads(heads, book)
    const directory = items<Extract<Value, { kind: 'toc' }>>(live, 'toc')[0]
    const maps = items<Extract<Value, { kind: 'labels' }>>(live, 'labels')[0]?.items ?? []
    const own = directory?.items ?? []
    return {
      directory,
      own,
      toc: own.length ? own : book.outline,
      printed: (n: number) => label(n, book.labels, maps),
      sheets: items<Sheet>(live, 'sheet').sort((a, b) => a.page - b.page),
      marks: items<Mark>(live, 'mark').sort((a, b) => a.page - b.page),
      bookmarks: items<Bookmark>(live, 'bookmark').sort((a, b) => a.page - b.page || a.y - b.y),
      collections: items<Collection>(live, 'collection'),
    }
  }, [book, heads])
  const pages = useMemo(() => pagesOf(book.count), [book.count])
  const [query, search] = useState(defaultSearch)
  const [visit, setVisit] = useState<{ target: number; origin: number }>()
  const nearby = query.scope === 'selection' && !query.specific
  const origin = nearby && visit?.target === page ? visit.origin : page
  useEffect(() => {
    if (visit && (!nearby || visit.target !== page)) setVisit(undefined)
  }, [nearby, page, visit])
  const chapter = chapterAt(data.toc, page)
  const selection =
    query.scope === 'page' || query.scope === 'selection'
      ? searchSelection(query, origin, pages, book.count)
      : undefined
  const scope = selection
    ? selection.pages.join(',')
    : query.scope === 'chapter'
      ? chapter?.page
      : undefined
  const active = mode === 'search' || mode === 'directory'
  function jump(n: number, y = 0, x = 0) {
    go(n, y, x)
    if (innerWidth < 1000 && mode !== 'directory') show(false)
  }
  const list = useMemo(
    () =>
      !active || !query.q.trim()
        ? []
        : (selection?.pages ??
          pages.filter(
            (n) =>
              (!query.from || n >= page) &&
              (query.scope !== 'chapter' || chapterAt(data.toc, n) === chapter),
          )),
    [active, query, scope, pages],
  )
  const { results, hit, select: selectHit, status: searchStatus } = usePageSearch(book, query, list, pdf)
  function gotoHit(i: number) {
    if (!results.length) return
    const next = (i + results.length) % results.length
    const target = results[next]
    if (nearby) setVisit({ target: target.page, origin })
    selectHit(target)
    jump(target.page, Math.max(0, target.words[0].y - 72), target.words[0].x)
  }
  return {
    ...data,
    book,
    pdf,
    page,
    pages,
    visible,
    show,
    mode,
    open,
    back: () => open(last.current),
    jump,
    query,
    search,
    searchOrigin: origin,
    searchSelection: selection,
    recenterSearch: () => setVisit(undefined),
    collection: undefined,
    chapter,
    searchStatus,
    results,
    hit,
    gotoHit,
    v: { page },
  }
}

type Navigation = ReturnType<typeof usePlacementNavigation>
export function PlacementNavigator({ r }: { r: Navigation }) {
  const [width, resize] = useState(276)
  const [filter, set] = useState('')
  const [kind, pick] = useState('Notizblatt')
  const [collection, expand] = useState('')
  const [own, toggle] = useState(!r.book.outline.length)
  const [windowStart, slide] = useState(() => Math.max(1, r.page - 3))
  const mode = r.mode
  useEffect(() => {
    set('')
  }, [mode])
  useEffect(() => {
    if (mode === 'pages') slide(Math.max(1, r.page - 3))
  }, [mode, r.page])
  if (mode === 'directory') return null
  const matches = (text: string) =>
    text.toLocaleLowerCase('de').includes(filter.trim().toLocaleLowerCase('de'))
  const list = own ? r.own : r.book.outline
  const noteList = [...r.sheets, ...r.marks].sort((a, b) => a.page - b.page)
  const name = (m: (typeof noteList)[number]) => (m.kind === 'sheet' ? 'Notizblatt' : tools[m.tool])
  const link = (key: string, text: string, page: number, y = 0) => (
    <Btn key={key} active={page === r.page} className="jumpLink" onClick={() => r.jump(page, y)}>
      <span>{text}</span>
      <small>S. {r.printed(page)}</small>
    </Btn>
  )
  return (
    <aside className="sidebar placementNav" aria-label="Buchnavigation" style={{ width }}>
      <NavigationTabs panel={mode} select={r.open} />
      <DirectoryButton open={() => r.open('directory')} />
      <div className="row">
        <h2>{panels[mode][0]}</h2>
        <i />
        <Btn label="Seitenleiste schließen" icon={X} onClick={() => r.show(false)} />
      </div>
      {!['search', 'pages'].includes(mode) && (
        <input
          type="search"
          placeholder={panels[mode][0] + ' durchsuchen …'}
          value={filter}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <div key={mode} className="sideList">
        {mode === 'search' && <SearchPanel r={r} />}
        {mode === 'toc' && (
          <>
            <div className="row">
              <Btn active={!own} onClick={() => toggle(false)}>
                PDF
              </Btn>
              <Btn active={own} onClick={() => toggle(true)}>
                Eigenes
              </Btn>
            </div>
            {!list.length && (
              <p>
                Keine Kapitel hinterlegt. Über „Inhaltsverzeichnis“ kannst du die Verzeichnisse als PDF
                durchblättern.
              </p>
            )}
            {list.map(
              (c, i) =>
                matches(c.name) && (
                  <div key={i} style={{ paddingLeft: Math.min(c.depth, 5) * 10 }}>
                    {link(String(i), c.name, c.page, c.y)}
                  </div>
                ),
            )}
          </>
        )}
        {mode === 'pages' && (
          <>
            <div className="row">
              <Btn
                label="Frühere Miniaturen"
                icon={ChevronLeft}
                disabled={windowStart <= 1}
                onClick={() => slide(Math.max(1, windowStart - 12))}
              />
              <i />
              <small>
                {windowStart}–{Math.min(r.book.count, windowStart + 11)}
              </small>
              <i />
              <Btn
                label="Weitere Miniaturen"
                icon={ChevronRight}
                disabled={windowStart + 12 > r.book.count}
                onClick={() => slide(windowStart + 12)}
              />
            </div>
            {r.pages.slice(windowStart - 1, windowStart + 11).map((n) => (
              <Btn className="mini" key={n} active={n === r.page} onClick={() => r.jump(n)}>
                <Thumbnail pdf={r.pdf} page={n} />
                <small>
                  {r.printed(n)} · PDF {n}
                </small>
              </Btn>
            ))}
          </>
        )}
        {mode === 'bookmarks' && (
          <>
            {!r.bookmarks.length && <p>Noch keine Lesezeichen.</p>}
            {r.bookmarks.map((b) => matches(b.name) && link(b.id, b.name, b.page, b.y))}
          </>
        )}
        {mode === 'notes' && (
          <>
            <Field
              label="Art"
              value={kind}
              options={['Alle', ...new Set(['Notizblatt', ...noteList.map(name)])]}
              set={pick}
            />
            {!noteList.length && <p>Noch keine Notizen.</p>}
            {noteList.map((m) => {
              const title = m.kind === 'sheet' ? m.name : m.text || m.quote || name(m)
              if ((kind !== 'Alle' && kind !== name(m)) || !matches(title + ' ' + (m.text ?? '')))
                return null
              return link(m.id, title, m.page, m.kind === 'mark' && !m.sheet ? Math.max(0, m.y - 60) : 0)
            })}
          </>
        )}
        {mode === 'collections' && (
          <>
            {!r.collections.length && <p>Noch keine Sammlungen.</p>}
            {r.collections
              .filter((c) => matches(c.name + ' ' + (c.description ?? '')))
              .map((c) => (
                <div className="entry" key={c.id}>
                  <Btn
                    aria-expanded={collection === c.id}
                    onClick={() => expand(c.id === collection ? '' : c.id)}
                  >
                    {c.name} · {c.pages.length}
                  </Btn>
                  {collection === c.id && (
                    <div className="row wrap">
                      {c.pages.map((n) => (
                        <Btn key={n} active={r.page === n} onClick={() => r.jump(n)}>
                          {r.printed(n)}
                        </Btn>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </>
        )}
      </div>
      <Grip resize={(dx) => resize((w) => clamp(w + dx, 260, 460))} />
    </aside>
  )
}
