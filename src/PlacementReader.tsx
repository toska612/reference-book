import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  LocateFixed,
  PanelLeft,
  Search,
  Plus,
  Redo2,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
  ZoomIn,
} from 'lucide-react'
import { type Book, type Item, clamp } from './model'
import { insertionPlan, withoutSupplementPage, type Insertion } from './pageOrder'
import type { PDF } from './pdf'
import { Thumbnail } from './Surface'
import { Btn, Check as CheckBox, Grip, Modal, Wordmark, useSize } from './ui'
import { DirectoryPanel } from './DirectoryPanel'
import { PlacementNavigator, usePlacementNavigation } from './PlacementNavigator'
import { PlacementBook, PageField } from './PlacementBook'

type Props = {
  book: Item<Book>
  initialPage: number
  original: PDF
  extra: PDF
  name: string
  busy: string
  error: string
  clearError: () => void
  cancel: () => void
  apply: (entries: Insertion[]) => Promise<void>
  leave: () => void
}

type Placement = Insertion & { before?: boolean }
type Change = { entry: Placement; index: number } & (
  { kind: 'insert' | 'remove' } | { kind: 'removePage'; page: number }
)
type Draft = { entries: Placement[]; past: Change[]; future: Change[] }
const span = (a: number, b: number) => (a === b ? String(a) : a + '–' + b)
function describe(pages: number[]) {
  const groups: string[] = []
  for (let i = 0; i < pages.length; i++) {
    const start = pages[i]
    while (pages[i + 1] === pages[i] + 1) i++
    groups.push(span(start, pages[i]))
  }
  return groups.join(', ')
}

