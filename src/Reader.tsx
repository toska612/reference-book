import { useEffect, useState, useRef, type CSSProperties } from 'react'
import {
  BookOpen,
  BookOpenText,
  NotebookPen,
  LayoutGrid,
  PanelLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ListTree,
  Search,
  Bookmark,
  Printer,
  MoreHorizontal,
  X,
  Plus,
  Minus,
  ArrowLeft,
  ArrowRight,
  PenLine,
  Files,
  FolderOpen,
  Save,
  ScanText,
  Sun,
  Moon,
  Scan,
  Settings,
  Volume2,
  View,
  Pause,
  Play,
  Square,
  Expand,
  Presentation,
  RotateCw,
  RotateCcw,
  Library,
  Archive,
  ImageDown,
  Cloud,
  Undo2,
  Redo2,
  Focus,
  FileText,
  Ellipsis,
  Check,
  ArrowUpRight,
  Layers,
  Trash2,
} from 'lucide-react'
import { type Workspace, type ReaderProps, useReader } from './workspace'
import {
  Btn,
  Bow,
  Wordmark,
  Field,
  Slider,
  Check as Toggle,
  Modal,
  usePref,
  alertError,
  Reset,
  ColorField,
} from './ui'
import { BookmarkRemoval } from './BookmarkRemoval'
import { Document, SheetPane } from './Document'
import { BookDesk, deskStyle } from './DeskPicker'
import { bookBackground, changeBackground } from './desks'
import { sheetZoomRange } from './sheetLayout'
import { filters } from './Surface'
import { DirectoryPanel } from './DirectoryPanel'
import { Sidebar, TocDialog, CollectionPane, LabelDialog } from './Sidebar'
import { Toolbar, Context, Styles, ToolsMenu, CommentPane } from './Tools'
import { type View as ViewData, type Layout, clamp, fresh, scanDefaults } from './model'
import { tablet, readAloud, output, png, speech, android, call } from './native'
import { renameBook } from './books'
import { raster } from './pdf'
import { PrintDialog } from './Print'
import { InkDialog } from './InkDialog'
import { ReadingText, ReadingControls } from './ReadingText'

const layouts = {
  single: 'Einzelseite',
  double: 'Doppelseite',
  cover: 'Erste Seite einzeln',
  grid: 'Raster',
}
const keyDefaults = {
  open: 'o',
  search: 'f',
  next: 'g',
  save: 's',
  print: 'p',
  undo: 'z',
  copy: 'c',
  paste: 'v',
  bookmark: 'b',
  plus: '+',
  minus: '-',
  fit: '0',
}
export function KeySettings() {
  const [keys, set] = usePref('keys', keyDefaults)
  return (
    <details>
      <summary>Tastaturkürzel</summary>
      <p>Mit ⌘ oder Strg kombinieren. Die Umschalttaste kehrt Suche und Rückgängig um.</p>
      {Object.entries(keys).map(([k, key], i) => (
        <label className="field" key={k}>
          {
            [
              'Öffnen',
              'Suche',
              'Nächster Treffer',
              'Speichern',
              'Drucken',
              'Rückgängig',
              'Kopieren',
              'Einfügen',
              'Lesezeichen',
              'Vergrößern',
              'Verkleinern',
              'Einpassen',
            ][i]
          }
          <input
            maxLength={1}
            value={key}
            onChange={(e) => set({ ...keys, [k]: e.target.value.toLowerCase() })}
          />
        </label>
      ))}
      <Btn onClick={() => set(keyDefaults)}>Zurücksetzen</Btn>
    </details>
  )
}
function EditionSwitch({ r }: { r: Workspace }) {
  const { editions, setVisible } = r.pdfLayers
  if (!editions.length) return null
  function choose(reading: boolean) {
    r.showFlow(false)
    setVisible(editions, reading)
  }
  return (
    <div className="editionSwitch" role="group" aria-label="PDF-Fassung">
      <Btn active={!r.flow && editions.every((g) => g.visible)} onClick={() => choose(true)}>
        Lesefassung
      </Btn>
      <Btn active={!r.flow && editions.every((g) => !g.visible)} onClick={() => choose(false)}>
        Original
      </Btn>
    </div>
  )
}

