import { useEffect, useRef, useState } from 'react'
import { Printer, Download, Share2, ChevronLeft, ChevronRight, FileText } from 'lucide-react'
import { Btn, Check, Modal, Field, Slider, Reset, failure } from './ui'
import { range, pagesOf } from './model'
import { type Workspace } from './workspace'
import { loadPDF, type PDF } from './pdf'
import { Thumbnail } from './Surface'
import { chapterAt } from './text'
import { output } from './native'
import { noteKind, titleOf, plan, markdown, type PrintOptions } from './reportPlan'
export const printStyle = {
  ink: false,
  plain: false,
  paper: 'A4',
  scale: 100,
  crop: false,
  filter: false,
}
export function PrintDialog({ r }: { r: Workspace }) {
  const [o, set] = useState<PrintOptions>({
    mode: 'book',
    withPages: false,
    pages: r.pages,
    skip: [],
    exclude: [],
    ...printStyle,
    chapterSort: false,
  })
  const [scope, choose] = useState(r.collection ? 'Sammlung' : 'Buch'),
    [input, edit] = useState('' + r.v.page)
  const [preview, show] = useState<{ blob: Blob; pdf: PDF }>(),
    [page, move] = useState(1),
    [status, msg] = useState(''),
    [busy, wait] = useState(false)
  const task = useRef(new AbortController())
  const controls = useRef<HTMLFieldSetElement>(null)
  useEffect(
    () => () => {
      task.current.abort()
      void preview?.pdf.loadingTask.destroy()
    },
    [preview],
  )
  const sheetIds = scope === 'Sammlung' ? r.sheets.map((s) => s.id) : undefined
  const all = [
    ...r.marks.filter((m) => !m.sheet || !sheetIds || sheetIds.includes(m.sheet)),
    ...(sheetIds ? r.sheets : r.allSheets),
  ]
  function update(delta: Partial<PrintOptions>) {
    show(undefined)
    msg('')
    set({ ...o, ...delta })
  }
  function options() {
    const pages =
      scope === 'Sammlung'
        ? r.pages
        : scope === 'Kapitel'
          ? pagesOf(r.book.count).filter((p) => chapterAt(r.toc, p)?.name === r.chapter?.name)
          : scope === 'PDF-Bereich'
            ? range(input, r.book.count)
            : pagesOf(r.book.count)
    return { ...o, pages, sheetIds }
  }
  async function make() {
    try {
      wait(true)
      msg('Ausgabe wird aufbereitet …')
      move(1)
      task.current = new AbortController()
      window.dispatchEvent(new Event('flush'))
      const { makeReport } = await import('./report')
      const blob = await makeReport(
        r.book,
        r.pdf,
        r.book.title,
        r.v,
        r.toc,
        r.printed,
        options(),
        msg,
        task.current.signal,
      )
      const pdf = await loadPDF(blob)
      if (controls.current) controls.current.scrollTop = 0
      show({ blob, pdf })
      msg('')
    } catch (e) {
      msg(failure(e))
    } finally {
      wait(false)
    }
  }
  async function md() {
    const notes = plan(all, options()).relevant
    await output(
      new Blob([markdown(r.book.title, notes, r.toc, r.printed)], { type: 'text/markdown' }),
      r.book.title + '.md',
    )
  }
  const send = (mode: string) =>
    preview &&
    output(preview.blob, r.book.title + (o.mode === 'notes' ? ' - Notizen' : '') + '.pdf', mode).catch(
      (e) => msg(failure(e)),
    )
  return (
    <Modal title="Druckvorschau" wide close={() => r.dialog('')}>
      <div className="print">
        <fieldset ref={controls} className="form" disabled={busy}>
          <Field
            label="Ausgabe"
            value={o.mode}
            set={(mode) => update({ mode, withPages: false })}
            options={{ book: 'Buch / Sammlung', notes: 'Alle Notizen' }}
          />
          {o.mode === 'notes' && <TogglePages o={o} set={update} />}
          <Field
            label="Umfang"
            value={scope}
            set={(v) => {
              choose(v)
              update({})
            }}
            options={[
              'Buch',
              ...(r.collection ? ['Sammlung'] : []),
              ...(r.chapter ? ['Kapitel'] : []),
              'PDF-Bereich',
            ]}
          />
          {scope === 'PDF-Bereich' && (
            <input
              aria-label="Druckbereich"
              value={input}
              onChange={(e) => {
                edit(e.target.value)
                update({})
              }}
            />
          )}
          <Field
            label="Papier"
            original={printStyle.paper}
            value={o.paper}
            set={(paper) => update({ paper })}
            options={['A4', 'A5', 'Letter']}
          />
          <Slider
            label="Skalierung %"
            original={printStyle.scale}
            min={40}
            max={100}
            value={o.scale}
            set={(scale) => update({ scale })}
          />
          <Check
            label="Tintensparend"
            original={printStyle.ink}
            on={o.ink}
            set={(ink) => update({ ink })}
          />
          {o.mode === 'notes' && (
            <>
              <Check
                label="Neutrales Papier"
                original={printStyle.plain}
                on={o.plain}
                set={(plain) => update({ plain })}
              />
              <Check
                label="Nach Kapiteln sortieren"
                on={o.chapterSort}
                set={(chapterSort) => update({ chapterSort })}
              />
            </>
          )}
          {(o.mode === 'book' || o.withPages) && (
            <>
              <Check
                label="Lesefilter übernehmen"
                original={printStyle.filter}
                on={o.filter}
                set={(filter) => update({ filter })}
              />
              <Check
                label="Beschnitt übernehmen"
                original={printStyle.crop}
                on={o.crop}
                set={(crop) => update({ crop })}
              />
            </>
          )}
          <Reset label="Druckgestaltung" reset={() => update(printStyle)} />
          <details>
            <summary>Anmerkungsarten</summary>
            {[...new Set(all.map(noteKind))].map((k) => (
              <Check
                key={k}
                label={k}
                on={!o.skip.includes(k)}
                set={(b) => update({ skip: b ? o.skip.filter((s) => s !== k) : [...o.skip, k] })}
              />
            ))}
          </details>
          {o.mode === 'notes' && (
            <details>
              <summary>Einzelne Notizen</summary>
              {all.map((m) => (
                <Check
                  key={m.id}
                  label={r.printed(m.page) + ' · ' + titleOf(m).slice(0, 32)}
                  on={!o.exclude.includes(m.id)}
                  set={(b) =>
                    update({ exclude: b ? o.exclude.filter((s) => s !== m.id) : [...o.exclude, m.id] })
                  }
                />
              ))}
            </details>
          )}
          <Btn className="primary" icon={FileText} onClick={make}>
            Vorschau erstellen
          </Btn>
          {o.mode === 'notes' && (
            <Btn onClick={() => md().catch((e) => msg(failure(e)))}>Markdown speichern</Btn>
          )}
        </fieldset>
        <div className="preview">
          {status && <p role="status">{status}</p>}
          {busy && <Btn onClick={() => task.current.abort()}>Abbrechen</Btn>}
          {!busy && !preview && (
            <p>Ausgabe wählen und die Vorschau erstellen, um zu drucken oder das PDF zu speichern.</p>
          )}
          {preview && (
            <>
              <Thumbnail pdf={preview.pdf} page={page} key={page} />
              <div className="row">
                <Btn
                  icon={ChevronLeft}
                  label="Vorherige Druckseite"
                  disabled={page <= 1}
                  onClick={() => move(page - 1)}
                />
                <small>
                  {o.mode === 'notes' ? 'Notizen' : 'Buchseiten'} · {page} / {preview.pdf.numPages}
                </small>
                <Btn
                  label="Nächste Druckseite"
                  icon={ChevronRight}
                  disabled={page >= preview.pdf.numPages}
                  onClick={() => move(page + 1)}
                />
              </div>
              <div className="row wrap">
                <Btn icon={Download} className="primary" onClick={() => send('save')}>
                  PDF speichern
                </Btn>
                <Btn icon={Printer} onClick={() => send('print')}>
                  Drucken
                </Btn>
                <Btn icon={Share2} onClick={() => send('share')}>
                  Teilen
                </Btn>
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
function TogglePages({ o, set }: { o: PrintOptions; set: (o: Partial<PrintOptions>) => void }) {
  return (
    <Check
      label="Zugehörige Buchseiten hinzufügen"
      on={o.withPages}
      set={(withPages) => set({ withPages })}
    />
  )
}
