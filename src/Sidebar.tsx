import { useEffect, useRef, useState } from 'react'
import {
  FileText,
  BookOpenText,
  List,
  ListTree,
  Bookmark,
  NotebookPen,
  Layers,
  Search,
  Minus,
  Sticker as StickerIcon,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Plus,
  X,
  Trash2,
  Pencil,
  Star,
  GripVertical,
  ScanText,
  ImagePlus,
  CornerUpLeft,
  Check,
} from 'lucide-react'
import { FilterSearch, wholeLabel } from './FilterSearch'
import { contains, emptyFilter, type Filter } from './searchTerms'
import type { Hit } from './text'
import type { Workspace } from './workspace'
import {
  Bow,
  Btn,
  Check as Toggle,
  Field,
  Grip,
  Modal,
  Rename,
  Reset,
  alertError,
  failure,
  useSize,
  usePref,
} from './ui'
import { matchesSticker, renameStickerSet, sortStickers, stickerOrders } from './stickers'
import { Thumbnail } from './Surface'
import { save } from './db'
import { chapterAt, insertChapter, pageSummary, readPages, suggestions } from './text'
import {
  clamp,
  bookmarkColor,
  uid,
  tools,
  range,
  pagesOf,
  type Panel,
  type Chapter,
  type Item,
  type Mapping,
  type Sticker,
} from './model'
import { picture, tablet } from './native'
import { StickerRemoval, type StickerSelection } from './StickerRemoval'
import { collectionSheets } from './collectionNotes'
import { CollectionSheetPicker } from './SheetCollections'
import { useChapterDrag } from './useChapterDrag'

