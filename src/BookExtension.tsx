import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  FilePlus2,
  History,
  Plus,
  Redo2,
  ShieldCheck,
  Undo2,
} from 'lucide-react'
import { type Book, type BookVersion, type Item, type View } from './model'
import { activeFile, restoreVersion } from './books'
import { archive } from './archive'
import { runBackups } from './backups'
import { fileId, insertionPlan, pageNumber, type Insertion } from './pageOrder'
import { output } from './native'
import { type PDF, loadPDF } from './pdf'
import { extend } from './extend'
import { Btn, Modal, failure } from './ui'
import { PlacementReader } from './PlacementReader'

type Props = {
  initialPage: number
  book: Item<Book>
  back: () => void
  open: (id: string, patch?: Partial<View>) => Promise<void>
}
type Source = { file: File; pdf: PDF; base: Blob; original: PDF; version: string }

// Show where an edition differs even if two attempts have the same date and page count.
function newPages(version: BookVersion, previous: BookVersion) {
  const ranges: string[] = []
  const order = version.edition!.order
  for (let i = 0; i < order.length; i++) {
    if (pageNumber(previous, order[i])) continue
    if (ranges.length === 3) return ranges.join(', ') + ', …'
    const start = i
    while (i + 1 < order.length && !pageNumber(previous, order[i + 1])) i++
    ranges.push(start === i ? String(i + 1) : start + 1 + '–' + (i + 1))
  }
  return ranges.join(', ')
}