export function PlacementReader({
  book,
  initialPage,
  original,
  extra,
  name,
  busy,
  error,
  clearError,
  cancel,
  apply,
  leave,
}: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [body, screen] = useSize<HTMLDivElement>()
  const [ratio, resize] = useState(0.39)
  const [page, setPage] = useState(initialPage)
  const [jump, move] = useState({ n: initialPage, y: 0, x: 0 })
  const nav = usePlacementNavigation(book, original, page, go)
  const directory = nav.visible && nav.mode === 'directory'
  function find() {
    nav.open('search')
    modal.current
      ?.querySelector<HTMLInputElement>('.placementNav .sideList input[type=search]')
      ?.select()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        directory ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== 'f' ||
        document.querySelector('dialog[open]:not(.placementDesk)')
      )
        return
      e.preventDefault()
      find()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const [before, place] = useState(false)
  const [current, preview] = useState(1)
  const [range, choose] = useState<{ from: string; to: string }>()
  const [draft, setDraft] = useState<Draft>({ entries: [], past: [], future: [] })
  const [review, confirm] = useState(false)
  const [partial, allowPartial] = useState(false)
  const [discard, ask] = useState(false)
  const [zoom, enlarge] = useState(false)
  const { entries, past, future } = draft
  const total = extra.numPages
  const plan = useMemo(
    () => insertionPlan(original.numPages, total, entries),
    [original, total, entries],
  )
  const added = total - plan.missing.length
  const after = before ? page - 1 : page
  const from = range ? Number(range.from) : current,
    to = range ? Number(range.to) : current
  const valid = Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from && to <= total
  const assigned = entries.find((e) => e.from <= current && current <= e.to)
  const conflict = valid && (assigned ?? entries.find((e) => e.from <= to && e.to >= from))
  const conflictLabel =
    added === total
      ? 'Alle Seiten eingefügt'
      : 'Seite ' + (conflict && !assigned ? Math.max(conflict.from, from) : current) + ' schon eingefügt'
  const reviewAction = added === total ? 'Prüfen' : 'Ändern'
  const here = entries.filter((e) => e.after === after)
  const available = !conflict && valid
  const ready = !!added && (!plan.missing.length || partial)
  const pageBox = useRef<HTMLDivElement>(null)
  const firstThumb = clamp(current - 1, 1, Math.max(1, total - 4))
  const thumbs = Array.from({ length: Math.min(5, total) }, (_, i) => firstThumb + i)
  useLayoutEffect(() => {
    const d = modal.current!
    d.showModal()
    return () => d.close()
  }, [])
  useLayoutEffect(() => {
    if (pageBox.current) pageBox.current.scrollTop = 0
  }, [current])
  useEffect(() => {
    if (!entries.length) return
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [entries.length])
  function go(n: number, y = 0, x = 0) {
    setPage(n)
    move({ n, y, x })
  }
  function select(n: number) {
    if (n > 0) return setPage(n)
    const target = entries.find((e) => e.from <= -n && e.to >= -n)
    if (target && target.after !== after) {
      setPage(target.before ? target.after + 1 : target.after)
      place(!!target.before)
    }
  }
  function browse(n: number) {
    preview(n)
    if (range) {
      const start = Number(range.from)
      choose({ from: String(start >= 1 && start <= n ? start : n), to: String(n) })
    }
  }
  function showInsertion(e: Placement) {
    // Positive numbers are the source book anchors, negative ones are the
    // individual supplemental pages, including the middle of a range.
    setPage(e.before ? e.after + 1 : e.after)
    place(!!e.before)
    move({ n: -current, y: 0, x: 0 })
    if (innerWidth < 1000 && !directory) nav.show(false)
  }
  function locate(e: Placement) {
    go(e.before ? e.after + 1 : e.after)
    place(!!e.before)
    choose(undefined)
    preview(e.from)
    confirm(false)
  }
  // Record only the changed range. Reversing a removal restores its exact place among ties.
  function edit(change: Change, direction: 'new' | 'undo' | 'redo' = 'new') {
    const { index, entry } = change
    const insert = (change.kind === 'insert') !== (direction === 'undo')
    const remaining = change.kind === 'removePage' ? withoutSupplementPage(entry, change.page) : []
    const changed = [...entries]
    if (insert) changed.splice(index, remaining.length, entry)
    else changed.splice(index, 1, ...remaining)
    setDraft({
      entries: changed,
      past: direction === 'undo' ? past.slice(0, -1) : [...past, change],
      future:
        direction === 'new' ? [] : direction === 'undo' ? [...future, change] : future.slice(0, -1),
    })
    allowPartial(false)
    clearError()
    choose(undefined)
    // Leave the book at the user's chosen destination for immediate reinsertion.
    if (change.kind === 'removePage') {
      // The trash button disappears. Keep focus in the dialog for keyboard undo.
      if (direction === 'new')
        modal.current
          ?.querySelector<HTMLButtonElement>('.supplementThumbs [aria-current="page"]')
          ?.focus({ preventScroll: true })
      preview(change.page)
      return
    }
    if (direction !== 'new' || !insert) locate(entry)
    if (!insert && entry.from !== entry.to) choose({ from: String(entry.from), to: String(entry.to) })
    if (insert) {
      const free = (n: number) => n < entry.from || n > entry.to
      preview(plan.missing.find((n) => n > entry.to) ?? plan.missing.find(free) ?? entry.to)
    }
  }
  const undo = () => {
    if (past.length) edit(past.at(-1)!, 'undo')
  }
  const redo = () => {
    if (future.length) edit(future.at(-1)!, 'redo')
  }
  function close() {
    if (busy) return
    if (entries.length) ask(true)
    else leave()
  }
  const check = () => {
    allowPartial(false)
    clearError()
    confirm(true)
  }
  const stopReview = () => {
    if (!busy) {
      confirm(false)
      clearError()
    }
  }
  return (
    <dialog
      ref={modal}
      className="reader placementDesk"
      aria-label="Buch erweitern"
      onCancel={(e) => {
        e.preventDefault()
        if (e.target === modal.current) close()
      }}
      onKeyDown={(e) => {
        if (
          review ||
          discard ||
          zoom ||
          busy ||
          (e.target as HTMLElement).closest('dialog:not(.placementDesk)')
        )
          return
        if ((e.target as HTMLElement).closest('input,select')) return
        if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
          e.preventDefault()
          if (e.shiftKey || e.key.toLowerCase() === 'y') redo()
          else undo()
        }
      }}
    >
      <header className="mainbar strip">
        <Btn label="Datei wechseln" icon={ArrowLeft} onClick={close} />
        <Btn
          label="Seitenleiste"
          icon={PanelLeft}
          active={nav.visible}
          onClick={() => nav.show(!nav.visible)}
        />
        <Btn label="Suchen" icon={Search} active={nav.visible && nav.mode === 'search'} onClick={find} />
        <div className="bookIdentity">
          <div className="readerBrand">
            <Wordmark />
          </div>
          <div className="docTitle" title={book.title}>
            {book.title}
          </div>
        </div>
        <i />
        <div className="placementTitle">
          <FilePlus2 size={18} />
          Buch erweitern
        </div>
        <i />
        <Btn label="Rückgängig" icon={Undo2} disabled={!past.length} onClick={undo} />
        <Btn label="Wiederholen" icon={Redo2} disabled={!future.length} onClick={redo} />
        <Btn label="Reihenfolge prüfen" className="primary" disabled={!added} onClick={check}>
          <span>Reihenfolge prüfen</span>
          <span className="shortReview">Prüfen</span>
          <ArrowRight size={17} />
        </Btn>
      </header>
      <div className="readingArea" ref={body}>
        {nav.visible &&
          (directory ? (
            <DirectoryPanel
              book={book}
              pdf={original}
              back={nav.back}
              r={nav}
              status={nav.searchStatus}
              hint={nav.directory?.systematicPage}
            />
          ) : (
            <PlacementNavigator r={nav} />
          ))}
        <PlacementBook
          directory={directory}
          openDirectory={() => (directory ? nav.show(false) : nav.open('directory'))}
          results={nav.results}
          active={nav.results[nav.hit]}
          book={book}
          original={original}
          extra={extra}
          page={page}
          sequence={plan.sequence}
          jump={jump}
          go={go}
          select={select}
        />
        <aside
          className="supplement"
          style={{ width: ratio * (nav.visible ? 80 : 100) + '%' }}
          aria-label="Ergänzung"
        >
          <Grip resize={(d) => resize((r) => clamp(r - d / Math.max(1, screen.w), 0.28, 0.6))} />
          <div className="row supplementName">
            <h3>Ergänzung</h3>
            <span title={name}>{name}</span>
            <i />
            <small role="status">
              {added} von {total} eingefügt
            </small>
          </div>
          <div className="row supplementNav">
            <Btn
              label="Vorherige Ergänzungsseite"
              icon={ChevronLeft}
              disabled={current === 1}
              onClick={() => browse(current - 1)}
            />
            <PageField label="Ergänzungsseite" value={current} total={total} go={browse} />
            <small>von {total}</small>
            <Btn
              label="Nächste Ergänzungsseite"
              icon={ChevronRight}
              disabled={current === total}
              onClick={() => browse(current + 1)}
            />
            <i />
            <Btn
              icon={ZoomIn}
              label={'Ergänzung ' + current + ' vergrößern'}
              onClick={() => enlarge(true)}
            />
          </div>
          <div className="extraPage" ref={pageBox}>
            <button type="button" aria-label="Seite groß ansehen" onClick={() => enlarge(true)}>
              <Thumbnail key={current} pdf={extra} page={current} width={980} />
            </button>
          </div>
          <div className="row supplementThumbs">
            {thumbs.map((n) => {
              const used = plan.moved.has(-n)
              const chosen = valid && n >= from && n <= to
              return (
                <Btn
                  key={n}
                  label={'Ergänzungsseite ' + n + (used ? ' · eingefügt' : '')}
                  active={chosen}
                  aria-current={n === current ? 'page' : undefined}
                  onClick={() => browse(n)}
                >
                  <Thumbnail pdf={extra} page={n} width={110} />
                  <span>
                    {used && <Check size={14} />}
                    {n}
                  </span>
                </Btn>
              )
            })}
          </div>
          <div className="insertControls">
            <div className="row insertMode">
              <Btn active={!range} onClick={() => choose(undefined)}>
                Einzeln
              </Btn>
              <Btn
                active={!!range}
                onClick={() => choose({ from: String(current), to: String(current) })}
              >
                Mehrere
              </Btn>
              <i />
              {!!here.length && (
                <Btn className="here" onClick={check} label="Einfügungen an dieser Stelle prüfen">
                  <Check size={15} />
                  Hier {here.map((e) => span(e.from, e.to)).join(', ')}
                </Btn>
              )}
            </div>
            {range && (
              <div className="row rangeFields">
                {(['from', 'to'] as const).map((key) => (
                  <label key={key} className="row">
                    {key === 'from' ? 'Von' : 'Bis'}
                    <input
                      inputMode="numeric"
                      value={range[key]}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value,
                          n = Number(v)
                        choose({ ...range, [key]: v })
                        if (Number.isInteger(n) && n >= 1 && n <= total) preview(n)
                      }}
                    />
                  </label>
                ))}
                <i />
                <Btn
                  label={'Alle ' + total + ' Seiten auswählen'}
                  onClick={() => choose({ from: '1', to: String(total) })}
                >
                  Alle
                </Btn>
              </div>
            )}
            {!valid && <small role="alert">Wähle einen Bereich von 1 bis {total}.</small>}
            {conflict && (
              <div className="row placementConflict">
                {assigned && (
                  <Btn
                    className="showInsertion"
                    icon={LocateFixed}
                    onClick={() => showInsertion(assigned)}
                  >
                    Zur Einfügung
                  </Btn>
                )}
                <Btn className="conflict" onClick={check} label={conflictLabel + ' · ' + reviewAction}>
                  <span>{conflictLabel} · </span>
                  {reviewAction}
                </Btn>
                {assigned && (
                  <Btn
                    className="removePlacement"
                    icon={Trash2}
                    label={'Ergänzungsseite ' + current + ' aus der Vorschau entfernen'}
                    onClick={() =>
                      edit({
                        kind: 'removePage',
                        entry: assigned,
                        index: entries.indexOf(assigned),
                        page: current,
                      })
                    }
                  />
                )}
              </div>
            )}
            <div className="row insertAction">
              <select
                aria-label="Einfügen"
                value={before ? 'before' : 'after'}
                onChange={(e) => place(e.target.value === 'before')}
              >
                <option value="before">Vor Seite {page}</option>
                <option value="after">Nach Seite {page}</option>
              </select>
              <Btn
                className="primary"
                icon={Plus}
                disabled={!available}
                onClick={() =>
                  edit({ entry: { from, to, after, before }, index: entries.length, kind: 'insert' })
                }
              >
                {valid && to > from ? to - from + 1 + ' Seiten einfügen' : 'Seite einfügen'}
              </Btn>
            </div>
          </div>
        </aside>
      </div>
      {discard && (
        <Modal title="Einfügungen verwerfen?" close={() => ask(false)}>
          <p>
            Die Vorschau enthält {added} neue {added === 1 ? 'Seite' : 'Seiten'}. Das Buch bleibt
            unverändert.
          </p>
          <div className="row wrap">
            <i />
            <Btn onClick={() => ask(false)}>Zurück</Btn>
            <Btn className="primary" onClick={leave}>
              Verwerfen
            </Btn>
          </div>
        </Modal>
      )}
      {zoom && (
        <Modal wide title={'Ergänzung · Seite ' + current} close={() => enlarge(false)}>
          <div className="extensionLoupe">
            <Thumbnail pdf={extra} page={current} width={1500} />
          </div>
        </Modal>
      )}
      {review && (
        <Modal title="Reihenfolge prüfen" close={stopReview}>
          <div className="form extendReview">
            <strong>
              {book.title} · {original.numPages} → {plan.sequence.length} Seiten
            </strong>
            <div className="placementList">
              {entries
                .map((e, i) => ({ ...e, i }))
                .sort((a, b) => a.after - b.after)
                .map(({ from, to, after, i }) => (
                  <div className="row" key={i}>
                    <Btn disabled={!!busy} onClick={() => locate(entries[i])}>
                      <span>
                        {entries[i].before ? 'Vor Buchseite ' + (after + 1) : 'Nach Buchseite ' + after}
                        <small>Ergänzung {span(from, to)}</small>
                      </span>
                      <i />
                      <ArrowRight size={16} />
                      <span>Neu {span(plan.positions[i], plan.positions[i] + to - from)}</span>
                    </Btn>
                    <Btn
                      icon={X}
                      disabled={!!busy}
                      label={'Einfügung ' + span(from, to) + ' entfernen'}
                      onClick={() => edit({ entry: entries[i], index: i, kind: 'remove' })}
                    />
                  </div>
                ))}
            </div>
            {!!plan.missing.length && (
              <fieldset disabled={!!busy}>
                <CheckBox
                  label={'Nicht zugeordnete Seiten auslassen (' + describe(plan.missing) + ')'}
                  on={partial}
                  set={allowPartial}
                />
              </fieldset>
            )}
            <div className="row backupNotice">
              <ShieldCheck size={22} />
              Vor dem Speichern wird die aktuelle Fassung automatisch gesichert. Du kannst die
              Erweiterung später rückgängig machen.
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="row wrap">
              {busy && <span role="status">{busy}</span>}
              <i />
              {busy ? (
                <Btn disabled={busy === 'Buch speichern …'} onClick={cancel}>
                  Abbrechen
                </Btn>
              ) : (
                <>
                  <Btn onClick={stopReview}>Zurück</Btn>
                  <Btn className="primary" icon={Check} disabled={!ready} onClick={() => apply(entries)}>
                    Buch erweitern
                  </Btn>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
    </dialog>
  )
}
