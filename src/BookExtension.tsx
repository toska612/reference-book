import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  Plus,
  ShieldCheck,
  Trash2,
  ZoomIn,
} from 'lucide-react'
import { type Book, type Item, type View, clamp } from './model'
import { activeFile } from './books'
import { archive } from './archive'
import { fileId, insertionPlan, type Insertion } from './pageOrder'
import { output } from './native'
import { type PDF, loadPDF } from './pdf'
import { extend } from './extend'
import { Thumbnail } from './Surface'
import { Btn, Check as CheckBox, Modal, failure } from './ui'

type Props = {
  book: Item<Book>
  back: () => void
  open: (id: string, patch?: Partial<View>) => Promise<void>
}
type Source = { file: File; pdf: PDF; base: Blob; original: PDF; version: string }
type Block = { from: string; to: string; position: 'after' | 'before' | 'start' | 'end'; target: string }
const block = (n: number): Block => ({ from: String(n), to: String(n), position: 'after', target: '' })
const span = (a: number, b: number) => (a === b ? String(a) : a + '–' + b)
const at = (n: number, count: number) =>
  !n ? 'Am Anfang' : n === count ? 'Am Ende' : 'Nach Buchseite ' + n
function readBlock(b: Block, count: number): Insertion {
  const target = Number(b.target)
  const after =
    b.position === 'start'
      ? 0
      : b.position === 'end'
        ? count
        : target >= 1 && target <= count
          ? target - (b.position === 'before' ? 1 : 0)
          : NaN
  return { from: Number(b.from), to: Number(b.to), after }
}
function describe(pages: number[]) {
  const groups: string[] = []
  for (let i = 0; i < pages.length; i++) {
    const start = pages[i]
    while (pages[i + 1] === pages[i] + 1) i++
    groups.push(span(start, pages[i]))
  }
  return groups.join(', ')
}
function release(src?: Source) {
  if (src) for (const pdf of [src.pdf, src.original]) void pdf.loadingTask.destroy().catch(() => {})
}