function Versions({
  book,
  busy,
  restore,
}: {
  book: Item<Book>
  busy: boolean
  restore: (index: number) => Promise<void>
}) {
  const [list, show] = useState(false)
  const [index, choose] = useState<number>()
  if (!book.history) return null
  const { active, versions } = book.history
  const previous = versions[active].parent
  const next = versions.findLastIndex((v) => v.parent === active)
  const target = index === undefined ? undefined : versions[index]
  const select = (n: number) => {
    show(false)
    choose(n)
  }
  const date = (n: number) =>
    new Date(versions[n].at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })
  const label = (n: number) => (n === 0 ? 'Erste Sicherung' : 'Fassung ' + (n + 1))
  return (
    <>
      <div className="versionBar row wrap">
        <ShieldCheck size={21} />
        <div>
          <strong>Automatische Sicherung</strong>
          <small>
            {label(active)} · {versions[active].count} Seiten · {date(active)}
          </small>
        </div>
        <i />
        {previous !== undefined && (
          <Btn disabled={busy} icon={Undo2} onClick={() => select(previous)}>
            Erweiterung rückgängig machen
          </Btn>
        )}
        {next >= 0 && (
          <Btn disabled={busy} icon={Redo2} onClick={() => select(next)}>
            Erweiterung wiederholen
          </Btn>
        )}
        <Btn disabled={busy} icon={History} onClick={() => show(true)}>
          Alle Fassungen
        </Btn>
      </div>
      {list && (
        <Modal title="Gesicherte Buchfassungen" close={() => show(false)}>
          <div className="form versionList">
            <p>
              Alle Fassungen von „{book.title}“ bleiben verfügbar. Du kannst jederzeit zurückwechseln.
            </p>
            {versions
              .map((v, n) => (
                <Btn key={n} active={active === n} disabled={n === active} onClick={() => select(n)}>
                  <span>
                    {label(n)} · {v.count} Seiten
                    <small>
                      {date(n)}
                      {v.parent !== undefined && ' · aus ' + label(v.parent)}
                    </small>
                    {v.parent !== undefined && (
                      <small>Neu auf S. {newPages(v, versions[v.parent])}</small>
                    )}
                  </span>
                  <i />
                  {n === active ? (
                    <>
                      <Check size={16} />
                      Aktiv
                    </>
                  ) : (
                    'Auswählen'
                  )}
                </Btn>
              ))
              .reverse()}
          </div>
        </Modal>
      )}
      {target && index !== undefined && (
        <Modal
          title={index === previous ? 'Erweiterung rückgängig machen?' : 'Buchfassung wiederherstellen?'}
          close={() => {
            if (!busy) choose(undefined)
          }}
        >
          <div className="form">
            <strong>
              {book.title} · {book.count} → {target.count} Seiten
            </strong>
            <p>
              {label(index)} vom {date(index)} wird aktiv. Die aktuelle Fassung bleibt gesichert.
            </p>
            <p>
              Deine Einträge bleiben auf ihren Seiten. Einträge auf fehlenden Seiten siehst du wieder,
              sobald du zu einer Fassung mit diesen Seiten wechselst.
            </p>
            <div className="row wrap">
              <i />
              <Btn disabled={busy} onClick={() => choose(undefined)}>
                Abbrechen
              </Btn>
              <Btn
                className="primary"
                icon={Check}
                disabled={busy}
                onClick={async () => {
                  await restore(index)
                  choose(undefined)
                }}
              >
                {busy
                  ? 'Sicherung prüfen …'
                  : index === previous
                    ? 'Ja, rückgängig machen'
                    : 'Fassung wiederherstellen'}
              </Btn>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

export function BookExtension({ book, back, open, initialPage }: Props) {
  const [source, show] = useState<Source>()
  const [busy, wait] = useState('')
  const [error, warn] = useState('')
  const [result, finish] = useState<{ first: number; count: number; file: string }>()
  const [drag, dragging] = useState(false)
  const [restored, notify] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      abort.current?.abort()
    }
  }, [])
  useEffect(
    () => () => {
      if (source)
        for (const pdf of [source.pdf, source.original]) void pdf.loadingTask.destroy().catch(() => {})
    },
    [source],
  )
  function reset() {
    show(undefined)
    warn('')
    finish(undefined)
    notify('')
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
  async function restore(index: number) {
    if (busy) return
    wait('Sicherung prüfen …')
    warn('')
    try {
      await runBackups('change', wait, book.id)
      await restoreVersion(book, index)
      reset()
      notify('Buchfassung wiederhergestellt · ' + book.history!.versions[index].count + ' Seiten')
    } catch (e) {
      warn(failure(e))
    } finally {
      wait('')
    }
  }
  async function apply(entries: Insertion[]) {
    if (!source || busy || !entries.length || abort.current || fileId(book) !== source.version) return
    const total = source.pdf.numPages
    const plan = insertionPlan(book.count, total, entries)
    const controller = new AbortController()
    abort.current = controller
    wait('Buch vorbereiten …')
    warn('')
    try {
      await runBackups('change', wait, book.id)
      controller.signal.throwIfAborted()
      const updated = await extend(
        book,
        { base: source.base, supplement: source.file, count: book.count, extra: total, entries },
        source.original,
        source.pdf,
        controller.signal,
        wait,
      )
      finish({ first: Math.min(...plan.positions), count: updated.count, file: updated.edition.file })
      show(undefined)
    } catch (e) {
      if (!controller.signal.aborted) warn(failure(e))
    } finally {
      abort.current = null
      wait('')
    }
  }
  if (source && !busy && fileId(book) !== source.version)
    return (
      <div role="alert">
        Das Buch wurde inzwischen geändert. <Btn onClick={reset}>Erneut auswählen</Btn>
      </div>
    )
  if (source)
    return (
      <PlacementReader
        initialPage={initialPage}
        book={book}
        original={source.original}
        extra={source.pdf}
        name={source.file.name}
        apply={apply}
        leave={reset}
        busy={busy}
        error={error}
        clearError={() => warn('')}
        cancel={() => abort.current?.abort()}
      />
    )
  return (
    <section className="extension">
      <div className="row wrap extensionHead">
        <Btn className="backToBooks" icon={ArrowLeft} disabled={!!busy} onClick={back}>
          Alle Bücher
        </Btn>
        <h2>{book.title}</h2>
        <small>{book.count} Seiten</small>
        <i />
        <Btn icon={Download} disabled={!!busy} onClick={() => download(true)}>
          ZIP-Sicherung speichern
        </Btn>
      </div>
      {busy && <p role="status">{busy}</p>}
      {restored && (
        <p className="row restoreStatus" role="status">
          <Check size={18} />
          {restored}{' '}
          <Btn icon={BookOpen} onClick={() => open(book.id)}>
            Buch öffnen
          </Btn>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <Versions key={fileId(book)} book={book} busy={!!busy} restore={restore} />
      {result && result.file === fileId(book) ? (
        <div className="extensionResult">
          <img src="/birds/binder.webp" alt="" />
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
              onClick={() =>
                open(book.id, {
                  page: result.first,
                  y: 0,
                  sheet: '',
                  collection: '',
                  followSheets: false,
                })
              }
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
            <img src="/birds/binder.webp" alt="" />
            <div className="sectionCount">2 · Ergänzung auswählen</div>
            <h2>Welche Seiten kommen dazu?</h2>
            <p>
              Ziehe eine PDF hierher oder wähle sie aus. Du kannst einzelne Seiten oder ganze Bereiche an
              verschiedenen Stellen einfügen.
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
            <small>Vor jeder Erweiterung sichert die App automatisch die aktuelle Buchfassung.</small>
          </div>
        </>
      )}
    </section>
  )
}
