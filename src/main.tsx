import { createRoot } from 'react-dom/client'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Library,
  Layers,
  Bookmark,
  NotebookPen,
  Cloud,
  Settings,
  Plus,
  ArchiveRestore,
  ShieldCheck,
  Trash2,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  BookPlus,
  History,
  X,
  FileUp,
  FileDown,
  FolderOpen,
  ChevronRight,
  Monitor,
  FileText,
} from 'lucide-react'
import { FilterSearch } from './FilterSearch'
import { contains, emptyFilter } from './searchTerms'
import { BookmarkRemoval } from './BookmarkRemoval'
import { BookTrash } from './BookTrash'
import { Backups, useBackups } from './BackupDialog'
import { BookExtension } from './BookExtension'
import { fileId, pageAnchor, pageNumber } from './pageOrder'
import { activeFile } from './books'
import { db, save, items, displayHeads, current, valueOf, type Local, type Revision } from './db'
import {
  type Book,
  type Item,
  type View,
  type Collection,
  type Bookmark as BookmarkData,
  type Sheet,
  bookmarkOrder,
  fresh,
  scanDefaults,
  sheetDefaults,
} from './model'
import { importPDF, loadPDF, type PDF } from './pdf'
import { Reader, KeySettings } from './Reader'
import { DefaultDesk, deskStyle } from './DeskPicker'
import { bookBackground, defaultPatterns, readPatterns, type Desk } from './desks'
import { SectionArt } from './SectionArt'
import { SheetCollections } from './SheetCollections'
import { collectionCount, CollectionExport, SheetExport } from './CollectionExport'
import { deleteCollection, sheetOrder } from './collectionNotes'
import {
  Btn,
  Bow,
  Wordmark,
  Modal,
  usePref,
  Check,
  Slider,
  FontField,
  Reset,
  failure,
  alertError,
} from './ui'
import { tablet, APP, output } from './native'
import { archive, restore } from './archive'
import { DriveDialog, useSync } from './DriveDialog'
import { version } from '../package.json'
import '@fontsource/lora/latin-700-italic.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/noto-sans-georgian/georgian-700.css'
import '@fontsource/noto-sans-symbols-2/symbols-400.css'
import '@fontsource/lora/latin-500.css'
import '@fontsource/lora/latin-400.css'
import '@fontsource/playfair-display/latin-400.css'
import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource/dancing-script/latin-400.css'
import '@fontsource/caveat/latin-400.css'
import '@fontsource/lora/latin-400-italic.css'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import './app.css'
const testBuild = document.querySelector<HTMLMetaElement>('meta[name="android-test-build"]')?.content
type Session = { id: string; file: string; pdf: PDF; initial: View }
const navigation = {
  Bibliothek: Library,
  Sammlungen: Layers,
  Lesezeichen: Bookmark,
  Notizen: NotebookPen,
  'Notizen als PDF': FileDown,
  'Buch erweitern': BookPlus,
}
function LibraryArt() {
  return <img className="books" src="/birds/library.png" alt="" />
}
function App() {
  const library =
    useLiveQuery(async () =>
      items<Book>(await db.heads.where('kind').equals('book').toArray(), 'book'),
    ) || []
  const books = library.filter((b) => !b.trashedAt)
  const trash = library.filter((b) => b.trashedAt)
  const [deleting, confirmDelete] = useState<Item<Book>>()
  const views = useLiveQuery(() => db.views.toArray()) || []
  const [tabs, changeTabs] = usePref<string[]>('open-tabs', []),
    [closed, remember] = usePref<string[]>('closed', [])
  const [dark, theme] = usePref('dark', false),
    [reduced, motion] = usePref('motion', false)
  const [patterns, setPatterns] = usePref('desk-patterns', defaultPatterns, readPatterns)
  const mode = dark ? 'dark' : 'light'
  const desk: Desk = {
    mode,
    color: dark ? '#3b302e' : scanDefaults().bg,
    pattern: patterns[mode],
  }
  const [noteSize, setSize] = usePref('noteSize', sheetDefaults.size)
  const [noteFont, setFont] = usePref('noteFont', sheetDefaults.font)
  const [active, session] = useState<Session>(),
    [nav, navigate] = useState<keyof typeof navigation>('Bibliothek')
  const [shelfBook, chooseBook] = useState('')
  const chosenBook = books.find((b) => b.id === shelfBook)
  function showShelf(id = '') {
    chooseBook(id)
    search(emptyFilter)
  }
  const [bookmark, confirmBookmark] = useState<{ id: string; book: string }>()
  const [collectionToDelete, confirmCollection] = useState<Revision>()
  const [assignment, assign] = useState<{ book: Item<Book>; sheet: Item<Sheet> }>()
  const [modal, dialog] = useState(''),
    [msg, notice] = useState(''),
    [busy, wait] = useState(''),
    [filter, search] = useState(emptyFilter)
  const backups = useBackups()
  const sync = useSync(),
    pick = useRef<HTMLInputElement>(null),
    zip = useRef<HTMLInputElement>(null),
    target = useRef('')
  const seq = useRef(0)
  const book = books.find((b) => b.id === active?.id && fileId(b) === active.file)
  const extending = nav === 'Buch erweitern'
  const history = closed.filter((id) => books.some((b) => b.id === id))
  useEffect(() => {
    if (active && !book) {
      home()
      notice('Der Buchstand hat sich geändert. Öffne das Buch erneut in der Bibliothek.')
    }
  }, [active, book])
  const sorted = [...books].sort(
    (a, b) =>
      (views.find((v) => v.id === b.id)?.visited || 0) -
      (views.find((v) => v.id === a.id)?.visited || 0),
  )
  const [last] = sorted
  const close = () => dialog('')
  const list = tabs.flatMap((id) => books.filter((b) => b.id === id))
  function choose(title = '') {
    target.current = title
    pick.current?.click()
  }
  async function open(id: string, patch: Partial<View> = {}) {
    close()
    if (active?.id === id && !Object.keys(patch).length) return
    const token = ++seq.current
    const data = current(await db.heads.get(id))
    if (data?.kind !== 'book' || data.trashedAt)
      throw Error('Das Original fehlt. Drive-Abgleich oder Wiederherstellung prüfen.')
    const item = { ...data, id }
    const file = await activeFile(item)
    const local = await db.views.get(id)
    const view = local ? { ...local, page: pageNumber(data, local.page) || 1 } : undefined
    const pos = await db.heads.get(id + ':pos')
    const saved = current(pos, data),
      useRemote =
        saved?.kind === 'position' && saved.page > 0 && (!view || pos!.versions[0].time > view.visited)
    const defaults = fresh(innerWidth - (tablet ? 0 : 260), tablet, !!data.outline.length)
    const initial = {
      ...defaults,
      ...view,
      // Older versions automatically saved a spread on wide screens.
      layout: view?.manual ? view.layout : defaults.layout,
      ...(useRemote
        ? { page: saved.page, y: saved.y, ...(saved.page !== view?.page ? { collection: '' } : {}) }
        : {}),
      ...patch,
      visited: Date.now(),
    }
    const pdf = await loadPDF(file)
    if (token !== seq.current) {
      await pdf.loadingTask.destroy()
      return
    }
    await db.views.put({ ...initial, page: pageAnchor(data, initial.page), id })
    session({ id, file: fileId(item), pdf, initial })
    changeTabs((old) => (old.includes(id) ? old : [...old, id]))
    remember((a) => a.filter((i) => i !== id))
    if (data.scan && !view)
      notice('Bildscan erkannt. Über „OCR“ kannst du die Seiten lokal durchsuchbar machen.')
  }
  function home() {
    seq.current++
    session(undefined)
    showShelf()
    navigate('Bibliothek')
  }
  function removeTab(id: string) {
    const rest = list.map((t) => t.id).filter((t) => t !== id)
    changeTabs(rest)
    remember((a) => [id, ...a.filter((t) => t !== id)].slice(0, 10))
    if (active?.id === id) {
      if (rest.length) void open(rest.at(-1)!)
      else home()
    }
  }
  useEffect(
    () => () => {
      if (active) void active.pdf.loadingTask.destroy().catch(() => {})
    },
    [active],
  )
  async function take(f: File, restoreZip = false) {
    wait(restoreZip ? 'Sicherung prüfen …' : 'PDF öffnen …')
    try {
      const title = target.current || (/^vsv[\s._-]*vak(?:\b|_)/i.test(f.name) ? 'VSV VAk' : '')
      const id = restoreZip ? await restore(f, wait) : await importPDF(f, title, wait)
      await open(id)
      if (restoreZip) notice('Sicherung wiederhergestellt.')
    } catch (e) {
      dialog('Fehler')
      notice(failure(e))
    } finally {
      wait('')
    }
  }
  async function removeCollection(target: Revision) {
    if (busy) return
    wait('Sammlung wird gelöscht …')
    try {
      await deleteCollection(target)
      notice('Sammlung gelöscht.')
    } catch (e) {
      alertError(e)
    } finally {
      confirmCollection(undefined)
      wait('')
    }
  }
  async function backup() {
    if (!book) return
    window.dispatchEvent(new Event('flush'))
    wait('Sicherung erstellen …')
    try {
      await output(await archive(book.id, wait), book.title + '.zip')
    } finally {
      wait('')
    }
  }
  useEffect(() => {
    const error = (e: Event) => {
      const s = (e as CustomEvent).detail
      notice(s)
      dialog('Fehler')
    }
    const rejected = (e: PromiseRejectionEvent) => {
      e.preventDefault()
      alertError(e.reason)
    }
    const key = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement)?.closest('input,textarea,select') ||
        modal ||
        document.querySelector('dialog[open]')
      )
        return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o' && !active) {
        e.preventDefault()
        choose()
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't' && history.length) {
        e.preventDefault()
        void open(history[0])
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('reader-error', error)
    window.addEventListener('unhandledrejection', rejected)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('reader-error', error)
      window.removeEventListener('unhandledrejection', rejected)
    }
  }, [modal, active, closed, library])
  useEffect(() => {
    if (msg && modal !== 'Fehler') {
      const t = setTimeout(() => notice(''), 4800)
      return () => clearTimeout(t)
    }
  }, [msg, modal])
  const [drop, dropping] = useState(false)
  const viewOf = (b: Item<Book>) =>
    pageNumber(b, views.find((v) => v.id === b.id)?.page ?? pageAnchor(b, 1)) || 1
  const progress = (b: Item<Book>) => Math.round((viewOf(b) * 100) / b.count)
  const status = sync.conflicts.length ? sync.conflicts.length + ' Konflikte' : sync.status
  const exporting = nav === 'Notizen als PDF'
  const category = exporting ? 'Sammlungen' : nav
  const exportSheets = useLiveQuery(
    async () =>
      exporting && chosenBook && !active
        ? items<Sheet>(
            displayHeads(
              await db.heads.where('[book+kind]').equals([shelfBook, 'sheet']).toArray(),
              chosenBook,
            ),
            'sheet',
          )
        : [],
    [exporting, shelfBook, !!active, chosenBook?.edition?.file],
  )
  const entries =
    useLiveQuery(
      () =>
        active || nav === 'Bibliothek' || extending
          ? []
          : db.heads
              .where('kind')
              .equals(
                category === 'Lesezeichen'
                  ? 'bookmark'
                  : category === 'Sammlungen'
                    ? 'collection'
                    : 'sheet',
              )
              .toArray(),
      [nav, !!active],
    ) || []
  const counts = new Map<string, number>()
  for (const e of entries) {
    const owner = books.find((b) => b.id === e.book)
    if (owner && current(e, owner)) counts.set(e.book, (counts.get(e.book) || 0) + 1)
  }
  const countTitle = (n: number) =>
    n +
    ' ' +
    (nav === 'Notizen'
      ? n === 1
        ? 'Notizblatt'
        : 'Notizblätter'
      : category === 'Sammlungen' && n === 1
        ? 'Sammlung'
        : category)
  const inBook = displayHeads(
    entries.filter((e) => e.book === chosenBook?.id),
    chosenBook,
  )
  const links =
    nav === 'Lesezeichen'
      ? items<BookmarkData>(inBook, 'bookmark').sort(bookmarkOrder)
      : category === 'Sammlungen'
        ? items<Collection>(inBook, 'collection')
        : items<Sheet>(inBook, 'sheet').sort(sheetOrder)
  const find = (s: string) => contains(s, filter)
  const visibleBooks = sorted.filter((b) => find(b.title))
  const found = links.filter((a) =>
    find(
      [
        a.name,
        chosenBook?.title,
        a.kind === 'collection' ? a.description : a.kind === 'sheet' ? a.text : '',
      ].join(' '),
    ),
  )
  const visibleSheets = nav === 'Notizen' ? found.filter((a) => a.kind === 'sheet') : []
  const extensionView = extending && chosenBook && views.find((v) => v.id === chosenBook.id)
  const background = extensionView ? bookBackground(extensionView, mode) : undefined
  return (
    <div
      className={'app ' + (dark ? 'dark ' : '') + (reduced ? 'reduced ' : '') + (tablet ? 'tablet' : '')}
      style={{ '--desk': desk.color, ...deskStyle(background ?? desk.pattern) } as CSSProperties}
      onDragOver={(e) => {
        if (extending) {
          e.preventDefault()
          return
        }
        if (e.dataTransfer.types.includes('Files') && !active) {
          e.preventDefault()
          dropping(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) dropping(false)
      }}
      onDrop={(e) => {
        if (active) return
        e.preventDefault()
        if (extending) return
        dropping(false)
        const f = e.dataTransfer.files[0]
        target.current = ''
        if (f) void take(f, f.name.endsWith('.zip'))
      }}
    >
      <input
        hidden
        ref={pick}
        aria-label="PDF-Datei"
        type="file"
        accept=".pdf,application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void take(f)
          e.target.value = ''
        }}
      />
      <input
        hidden
        ref={zip}
        aria-label="Sicherungsdatei"
        type="file"
        accept=".zip,application/zip"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void take(f, true)
          e.target.value = ''
        }}
      />
      {active && book ? (
        <div className="work">
          <Reader
            key={active.pdf.loadingTask.docId}
            book={book}
            desk={desk}
            noteFont={noteFont}
            setNoteFont={setFont}
            noteSize={noteSize}
            setNoteSize={setSize}
            pdf={active.pdf}
            initial={active.initial}
            manageSheet={(sheet) => assign({ book, sheet })}
            notice={notice}
            home={home}
            openBooks={list}
            activateBook={open}
            closeBook={removeTab}
            openFile={() => choose()}
            status={status}
            cloud={() => dialog('Drive')}
            settings={() => dialog('Einstellungen')}
            backup={backup}
            tabs={() => dialog('Verlauf')}
          />
        </div>
      ) : (
        <div className="library">
          <nav className="rail">
            <div className="brand">
              <Bow size={46} />
              <h2>
                <Wordmark />
              </h2>
            </div>
            {(Object.keys(navigation) as (keyof typeof navigation)[]).map((k) => (
              <Btn
                key={k}
                label={k}
                icon={navigation[k]}
                active={k === nav}
                onClick={() => {
                  navigate(k)
                  showShelf()
                }}
              >
                <span>{k}</span>
              </Btn>
            ))}
            <i />
            <Btn label="Google Drive" icon={Cloud} onClick={() => dialog('Drive')}>
              <span>Google Drive</span>
            </Btn>
            <Btn label="Einstellungen" icon={Settings} onClick={() => dialog('Einstellungen')}>
              <span>Einstellungen</span>
            </Btn>
          </nav>
          <main key={nav + shelfBook}>
            <div className="shelf">
              <div className="compactBrand">
                <Wordmark />
              </div>
              {testBuild && (
                <div className="buildBar">
                  <span>Private Testansicht</span>
                  <i />
                  <a className="buildLink" download href={testBuild}>
                    Android-APK laden
                  </a>
                </div>
              )}
              <div className="row pageTitle">
                <h1>{nav}</h1>
                <i />
                {nav === 'Bibliothek' && (
                  <Btn
                    label="Sicherungen"
                    active={!!backups.warning}
                    icon={ShieldCheck}
                    onClick={() => dialog('Sicherungen')}
                  />
                )}
                {nav === 'Bibliothek' && (
                  <Btn
                    label="Papierkorb"
                    icon={Trash2}
                    onClick={() => {
                      confirmDelete(undefined)
                      dialog('Papierkorb')
                    }}
                  />
                )}
                {!extending && (
                  <>
                    <Btn label="Verlauf" icon={History} onClick={() => dialog('Verlauf')} />
                    <Btn
                      label="PDF importieren"
                      className="primary"
                      icon={Plus}
                      onClick={() => choose()}
                    >
                      <span>PDF importieren</span>
                    </Btn>
                  </>
                )}
              </div>
              {extending && chosenBook ? (
                <BookExtension
                  key={chosenBook.id}
                  initialPage={viewOf(chosenBook)}
                  book={chosenBook}
                  back={() => showShelf()}
                  open={open}
                />
              ) : nav === 'Bibliothek' && !last ? (
                <div className="empty">
                  <div className="hero">
                    <div>
                      <div className="eyebrow">
                        <span /> DEIN ERSTES BUCH
                      </div>
                      <h2>VSV VAk</h2>
                      <p>
                        Wähle die PDF aus, um dein Buch zu lesen, Stellen zu markieren und Notizen
                        anzulegen.
                      </p>
                      <Btn className="primary" icon={FolderOpen} onClick={() => choose('VSV VAk')}>
                        VSV VAk importieren
                      </Btn>
                    </div>
                    <LibraryArt />
                  </div>
                  <div className="row section">
                    <h2>Zuletzt gelesen</h2>
                    <i />
                    <Btn icon={ArchiveRestore} onClick={() => zip.current?.click()}>
                      Sicherung öffnen
                    </Btn>
                  </div>
                  <button className="emptySlot" onClick={() => choose()}>
                    <BookOpen />
                    <span>Nach dem Import erscheint hier deine letzte Lesestelle.</span>
                  </button>
                </div>
              ) : (
                <>
                  {last && nav === 'Bibliothek' && (
                    <>
                      <h2>Zuletzt gelesen</h2>
                      <div className="recent">
                        <img src={last.cover} alt="" className="cover" onClick={() => open(last.id)} />
                        <div>
                          <h2>{last.title}</h2>
                          <p>
                            Seite {viewOf(last)} von {last.count} · {progress(last)} %
                          </p>
                          <progress value={progress(last)} max="100" />
                          <Btn
                            icon={ArrowRight}
                            className="primary reverse"
                            onClick={() => open(last.id)}
                          >
                            Weiterlesen
                          </Btn>
                        </div>
                        <LibraryArt />
                      </div>
                    </>
                  )}
                  {nav !== 'Bibliothek' && (
                    <div className="sectionBanner">
                      {chosenBook && <img className="cover" src={chosenBook.cover} alt="" />}
                      <div>
                        {chosenBook ? (
                          <Btn className="backToBooks" icon={ArrowLeft} onClick={() => showShelf()}>
                            Alle Bücher
                          </Btn>
                        ) : (
                          <div className="sectionCount">
                            {extending
                              ? '1 · Ausgangsbuch'
                              : countTitle([...counts.values()].reduce((a, b) => a + b, 0))}
                          </div>
                        )}
                        <h2>{chosenBook?.title ?? 'Buch auswählen'}</h2>
                        {extending && (
                          <p>
                            Füge neue PDF-Seiten an einer oder mehreren Stellen ein. Deine Notizen
                            bleiben auf ihren Seiten.
                          </p>
                        )}
                        {exporting && (
                          <p>
                            {chosenBook
                              ? 'Wähle eine Sammlung für die PDF-Vorschau.'
                              : 'Exportiere die Notizblätter einer Sammlung in Buchreihenfolge.'}
                          </p>
                        )}
                      </div>
                      <SectionArt section={nav} />
                    </div>
                  )}
                  <div className="row section">
                    <h2>
                      {chosenBook
                        ? exporting
                          ? 'Sammlung auswählen'
                          : countTitle(found.length)
                        : 'Alle Bücher'}
                    </h2>
                    <i />
                    {chosenBook && visibleSheets.length > 1 && (
                      <SheetExport
                        book={chosenBook}
                        sheets={visibleSheets}
                        filtered={!!filter.q.trim()}
                      />
                    )}
                    <FilterSearch
                      library
                      label="Bibliothek durchsuchen"
                      filter={filter}
                      set={search}
                      placeholder={
                        nav === 'Bibliothek'
                          ? 'Suchen …'
                          : chosenBook
                            ? category + ' suchen …'
                            : 'Buch suchen …'
                      }
                    />
                  </div>
                  {!chosenBook ? (
                    <>
                      {extending && !books.length && (
                        <Btn className="primary" icon={Plus} onClick={() => choose()}>
                          PDF importieren
                        </Btn>
                      )}
                      {nav !== 'Bibliothek' && !visibleBooks.length && (
                        <div className="emptySlot">
                          <Bow />
                          {books.length
                            ? 'Kein passendes Buch gefunden.'
                            : 'Importiere zuerst ein Buch.'}
                        </div>
                      )}
                      <div className="cards">
                        {visibleBooks.map((b) => (
                          <div key={b.id} className="shelfCard">
                            <button
                              className="book"
                              onClick={() => (nav === 'Bibliothek' ? open(b.id) : showShelf(b.id))}
                            >
                              <img className="cover" src={b.cover} alt="" />
                              <strong>{b.title}</strong>
                              {nav === 'Bibliothek' ? (
                                <>
                                  <small>
                                    Seite {viewOf(b)} von {b.count}
                                  </small>
                                  <progress value={progress(b)} max="100" />
                                </>
                              ) : (
                                <small className="bookCount">
                                  {extending ? b.count + ' Seiten' : countTitle(counts.get(b.id) || 0)}
                                  <ChevronRight size={14} />
                                </small>
                              )}
                            </button>
                            {nav === 'Bibliothek' && (
                              <Btn
                                className="deleteBook"
                                icon={Trash2}
                                label={'Buch löschen · ' + b.title}
                                onClick={() => {
                                  confirmDelete(b)
                                  dialog('Papierkorb')
                                }}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="form">
                      {found.length === 0 && (
                        <div className="emptySlot">
                          <Bow />
                          {links.length
                            ? 'Keine Treffer in diesem Buch.'
                            : 'Noch keine ' +
                              (nav === 'Notizen' ? 'Notizblätter' : category) +
                              ' in diesem Buch.'}
                          <Btn icon={BookOpen} onClick={() => open(chosenBook.id)}>
                            Buch öffnen
                          </Btn>
                        </div>
                      )}
                      {found.map((a) => {
                        const b = chosenBook
                        const name = a.name
                        const description = a.kind === 'collection' ? a.description : undefined
                        const id = b.id
                        if (exporting && a.kind === 'collection')
                          return (
                            <div key={a.id} className="row libraryEntry">
                              <CollectionExport book={b} collection={a} sheets={exportSheets ?? []} />
                            </div>
                          )
                        return (
                          <div key={a.id} className="row libraryEntry">
                            <Btn
                              icon={a.kind === 'bookmark' ? undefined : navigation[nav]}
                              className="entry sheetEntry"
                              onClick={() =>
                                open(
                                  id,
                                  a.kind === 'collection'
                                    ? {
                                        panel: 'collections',
                                        side: true,
                                        collection: a.id,
                                        ...(a.pages.length && { page: a.pages[0], y: 0 }),
                                        followSheets: !!a.pages.length,
                                        sheet: '',
                                      }
                                    : {
                                        collection: '',
                                        followSheets: false,
                                        page: a.page,
                                        y: 0,
                                        sheet: a.kind === 'sheet' ? a.id : '',
                                      },
                                )
                              }
                            >
                              {a.kind === 'bookmark' && (
                                <Bookmark
                                  style={{ color: a.color }}
                                  fill="currentColor"
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {name}
                                <small>
                                  {a.kind === 'sheet' && <span className="sheetBook">{b.title} · </span>}
                                  {a.kind === 'collection' ? collectionCount(a) : 'PDF-Seite ' + a.page}
                                </small>
                                {description && <span className="collectionSummary">{description}</span>}
                              </span>
                              <ChevronRight size={16} />
                            </Btn>
                            {a.kind === 'collection' && (
                              <>
                                <CollectionExport book={b} collection={a} />
                                <Btn
                                  className="shelfAction"
                                  icon={Trash2}
                                  label={'Sammlung löschen · ' + name}
                                  onClick={() =>
                                    confirmCollection(inBook.find((h) => h.key === a.id)?.versions[0])
                                  }
                                />
                              </>
                            )}
                            {a.kind === 'sheet' && (
                              <>
                                <SheetExport book={b} sheets={[a]} />
                                <Btn
                                  className="shelfAction"
                                  icon={Layers}
                                  label={'Sammlungen für „' + a.name + '“'}
                                  onClick={() => assign({ book: b, sheet: a })}
                                />
                              </>
                            )}
                            {a.kind === 'bookmark' && (
                              <Btn
                                className="shelfAction"
                                label={'Lesezeichen entfernen · ' + name}
                                icon={Trash2}
                                onClick={() => confirmBookmark({ id: a.id, book: id })}
                              />
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </main>
        </div>
      )}
      {modal === 'Papierkorb' && (
        <BookTrash
          selected={deleting}
          books={trash}
          close={close}
          done={(b, message) => {
            changeTabs((ids) => ids.filter((id) => id !== b.id))
            remember((ids) => ids.filter((id) => id !== b.id))
            confirmDelete(undefined)
            close()
            notice(message)
            search(emptyFilter)
          }}
        />
      )}
      {assignment && <SheetCollections {...assignment} close={() => assign(undefined)} />}
      {collectionToDelete?.value?.kind === 'collection' && (
        <Modal title="Sammlung löschen?" close={() => confirmCollection(undefined)}>
          <div className="form">
            <div className="row sheetInfo">
              <Layers size={21} />
              <div>
                <strong>{collectionToDelete.value.name}</strong>
                <small>{collectionCount(collectionToDelete.value)}</small>
              </div>
            </div>
            <p>Alle Buchseiten, Notizen, Markierungen und Lesezeichen bleiben erhalten.</p>
            <div className="row wrap">
              <Btn onClick={() => confirmCollection(undefined)}>Abbrechen</Btn>
              <i />
              <Btn
                className="primary"
                icon={Trash2}
                disabled={!!busy}
                onClick={() => removeCollection(collectionToDelete)}
              >
                Ja, löschen
              </Btn>
            </div>
          </div>
        </Modal>
      )}
      {bookmark && (
        <BookmarkRemoval
          ids={[bookmark.id]}
          bookmarks={items<BookmarkData>(inBook, 'bookmark')}
          printed={String}
          close={() => confirmBookmark(undefined)}
          rename={(b) => save(chosenBook ?? bookmark.book, b.id, valueOf(b))}
          remove={(b) => save(bookmark.book, b.id, null)}
        />
      )}
      {modal === 'Drive' && <DriveDialog s={sync} close={close} />}
      {modal === 'Sicherungen' && (
        <Backups
          status={backups}
          reading={!!active}
          close={close}
          opened={async (id) => {
            await open(id)
            notice('Sicherung wiederhergestellt.')
          }}
        />
      )}
      {modal === 'Einstellungen' && (
        <Modal title="Einstellungen" close={close}>
          <div className="form">
            <Check label="Dunkle Oberfläche" original={false} on={dark} set={theme} />
            <DefaultDesk
              desk={desk}
              choose={(pattern) => setPatterns({ ...patterns, [mode]: pattern })}
            />
            <Check label="Bewegung reduzieren" original={false} on={reduced} set={motion} />
            <FontField
              label="Neue Notizblätter · Schrift"
              original={sheetDefaults.font}
              value={noteFont}
              set={setFont}
            />
            <Slider
              label="Neue Notizblätter · Schriftgröße"
              original={sheetDefaults.size}
              value={noteSize}
              min={10}
              max={42}
              set={setSize}
            />
            <Reset
              label="Oberfläche und Blattschrift"
              reset={() => {
                theme(false)
                setPatterns(defaultPatterns)
                motion(false)
                setFont(sheetDefaults.font)
                setSize(sheetDefaults.size)
              }}
            />
            <KeySettings />
            <details className="about">
              <summary>Über die App</summary>
              <Wordmark />
              <p>Version {version} · Persönliche Bibliothek für PDF, Scans und Notizen.</p>
              <small>{APP} speichert deine Bücher lokal auf diesem Gerät.</small>
            </details>
            <Btn
              icon={FileText}
              onClick={async () =>
                output(await (await fetch('/engine/Lizenzen.txt')).blob(), 'Lizenzen.txt')
              }
            >
              Lizenzen
            </Btn>
            {testBuild && (
              <a className="buildLink" download href={testBuild}>
                Android-APK laden
              </a>
            )}
            <Btn icon={ShieldCheck} onClick={() => dialog('Sicherungen')}>
              Sicherungen
            </Btn>
            <Btn
              icon={ArchiveRestore}
              onClick={() => {
                close()
                zip.current?.click()
              }}
            >
              ZIP-Sicherung wiederherstellen
            </Btn>
            <Btn icon={Cloud} onClick={() => dialog('Drive')}>
              {status} · Google Drive
            </Btn>
          </div>
        </Modal>
      )}
      {modal === 'Verlauf' && (
        <Modal title="Dokumente & Verlauf" close={close}>
          <div className="form">
            <Btn
              className="primary"
              onClick={() => {
                close()
                choose()
              }}
              icon={Plus}
            >
              PDF öffnen
            </Btn>
            <h3>Geöffnet</h3>
            {list.map((b) => (
              <div key={b.id} className="line">
                <Btn onClick={() => open(b.id)}>{b.title}</Btn>
                <Btn icon={X} label="Schließen" onClick={() => removeTab(b.id)} />
              </div>
            ))}
            {!!history.length && (
              <>
                <h3>Kürzlich geschlossen</h3>
                {history.map((id) => (
                  <Btn key={id} onClick={() => open(id)}>
                    {books.find((b) => b.id === id)?.title}
                  </Btn>
                ))}
              </>
            )}
            <h3>Zuletzt gelesen</h3>
            {sorted.slice(0, 10).map((b) => (
              <Btn key={b.id} onClick={() => open(b.id)}>
                {b.title}
              </Btn>
            ))}
          </div>
        </Modal>
      )}
      {modal === 'Fehler' && (
        <Modal
          title="Hinweis"
          close={() => {
            close()
            notice('')
          }}
        >
          <p>{msg}</p>
        </Modal>
      )}
      {busy && (
        <div role="status" className="busy">
          <Bow />
          {busy}
        </div>
      )}
      {drop && !active && (
        <div className="drop">
          <FileUp />
          PDF oder Sicherung hier ablegen
        </div>
      )}
      {backups.warning && !modal && !msg && !busy && (
        <Btn className="toast backupWarning" icon={ShieldCheck} onClick={() => dialog('Sicherungen')}>
          Sicherung prüfen
        </Btn>
      )}
      {msg && !modal && (
        <div role="status" className="toast" onClick={() => notice('')}>
          {msg}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