export const panels = {
  directory: ['Inhaltsverzeichnis', BookOpenText],
  toc: ['Inhalt', List],
  pages: ['Seiten', FileText],
  bookmarks: ['Lesezeichen', Bookmark],
  notes: ['Notizen', NotebookPen],
  collections: ['Sammlungen', Layers],
  search: ['Suche', Search],
  stickers: ['Sticker', StickerIcon],
} as const
const navigation = ['toc', 'pages', 'bookmarks', 'notes', 'collections'] as const
export type JumpPanel = (typeof navigation)[number] | 'search'
export function NavigationTabs({ panel, select }: { panel: Panel; select: (panel: JumpPanel) => void }) {
  return (
    <div className="strip">
      {navigation.map((k) => (
        <Btn
          key={k}
          label={panels[k][0]}
          active={k === panel}
          icon={panels[k][1]}
          onClick={() => select(k)}
        />
      ))}
    </div>
  )
}
export function DirectoryButton({ open }: { open: () => void }) {
  return (
    <Btn
      icon={BookOpenText}
      className="directoryButton"
      label="Inhaltsverzeichnis als PDF"
      onClick={open}
    >
      Inhaltsverzeichnis
      <i />
      <ChevronRight size={16} />
    </Btn>
  )
}
export function Sidebar({ r }: { r: Workspace }) {
  const { v } = r,
    panel = v.panel
  const [filter, set] = useState(emptyFilter),
    [only, limit] = useState('Alle')
  const list = useRef<HTMLDivElement>(null),
    last = useRef(0)
  useEffect(() => {
    set(emptyFilter)
    limit('Alle')
    if (r.sheetListKey && list.current) list.current.scrollTop = 0
  }, [panel, r.sheetListKey])
  const created = r.bookmarks.find((b) => b.id === r.newBookmarkId)
  // An empty collection can be highlighted, but has no pages to filter the PDF by.
  const currentCollection =
    r.collection?.id ??
    r.collections.find(
      (c) => c.id === r.initial.collection && !c.pages.length && !r.initial.followSheets,
    )?.id
  useEffect(() => {
    if (panel === 'collections' && currentCollection)
      list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [panel, currentCollection])
  useEffect(() => {
    if (created) set((query) => (contains(created.name, query) ? query : { ...query, q: '' }))
  }, [created?.id])
  useEffect(() => {
    if (panel === 'pages' && Date.now() - last.current > 1600)
      list.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' })
  }, [v.page, panel])
  return (
    <aside
      className={'sidebar' + (panel === 'collections' ? ' collectionList' : '')}
      style={{ width: Math.min(v.sideWidth, innerWidth * 0.91) }}
    >
      <NavigationTabs panel={panel} select={r.panel} />
      {!r.draft && <DirectoryButton open={() => r.panel('directory')} />}
      <div className="row">
        <h2>{panels[panel][0]}</h2>
        <i />
        {panel === 'bookmarks' && (
          <Btn
            className="addBookmark"
            label="Position merken"
            icon={Plus}
            onClick={() => r.bookmark()}
          />
        )}
        {panel === 'search' && (
          <Btn
            className="searchOcr"
            icon={ScanText}
            label="Text und OCR"
            onClick={() => r.dialog('ocr')}
          >
            {r.progress.active ? 'Index · ' + r.progress.done + '/' + r.book.count : 'OCR'}
          </Btn>
        )}
        <Btn label="Seitenleiste schließen" icon={X} onClick={() => r.update({ side: false })} />
      </div>
      {['notes', 'bookmarks', 'toc', 'stickers', 'collections'].includes(panel) && (
        <FilterSearch filter={filter} set={set} placeholder={panels[panel][0] + ' durchsuchen …'} />
      )}
      {panel === 'pages' && (
        <Field
          label="Filter"
          value={only}
          options={['Alle', 'Suchtreffer', 'Lesezeichen']}
          set={limit}
        />
      )}
      <div
        className="sideList"
        ref={list}
        onWheel={() => (last.current = Date.now())}
        onTouchStart={() => (last.current = Date.now())}
      >
        {panel === 'pages' &&
          r.pages
            .filter(
              (p) =>
                only === 'Alle' ||
                (only === 'Suchtreffer' ? r.results : r.bookmarks).some((h) => h.page === p),
            )
            .map((p) => (
              <button
                type="button"
                className={'mini ' + (v.page === p ? 'current' : '')}
                key={p}
                onClick={() => r.go(p)}
              >
                <Thumbnail pdf={r.pdf} page={p} />
                <small>
                  {r.printed(p)} · PDF {p}
                </small>
              </button>
            ))}
        {panel === 'toc' && <Toc r={r} filter={filter} />}
        {panel === 'bookmarks' && <Bookmarks r={r} filter={filter} />}
        {panel === 'notes' && <Notes key={r.sheetListKey} r={r} filter={filter} />}
        {panel === 'collections' && (
          <>
            <Btn className="primary" icon={Plus} disabled={!!r.draft} onClick={() => r.newCollection()}>
              Neue Sammlung
            </Btn>
            {r.collections.length > 0 && (
              <small className="collectionHint">
                Seite {r.printed(v.page)} mit + hinzufügen oder mit − entfernen.
              </small>
            )}
            {r.collections
              .filter((c) => contains(c.name, filter) || contains(c.description ?? '', filter))
              .map((c) => {
                const editing = r.draft?.source?.id === c.id
                const pages = editing ? r.draft!.pages : c.pages
                const included = pages.includes(v.page)
                const page = 'Seite ' + r.printed(v.page)
                return (
                  <div key={c.id} className="line">
                    <Btn
                      active={currentCollection === c.id}
                      aria-current={currentCollection === c.id ? 'true' : undefined}
                      disabled={!c.pages.length && !!r.draft}
                      onClick={() => (c.pages.length ? r.useCollection(c) : r.newCollection(c))}
                    >
                      {c.name} · {pages.length}
                    </Btn>
                    <Btn
                      className="collectionAdd"
                      label={
                        included
                          ? page + ' aus „' + c.name + '“ entfernen'
                          : page + ' zu „' + c.name + '“ hinzufügen'
                      }
                      icon={included ? Minus : Plus}
                      active={included}
                      onClick={() => r.togglePage(v.page, c)}
                    />
                    <Btn
                      label={'Sammlung bearbeiten · ' + c.name}
                      icon={Pencil}
                      active={editing}
                      aria-expanded={editing}
                      disabled={!!r.draft && !editing}
                      onClick={() => (editing ? r.setDraft(undefined) : r.newCollection(c))}
                    />
                  </div>
                )
              })}
            {!r.collections.length && (
              <p>
                Beginne mit der offenen Seite. Weitere Seiten kannst du später mit + hinzufügen oder im
                Überblick auswählen.
              </p>
            )}
          </>
        )}
        {panel === 'stickers' && <Stickers r={r} filter={filter} clear={() => set(emptyFilter)} />}
        {panel === 'search' && <SearchPanel r={r} />}
      </div>
      <Grip
        resize={(dx) =>
          r.update({
            sideWidth: clamp(r.view.current.sideWidth + dx, 242, Math.min(520, innerWidth * 0.82)),
          })
        }
      />
    </aside>
  )
}
export type SearchModel = Pick<
  Workspace,
  | 'searchStatus'
  | 'query'
  | 'search'
  | 'searchSelection'
  | 'searchOrigin'
  | 'printed'
  | 'results'
  | 'hit'
  | 'gotoHit'
  | 'recenterSearch'
  | 'chapter'
  | 'collection'
> & { v: { page: number } }
// Limit the number of live buttons for very common terms in a large scan.
// All hits are counted, searchable with Enter and available in document order.
export function SearchResults({
  results,
  hit,
  gotoHit,
  printed,
  snippet = (h) => h.snippet,
}: Pick<SearchModel, 'results' | 'hit' | 'gotoHit' | 'printed'> & { snippet?: (h: Hit) => string }) {
  const batch = 100
  const [range, show] = useState({ start: 0, end: batch })
  const target = Math.max(hit, 0)
  const skip =
    target >= range.start && target < range.end ? range.start : Math.floor(target / batch) * batch
  const end = skip === range.start ? range.end : skip + batch
  return (
    <>
      {skip > 0 && (
        <Btn onClick={() => show({ start: Math.max(0, skip - batch), end })}>
          Frühere Treffer anzeigen
        </Btn>
      )}
      {results.slice(skip, end).map((h, i) => (
        <Btn
          key={skip + i}
          className="result"
          active={hit === skip + i}
          onClick={() => gotoHit(skip + i)}
        >
          <b>S. {printed(h.page)}</b> {snippet(h)}
        </Btn>
      ))}
      {results.length > end && (
        <Btn onClick={() => show({ start: skip, end: end + batch })}>Weitere Treffer anzeigen</Btn>
      )}
    </>
  )
}
export function SearchPanel({ r }: { r: SearchModel }) {
  const q = r.query,
    patch = (delta: Partial<typeof q>) => r.search({ ...q, ...delta })
  const selection = r.searchSelection
  const page = pageLabel(r, r.searchOrigin)
  return (
    <>
      <input
        autoFocus
        type="search"
        placeholder="Buchtext suchen …"
        value={q.q}
        onChange={(e) => patch({ q: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            r.gotoHit(r.hit < 0 ? (e.shiftKey ? -1 : 0) : r.hit + (e.shiftKey ? -1 : 1))
          }
        }}
      />
      <Toggle label={wholeLabel} on={q.whole} set={(whole) => patch({ whole })} />
      <div className="row searchHits">
        <Btn
          label="Vorheriger Treffer"
          disabled={!r.results.length}
          icon={ChevronLeft}
          onClick={() => r.gotoHit(r.hit < 0 ? -1 : r.hit - 1)}
        />
        <small role="status">
          {r.hit >= 0 ? r.hit + 1 + ' / ' : ''}
          {r.results.length} Treffer
        </small>
        <Btn
          label="Nächster Treffer"
          disabled={!r.results.length}
          icon={ChevronRight}
          onClick={() => r.gotoHit(r.hit + 1)}
        />
      </div>
      {r.searchStatus && <small role="status">{r.searchStatus}</small>}
      <div className="searchSettings">
        <Field
          label="Suchbereich"
          value={q.scope}
          options={{
            book: 'Buch',
            page: 'Aktuelle Seite',
            selection: 'Seitenauswahl',
            ...(r.collection ? { collection: 'Sammlung' } : {}),
            ...(r.chapter ? { chapter: 'Kapitel' } : {}),
          }}
          set={(scope) => patch({ scope })}
        />
        {q.scope === 'page' && (
          <small className="searchPage row" role="status">
            <FileText size={15} />
            {page}
          </small>
        )}
        {q.scope === 'selection' && selection && (
          <div className="searchSelection">
            <div className="searchTabs" role="group" aria-label="Seitenauswahl">
              <Btn active={!q.specific} onClick={() => patch({ specific: false })}>
                Umgebung
              </Btn>
              <Btn active={q.specific} onClick={() => patch({ specific: true })}>
                Seitenliste
              </Btn>
            </div>
            {q.specific ? (
              <label>
                PDF-Seiten
                <input
                  type="text"
                  aria-label="PDF-Seiten"
                  placeholder="z. B. 2, 5–8, 12"
                  value={q.pageList}
                  aria-invalid={!!selection.error}
                  aria-describedby="searchPreview"
                  onChange={(e) => patch({ pageList: e.target.value })}
                />
              </label>
            ) : (
              <>
                <div className="searchCounts">
                  {(['before', 'after'] as const).map((key) => (
                    <label key={key}>
                      {key === 'before' ? 'Davor' : 'Danach'}
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        placeholder="0"
                        aria-label={key === 'before' ? 'Seiten davor' : 'Seiten danach'}
                        aria-describedby="searchPreview"
                        value={q[key]}
                        onChange={(e) => patch({ [key]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
                <Toggle
                  label={page + ' einbeziehen'}
                  on={q.includeCurrent}
                  set={(includeCurrent) => patch({ includeCurrent })}
                />
                {r.searchOrigin !== r.v.page && (
                  <Btn onClick={r.recenterSearch} icon={CornerUpLeft}>
                    Rund um Seite {r.printed(r.v.page)} suchen
                  </Btn>
                )}
              </>
            )}
            <small id="searchPreview" role="status">
              {r.collection && <span>Nur in dieser Sammlung</span>}
              {selection.error ||
                (selection.pages.length
                  ? (selection.pages.length === 1 ? '1 Seite' : selection.pages.length + ' Seiten') +
                    ' · PDF ' +
                    pageSummary(selection.pages)
                  : 'Gib Seiten oder Bereiche ein.')}
            </small>
          </div>
        )}
        <Field
          label="Seitenfilter"
          value={q.mode}
          options={{ phrase: 'Wortgruppe', all: 'Alle Wörter', any: 'Mindestens ein Wort' }}
          set={(mode) => patch({ mode })}
        />
      </div>
      <Toggle label="Groß-/Kleinschreibung" on={q.sensitive} set={(sensitive) => patch({ sensitive })} />
      {!selection && <Toggle label="Ab aktueller Seite" on={q.from} set={(from) => patch({ from })} />}
      <SearchResults key={q.q} results={r.results} printed={r.printed} hit={r.hit} gotoHit={r.gotoHit} />
    </>
  )
}
type Props = { r: Workspace; filter: Filter }
function Toc({ r, filter }: Props) {
  const [closed, set] = useState<number[]>([])
  const list = r.source === 'own' ? r.own : r.book.outline
  const active = chapterAt(list, r.v.page, r.v.y + 1) ?? list.find((c) => c.page === r.v.page)
  let hide = Infinity
  return (
    <>
      <div className="row">
        <Btn active={r.source === 'pdf'} onClick={() => r.setSource('pdf')}>
          PDF
        </Btn>
        <Btn active={r.source === 'own'} onClick={() => r.setSource('own')}>
          Eigenes
        </Btn>
      </div>
      <Btn
        icon={Pencil}
        onClick={() => {
          r.addCandidate(undefined)
          r.dialog('toc')
        }}
      >
        Erstellen & bearbeiten
      </Btn>
      <Btn icon={FileText} onClick={() => r.dialog('labels')}>
        Seiten zuordnen
      </Btn>
      <Btn icon={ListTree} onClick={() => r.dialog('contentsTarget')}>
        Sprungziel festlegen
      </Btn>
      {list.length === 0 && (
        <p>Kein Eintrag. Übernimm eine Textauswahl als Kapitel oder prüfe Vorschläge aus dem Buch.</p>
      )}
      {list.map((c, i) => {
        if (c.depth <= hide) hide = Infinity
        if (hide !== Infinity && !filter.q) return
        if (closed.includes(i)) hide = c.depth
        let relevant: number | undefined = c.page
        if (r.collection && !r.pages.includes(c.page)) {
          const end = list.slice(i + 1).find((n) => n.depth <= c.depth)?.page ?? Infinity
          relevant = r.pages.find((p) => p > c.page && p < end)
        }
        if (!relevant || !contains(c.name, filter)) return
        return (
          <div key={i} className="line" style={{ paddingLeft: c.depth * 10 }}>
            {list[i + 1]?.depth > c.depth && (
              <Btn
                label={
                  (closed.includes(i) ? 'Unterkapitel einblenden · ' : 'Unterkapitel ausblenden · ') +
                  c.name
                }
                icon={closed.includes(i) ? ChevronRight : ChevronDown}
                onClick={() => set(closed.includes(i) ? closed.filter((x) => x !== i) : [...closed, i])}
              />
            )}
            <Btn active={active === c} onClick={() => r.go(relevant, relevant === c.page ? c.y : 0)}>
              {c.name}
              <i />
              <small>{r.printed(relevant)}</small>
            </Btn>
          </div>
        )
      })}
    </>
  )
}
// The live query may deliver the saved bookmark after its panel has opened.
function revealBookmark(entry: HTMLDivElement | null) {
  entry?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function Bookmarks({ r, filter }: Props) {
  const [scoped, scope] = useState(false)
  const list = r.bookmarks.filter(
    (b) => contains(b.name, filter) && (!scoped || !r.collection || r.pages.includes(b.page)),
  )
  function showPage(page: number) {
    r.go(page)
    if (innerWidth <= 920) r.update({ side: false })
  }
  function go(dir: number) {
    const sorted = dir === 1 ? list : [...list].reverse(),
      b = sorted.find((b) => (b.page - r.v.page) * dir > 0) || sorted[0]
    if (b) showPage(b.page)
  }
  return (
    <>
      {r.collection && <Toggle label="Nur Sammlung" on={scoped} set={scope} />}
      <div className="row bookmarkNav">
        <Btn icon={ChevronLeft} label="Vorheriges Lesezeichen" onClick={() => go(-1)} />
        <small>
          {list.length} {list.length === 1 ? 'Eintrag' : 'Einträge'}
        </small>
        <Btn icon={ChevronRight} label="Nächstes Lesezeichen" onClick={() => go(1)} />
      </div>
      {list.map((b) => (
        <div
          className={b.id === r.newBookmarkId ? 'entry newBookmark' : 'entry'}
          key={b.id}
          ref={b.id === r.newBookmarkId ? revealBookmark : undefined}
        >
          <Btn onClick={() => showPage(b.page)}>
            <Bookmark size={18} fill={b.color} color={b.color} />
            {b.name}
            <i />
            <span className="bookmarkPage">{r.printed(b.page)}</span>
          </Btn>
          <div className="row bookmarkEdit">
            <input
              type="color"
              aria-label="Lesezeichenfarbe"
              value={b.color}
              onChange={(e) => void r.write({ ...b, color: e.target.value }).catch(alertError)}
            />
            <Reset
              compact
              label="Lesezeichenfarbe"
              disabled={b.color === bookmarkColor}
              reset={() => void r.write({ ...b, color: bookmarkColor }).catch(alertError)}
            />
            <input
              aria-label="Umbenennen"
              key={b.name}
              defaultValue={b.name}
              onBlur={(e) => {
                const name = e.target.value.trim() || b.name
                e.target.value = name
                if (name !== b.name) void r.write({ ...b, name }).catch(alertError)
              }}
            />
            <Btn
              label={'Lesezeichen entfernen · ' + b.name}
              icon={Trash2}
              onClick={() => r.confirmBookmark([b])}
            />
          </div>
        </div>
      ))}
    </>
  )
}
type ImportedNote = { page: number; y: number; author: string; text: string }
function PdfNotes({ r, filter, scope }: Props & { scope: string }) {
  const [enabled, enable] = useState(false)
  const [grouped, group] = useState(true)
  const [notes, setNotes] = useState<ImportedNote[]>([])
  const [done, progress] = useState(0)
  const key = r.pages.join(',')
  useEffect(() => {
    if (!enabled) return
    let active = true
    const found: ImportedNote[] = []
    progress(0)
    setNotes([])
    async function read() {
      for (const [i, page] of r.pages.entries()) {
        if (!active) return
        const p = await r.pdf.getPage(page)
        const vp = p.getViewport({ scale: 1 })
        const list = await p.getAnnotations()
        if (!active) return
        for (const a of list) {
          if (
            ![
              'Text',
              'FreeText',
              'Highlight',
              'Underline',
              'Squiggly',
              'StrikeOut',
              'Ink',
              'Stamp',
              'Square',
              'Circle',
              'Polygon',
              'PolyLine',
              'Line',
              'Caret',
            ].includes(a.subtype)
          )
            continue
          const box = [
            ...vp.convertToViewportPoint(a.rect[0], a.rect[1]),
            ...vp.convertToViewportPoint(a.rect[2], a.rect[3]),
          ]
          found.push({
            page,
            y: Math.max(0, Math.min(box[1], box[3]) - 50),
            author: a.titleObj?.str?.trim() || 'Ohne Namen',
            text: a.contentsObj?.str?.trim() || a.subtype,
          })
        }
        if ((i + 1) % 12 === 0 || i === r.pages.length - 1) {
          setNotes([...found])
          progress(i + 1)
          await new Promise((resolve) => setTimeout(resolve, 12))
        }
      }
    }
    read().catch((e) => {
      if (active) alertError(e)
    })
    return () => {
      active = false
    }
  }, [enabled, r.pdf, key])
  const matches = notes.filter(
    (n) =>
      (scope !== 'Aktuelle Seite' || n.page === r.v.page) &&
      (scope !== 'Kapitel' || chapterAt(r.toc, n.page)?.name === r.chapter?.name) &&
      contains(n.author + ' ' + n.text, filter),
  )
  const groups = grouped ? [...new Set(matches.map((n) => n.author))].sort() : ['Im PDF']
  return (
    <>
      <Toggle label="Anmerkungen im PDF" on={enabled} set={enable} />
      {enabled && (
        <>
          <Toggle label="Nach Autor gruppieren" on={grouped} set={group} />
          <small>
            {done} / {r.pages.length} Seiten · {matches.length} Anmerkungen
          </small>
          {groups.map((name) => (
            <section className="entry" key={name}>
              <h3>{name}</h3>
              {matches
                .filter((n) => !grouped || n.author === name)
                .map((n, i) => (
                  <Btn key={i} onClick={() => r.go(n.page, n.y)}>
                    S. {r.printed(n.page)} · {n.text}
                  </Btn>
                ))}
            </section>
          ))}
        </>
      )}
    </>
  )
}
function Notes({ r, filter }: Props) {
  const [type, set] = useState('Notizblatt'),
    [color, colour] = useState('Alle'),
    [scope, limit] = useState(r.sheetListKey ? 'Aktuelle Seite' : 'Alle Seiten')
  const visibleSheets = new Set(r.sheets.map((s) => s.id))
  const currentId = r.sheet?.id ?? (r.pageSheets.length > 1 ? r.pageSheets[0].id : undefined)
  const currentEntry = useRef<HTMLDivElement>(null)
  useEffect(() => {
    currentEntry.current?.scrollIntoView({ block: 'nearest' })
  }, [currentId])
  const list = [...r.marks.filter((m) => !m.sheet || visibleSheets.has(m.sheet)), ...r.sheets]
    .filter((m) => r.pages.includes(m.page))
    .sort((a, b) => a.page - b.page)
  const kind = (m: (typeof list)[number]) => (m.kind === 'sheet' ? 'Notizblatt' : tools[m.tool])
  return (
    <>
      <Btn icon={Plus} onClick={() => r.note()}>
        Blatt zur Seite
      </Btn>
      <Field
        label="Bereich"
        value={scope}
        options={['Alle Seiten', 'Aktuelle Seite', 'Kapitel']}
        set={limit}
      />
      <Field
        label="Art"
        value={type}
        options={['Alle', ...new Set(['Notizblatt', ...list.map(kind)])]}
        set={set}
      />
      <Field
        label="Farbe"
        value={color}
        options={['Alle', ...new Set(r.marks.map((m) => m.color))]}
        set={colour}
      />
      <PdfNotes r={r} filter={filter} scope={scope} />
      {list.map((m) => {
        const name = m.kind === 'sheet' ? m.name : m.text || m.quote || tools[m.tool]
        if (
          (scope === 'Aktuelle Seite' && m.page !== r.v.page) ||
          (scope === 'Kapitel' && chapterAt(r.toc, m.page)?.name !== r.chapter?.name) ||
          (type !== 'Alle' && kind(m) !== type) ||
          (color !== 'Alle' && (m.kind !== 'mark' || color !== m.color)) ||
          !contains(name + ' ' + (m.text || ''), filter)
        )
          return
        const current = m.kind === 'sheet' && m.id === currentId
        return (
          <div
            key={m.id}
            ref={current ? currentEntry : undefined}
            className={'entry noteEntry' + (current ? ' currentSheet' : '')}
          >
            <div className="line">
              <small>
                {kind(m)} · S. {r.printed(m.page)}
              </small>
              {m.kind === 'sheet' && (
                <Btn
                  icon={Layers}
                  label={'Sammlungen für „' + m.name + '“'}
                  disabled={!!r.draft}
                  onClick={() => r.manageSheet(m)}
                />
              )}
              <Btn
                label="Entfernen"
                icon={Trash2}
                onClick={() => {
                  if (m.kind === 'mark') r.remove(m)
                  else r.confirmSheetRemoval(m)
                }}
              />
            </div>
            <Btn
              aria-current={current || undefined}
              onClick={() => {
                r.go(m.page, m.kind === 'mark' && !m.sheet ? Math.max(0, m.y - 75) : 0)
                r.showFlow(false)
                if (m.kind === 'sheet') r.openSheet(m)
                else if (m.tool === 'comment' && !m.sheet) r.showComment(m)
                else {
                  if (m.sheet) r.openSheet(r.sheets.find((s) => s.id === m.sheet))
                  r.choose('select')
                  r.select(m.id)
                  if (m.text) r.edit(m.id)
                }
              }}
            >
              {m.kind === 'sheet' ? (
                name
              ) : m.tool === 'comment' ? (
                <span className="noteText">{name}</span>
              ) : (
                name.slice(0, 70)
              )}
            </Btn>
          </div>
        )
      })}
    </>
  )
}
function SetName({ name, close }: { name: string; close: (next?: string) => void }) {
  const [value, change] = useState(name)
  const [busy, saving] = useState(false)
  const [error, warn] = useState('')
  const disabled = busy || !value.trim() || value.trim() === name
  return (
    <Modal title="Sticker-Set umbenennen" close={() => !busy && close()}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (disabled) return
          saving(true)
          try {
            close(await renameStickerSet(name, value))
          } catch (error) {
            warn(failure(error))
            saving(false)
          }
        }}
      >
        <label>
          Name des Sets
          <input
            autoFocus
            required
            value={value}
            disabled={busy}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              change(e.target.value)
              warn('')
            }}
          />
        </label>
        {error && <small role="alert">{error}</small>}
        <div className="row wrap">
          <Btn disabled={busy} onClick={() => close()}>
            Abbrechen
          </Btn>
          <i />
          <Btn type="submit" className="primary" icon={Check} disabled={disabled}>
            Speichern
          </Btn>
        </div>
      </form>
    </Modal>
  )
}
function Stickers({ r, filter, clear }: Props & { clear: () => void }) {
  const [selected, group] = useState('Alle')
  const [order, sort] = usePref('stickerOrder', 'default')
  const [editing, edit] = useState<Item<Sticker>>()
  const [renaming, rename] = useState('')
  const [removal, confirm] = useState<StickerSelection>()
  const sets = [...new Set(r.stickers.map((s) => s.set))].sort((a, b) =>
    a.localeCompare(b, 'de', { numeric: true }),
  )
  const set = selected === 'Favoriten' || sets.includes(selected) ? selected : 'Alle'
  const members = r.stickers.filter((s) => s.set === set)
  const realSet = set !== 'Alle' && set !== 'Favoriten'
  const ref = useRef<HTMLInputElement>(null)
  async function add(file: File) {
    const addedAt = Date.now()
    const image = await picture(file)
    const item: Item<Sticker> = {
      kind: 'sticker',
      addedAt,
      id: uid(),
      name: file.name.replace(/\.[^.]+$/, ''),
      ...image,
      set: 'Eigene',
      favorite: false,
    }
    await r.write(item)
    group('Alle')
  }
  return (
    <>
      {renaming && (
        <SetName
          name={renaming}
          close={(next) => {
            rename('')
            if (next) {
              group(next)
              clear()
              r.notice('Set in „' + next + '“ umbenannt.')
            }
          }}
        />
      )}
      {editing && (
        <Rename
          title="Sticker bearbeiten"
          item={editing}
          stickerSets={sets}
          remove={() => confirm({ list: [editing] })}
          close={() => edit(undefined)}
          save={async (fields) => {
            await r.write({ ...editing, ...fields })
            if (set === editing.set) group(fields.set)
          }}
        />
      )}
      {removal && (
        <StickerRemoval
          selection={removal}
          cancel={() => confirm(undefined)}
          done={(target) => {
            confirm(undefined)
            edit(undefined)
            if (removal.setName || (realSet && members.length === 1)) group(target ?? 'Alle')
            r.notice(
              target
                ? 'Sticker nach „' + target + '“ verschoben.'
                : removal.setName
                  ? 'Set und Sticker gelöscht.'
                  : 'Sticker gelöscht.',
            )
          }}
        />
      )}
      <Btn icon={ImagePlus} onClick={() => ref.current?.click()}>
        Bild importieren
      </Btn>
      <input
        hidden
        ref={ref}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) add(f).catch(alertError)
          e.target.value = ''
        }}
      />
      <div className="stickerFilter row">
        <Field label="Set" value={set} set={group} options={['Alle', 'Favoriten', ...sets]} />
        {realSet && (
          <>
            <Btn label="Sticker-Set umbenennen" icon={Pencil} onClick={() => rename(set)} />
            <Btn
              label="Sticker-Set löschen"
              icon={Trash2}
              className="removeSticker"
              onClick={() => confirm({ list: members, setName: set })}
            />
          </>
        )}
      </div>
      <div className="stickerSort row">
        <Field label="Sortierung" value={order} options={stickerOrders} set={sort} />
      </div>
      {!r.stickers.length && <p>Importiere ein Bild, um es als Sticker zu verwenden.</p>}
      <div className="stickers">
        {sortStickers(r.stickers, order)
          .filter(
            (s) =>
              matchesSticker(s, filter.q, filter.whole) &&
              (set === 'Alle' || s.set === set || (set === 'Favoriten' && s.favorite)),
          )
          .map((s) => (
            <div key={s.id}>
              <Btn
                label={s.name}
                active={r.tool === 'sticker' && s.id === r.sticker?.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('text/buch-sticker', s.id)}
                onClick={() => {
                  r.pick(s.id)
                  r.choose('sticker')
                  if (tablet || innerWidth <= 920) r.update({ side: false })
                }}
              >
                <img src={s.src} alt={s.name} loading="lazy" decoding="async" />
                <span>{s.name}</span>
              </Btn>
              <div className="row">
                <Btn
                  label="Favorit"
                  icon={Star}
                  active={s.favorite}
                  onClick={() => r.write({ ...s, favorite: !s.favorite })}
                />
                <Btn label="Name und Set" icon={Pencil} onClick={() => edit(s)} />
              </div>
            </div>
          ))}
      </div>
    </>
  )
}
function pageLabel(r: Pick<Workspace, 'printed'>, page: number) {
  const printed = r.printed(page)
  return printed === String(page) ? 'Seite ' + page : 'Seite ' + printed + ' · PDF ' + page
}
function CollectionContents({ r, saving }: { r: Workspace; saving: boolean }) {
  const { pages } = r.draft!
  const page = r.v.page
  const included = pages.includes(page)
  const [list, size] = useSize<HTMLDivElement>()
  const [above, setAbove] = useState(false)
  const [below, setBelow] = useState(false)
  const currentChip = useRef<HTMLDivElement>(null)
  function measure() {
    const el = list.current!
    setAbove(el.scrollTop > 1)
    setBelow(el.scrollHeight - el.clientHeight - el.scrollTop > 1)
  }
  useEffect(measure, [pages, size])
  useEffect(() => {
    // Keep the current number visible without scrolling the surrounding editor or PDF.
    const chip = currentChip.current
    if (!chip) return
    const el = list.current!
    const inset = parseFloat(getComputedStyle(el).paddingTop)
    const bottom = chip.offsetTop + chip.offsetHeight + inset
    if (chip.offsetTop - inset < el.scrollTop) el.scrollTop = chip.offsetTop - inset
    else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight
  }, [page, included, size])
  function scroll(direction: number) {
    const el = list.current!
    el.scrollBy(0, direction * el.clientHeight)
  }
  return (
    <div className="collectionContents">
      <div className="row collectionCount">
        <h3 aria-live="polite">{pages.length === 1 ? '1 Seite' : pages.length + ' Seiten'}</h3>
        {(above || below) && (
          <>
            <Btn
              label="Vorherige Seitenzahlen anzeigen"
              icon={ChevronUp}
              disabled={!above}
              onClick={() => scroll(-1)}
            />
            <Btn
              label="Weitere Seitenzahlen anzeigen"
              icon={ChevronDown}
              disabled={!below}
              onClick={() => scroll(1)}
            />
          </>
        )}
      </div>
      <div
        ref={list}
        onScroll={measure}
        className="row wrap collectionPages"
        role="group"
        aria-label="Seiten der Sammlung"
      >
        {pages.length === 0 && <small>Noch keine Seiten.</small>}
        {pages.map((n) => (
          <div
            key={n}
            ref={page === n ? currentChip : null}
            className={'collectionChip' + (page === n ? ' current' : '')}
          >
            <Btn
              label={'Zu ' + pageLabel(r, n)}
              aria-current={page === n ? 'page' : undefined}
              onClick={() => r.go(n)}
            >
              {r.printed(n)}
            </Btn>
            <Btn
              label={pageLabel(r, n) + ' aus der Sammlung entfernen'}
              disabled={saving}
              icon={X}
              onClick={() => r.togglePage(n)}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
export function CollectionPane({ r }: { r: Workspace }) {
  const draft = r.draft!
  const { source, name, description, pages, excludedSheets } = draft
  const [picking, pick] = useState(false)
  const [saving, busy] = useState(false)
  const [deleting, confirmDelete] = useState(false)
  const close = () => r.setDraft(undefined)
  const page = r.v.page
  const included = pages.includes(page)
  const canSave = !!name.trim() && (!!source || pages.length > 0) && !saving
  async function saveCollection(open: boolean) {
    if (!canSave || (open && !pages.length)) return
    busy(true)
    const c = {
      kind: 'collection' as const,
      id: source?.id ?? uid(),
      name: name.trim(),
      ...(description.trim() && { description: description.trim() }),
      ...(excludedSheets?.length && { excludedSheets }),
      pages,
    }
    try {
      await r.write(c)
      if (!source) r.check([])
      if (
        open ||
        (pages.length && r.view.current.collection === c.id && !pages.includes(r.view.current.page))
      ) {
        const first = pages[0]
        if (open) {
          r.showFlow(false)
          if (collectionSheets(c, r.allSheets).length) r.choose('read')
          r.setEditingSheet(true)
        }
        r.update({
          collection: c.id,
          page: first,
          y: 0,
          ...(open ? { layout: 'single', followSheets: true, sheet: '' } : {}),
        })
        r.setJump((j) => ({ page: first, y: 0, seq: j.seq + 1, x: 0 }))
        if (open) r.search({ ...r.query, scope: 'collection' })
      }
      if (!open) r.notice('„' + c.name + '“ gespeichert.')
      close()
    } catch (e) {
      busy(false)
      alertError(e)
    }
  }
  async function removeCollection() {
    if (!source || saving) return
    busy(true)
    try {
      await r.remove(source)
      if (r.view.current.collection === source.id) r.useCollection()
      close()
    } catch (e) {
      busy(false)
      alertError(e)
    }
  }
  return (
    <aside
      className="collectionPane"
      aria-label="Seitensammlung"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || picking) return
        e.stopPropagation()
        if (deleting) confirmDelete(false)
        else if (!saving) close()
      }}
    >
      <div className="collectionCard form">
        <div className="row collectionHeading">
          <Bow size={32} />
          <h2>{source ? 'Sammlung' : 'Neue Sammlung'}</h2>
          <i />
          <Btn label="Sammlungsbearbeitung schließen" icon={X} disabled={saving} onClick={close} />
        </div>
        <label>
          Name der Sammlung
          <input
            placeholder="Name der Sammlung"
            value={name}
            autoFocus={!source && !tablet}
            disabled={saving}
            onChange={(e) => r.setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          Beschreibung
          <textarea
            rows={2}
            placeholder="Thema oder Lernziel …"
            value={description}
            disabled={saving}
            onChange={(e) => r.setDraft({ ...draft, description: e.target.value })}
          />
        </label>
        <div className="collectionPage">
          <strong aria-live="polite">{pageLabel(r, page)}</strong>
          <Btn icon={included ? Minus : Plus} disabled={saving} onClick={() => r.togglePage(page)}>
            {included ? 'Diese Seite entfernen' : 'Diese Seite hinzufügen'}
          </Btn>
        </div>
        <CollectionContents r={r} saving={saving} />
        {r.allSheets.length > 0 && (
          <Btn
            className="collectionSheets"
            label="Notizblätter auswählen"
            icon={NotebookPen}
            disabled={saving}
            onClick={() => pick(true)}
          >
            Notizblätter <i />
            {collectionSheets(draft, r.allSheets).length}
            <ChevronRight size={16} />
          </Btn>
        )}
        {picking && <CollectionSheetPicker r={r} close={() => pick(false)} />}
        <div className="collectionActions">
          {deleting ? (
            <>
              <strong>Sammlung löschen?</strong>
              <small>Die Buchseiten und Anmerkungen bleiben erhalten.</small>
              <div className="row wrap">
                <Btn onClick={() => confirmDelete(false)}>Abbrechen</Btn>
                <Btn className="primary" disabled={saving} onClick={removeCollection}>
                  Ja, löschen
                </Btn>
              </div>
            </>
          ) : (
            <>
              <Btn
                className="primary"
                icon={Check}
                disabled={!canSave}
                onClick={() => saveCollection(false)}
              >
                Speichern
              </Btn>
              <div className="row">
                <Btn
                  icon={Layers}
                  disabled={!canSave || !pages.length}
                  onClick={() => saveCollection(true)}
                >
                  Sammlung öffnen
                </Btn>
                {source && (
                  <Btn
                    label="Sammlung löschen"
                    icon={Trash2}
                    disabled={saving}
                    onClick={() => confirmDelete(true)}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </aside>
  )
}
export function LabelDialog({ r }: { r: Workspace }) {
  const [list, set] = useState<Mapping[]>(r.maps)
  const close = () => r.dialog('')
  return (
    <Modal title="Gedruckte Seitenzahlen" close={close}>
      <p>
        Jede Regel gilt ab der angegebenen PDF-Seite bis zur nächsten Regel. Vorher gelten die Nummern
        aus der PDF.
      </p>
      {list.map((m, i) => {
        const change = (delta: Partial<Mapping>) =>
          set(list.map((a, j) => (j === i ? { ...a, ...delta } : a)))
        return (
          <div className="mapping" key={i}>
            <label>
              Ab PDF
              <input
                type="number"
                min="1"
                max={r.book.count}
                value={m.page}
                onChange={(e) => change({ page: +e.target.value })}
              />
            </label>
            <label>
              Start
              <input
                type="number"
                min="0"
                value={m.first}
                onChange={(e) => change({ first: +e.target.value })}
              />
            </label>
            <Field
              label="Stil"
              value={m.format}
              set={(format) => change({ format })}
              options={['1', 'i', 'I']}
            />
            <label>
              Präfix
              <input value={m.prefix} onChange={(e) => change({ prefix: e.target.value })} />
            </label>
            <Btn label="Löschen" icon={X} onClick={() => set(list.filter((a) => a !== m))} />
          </div>
        )
      })}
      <div className="row">
        <Btn
          icon={Plus}
          onClick={() => set([...list, { page: r.v.page, first: 1, format: '1', prefix: '' }])}
        >
          Regel
        </Btn>
        <i />
        <Btn
          className="primary"
          disabled={
            new Set(list.map((m) => m.page)).size !== list.length ||
            list.some((m) => m.page < 1 || m.page > r.book.count || m.first < 0)
          }
          onClick={async () => {
            await save(r.book, r.id + ':labels', { kind: 'labels', items: list })
            close()
          }}
        >
          Übernehmen
        </Btn>
      </div>
    </Modal>
  )
}
export function TocDialog({ r }: { r: Workspace }) {
  const [list, set] = useState<Chapter[]>(() =>
    r.candidate ? insertChapter(r.own, r.candidate) : r.own,
  )
  const [input, edit] = useState(String(r.v.page)),
    [status, msg] = useState(''),
    running = useRef(false)
  useEffect(
    () => () => {
      running.current = false
    },
    [],
  )
  async function scan(printed: boolean) {
    const pages = printed ? range(input, r.book.count) : pagesOf(r.book.count)
    running.current = true
    const found: Chapter[] = []
    for await (const idx of readPages(r.book, pages)) {
      if (!running.current) return
      msg('Prüfe PDF-Seite ' + idx.page + ' …')
      found.push(...suggestions(idx, printed, (t) => r.lookup(t)))
    }
    const add = found.filter((c) => !list.some((a) => a.page === c.page && a.name === c.name))
    set((previous) => [...previous, ...add])
    running.current = false
    msg(
      add.length
        ? add.length + ' Vorschläge angehängt. Titel, Einrückung und Ziele bitte prüfen.'
        : 'Keine neuen Vorschläge. Index und OCR prüfen.',
    )
  }
  function move(i: number, k: number) {
    set((current) => {
      const a = [...current]
      a.splice(k, 0, ...a.splice(i, 1))
      return a
    })
  }
  const drag = useChapterDrag(move)
  useEffect(() => {
    drag.list.current?.querySelector('.newChapter')?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <Modal title="Eigenes Inhaltsverzeichnis" close={() => r.dialog('')} wide>
      <div className="form">
        <p>
          Die Suche nutzt bereits erfasste Seiten. Das ursprüngliche PDF-Verzeichnis bleibt erhalten.
        </p>
        <div className="row wrap">
          <label className="row">
            PDF-Seiten
            <input
              aria-label="Gedrucktes Verzeichnis auf PDF-Seiten"
              size={13}
              placeholder="z. B. 2–5"
              value={input}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <Btn onClick={() => scan(true).catch(alertError)}>Verzeichnis erkennen</Btn>
          <Btn onClick={() => scan(false).catch(alertError)}>Überschriften suchen</Btn>
          <Btn
            onClick={() => {
              running.current = false
              msg('Suche gestoppt.')
            }}
          >
            Stopp
          </Btn>
        </div>
        {status && <p>{status}</p>}
        {list.length > 0 && (
          <small className="chapterHint">
            <GripVertical size={17} />
            Am Griff ziehen oder mit ↑ und ↓ verschieben. Die Zahlen zeigen PDF-Seite und Abstand von
            oben in Punkten.
          </small>
        )}
        <div className="scrollList chapters" ref={drag.list}>
          {list.map((c, i) => {
            const change = (delta: Partial<Chapter>) =>
              set(list.map((a, j) => (j === i ? { ...a, ...delta } : a)))
            return (
              <div
                key={i}
                className={'chapter' + (r.candidate === c ? ' newChapter' : '')}
                style={{ paddingLeft: c.depth * 12 }}
              >
                <Btn
                  label={'Verschieben · ' + (c.name || 'Kapitel ' + (i + 1))}
                  className="chapterGrip"
                  icon={GripVertical}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  {...drag.handle(i)}
                />
                <input
                  aria-label="Kapitelname"
                  value={c.name}
                  onChange={(e) => change({ name: e.target.value })}
                />
                <input
                  aria-label="PDF-Ziel"
                  className="num"
                  min={1}
                  max={r.book.count}
                  type="number"
                  value={c.page}
                  onChange={(e) => change({ page: +e.target.value })}
                />
                <input
                  aria-label="Abstand von oben"
                  className="num"
                  type="number"
                  value={Math.round(c.y || 0)}
                  onChange={(e) => change({ y: +e.target.value })}
                />
                <Btn
                  label="Ausrücken"
                  icon={ChevronLeft}
                  disabled={!c.depth}
                  onClick={() => change({ depth: c.depth - 1 })}
                />
                <Btn
                  label="Einrücken"
                  icon={ChevronRight}
                  disabled={c.depth > 7}
                  onClick={() => change({ depth: c.depth + 1 })}
                />
                <Btn label="Entfernen" icon={Trash2} onClick={() => set(list.filter((a) => a !== c))} />
              </div>
            )
          })}
        </div>
        <div className="row wrap">
          <Btn
            icon={Plus}
            onClick={() => set([...list, { name: '', page: r.v.page, depth: 0, y: r.v.y }])}
          >
            Kapitel
          </Btn>
          {r.book.outline.length > 0 && (
            <Btn onClick={() => set([...list, ...r.book.outline])}>Aus PDF ergänzen</Btn>
          )}
          <i />
          <Btn
            className="primary"
            disabled={list.some((c) => !c.name.trim() || c.page < 1 || c.page > r.book.count)}
            onClick={() =>
              void r
                .saveDirectory({ items: list })
                .then(() => {
                  r.setSource('own')
                  r.panel('toc')
                })
                .catch(alertError)
            }
          >
            Übernehmen
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
