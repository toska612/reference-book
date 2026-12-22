import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Search,
  Settings2,
  X,
} from 'lucide-react'
import { db, pageKey } from './db'
import {
  allDirectoryPages,
  detectDirectory,
  directorySnippet,
  directoryWords,
  mapDirectory,
  parseDirectory,
  type DirectoryPages,
} from './directory'
import { pageAnchor, pageNumber } from './pageOrder'
import { clamp, type Book, type IndexPage, type Item, type Size } from './model'
import { indexOne, type PDF } from './pdf'
import { TextLayer, Thumbnail } from './Surface'
import { SearchResults, type SearchModel } from './Sidebar'
import { clean, defaultSearch, matches, type Hit } from './text'
import { wholeLabel } from './FilterSearch'
import { Btn, Check, Grip, Modal, failure, usePref, useSize } from './ui'
import { useZoomGestures } from './useZoomGestures'

type Props = {
  book: Item<Book>
  pdf: PDF
  hint?: number
  back: () => void
  r: Pick<SearchModel, 'query' | 'search' | 'results' | 'hit' | 'gotoHit' | 'printed'>
  status: string
  config?: ReturnType<PDF['getOptionalContentConfig']>
}
type Leaf = IndexPage & { title: string }
const empty: DirectoryPages = { systematic: [], alphabetical: [] }
function PageSettings({
  pages,
  count,
  save,
  close,
}: {
  pages: DirectoryPages
  count: number
  save: (d: DirectoryPages | null) => void
  close: () => void
}) {
  const [a, systematic] = useState(pages.systematic.join(', '))
  const [b, alphabetical] = useState(pages.alphabetical.join(', '))
  const [error, warn] = useState('')
  return (
    <Modal title="Verzeichnisseiten" close={close}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          try {
            save(parseDirectory(a, b, count))
          } catch (e) {
            warn(failure(e))
          }
        }}
      >
        <p>
          Gib die PDF-Seiten des Buchs an. Du kannst einzelne Seiten oder Bereiche eintragen und ein Feld
          frei lassen.
        </p>
        <label>
          Systematisches Inhaltsverzeichnis
          <input value={a} onChange={(e) => systematic(e.target.value)} placeholder="z. B. 15–18" />
        </label>
        <label>
          Alphabetisches Inhaltsverzeichnis
          <input value={b} onChange={(e) => alphabetical(e.target.value)} placeholder="z. B. 19–22" />
        </label>
        {error && <small role="alert">{error}</small>}
        <div className="row wrap">
          <Btn onClick={() => save(null)}>Automatisch erkennen</Btn>
          <i />
          <Btn type="submit" className="primary">
            Übernehmen
          </Btn>
        </div>
      </form>
    </Modal>
  )
}

export function Highlights({ hits, active, size }: { hits: Hit[]; active?: Hit; size: Size }) {
  return hits.flatMap((h, i) =>
    h.words.map((w, j) => (
      <span
        key={i + '-' + j}
        className={'hit' + (h === active ? ' target' : '')}
        style={{
          left: (w.x / size.w) * 100 + '%',
          top: (w.y / size.h) * 100 + '%',
          width: (w.w / size.w) * 100 + '%',
          height: (w.h / size.h) * 100 + '%',
        }}
      />
    )),
  )
}