export function BookExtension({ book, back, open }: Props) {
  const [source, show] = useState<Source>()
  const [rows, setRows] = useState<Block[]>([block(1)])
  const [selected, pick] = useState(0)
  const [offset, slide] = useState(0)
  const [zoom, enlarge] = useState<number>()
  const [review, confirm] = useState(false)
  const [partial, allowPartial] = useState(false)
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const [result, finish] = useState<{ first: number; count: number }>()
  const [drag, dragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = tabs.current
    const button = list?.children[selected] as HTMLElement | undefined
    if (!list || !button) return
    const top = button.offsetTop
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + button.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top + button.offsetHeight - list.clientHeight
  }, [selected, rows.length])
  const abort = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      abort.current?.abort()
    }
  }, [])
  useEffect(() => () => release(source), [source])
  const total = source?.pdf.numPages ?? 0
  const chosen = rows[selected]
  const entries = rows.map((b) => readBlock(b, book.count))
  const { after, from, to } = entries[selected]
  const validTarget = Number.isInteger(after)
  const validRange =
    Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from && to <= total
  const current = validRange
    ? clamp(from + offset, from, to)
    : clamp(Math.floor(from) || 1, 1, total || 1)
  let plan: ReturnType<typeof insertionPlan> | undefined
  let problem = ''
  if (source) {
    try {
      plan = insertionPlan(book.count, total, entries)
    } catch (e) {
      problem = failure(e)
    }
  }
  const changed = source && fileId(book) !== source.version
  const newCount = plan ? plan.sequence.length - book.count : 0
  const unused = plan?.missing ?? []
  const complete = plan && (!unused.length || partial)
  function reset() {
    show(undefined)
    setRows([block(1)])
    pick(0)
    slide(0)
    allowPartial(false)
    confirm(false)
    warn('')
    finish(undefined)
  }
  async function load(file: File) {
    if (busy) return
    wait('Ergänzung öffnen …')
    warn('')
    let pdf: PDF | undefined, original: PDF | undefined
    try {
      const base = await activeFile(book)
      pdf = await loadPDF(file)
      await pdf.getPage(1)
      original = await loadPDF(base)
      if (!mounted.current) return
      if (original.numPages !== book.count)
        throw Error('Die Buchfassung stimmt nicht mit der gespeicherten Seitenzahl überein.')
      reset()
      show({ file, pdf, original, base, version: fileId(book) })
      pdf = original = undefined
    } catch (e) {
      warn(failure(e))
    } finally {
      for (const doc of [pdf, original]) if (doc) await doc.loadingTask.destroy().catch(() => {})
      wait('')
    }
  }
  async function download(backup: boolean) {
    wait('Datei vorbereiten …')
    warn('')
    try {
      if (backup) await output(await archive(book.id, wait), book.title + '.zip')
      else await output(await activeFile(book), book.title + ' – erweitert.pdf')
    } catch (e) {
      warn(failure(e))
    } finally {
      wait('')
    }
  }
  function change(patch: Partial<Block>) {
    setRows(rows.map((b, i) => (i === selected ? { ...b, ...patch } : b)))
    slide(0)
    allowPartial(false)
    warn('')
  }
  function chooseRow(i: number) {
    pick(i)
    slide(0)
  }
  function move(delta: number) {
    const n = validTarget ? clamp(after + delta, 0, book.count) : 1
    change({ position: n === 0 ? 'start' : 'after', target: String(n || 1) })
  }
  async function apply() {
    if (!source || busy || changed || !plan || !complete) return
    const controller = new AbortController()
    abort.current = controller
    wait('Buch vorbereiten …')
    warn('')
    try {
      const updated = await extend(
        book,
        { base: source.base, supplement: source.file, count: book.count, extra: total, entries },
        source.original,
        source.pdf,
        controller.signal,
        wait,
      )
      finish({ first: Math.min(...plan.positions), count: updated.count })
      show(undefined)
      confirm(false)
    } catch (e) {
      if (!controller.signal.aborted) warn(failure(e))
    } finally {
      abort.current = null
      wait('')
    }
  }
  function thumb(n: number | undefined) {
    if (!source) return null
    if (!n) return <div className="pageEdge">{n === 0 ? 'Buchanfang' : 'Buchende'}</div>
    const label = (n < 0 ? 'Ergänzung ' : 'Buchseite ') + Math.abs(n)
    return (
      <button
        type="button"
        className={'leaf ' + (n < 0 ? 'inserted' : '')}
        aria-label={label + ' vergrößern'}
        onClick={() => enlarge(n)}
      >
        <Thumbnail key={n} pdf={n < 0 ? source.pdf : source.original} page={Math.abs(n)} width={450} />
        <span>
          {label} <ZoomIn size={15} />
        </span>
      </button>
    )
  }
  const begin = plan?.positions[selected]
  const previous = begin ? plan!.sequence[begin - 2] : after
  const next = begin ? plan!.sequence[begin + to - from] : after < book.count ? after + 1 : undefined
  const status = busy ? <p role="status">{busy}</p> : error ? <p role="alert">{error}</p> : null
  return (
    <section className="extension">
      <div className="row wrap extensionHead">
        <Btn className="backToBooks" icon={ArrowLeft} disabled={!!busy} onClick={back}>
          Alle Bücher
        </Btn>
        <h2>{book.title}</h2>
        <small>{book.count} Seiten</small>
        <i />
        {!result && (
          <Btn icon={ShieldCheck} disabled={!!busy} onClick={() => download(true)}>
            Sicherung speichern
          </Btn>
        )}
      </div>
      {result ? (
        <div className="extensionResult">
          <img src="/birds/read.webp" alt="" />
          <h2>Dein Buch hat jetzt {result.count} Seiten.</h2>
          <p>
            Die erste Ergänzung beginnt auf Seite {result.first}. Deine bisherigen Einträge bleiben mit
            ihren Seiten verbunden.
          </p>
          <div className="row wrap">
            <Btn
              className="primary"
              icon={BookOpen}
              disabled={!!busy}
              onClick={() => open(book.id, { page: result.first, y: 0, sheet: '', collection: '' })}
            >
              Zur ersten Ergänzung
            </Btn>
            <Btn icon={Download} disabled={!!busy} onClick={() => download(false)}>
              Erweiterte PDF speichern
            </Btn>
            <Btn icon={Plus} disabled={!!busy} onClick={reset}>
              Weiter ergänzen
            </Btn>
          </div>
          <small>
            Die PDF enthält die Buchseiten. Deine persönlichen Einträge sicherst du mit der
            ZIP-Sicherung.
          </small>
        </div>
      ) : (
        <>
          <input
            type="file"
            ref={input}
            hidden
            accept=".pdf,application/pdf"
            aria-label="Ergänzungs-PDF"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void load(f)
              e.target.value = ''
            }}
          />
          {!source ? (
            <div
              className={'extensionDrop ' + (drag ? 'over' : '')}
              onDragOver={(e) => {
                e.preventDefault()
                dragging(true)
              }}
              onDragLeave={() => dragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                dragging(false)
                if (e.dataTransfer.files.length === 1) void load(e.dataTransfer.files[0])
                else warn('Bitte wähle eine Ergänzungs-PDF aus.')
              }}
            >
              <img src="/birds/read.webp" alt="" />
              <div className="sectionCount">2 · Ergänzung auswählen</div>
              <h2>Welche Seiten kommen dazu?</h2>
              <p>
                Ziehe eine PDF hierher oder wähle sie aus. Du kannst einzelne Seiten oder ganze Bereiche
                an verschiedenen Stellen einfügen.
              </p>
              <Btn
                className="primary"
                disabled={!!busy}
                icon={FilePlus2}
                onClick={() => input.current?.click()}
              >
                Ergänzungs-PDF auswählen
              </Btn>
              {book.edition && (
                <Btn icon={Download} disabled={!!busy} onClick={() => download(false)}>
                  Erweiterte PDF speichern
                </Btn>
              )}
              <small>Alle bisherigen Seiten bleiben erhalten.</small>
            </div>
          ) : changed ? (
            <div role="alert">
              Das Buch wurde inzwischen geändert. <Btn onClick={reset}>Erneut auswählen</Btn>
            </div>
          ) : (
            <>
              <div className="row wrap extraFile">
                <FileText size={20} />
                <strong>{source.file.name}</strong>
                <small>{total} Seiten</small>
                <i />
                <Btn onClick={reset}>Datei wechseln</Btn>
              </div>
              <div className="extensionGrid">
                <div className="blockList">
                  <h3>Einfügestellen</h3>
                  <div className="rangeTabs" ref={tabs}>
                    {rows.map((b, i) => {
                      const range = b.from === b.to ? b.from : b.from + '–' + b.to
                      const dest =
                        b.position === 'start'
                          ? 'Anfang'
                          : b.position === 'end'
                            ? 'Ende'
                            : b.target
                              ? (b.position === 'before' ? 'vor ' : 'nach ') + b.target
                              : '…'
                      return (
                        <Btn
                          key={i}
                          active={selected === i}
                          label={'Bereich ' + (i + 1) + ' · Ergänzung ' + range + ' · ' + dest}
                          onClick={() => chooseRow(i)}
                        >
                          {range || '…'} <ArrowRight size={14} /> {dest}
                        </Btn>
                      )
                    })}
                  </div>
                  <div className="row">
                    <strong>Seiten der Ergänzung</strong>
                    <i />
                    {rows.length > 1 && (
                      <Btn
                        icon={Trash2}
                        label="Bereich entfernen"
                        onClick={() => {
                          setRows(rows.filter((_, i) => i !== selected))
                          chooseRow(Math.max(0, selected - 1))
                          allowPartial(false)
                        }}
                      />
                    )}
                  </div>
                  <div className="pairInput">
                    <label>
                      Von
                      <input
                        type="number"
                        min={1}
                        max={total}
                        value={chosen.from}
                        onChange={(e) =>
                          change({
                            from: e.target.value,
                            ...(chosen.to === chosen.from || Number(chosen.to) < Number(e.target.value)
                              ? { to: e.target.value }
                              : {}),
                          })
                        }
                      />
                    </label>
                    <label>
                      Bis
                      <input
                        type="number"
                        min={1}
                        max={total}
                        value={chosen.to}
                        onChange={(e) => change({ to: e.target.value })}
                      />
                    </label>
                  </div>
                  {rows.length === 1 && total > 1 && (
                    <Btn className="allExtra" onClick={() => change({ from: '1', to: String(total) })}>
                      Alle {total} Seiten auswählen
                    </Btn>
                  )}
                  <div className="pairInput target">
                    <label>
                      Einfügen
                      <select
                        value={chosen.position}
                        onChange={(e) => change({ position: e.target.value as Block['position'] })}
                      >
                        <option value="after">Nach Seite</option>
                        <option value="before">Vor Seite</option>
                        <option value="start">Am Anfang</option>
                        <option value="end">Am Ende</option>
                      </select>
                    </label>
                    {['before', 'after'].includes(chosen.position) && (
                      <label>
                        Buchseite
                        <input
                          type="number"
                          min={1}
                          max={book.count}
                          placeholder={'1–' + book.count}
                          value={chosen.target}
                          onChange={(e) => change({ target: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                  <small>Verwende die PDF-Seitennummern des Buches vor dieser Erweiterung.</small>
                  {problem && (!validRange || !!chosen.target || validTarget) && (
                    <p role="alert">{problem}</p>
                  )}
                  <Btn
                    className="addRange"
                    icon={Plus}
                    disabled={!plan || !unused.length}
                    onClick={() => {
                      setRows([...rows, block(unused[0])])
                      chooseRow(rows.length)
                      allowPartial(false)
                    }}
                  >
                    Weitere Stelle hinzufügen
                  </Btn>
                </div>
                <div className="orderPreview">
                  <div className="row">
                    <h3>Vorschau</h3>
                    <i />
                    <Btn
                      label="Einfügestelle zurück"
                      icon={ChevronLeft}
                      disabled={!after}
                      onClick={() => move(-1)}
                    />
                    <span>{validTarget ? at(after, book.count) : 'Stelle wählen'}</span>
                    <Btn
                      label="Einfügestelle weiter"
                      icon={ChevronRight}
                      disabled={after === book.count}
                      onClick={() => move(1)}
                    />
                  </div>
                  <div className="neighbours">
                    {validTarget ? (
                      thumb(after === 0 && !previous ? 0 : previous)
                    ) : (
                      <div className="pageEdge">Davor</div>
                    )}
                    {thumb(-current)}
                    {validTarget ? thumb(next) : <div className="pageEdge">Danach</div>}
                  </div>
                  <div className="row steps">
                    {validRange && from !== to ? (
                      <>
                        <Btn
                          label="Vorherige Ergänzungsseite"
                          icon={ChevronLeft}
                          disabled={current === from}
                          onClick={() => slide(offset - 1)}
                        />
                        <span>
                          Seite {current - from + 1} von {to - from + 1} im Bereich
                        </span>
                        <Btn
                          label="Nächste Ergänzungsseite"
                          icon={ChevronRight}
                          disabled={current === to}
                          onClick={() => slide(offset + 1)}
                        />
                      </>
                    ) : (
                      <small>Tippe auf eine Seite zum Vergrößern.</small>
                    )}
                  </div>
                </div>
              </div>
              <div className="row wrap extendActions">
                <div>
                  <strong>
                    {plan
                      ? newCount + ' von ' + total + ' Seiten zugeordnet'
                      : 'Einfügestelle festlegen'}
                  </strong>
                  <small>
                    {plan
                      ? book.count + ' → ' + plan.sequence.length + ' Buchseiten'
                      : 'Die Vorschau aktualisiert sich bei jeder Eingabe.'}
                  </small>
                </div>
                <i />
                <Btn onClick={back}>Abbrechen</Btn>
                <Btn
                  className="primary reverse"
                  icon={ArrowRight}
                  disabled={!plan || !!busy}
                  onClick={() => {
                    warn('')
                    confirm(true)
                  }}
                >
                  Reihenfolge prüfen
                </Btn>
              </div>
              {review && plan && (
                <Modal
                  title="Reihenfolge prüfen"
                  close={() => {
                    if (!busy) confirm(false)
                  }}
                >
                  <div className="form extendReview">
                    <p>
                      „{book.title}“ wächst von {book.count} auf{' '}
                      <strong>{plan.sequence.length} Seiten</strong>. Alle bisherigen Seiten bleiben im
                      Buch.
                    </p>
                    <div className="placementList">
                      {entries
                        .map((e, i) => ({ ...e, i }))
                        .sort((a, b) => a.after - b.after)
                        .map(({ from, to, after, i }) => (
                          <Btn
                            key={i}
                            disabled={!!busy}
                            onClick={() => {
                              confirm(false)
                              chooseRow(i)
                            }}
                          >
                            <span>
                              {at(after, book.count)}
                              <small>Ergänzung {span(from, to)}</small>
                            </span>
                            <i />
                            <ArrowRight size={16} />{' '}
                            <span>Neu {span(plan!.positions[i], plan!.positions[i] + to - from)}</span>
                          </Btn>
                        ))}
                    </div>
                    {unused.length > 0 && (
                      <CheckBox
                        label={'Nicht zugeordnete Seiten auslassen (' + describe(unused) + ')'}
                        on={partial}
                        set={allowPartial}
                      />
                    )}
                    <small>
                      Markierungen, Notizen, Lesezeichen und Sammlungen bleiben ihren bisherigen Seiten
                      zugeordnet. Die Quelldatei bleibt unverändert.
                    </small>
                    {status}
                    <div className="row wrap">
                      <i />
                      {busy ? (
                        <Btn
                          disabled={busy === 'Buch speichern …'}
                          onClick={() => abort.current?.abort()}
                        >
                          Abbrechen
                        </Btn>
                      ) : (
                        <>
                          <Btn onClick={() => confirm(false)}>Zurück</Btn>
                          <Btn className="primary" icon={Check} disabled={!complete} onClick={apply}>
                            Buch erweitern
                          </Btn>
                        </>
                      )}
                    </div>
                  </div>
                </Modal>
              )}
              {zoom !== undefined && (
                <Modal
                  wide
                  title={(zoom < 0 ? 'Ergänzung · Seite ' : 'Buchseite ') + Math.abs(zoom)}
                  close={() => enlarge(undefined)}
                >
                  <div className="extensionLoupe">
                    <Thumbnail
                      key={zoom}
                      pdf={zoom < 0 ? source.pdf : source.original}
                      page={Math.abs(zoom)}
                      width={1500}
                    />
                  </div>
                </Modal>
              )}
            </>
          )}
        </>
      )}
      {!review && status}
    </section>
  )
}
