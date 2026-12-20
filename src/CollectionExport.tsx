import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, Eye, Layers, ZoomIn, ZoomOut } from 'lucide-react'
import { collectionSheets } from './collectionNotes'
import { db, items } from './db'
import { fresh, type Book, type Collection, type Item, type Sheet, type Value } from './model'
import { loadPDF, type PDF } from './pdf'
import { printStyle } from './Print'
import { output } from './native'
import { Thumbnail } from './Surface'
import { label } from './text'
import { Btn, Modal, failure } from './ui'

type Selection = { book: Item<Book>; collection: Item<Collection>; sheets: Item<Sheet>[] }

export function CollectionExport({ book, collection, sheets }: Selection) {
  const selected = collectionSheets(collection, sheets)
  const [preview, show] = useState<Selection>()
  return (
    <div className="row libraryEntry">
      <Btn
        className="entry sheetEntry exportEntry"
        icon={Layers}
        label={'Vorschau · ' + collection.name}
        disabled={!selected.length}
        onClick={() => show({ book, collection, sheets: selected })}
      >
        <span>
          {collection.name}
          <small>
            {selected.length === 0
              ? 'Noch keine Notizblätter'
              : selected.length === 1
                ? '1 Notizblatt'
                : selected.length + ' Notizblätter'}
          </small>
          {collection.description && <span className="collectionSummary">{collection.description}</span>}
        </span>
        {!!selected.length && (
          <span className="row previewLink">
            <Eye size={17} /> Vorschau
          </span>
        )}
      </Btn>
      {preview && <CollectionPreview selection={preview} close={() => show(undefined)} />}
    </div>
  )
}

type Preview = {
  pdf: PDF
  blob: Blob
  starts: Map<string, number>
  printed: (page: number) => string
}

function CollectionPreview({ selection, close }: { selection: Selection; close: () => void }) {
  const { book, collection, sheets } = selection
  const [preview, show] = useState<Preview>()
  const [page, move] = useState(1)
  const [zoomed, zoom] = useState(false)
  const index = useRef<HTMLDivElement>(null)
  const [status, message] = useState('Vorschau wird erstellt …')
  const [error, fail] = useState('')
  const title = book.title + ' · ' + collection.name
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let pdf: PDF | undefined
    async function prepare() {
      const { makeReport } = await import('./report')
      const meta = await db.heads
        .where('[book+kind]')
        .anyOf([
          [book.id, 'toc'],
          [book.id, 'labels'],
        ])
        .toArray()
      const toc = items<Extract<Value, { kind: 'toc' }>>(meta, 'toc')[0]?.items
      const maps = items<Extract<Value, { kind: 'labels' }>>(meta, 'labels')[0]?.items ?? []
      const printed = (page: number) => label(page, book.labels, maps)
      const starts = new Map<string, number>()
      signal.throwIfAborted()
      // Sheet-only exports never need to open the original scan or change the reading position.
      const blob = await makeReport(
        book.id,
        null,
        title,
        fresh(0, false),
        toc?.length ? toc : book.outline,
        printed,
        {
          ...printStyle,
          mode: 'sheets',
          pages: collection.pages,
          sheetIds: sheets.map((s) => s.id),
          skip: [],
          exclude: [],
          withPages: false,
          chapterSort: false,
        },
        message,
        signal,
        (id, n) => starts.set(id, n),
      )
      signal.throwIfAborted()
      if (starts.size !== sheets.length)
        throw Error('Die Notizblätter haben sich geändert. Bitte öffne die Vorschau erneut.')
      pdf = await loadPDF(blob)
      if (signal.aborted) return pdf.loadingTask.destroy()
      show({ blob, pdf, starts, printed })
    }
    prepare().catch((e) => {
      if (!signal.aborted) fail(failure(e))
    })
    return () => {
      controller.abort()
      void pdf?.loadingTask.destroy().catch(() => {})
    }
  }, [selection])
  const active = preview && sheets.filter((s) => preview.starts.get(s.id)! <= page).at(-1)
  useEffect(() => {
    index.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active?.id])
  return (
    <Modal title="PDF-Vorschau" wide close={close}>
      <div className="sheetExport">
        <div className="exportIndex">
          <small>{book.title}</small>
          <h2>{collection.name}</h2>
          <small>
            {sheets.length === 1 ? '1 Notizblatt' : sheets.length + ' Notizblätter'} · In Buchreihenfolge
          </small>
          {preview && (
            <div className="exportSheets" ref={index}>
              {sheets.map((s) => (
                <Btn
                  key={s.id}
                  active={active?.id === s.id}
                  onClick={() => move(preview.starts.get(s.id)!)}
                >
                  <small>
                    S. {preview.printed(s.page)} · PDF {s.page}
                  </small>
                  {s.name}
                </Btn>
              ))}
            </div>
          )}
        </div>
        <div className="preview">
          {error && <p role="alert">{error}</p>}
          {!preview ? (
            <>
              {!error && <p role="status">{status}</p>}
              <Btn onClick={close}>{error ? 'Zurück' : 'Abbrechen'}</Btn>
            </>
          ) : (
            <>
              <div key={page} className={'pdfPage' + (zoomed ? ' zoomed' : '')}>
                <Thumbnail pdf={preview.pdf} page={page} width={980} />
              </div>
              <div className="row wrap exportBar">
                <div className="row">
                  <Btn
                    label="Vorherige Druckseite"
                    icon={ChevronLeft}
                    disabled={page === 1}
                    onClick={() => move(page - 1)}
                  />
                  <small aria-live="polite">
                    {page} / {preview.pdf.numPages}
                  </small>
                  <Btn
                    label="Nächste Druckseite"
                    icon={ChevronRight}
                    disabled={page === preview.pdf.numPages}
                    onClick={() => move(page + 1)}
                  />
                  <Btn
                    label={zoomed ? 'Ganze Seite anzeigen' : 'Vorschau vergrößern'}
                    icon={zoomed ? ZoomOut : ZoomIn}
                    active={zoomed}
                    onClick={() => zoom(!zoomed)}
                  />
                </div>
                <Btn
                  className="primary"
                  icon={Download}
                  onClick={() => {
                    fail('')
                    void output(preview.blob, title + ' - Notizen.pdf').catch((e) => fail(failure(e)))
                  }}
                >
                  PDF speichern
                </Btn>
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