function BookTabs({ r }: { r: Workspace }) {
  const others = r.openBooks.filter((b) => b.id !== r.book.id)
  const multiple = others.length > 0
  return (
    <div className={'bookIdentity' + (multiple ? ' withTabs' : '')}>
      <div className="readerBrand">
        <Wordmark />
      </div>
      <div
        className="bookTabs"
        role="group"
        aria-label="Buchreiter"
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey && !e.deltaX) e.currentTarget.scrollLeft += e.deltaY
        }}
      >
        <div className="bookTab current">
          <Btn
            className="docTitle"
            label={multiple ? r.book.title + ' · Geöffnete Bücher' : 'Geöffnete Bücher'}
            aria-current="page"
            onClick={r.tabs}
          >
            {r.book.title}
          </Btn>
          <Btn
            label={multiple ? r.book.title + ' schließen' : 'Dokument schließen'}
            className={multiple ? '' : 'desktop'}
            icon={X}
            onClick={() => r.closeBook(r.book.id)}
          />
        </div>
        {others.map((b) => (
          <div className="bookTab" key={b.id}>
            <Btn className="tabTitle" onClick={() => r.activateBook(b.id)}>
              {b.title}
            </Btn>
            <Btn label={b.title + ' schließen'} icon={X} onClick={() => r.closeBook(b.id)} />
          </div>
        ))}
        {multiple && <Btn label="Hinzufügen" icon={Plus} onClick={r.openFile} />}
      </div>
    </div>
  )
}

