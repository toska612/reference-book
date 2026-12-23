import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileDown,
  Layers,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { collectionSheets } from './collectionNotes'
import { fileId } from './pageOrder'
import { db, items, displayHeads } from './db'
import { fresh, type Book, type Collection, type Item, type Sheet, type Value } from './model'
import { loadPDF, type PDF } from './pdf'
import { printStyle } from './Print'
import { output } from './native'
import { Thumbnail } from './Surface'
import { label } from './text'
import { Btn, Modal, failure } from './ui'

type Selection = {
  book: Item<Book>
  name: string
  pages: number[]
  sheets?: Item<Sheet>[]
  direct?: boolean
}

export function collectionCount(collection: Pick<Collection, 'pages'>, sheets?: Sheet[]) {
  if (sheets) {
    if (!sheets.length) return 'Noch keine Notizblätter'
    return sheets.length === 1 ? '1 Notizblatt' : sheets.length + ' Notizblätter'
  }
  const n = collection.pages.length
  if (!n) return 'Noch keine Seiten'
  return n === 1 ? '1 Buchseite' : n + ' Buchseiten'
}

export function CollectionExport({
  book,
  collection,
  sheets,
}: {
  book: Item<Book>
  collection: Item<Collection>
  sheets?: Item<Sheet>[]
}) {
  const selected = sheets && collectionSheets(collection, sheets)
  const [preview, show] = useState<Selection>()
  const open = () => show({ book, name: collection.name, pages: collection.pages, sheets: selected })
  return (
    <>
      {selected ? (
        <Btn
          className="entry sheetEntry exportEntry"
          icon={Layers}
          label={'Vorschau · ' + collection.name}
          disabled={!selected.length}
          onClick={open}
        >
          <span>
            {collection.name}
            <small>{collectionCount(collection, selected)}</small>
            {collection.description && (
              <span className="collectionSummary">{collection.description}</span>
            )}
          </span>
          {!!selected.length && (
            <span className="row previewLink">
              <Eye size={17} /> Vorschau
            </span>
          )}
        </Btn>
      ) : (
        <Btn
          icon={FileDown}
          className="collectionPdf"
          label={'Sammlung als PDF · ' + collection.name}
          disabled={!collection.pages.length}
          onClick={open}
        >
          <span>Als PDF</span>
        </Btn>
      )}
      {preview && <PdfPreview selection={preview} close={() => show(undefined)} />}
    </>
  )
}

export function SheetExport({
  book,
  sheets,
  filtered,
}: {
  book: Item<Book>
  sheets: Item<Sheet>[]
  filtered?: boolean
}) {
  const [preview, show] = useState<Selection>()
  const single = sheets.length === 1
  const name = single ? sheets[0].name : filtered ? 'Gefilterte Notizen' : 'Alle Notizen'
  const action = single ? 'Als PDF' : filtered ? 'Treffer als PDF' : 'Alle als PDF'
  return (
    <>
      <Btn
        icon={FileDown}
        className="collectionPdf"
        label={single ? 'Notizblatt als PDF · ' + name : action}
        disabled={!sheets.length}
        onClick={() => show({ book, name, pages: sheets.map((s) => s.page), sheets, direct: true })}
      >
        <span>{action}</span>
      </Btn>
      {preview && <PdfPreview selection={preview} close={() => show(undefined)} />}
    </>
  )
}

type Preview = {
  pdf: PDF
  blob: Blob
  starts: Map<string, number>
  printed: (page: number) => string
}

function PdfPreview({ selection, close }: { selection: Selection; close: () => void }) {
  const { book, name, pages, sheets, direct } = selection
  const single = direct && sheets?.length === 1
  const [preview, show] = useState<Preview>()
  const [page, move] = useState(1)
  const [zoomed, zoom] = useState(false)
  const index = useRef<HTMLDivElement>(null)
  const [status, message] = useState('Vorschau wird erstellt …')
  const [error, fail] = useState('')
  const title = book.title + ' · ' + name
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let pdf: PDF | undefined
    async function prepare() {
      const { makeReport } = await import('./report')
      const meta = displayHeads(
        await db.heads
          .where('[book+kind]')
          .anyOf([
            [book.id, 'toc'],
            [book.id, 'labels'],
          ])
          .toArray(),
        book,
      )
      const toc = items<Extract<Value, { kind: 'toc' }>>(meta, 'toc')[0]?.items
      const maps = items<Extract<Value, { kind: 'labels' }>>(meta, 'labels')[0]?.items ?? []
      const printed = (page: number) => label(page, book.labels, maps)
      const starts = new Map<string, number>()
      signal.throwIfAborted()
      // Only a page export needs the scan. Use a separate handle so the reader
      // keeps its position and can continue using its own PDF after closing.
      let source: PDF | null = null
      let blob: Blob
      try {
        if (!sheets) {
          const file = await db.files.get(fileId(book))
          if (!file) throw Error('Das Original fehlt. Drive-Abgleich oder Wiederherstellung prüfen.')
          signal.throwIfAborted()
          source = await loadPDF(file.blob)
          signal.throwIfAborted()
        }
        blob = await makeReport(
          book,
          source,
          title,
          fresh(0, false),
          toc?.length ? toc : book.outline,
          printed,
          {
            ...printStyle,
            mode: sheets ? 'sheets' : 'book',
            pages,
            sheetIds: sheets?.map((s) => s.id),
            skip: [],
            exclude: [],
            withPages: false,
            chapterSort: false,
          },
          message,
          signal,
          (id, n) => starts.set(id, n),
        )
      } finally {
        await source?.loadingTask.destroy()
      }
      signal.throwIfAborted()
      if (sheets && starts.size !== sheets.length)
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
  const active = preview && sheets?.filter((s) => preview.starts.get(s.id)! <= page).at(-1)
  useEffect(() => {
    index.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active?.id, page])
  return (
    <Modal title="PDF-Vorschau" wide close={close}>
      <div className="sheetExport">
        <div className="exportIndex">
          <small>{book.title}</small>
          <h2>{single ? 'Notizblatt' : name}</h2>
          {!single && <small>{collectionCount(selection, sheets)} · In Buchreihenfolge</small>}
          {!sheets && <small>Druckbild mit deinen Anmerkungen</small>}
          {preview && (
            <div className="exportSheets" ref={index}>
              {sheets
                ? sheets.map((s) => (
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
                  ))
                : pages.map((n, i) => (
                    <Btn key={n} active={page === i + 1} onClick={() => move(i + 1)}>
                      Seite {preview.printed(n)}
                      {preview.printed(n) !== String(n) && <small>PDF-Seite {n}</small>}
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
                    const file =
                      title + (direct ? '.pdf' : sheets ? ' - Notizen.pdf' : ' - Sammlung.pdf')
                    void output(preview.blob, file).catch((e) => fail(failure(e)))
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