export function DirectoryPanel({ book, pdf, hint, r, back, status, config }: Props) {
  const [saved, save] = usePref<DirectoryPages | null>('directory-pages:' + book.id, null)
  const [width, resize] = usePref('directory-width', 416)
  const [pages, setPages] = useState(empty)
  const [rows, setRows] = useState<Leaf[]>()
  const [error, warn] = useState('')
  const [settings, edit] = useState(false)
  const [revision, retry] = useState(0)
  const [scroll, area] = useSize<HTMLDivElement>()
  const [zoom, scale] = useState(1)
  const [selection, pick] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [localQuery, limit] = useState<string>()
  const only = localQuery !== undefined
  const [expanded, expand] = useState(true)
  const [index, select] = useState(-1)
  const { whole } = r.query
  const q = localQuery ?? r.query.q
  useEffect(() => {
    const current = r.query
    if (
      current.q &&
      (current.scope !== 'book' || current.from || current.mode !== 'phrase' || current.sensitive)
    )
      r.search({ ...defaultSearch, whole, q: current.q })
  }, [])
  const local = useMemo(
    () => (q.trim() && rows ? rows.flatMap((row) => matches(row, { ...defaultSearch, whole, q })) : []),
    [rows, q, whole],
  )
  const results = only ? local : r.results
  const hit = only ? index : r.hit
  const list = useRef<HTMLDivElement>(null)
  const nextZoom = useRef<{ x: number; y: number } | undefined>(undefined)
  useZoomGestures(
    scroll,
    zoom,
    (z, x, y) => {
      const el = scroll.current!
      const rect = el.getBoundingClientRect()
      nextZoom.current = {
        x: ((el.scrollLeft + x - rect.left) * z) / zoom - x + rect.left,
        y: ((el.scrollTop + y - rect.top) * z) / zoom - y + rect.top,
      }
      scale(z)
    },
    1,
    3,
  )
  useLayoutEffect(() => {
    if (!nextZoom.current) return
    scroll.current!.scrollTo(nextZoom.current.x, nextZoom.current.y)
    nextZoom.current = undefined
  }, [zoom])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setRows(undefined)
    setPages(empty)
    warn('')
    const seen = new Map<number, IndexPage>()
    async function read(page: number) {
      signal.throwIfAborted()
      let row = seen.get(page) ?? (await db.pages.get(pageKey(book, page)))
      if (!row) {
        const p = await pdf.getPage(page)
        try {
          row = await indexOne(book, p, undefined, false, signal)
        } finally {
          p.cleanup()
        }
      }
      signal.throwIfAborted()
      seen.set(page, row)
      return { ...row, page }
    }
    async function load() {
      const manual = saved && mapDirectory(saved, (n) => pageNumber(book, n))
      const d =
        manual && allDirectoryPages(manual).length ? manual : await detectDirectory(book, read, hint)
      signal.throwIfAborted()
      setPages(d)
      const leaves: Leaf[] = []
      for (const n of allDirectoryPages(d)) {
        const row = await read(n)
        leaves.push({
          ...row,
          words: directoryWords(row.words),
          title: d.systematic.includes(n) ? 'Systematisch' : 'Alphabetisch',
        })
      }
      if (!signal.aborted) setRows(leaves)
    }
    void load().catch((e) => {
      if (!signal.aborted) warn(failure(e))
    })
    return () => controller.abort()
  }, [book, pdf, saved, revision])
  useEffect(() => {
    const el = scroll.current!
    function selectionChanged() {
      const s = getSelection()
      if (!s || s.isCollapsed || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return pick('')
      const text = clean(s.toString())
      pick(/^\d[\d \-–]*$/.test(text) ? text.replace(/\s/g, '') : text)
    }
    function shortcut(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]:not(.placementDesk)')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        e.stopPropagation()
        input.current?.select()
      }
    }
    document.addEventListener('selectionchange', selectionChanged)
    window.addEventListener('keydown', shortcut, true)
    return () => {
      document.removeEventListener('selectionchange', selectionChanged)
      window.removeEventListener('keydown', shortcut, true)
    }
  }, [])
  useLayoutEffect(() => {
    if (only && index >= 0) {
      const el = scroll.current!
      const target = el.querySelector('.hit.target')
      if (target) {
        const a = el.getBoundingClientRect(),
          b = target.getBoundingClientRect()
        el.scrollTop += b.top - a.top - a.height * 0.35
        if (b.left < a.left || b.right > a.right) el.scrollLeft += b.left - a.left - a.width * 0.25
      }
    }
  }, [only, index, local])
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const active = el.querySelector<HTMLElement>('.active')
    if (!active) el.scrollTop = 0
    else if (
      active.offsetTop < el.scrollTop ||
      active.offsetTop + active.offsetHeight > el.scrollTop + el.clientHeight
    )
      el.scrollTop = active.offsetTop - el.clientHeight / 3
  }, [only, hit, expanded, q])
  function search(text: string, directoryOnly = only, exact = whole) {
    limit(directoryOnly ? text : undefined)
    if (!directoryOnly || r.query.q || exact !== whole)
      r.search({ ...defaultSearch, whole: exact, q: directoryOnly ? '' : text })
    select(-1)
    expand(true)
  }
  function visit(i: number) {
    if (!results.length) return
    if (only) select((i + results.length) % results.length)
    else r.gotoHit(i)
  }
  const w = Math.max(1, area.w - 24) * zoom
  return (
    <aside className="directoryPane" aria-label="Inhaltsverzeichnis als PDF" style={{ width }}>
      <div className="row directorySearch">
        <Btn icon={ArrowLeft} label="Zurück zur Seitenleiste" onClick={back} />
        <label>
          <Search size={16} />
          <input
            ref={input}
            type="search"
            aria-label="Im Buch oder Verzeichnis suchen"
            placeholder="Suchen, z. B. 1102"
            value={q}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                visit(hit < 0 ? (e.shiftKey ? -1 : 0) : hit + (e.shiftKey ? -1 : 1))
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                search('')
              }
            }}
          />
        </label>
        <Btn icon={Settings2} label="Verzeichnisseiten festlegen" onClick={() => edit(true)} />
      </div>
      <Check label={wholeLabel} on={whole} set={(on) => search(q, only, on)} />
      {(!!q.trim() || only) && (
        <>
          <div className="row directoryMatches">
            <select
              aria-label="Suchbereich"
              value={only ? 'directory' : 'book'}
              onChange={(e) => search(q, e.target.value === 'directory')}
            >
              <option value="book">Buch</option>
              <option value="directory">Verzeichnis</option>
            </select>
            <Btn
              icon={ChevronLeft}
              disabled={!results.length}
              label="Vorheriger Treffer"
              onClick={() => visit(hit < 0 ? -1 : hit - 1)}
            />
            <small role="status">
              {hit >= 0 ? hit + 1 + ' / ' : ''}
              {results.length} Treffer
            </small>
            <Btn
              icon={ChevronRight}
              disabled={!results.length}
              label="Nächster Treffer"
              onClick={() => visit(hit + 1)}
            />
            <Btn
              icon={expanded ? ChevronUp : ChevronDown}
              label={expanded ? 'Treffer ausblenden' : 'Treffer anzeigen'}
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            />
          </div>
          {!only && status && <small className="directoryStatus">{status}</small>}
          {expanded && results.length > 0 && (
            <div className="directoryResults" ref={list}>
              <SearchResults
                key={q + only + whole}
                results={results}
                hit={hit}
                printed={r.printed}
                gotoHit={visit}
                snippet={(h) =>
                  directorySnippet(
                    h,
                    rows?.find((row) => row.page === h.page),
                  )
                }
              />
            </div>
          )}
        </>
      )}
      <div className="directoryScroll" ref={scroll} tabIndex={0} aria-label="Verzeichnisseiten">
        {error ? (
          <p role="alert">{error}</p>
        ) : !rows ? (
          <p role="status">Suche die Verzeichnisse …</p>
        ) : !rows.length ? (
          <div className="form">
            <p>Keine eindeutigen Überschriften gefunden. Welche PDF-Seiten möchtest du hier sehen?</p>
            <Btn className="primary" onClick={() => edit(true)}>
              Seiten auswählen
            </Btn>
          </div>
        ) : null}
        {rows?.map((row) => (
          <div key={row.page} className="directoryPage" data-directory-page={row.page}>
            <small>
              {row.title} <span>PDF {row.page}</span>
            </small>
            <div className="directoryPaper" style={{ width: w, aspectRatio: row.w / row.h }}>
              <Thumbnail pdf={pdf} page={row.page} width={1100} config={config} />
              <Highlights
                size={row}
                hits={local.filter((h) => h.page === row.page)}
                active={only ? local[index] : undefined}
              />
              <div
                className="layer"
                style={{ width: row.w, height: row.h, transform: 'scale(' + w / row.w + ')' }}
                onClick={(e) => {
                  const span = (e.target as HTMLElement).closest('[data-word]')
                  const s = getSelection()
                  if (span && s?.isCollapsed) s.selectAllChildren(span)
                }}
              >
                <TextLayer words={row.words} />
              </div>
            </div>
            {!row.words.length && (
              <small>Keine Textebene auf dieser Seite. Prüfe die OCR im Lesefenster.</small>
            )}
          </div>
        ))}
      </div>
      {selection && (
        <div className="row directorySelection" onMouseDown={(e) => e.preventDefault()}>
          <Btn
            icon={Search}
            className="primary"
            label="Auswahl im Buch suchen"
            onClick={() => {
              search(selection, false)
              getSelection()?.removeAllRanges()
              input.current?.focus({ preventScroll: true })
            }}
          >
            <span>„{selection}“</span> suchen
          </Btn>
          <Btn icon={X} label="Auswahl aufheben" onClick={() => getSelection()?.removeAllRanges()} />
        </div>
      )}
      <Grip resize={(dx) => resize((n) => clamp(n + dx, 290, 820))} />
      {settings && (
        <PageSettings
          count={book.count}
          pages={pages}
          close={() => edit(false)}
          save={(d) => {
            save(d ? mapDirectory(d, (n) => pageAnchor(book, n)) : null)
            edit(false)
            retry((i) => i + 1)
            select(-1)
            scale(1)
            scroll.current!.scrollTop = 0
          }}
        />
      )}
    </aside>
  )
}