export function Reader(props: ReaderProps) {
  const r = useReader(props),
    { v, dialog, modal, update } = r
  const [keys] = usePref('keys', keyDefaults)
  const previous = useRef(v.panel === 'directory' ? ('toc' as const) : v.panel)
  if (v.panel !== 'directory') previous.current = v.panel
  const close = () => dialog('')
  const normal = () => {
    r.setFocus(false)
    r.present(false)
    r.timer(0)
    r.scrollSpeed(0)
    if (document.fullscreenElement) void document.exitFullscreen()
  }
  const store = async () => {
    window.dispatchEvent(new Event('flush'))
    await r.local()
    r.notice('Lokal gespeichert.')
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement)?.closest('.directoryPane') ||
        r.loadingSelection ||
        document.querySelector('dialog[open]')
      )
        return
      const k = e.key.toLowerCase()
      const input = (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')
      const sheetShortcut =
        r.sheetScale &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        [keys.plus, '=', keys.minus, keys.fit].includes(k)
      if (input && !sheetShortcut) return
      if (e.metaKey || e.ctrlKey) {
        if (k === keys.open) r.openFile()
        else if (k === keys.search) r.panel('search')
        else if (k === keys.next)
          r.gotoHit(r.hit < 0 ? (e.shiftKey ? -1 : 0) : r.hit + (e.shiftKey ? -1 : 1))
        else if (k === keys.save) void store()
        else if (k === keys.print) dialog('print')
        else if (k === keys.undo) void r.revert(!e.shiftKey)
        else if (k === keys.bookmark) void r.bookmark(true)
        else if (k === keys.copy) {
          if (!r.selectedText && !r.object) return
          r.copyObject()
        } else if (k === keys.paste) r.pasteObject()
        else if (k === keys.plus || k === '=') zoomBy(r, 1)
        else if (k === keys.minus) zoomBy(r, -1)
        else if (k === keys.fit) {
          if (r.sheetScale) r.zoomSheet()
          else if (r.flow) r.setReading({ ...r.reading, size: 21 })
          else r.zoom('page')
        } else return
      } else if (e.altKey && e.code.startsWith('Digit')) {
        const p = r.presets.filter((x) => x.favorite)[Number(e.code.slice(5)) - 1]
        if (p) r.takePreset(p)
      } else if (k === 'escape') {
        if (r.presentation || r.focus) normal()
        else {
          r.edit('')
          r.choose('read')
          r.setClip(null)
          r.setText(null)
          getSelection()?.removeAllRanges()
        }
      } else if (k === ' ') {
        if ((e.target as HTMLElement)?.closest('.editionSwitch')) return
        r.hold(true)
      } else if (k === 'arrowright' || k === 'pagedown') r.step(v.rtl ? -1 : 1)
      else if (k === 'arrowleft' || k === 'pageup') r.step(v.rtl ? 1 : -1)
      else if (k === 'home') r.go(r.pages[0])
      else if (k === 'end') r.go(r.pages.at(-1)!)
      else if ((k === 'delete' || k === 'backspace') && r.object) void r.remove(r.object)
      else return
      e.preventDefault()
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === ' ') r.hold(false)
    }
    const blur = () => r.hold(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  })
  useEffect(() => {
    if (!r.presentation || !r.seconds) return
    const t = setTimeout(() => {
      if (r.v.page === r.pages.at(-1)) r.timer(0)
      else r.step(1)
    }, r.seconds * 1000)
    return () => clearTimeout(t)
  }, [r.presentation, r.seconds, r.v.page])
  // Wait for the saved page, sheets and stickers before accepting the first action.
  if (r.loadingSelection)
    return (
      <div role="status" className="busy">
        Buchstelle öffnen …
      </div>
    )
  const hidden = r.focus || r.presentation
  return (
    <div
      className={'reader ' + (tablet ? 'tablet ' : '') + (hidden ? 'focused' : '')}
      style={deskStyle(bookBackground(v, r.desk.mode) ?? r.desk.pattern)}
    >
      {!hidden && (
        <>
          <header className="mainbar strip">
            <Btn
              label="Seitenleiste"
              icon={PanelLeft}
              active={v.side}
              onClick={() => update({ side: !v.side })}
            />
            <Btn label="Bibliothek" icon={Library} onClick={r.home} />
            <BookTabs r={r} />
            {!r.sheetScale && <EditionSwitch r={r} />}
            <i />
            <Btn
              icon={BookOpen}
              label="Lesen"
              active={!r.flow && !v.drawing && !r.sheetPane && v.layout !== 'grid'}
              onClick={() => {
                r.showFlow(false)
                r.openSheet()
                r.choose('read')
                update({ drawing: false, ...(v.layout === 'grid' ? { layout: 'single' } : {}) })
              }}
            >
              <span>Lesen</span>
            </Btn>
            <Btn
              icon={BookOpenText}
              label="Lesetext"
              aria-description="Zwischen Lesetext und Buchseite wechseln"
              active={r.flow}
              onClick={() => r.showFlow(!r.flow)}
            >
              <span>Lesetext</span>
            </Btn>
            <Btn
              icon={PenLine}
              label="Bearbeiten"
              aria-description="Zeichenwerkzeuge ein- oder ausblenden"
              aria-expanded={v.drawing}
              active={v.drawing}
              onClick={() => {
                r.showFlow(false)
                if (v.drawing) r.choose('read')
                update({ drawing: !v.drawing })
              }}
            >
              <span>Bearbeiten</span>
            </Btn>
            <Btn
              icon={LayoutGrid}
              label="Überblick"
              active={v.layout === 'grid'}
              onClick={() => r.setLayout(v.layout === 'grid' ? 'single' : 'grid')}
            />
            <i />
            <Btn
              icon={Bookmark}
              label={r.pageBookmarks.length ? 'Lesezeichen entfernen' : 'Lesezeichen hinzufügen'}
              aria-description={
                r.pageBookmarks.length ? 'Lesezeichen umbenennen oder entfernen' : undefined
              }
              className="bookmarkToggle"
              active={!!r.pageBookmarks.length}
              onClick={() => r.bookmark(true)}
            />
            <Btn
              icon={NotebookPen}
              label="Notizblatt"
              aria-description={
                r.sheetPane
                  ? 'Notizblatt schließen'
                  : 'Notizblatt zur aktuellen Buchseite öffnen oder anlegen'
              }
              aria-expanded={r.sheetPane}
              active={r.sheetPane}
              onClick={r.toggleSheet}
            />
            <Btn icon={Search} label="Suchen" onClick={() => r.panel('search')} />
            <Btn
              icon={Scan}
              label="Scananzeige"
              onClick={() => {
                r.showFlow(false)
                dialog('scan')
              }}
            >
              <span>Scan</span>
            </Btn>
            <Btn
              icon={View}
              label="Ansicht"
              onClick={() => {
                r.showFlow(false)
                dialog('view')
              }}
            />
            <Btn icon={Printer} label="Drucken und Export" onClick={() => dialog('print')} />
            <Btn icon={MoreHorizontal} label="Menü" onClick={() => dialog('more')} />
          </header>
          {r.flow && <ReadingControls r={r} />}
          {v.drawing && !tablet && <Toolbar r={r} />}
          {(r.collection || v.layout === 'grid') && (
            <div className="subbar strip">
              {r.collection && (
                <Btn icon={Layers} onClick={() => r.useCollection()}>
                  {r.collection.name} · Zum Original
                </Btn>
              )}
              {v.layout === 'grid' && (
                <>
                  <Slider
                    label="Spalten"
                    original={fresh(innerWidth, tablet).cols}
                    min={1}
                    max={8}
                    value={v.cols}
                    set={(cols) => update({ cols })}
                  />
                  {r.draft ? (
                    <small>{r.checked.length} für die Sammlung ausgewählt</small>
                  ) : (
                    <Btn icon={Plus} onClick={() => r.newCollection()}>
                      {r.checked.length} ausgewählt · Sammlung
                    </Btn>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      <div className="desk">
        <div className="readingArea">
          <div className={'bookColumns' + (r.draft && !hidden ? ' withCollection' : '')}>
            {v.side &&
              !hidden &&
              (v.panel === 'directory' ? (
                <DirectoryPanel
                  key={r.book.id}
                  r={r}
                  book={r.book}
                  pdf={r.pdf}
                  config={r.pdfLayers.config}
                  hint={r.systematicPage}
                  status={
                    r.searchStatus ||
                    (r.progress.active ? 'Index · ' + r.progress.done + ' / ' + r.book.count : '')
                  }
                  back={() => r.panel(previous.current)}
                />
              ) : (
                <Sidebar r={r} />
              ))}
            {r.draft && !hidden && <CollectionPane r={r} />}
            {r.flow ? <ReadingText key={v.page} r={r} /> : <Document r={r} />}
          </div>
          {r.sheetPane && !hidden && (
            <div
              className="sheetSlot"
              style={
                { width: v.sheetWidth, '--sheet-height': v.sheetHeightPercent + '%' } as CSSProperties
              }
            >
              <SheetPane r={r} key={r.sheet?.id} />
            </div>
          )}
        </div>
        <CommentPane r={r} />
      </div>
      {v.controls && !hidden && <Footer r={r} />}
      {v.drawing && tablet && !hidden && <Toolbar r={r} />}
      {hidden && (
        <div className="context floating row">
          <EditionSwitch r={r} />
          <Btn icon={ChevronLeft} label="Zurück" onClick={() => r.step(-1)} />
          {r.printed(v.page)}
          <Btn icon={ChevronRight} label="Weiter" onClick={() => r.step(1)} />
          {r.presentation && (
            <Btn
              label="Automatik"
              icon={r.seconds ? Pause : Play}
              onClick={() => r.timer(r.seconds ? 0 : 5)}
            />
          )}
          <Btn icon={X} onClick={normal}>
            Beenden
          </Btn>
        </div>
      )}
      {!hidden && <Context r={r} />}
      {r.inkSelection && <InkDialog r={r} selection={r.inkSelection} />}
      {modal === 'selection' && <ToolsMenu r={r} />}
      {modal === 'styles' && <Styles r={r} />}
      {modal === 'view' && <ViewDialog r={r} />}
      {modal === 'scan' && (
        <Modal title="Scananzeige" close={close}>
          <div className="form scanForm">
            <ScanControls r={r} />
            <Btn className="primary" icon={Check} onClick={close}>
              Fertig
            </Btn>
          </div>
        </Modal>
      )}
      {modal === 'bookmark' && (
        <BookmarkRemoval
          bookmarks={r.bookmarks}
          ids={r.bookmarkIds}
          printed={r.printed}
          close={close}
          rename={(b) => r.commit([b])}
          remove={r.remove}
        />
      )}
      {modal === 'deleteSheet' && (
        <Modal title="Notizblatt löschen?" close={close}>
          <div className="form">
            {r.sheetToDelete ? (
              <>
                <strong className="itemName">{r.sheetToDelete.name}</strong>
                <div>
                  Der Text, die Zeichnungen und die Sticker auf diesem Blatt werden gelöscht. Die
                  Buchseite und andere Notizblätter bleiben erhalten.
                </div>
              </>
            ) : (
              <p>Dieses Notizblatt wurde bereits gelöscht.</p>
            )}
            <div className="row wrap">
              <Btn onClick={close}>Abbrechen</Btn>
              <i />
              <Btn
                className="primary"
                icon={Trash2}
                disabled={!r.sheetToDelete}
                onClick={() => void r.deleteSheet().then(close).catch(alertError)}
              >
                Ja, löschen
              </Btn>
            </div>
          </div>
        </Modal>
      )}
      {modal === 'toc' && <TocDialog r={r} />}
      {modal === 'contentsTarget' && <ContentsTarget r={r} />}
      {modal === 'labels' && <LabelDialog r={r} />}
      {modal === 'ocr' && <OCR r={r} />}
      {modal === 'print' && <PrintDialog r={r} />}
      {modal === 'speak' && <Speech r={r} />}
      {modal === 'document' && (
        <Modal title="Dokumenteigenschaften" close={close}>
          <div className="form">
            <label>
              Bibliothekstitel
              <input
                defaultValue={r.book.title}
                onBlur={(e) => {
                  const title = e.target.value.trim()
                  if (title && title !== r.book.title) void renameBook(r.book, title).catch(alertError)
                }}
              />
            </label>
            <p>
              {r.book.author || 'Autor unbekannt'} · {r.book.count} Seiten ·{' '}
              {(r.book.size / 1048576).toFixed(2)} MB
            </p>
            <Btn onClick={() => dialog('labels')}>Seitennummerierung</Btn>
          </div>
        </Modal>
      )}
      {modal === 'more' && (
        <Modal title={r.book.title} close={close}>
          <div className="menu">
            <Btn
              icon={FolderOpen}
              kbd={'⌘' + keys.open}
              onClick={() => {
                close()
                r.openFile()
              }}
            >
              PDF öffnen
            </Btn>
            <Btn
              icon={Files}
              onClick={() => {
                close()
                r.tabs()
              }}
            >
              Dokumente & Verlauf
            </Btn>
            <Btn
              icon={Save}
              kbd={'⌘' + keys.save}
              onClick={() => {
                close()
                void store()
              }}
            >
              Lokal speichern
            </Btn>
            <Btn icon={Printer} kbd={'⌘' + keys.print} onClick={() => dialog('print')}>
              Speichern unter / Drucken
            </Btn>
            <Btn
              icon={Archive}
              onClick={() => {
                close()
                void r
                  .local()
                  .then(() => r.backup())
                  .catch(alertError)
              }}
            >
              ZIP-Sicherung
            </Btn>
            <Btn
              icon={ImageDown}
              onClick={async () => {
                const p = await r.pdf.getPage(v.page)
                await output(
                  await png(await raster(p, 2, r.pdfLayers.config)),
                  'Seite-' + v.page + '.png',
                )
              }}
            >
              Originalseite als PNG
            </Btn>
            <Btn icon={FileText} onClick={() => dialog('document')}>
              Eigenschaften
            </Btn>
            <Btn icon={ScanText} onClick={() => dialog('ocr')}>
              Lokale OCR
            </Btn>
            <Btn icon={Search} kbd={'⌘' + keys.search} onClick={() => r.panel('search')}>
              Buch durchsuchen
            </Btn>
            <Btn
              icon={ArrowRight}
              kbd={'⌘' + keys.next}
              onClick={() => {
                close()
                r.gotoHit(r.hit + 1)
              }}
            >
              Nächster Treffer
            </Btn>
            <Btn icon={PenLine} onClick={() => dialog('selection')}>
              Werkzeuge & Auswahl
            </Btn>
            <Btn
              icon={Bookmark}
              kbd={'⌘' + keys.bookmark}
              onClick={() => {
                close()
                void r.bookmark(true)
              }}
            >
              Lesezeichen
            </Btn>
            <Btn icon={Volume2} onClick={() => dialog('speak')}>
              Vorlesen
            </Btn>
            <Btn icon={View} onClick={() => dialog('view')}>
              Ansicht
            </Btn>
            <Btn
              icon={Undo2}
              kbd={'⌘' + keys.undo}
              onClick={() => {
                close()
                void r.revert()
              }}
            >
              Rückgängig
            </Btn>
            <Btn
              icon={Redo2}
              kbd={'⇧⌘' + keys.undo}
              onClick={() => {
                close()
                void r.revert(false)
              }}
            >
              Wiederholen
            </Btn>
            <Btn
              icon={Cloud}
              onClick={() => {
                close()
                r.cloud()
              }}
            >
              Google Drive
            </Btn>
            <Btn
              icon={Settings}
              onClick={() => {
                close()
                r.settings()
              }}
            >
              Einstellungen
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  )
}
function zoomBy(r: Workspace, step: number) {
  if (r.sheetScale) r.zoomSheet(r.sheetScale + (step * sheetZoomRange.step) / 100)
  else if (r.flow) r.setReading({ ...r.reading, size: clamp(r.reading.size + step, 13, 48) })
  else r.zoom(r.scale * 1.15 ** step)
}
function SheetZoom({ r, percent }: { r: Workspace; percent: number }) {
  const { min, max } = sheetZoomRange
  return (
    <div className="sheetZoom" role="group" aria-label="Zoom für das Notizblatt">
      <span>
        <NotebookPen size={16} aria-hidden="true" />
        Notizblatt
      </span>
      <Btn
        icon={Minus}
        label="Notizblatt herauszoomen"
        disabled={percent <= min}
        onClick={() => zoomBy(r, -1)}
      />
      <input
        type="range"
        min={min}
        max={max}
        value={percent}
        aria-label="Notizblatt-Zoom"
        aria-valuetext={percent + ' %'}
        onChange={(e) => r.zoomSheet(e.currentTarget.valueAsNumber / 100)}
      />
      <Btn
        icon={Plus}
        label="Notizblatt heranzoomen"
        disabled={percent >= max}
        onClick={() => zoomBy(r, 1)}
      />
      <Btn label="Notizblatt-Zoom zurücksetzen" icon={RotateCcw} onClick={() => r.zoomSheet()}>
        {percent} %
      </Btn>
    </div>
  )
}
function ContentsTarget({ r }: { r: Workspace }) {
  const [input, set] = useState(String(r.systematicPage ?? r.contentsPage ?? ''))
  const page = Number(input)
  return (
    <Modal title="Systematisches Inhaltsverzeichnis" close={() => r.dialog('')}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          void r
            .saveDirectory({ systematicPage: page })
            .then(() => r.goToContents(page))
            .catch(alertError)
        }}
      >
        <p>
          {r.contentsPage
            ? '„Inhaltsverzeichnis“ führt in diesem Buch zu PDF-Seite ' + r.contentsPage + '.'
            : r.progress.active
              ? 'Die Texterfassung läuft noch. Du kannst das Ziel auch selbst festlegen.'
              : 'Die Überschrift wurde nicht gefunden. Gib die erste PDF-Seite des Verzeichnisses an oder nutze bei einem Scan die lokale OCR.'}
        </p>
        <div className="row wrap">
          <label className="row">
            PDF-Seite
            <input
              className="num"
              type="number"
              min={1}
              max={r.book.count}
              required
              value={input}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <Btn onClick={() => set(String(r.v.page))}>Aktuelle Seite · {r.v.page}</Btn>
        </div>
        <div className="row wrap">
          {r.systematicPage ? (
            <Btn
              icon={RotateCcw}
              onClick={() =>
                void r
                  .saveDirectory({ systematicPage: undefined })
                  .then(() => r.dialog(''))
                  .catch(alertError)
              }
            >
              Automatisch erkennen
            </Btn>
          ) : r.contentsPage ? (
            <Btn onClick={() => r.goToContents()}>Erkanntes Ziel öffnen</Btn>
          ) : null}
          <i />
          <Btn
            type="submit"
            className="primary"
            disabled={!Number.isInteger(page) || page < 1 || page > r.book.count}
          >
            Speichern & öffnen
          </Btn>
        </div>
      </form>
    </Modal>
  )
}
function Footer({ r }: { r: Workspace }) {
  const { v } = r
  const [input, set] = useState<string>()
  const val = input ?? r.printed(v.page)
  function jump() {
    const p = r.lookup(val) || Number(val)
    if (p >= 1 && p <= r.book.count) r.go(p)
    else {
      set(r.printed(v.page))
      r.notice('Seite nicht gefunden.')
    }
  }
  return (
    <footer className="strip">
      <Btn icon={Cloud} label={r.status} onClick={r.cloud}>
        <span>{r.status}</span>
      </Btn>
      {(r.progress.active || r.progress.scans > 0 || v.paused) && (
        <Btn icon={ScanText} onClick={() => r.dialog('ocr')}>
          {r.progress.active ? r.progress.done + '/' + r.book.count : 'OCR'}
        </Btn>
      )}
      <i />
      <Btn icon={ArrowLeft} label="Zurück im Verlauf" onClick={() => r.history(true)} />
      <Btn icon={ArrowRight} label="Vor im Verlauf" onClick={() => r.history(false)} />
      <b className="split" />
      <Btn icon={ChevronsLeft} label="Anfang" onClick={() => r.go(r.pages[0])} />
      <Btn icon={ChevronLeft} label="Vorherige Seite" onClick={() => r.step(-1)} />
      <input
        aria-label="Buchseite"
        onBlur={() => set(undefined)}
        value={val}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            jump()
            e.currentTarget.blur()
          }
        }}
      />
      <small>
        PDF {v.page} / {r.book.count}
      </small>
      <Btn icon={ChevronRight} label="Nächste Seite" onClick={() => r.step(1)} />
      <Btn icon={ChevronsRight} label="Ende" onClick={() => r.go(r.pages.at(-1)!)} />
      <Btn
        className="contentsJump"
        icon={ListTree}
        label="Inhaltsverzeichnis"
        onClick={() => r.goToContents()}
      >
        <span>Inhaltsverzeichnis</span>
      </Btn>
      <i />
      {r.sheetScale ? (
        <SheetZoom r={r} percent={Math.round(r.sheetScale * 100)} />
      ) : (
        <>
          <Btn label="Verkleinern" icon={Minus} onClick={() => zoomBy(r, -1)} />
          {r.flow ? (
            <output>{r.reading.size} px</output>
          ) : (
            <Btn label="Zoom" onClick={() => r.dialog('view')}>
              {Math.round(r.scale * 100)} %
            </Btn>
          )}
          <Btn label="Vergrößern" icon={Plus} onClick={() => zoomBy(r, 1)} />
        </>
      )}
    </footer>
  )
}
function ScanHint() {
  return (
    <p className="scanHint">
      OCR macht den Scan durchsuchbar. Du kannst Text auswählen und markieren. Das Schriftbild der
      Originalseite bleibt erhalten. Unter „Lesetext“ kannst du die Schrift zum Lesen ändern.
    </p>
  )
}
function ScanControls({ r }: { r: Workspace }) {
  const { v, update } = r
  const original = scanDefaults()
  const fitted = r.sheetPane && !r.zoomPastFit && typeof v.zoom === 'number' && r.scale < v.zoom
  const turn = (d: number) => update({ rotate: (v.rotate + d + 360) % 360 })
  return (
    <>
      <BookDesk r={r} />
      <Field
        label="Zoom"
        original={original.zoom}
        options={{
          width: fitted ? 'Seitenbreite · ' + Math.round(r.scale * 100) + ' %' : 'Seitenbreite',
          page: 'Ganze Seite',
          auto: 'Automatisch',
          '1': '100 %',
          ...(typeof v.zoom === 'number' && v.zoom !== 1
            ? { [v.zoom]: Math.round(v.zoom * 100) + ' %' }
            : {}),
        }}
        value={fitted ? 'width' : String(v.zoom)}
        set={(z) => r.zoom(+z || (z as ViewData['zoom']))}
      />
      <div className="row wrap">
        <Btn icon={RotateCcw} label="Links drehen" onClick={() => turn(-90)} />
        <Btn onClick={() => update({ rotate: 0 })}>{v.rotate}° · Zurücksetzen</Btn>
        <Btn label="Rechts drehen" icon={RotateCw} onClick={() => turn(90)} />
      </div>
      <Field
        label="Randbeschnitt"
        original={original.crop}
        options={{ off: 'Aus', auto: 'Automatisch', manual: 'Manuell' }}
        value={v.crop}
        set={(crop) => update({ crop: crop as ViewData['crop'] })}
      />
      {v.crop === 'manual' &&
        v.edges.map((a, i) => (
          <Slider
            key={i}
            label={['Links %', 'Oben %', 'Rechts %', 'Unten %'][i]}
            original={original.edges[i]}
            value={a}
            max={45}
            set={(n) => update({ edges: v.edges.map((e, j) => (i === j ? n : e)) })}
          />
        ))}
      <div className="row scanModes">
        <Btn icon={Sun} active={v.filter === 'Original'} onClick={() => update({ filter: 'Original' })}>
          Hell
        </Btn>
        <Btn icon={Moon} active={v.filter === 'Dunkel'} onClick={() => update({ filter: 'Dunkel' })}>
          Dunkel
        </Btn>
      </div>
      <Slider
        label="Helligkeit %"
        original={original.brightness}
        min={50}
        max={150}
        value={v.brightness}
        set={(brightness) => update({ brightness })}
      />
      <Slider
        label="Kontrast %"
        original={original.contrast}
        min={50}
        max={200}
        value={v.contrast}
        set={(contrast) => update({ contrast })}
      />
      <Field
        label="Lesefilter"
        original={original.filter}
        value={v.filter}
        options={Object.keys(filters)}
        set={(filter) => update({ filter })}
      />
      {v.filter === 'Eigene' && (
        <div className="colorFields">
          <ColorField
            label="Papier"
            original={original.light}
            value={v.light}
            set={(light) => update({ light })}
          />
          <ColorField
            label="Text"
            original={original.dark}
            value={v.dark}
            set={(dark) => update({ dark })}
          />
        </div>
      )}
      <Btn icon={RotateCcw} onClick={() => update({ ...original, ...changeBackground(v, r.desk.mode) })}>
        Originaldarstellung
      </Btn>

      <ScanHint />
      <Btn icon={ScanText} onClick={() => r.dialog('ocr')}>
        Texterkennung öffnen
      </Btn>
    </>
  )
}
function ViewDialog({ r }: { r: Workspace }) {
  const { v, update } = r
  const original = fresh(innerWidth - (v.side ? v.sideWidth : 0), tablet)
  const close = () => r.dialog('')
  return (
    <Modal title="Ansicht" close={close}>
      <div className="form">
        <Reset
          label="Ansicht"
          reset={() => {
            const { layout, manual, gap, cols, rtl, continuous, links, bars, controls, layers } =
              original
            r.scrollSpeed(0)
            r.timer(0)
            update({
              ...scanDefaults(),
              ...changeBackground(v, r.desk.mode),
              layout,
              manual,
              gap,
              cols,
              rtl,
              continuous,
              links,
              bars,
              controls,
              layers,
            })
          }}
        />
        <Field
          label="Layout"
          value={v.layout}
          original={original.layout}
          options={layouts}
          set={(layout) => update({ layout: layout as Layout, manual: true })}
        />
        <Toggle
          label="Durchgehend scrollen"
          original={original.continuous}
          on={v.continuous}
          set={(continuous) => update({ continuous })}
        />
        <Slider
          label="Seitenabstand"
          original={original.gap}
          value={v.gap}
          max={60}
          set={(gap) => update({ gap })}
        />
        <Toggle
          label="Rechts nach links"
          original={original.rtl}
          on={v.rtl}
          set={(rtl) => update({ rtl })}
        />
        <ScanControls r={r} />
        <Toggle
          label="Links hervorheben"
          original={original.links}
          on={v.links}
          set={(links) => update({ links })}
        />
        {r.pdfLayers.groups.map((g) => (
          <Toggle
            key={g.id}
            label={'Ebene · ' + g.name}
            on={g.visible}
            set={(visible) => r.pdfLayers.setVisible([g], visible)}
          />
        ))}
        <Toggle
          label="Scrollleisten"
          original={original.bars}
          on={v.bars}
          set={(bars) => update({ bars })}
        />
        <Toggle
          label="Seitensteuerung"
          original={original.controls}
          on={v.controls}
          set={(controls) => update({ controls })}
        />
        <Slider label="Automatisch scrollen · px/s" original={0} value={r.speed} set={r.scrollSpeed} />
        <Slider
          label="Präsentation · Sekunden (0 manuell)"
          original={0}
          value={r.seconds}
          max={60}
          set={r.timer}
        />
        <div className="row wrap">
          <Btn
            icon={Expand}
            onClick={() => {
              close()
              if (document.fullscreenElement) document.exitFullscreen()
              else if (android) void call('fullscreen')
              else void document.documentElement.requestFullscreen()
            }}
          >
            Vollbild
          </Btn>
          <Btn
            icon={Focus}
            onClick={() => {
              close()
              r.setFocus(true)
            }}
          >
            Fokus
          </Btn>
          <Btn
            icon={Presentation}
            onClick={() => {
              close()
              r.present(true)
            }}
          >
            Präsentation
          </Btn>
        </div>
        <Btn className="primary" icon={Check} onClick={close}>
          Fertig
        </Btn>
      </div>
    </Modal>
  )
}
function OCR({ r }: { r: Workspace }) {
  const { v, update, progress: p } = r
  return (
    <Modal title="Text und lokale OCR" close={() => r.dialog('')}>
      <div className="form">
        <p>
          {r.book.scan ? 'Das Buch scheint ein Bildscan zu sein. ' : ''}
          {p.done} von {r.book.count} Seiten geprüft. {p.scans} ohne eingebetteten Text.{' '}
          {p.active ? 'In Arbeit · PDF-Seite ' + p.page : v.paused ? 'Pausiert' : ''}
        </p>
        <ScanHint />
        <progress max={r.book.count} value={p.done} />
        <Field
          label="Sprache"
          value={v.language}
          options={{ 'deu+eng': 'Deutsch und Englisch', deu: 'Deutsch', eng: 'Englisch' }}
          set={(language) => update({ language })}
        />
        <Btn
          className="primary"
          onClick={() => {
            update({ autoOCR: true, paused: false })
            r.dialog('')
          }}
        >
          Fehlende Texte erkennen
        </Btn>
        <Btn
          onClick={() => {
            r.force(v.page)
            r.dialog('')
          }}
        >
          Aktuelle Seite neu erkennen
        </Btn>
        <Btn onClick={() => update({ paused: !v.paused })}>
          {v.paused ? 'Fortsetzen' : 'Nach dieser Seite pausieren'}
        </Btn>
        <Btn
          onClick={() => {
            update({ autoOCR: false, paused: true })
            r.force(0)
          }}
        >
          Abbrechen und Ergebnisse behalten
        </Btn>
        <Btn
          onClick={() => {
            r.choose('ocr')
            r.dialog('')
          }}
        >
          OCR-Bereich auswählen
        </Btn>
      </div>
    </Modal>
  )
}
function Speech({ r }: { r: Workspace }) {
  const [voice, set] = usePref('voice', 'System'),
    [list, voices] = useState<string[]>([])
  useEffect(() => {
    if (android) call('voices').then((s) => voices(JSON.parse(s)))
    else
      voices(
        window.speechSynthesis
          ?.getVoices()
          .filter((v) => v.localService)
          .map((v) => v.name) || [],
      )
  }, [])
  const speak = async (all: boolean) =>
    readAloud(
      await r.allText(all ? r.pages.slice(r.pages.indexOf(r.v.page)) : [r.v.page], all ? r.v.y : 0),
      voice === 'System' ? '' : voice,
    )
  return (
    <Modal title="Vorlesen" close={() => r.dialog('')}>
      <div className="form">
        <Field label="Stimme" value={voice} set={set} options={['System', ...new Set(list)]} />
        {r.selectedText && <Btn onClick={() => readAloud(r.selectedText!.text, voice)}>Auswahl</Btn>}
        <Btn onClick={() => speak(false)}>Aktuelle Seite</Btn>
        <Btn onClick={() => speak(true)}>Ab aktueller Position</Btn>
        <div className="row wrap">
          <Btn icon={Pause} onClick={() => speech('pause')}>
            Pause
          </Btn>
          <Btn icon={Play} onClick={() => speech('resume')}>
            Weiter
          </Btn>
          <Btn icon={Square} onClick={() => speech('cancel')}>
            Stopp
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
