import { useEffect, useMemo, useRef, useState } from 'react'
import { sheetZoomRange } from './sheetLayout'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  type Book,
  type Item,
  type View,
  type IndexPage,
  type Mark,
  type Sheet,
  type Bookmark,
  type Collection,
  type Value,
  type Box,
  type Point,
  type Size,
  type Tool,
  type Chapter,
  type Preset,
  type Style,
  type Panel,
  type Word,
  pagesOf,
  collectionPages,
  styleFor,
  sheetDefaults,
  bookmarkColor,
  bookmarkOrder,
  uid,
  clamp,
} from './model'
import { usePageSearch } from './usePageSearch'
import { pageAnchor } from './pageOrder'
import {
  displayHeads,
  current,
  db,
  items,
  pageKey,
  save,
  transaction,
  valueOf,
  type Head,
  type Clock,
} from './db'
import {
  chapterAt,
  isSystematicTitle,
  systematicHeading,
  defaultSearch,
  label,
  readPages,
  searchSelection,
  extract,
  bounds,
  byLine,
} from './text'
import { type PDF, indexOne, optional, stopOCR } from './pdf'
import { stickerLibrary } from './stickers'
import { collectionSheets, sheetOrder } from './collectionNotes'
import { alertError, pause, usePref, type Notice } from './ui'
import { tablet, speech } from './native'
import type { Desk } from './desks'

type Change = { id: string } & (
  | { style?: false; old: Value | null; next: Value | null }
  | { style: true; old: Partial<Style>; next: Partial<Style> }
)
type Location = { page: number; y: number; collection: string }
export type ModalName =
  | 'view'
  | 'scan'
  | 'bookmark'
  | 'deleteSheet'
  | 'more'
  | 'styles'
  | 'toc'
  | 'contentsTarget'
  | 'labels'
  | 'ocr'
  | 'print'
  | 'speak'
  | 'document'
  | 'drive'
  | 'settings'
  | 'files'
  | 'selection'
  | 'tabs'
  | ''
export type ReaderProps = {
  desk: Desk
  manageSheet: (sheet: Item<Sheet>) => void
  noteFont: string
  setNoteFont: (font: string) => void
  noteSize: number
  setNoteSize: (size: number) => void
  book: Item<Book>
  pdf: PDF
  initial: View
  notice: Notice
  home: () => void
  openFile: () => void
  status: string
  cloud: () => void
  settings: () => void
  tabs: () => void
  openBooks: Item<Book>[]
  activateBook: (id: string) => void
  closeBook: (id: string) => void
  backup: () => void
}
const defaults: Head[] = []
type PdfLayer = { id: string; name: string; visible: boolean }

function usePdfLayers(pdf: PDF, v: View, update: (patch: Partial<View>) => void) {
  const config = useMemo(() => optional(pdf, v), [pdf, v.layers])
  const [groups, setGroups] = useState<PdfLayer[]>([])
  useEffect(() => {
    let active = true
    config.then(
      (oc) => {
        if (active) setGroups(Array.from(oc, ([id, g]) => ({ id, name: g.name, visible: g.visible })))
      },
      (error) => {
        if (active) alertError(error)
      },
    )
    return () => {
      active = false
    }
  }, [config])
  // A combined PDF can have a separate reading layer for each original part.
  const editions = groups.filter((g) => g.name === 'Noto Serif · Lesefassung')
  function setVisible(targets: PdfLayer[], visible: boolean) {
    // The view stores differences from PDF defaults, not a list of visible layers.
    const changes = targets.filter((g) => g.visible !== visible)
    if (!changes.length) return
    const layers = new Set(v.layers)
    for (const { id } of changes) {
      if (!layers.delete(id)) layers.add(id)
    }
    update({ layers: [...layers] })
  }
  return { config, groups, editions, setVisible }
}

export const readingDefaults = { font: 'Lora', size: 21, spacing: '1.7', paper: 'Automatisch' }
export function useReader(props: ReaderProps) {
  const { book, pdf, initial, notice } = props,
    id = book.id
  const [v, setView] = useState(initial)
  const [flow, setFlow] = useState(false)
  const [reading, setReading] = usePref('reading:' + id, readingDefaults)
  function showFlow(enable: boolean) {
    if (enable) {
      window.dispatchEvent(new Event('flush'))
      openSheet()
      update({ drawing: false, ...(v.layout === 'grid' ? { layout: 'single' } : {}) })
    } else if (flow) {
      setJump((j) => ({ page: v.page, y: v.y, x: 0, seq: j.seq + 1 }))
    }
    setFlow(enable)
  }
  const update = (patch: Partial<View>) => setView((prev) => ({ ...prev, ...patch }))
  const pdfLayers = usePdfLayers(pdf, v, update)
  const stored =
    useLiveQuery(
      () =>
        db.heads
          .where('[book+kind]')
          .anyOf([
            ...['mark', 'sheet', 'labels', 'toc', 'collection', 'bookmark'].map((k) => [id, k]),
            ['*', 'sticker'],
            ['*', 'deleted'],
            ['*', 'preset'],
          ])
          .toArray(),
      [id],
    ) ?? defaults
  const live = useMemo(() => displayHeads(stored, book), [stored, book])
  const marks = useMemo(() => items<Mark>(live, 'mark'), [live])
  const collections = useMemo(() => items<Collection>(live, 'collection'), [live]),
    selectedCollection = collections.find((c) => c.id === v.collection),
    collection = selectedCollection?.pages.length ? selectedCollection : undefined
  const bookPages = useMemo(() => pagesOf(book.count), [book.count])
  // Saving a sheet refreshes the live query. Only rebuild the document layout when
  // the actual page order changes, or a pending save can jump back during a scroll.
  const pageOrder = useMemo(() => collection?.pages.join(','), [collection])
  const pages = useMemo(() => collection?.pages ?? bookPages, [bookPages, pageOrder])
  const allSheets = useMemo(() => items<Sheet>(live, 'sheet').sort(sheetOrder), [live])
  const sheets = useMemo(
    () => (collection ? collectionSheets(collection, allSheets) : allSheets),
    [collection, allSheets],
  )
  const following = collection ? v.followSheets !== false : !v.collection && !!v.followSheets
  const pageSheets = sheets.filter((s) => s.page === v.page)
  // Follow the active page for every kind of navigation, including scrolling and spreads.
  // Keep the split stable across gaps without creating empty sheets.
  const sheet = following
    ? (pageSheets.find((s) => s.id === v.sheet) ?? pageSheets[0])
    : sheets.find((s) => s.id === v.sheet)
  const sheetPane = !!sheet || (following && sheets.length > 0)
  const openingSheet = useRef('')
  const followedId = sheet?.id ?? ''
  useEffect(() => {
    // A + click can open the new ID before the live query includes it. Never overwrite
    // that choice with the first sheet from the previous query.
    if (
      openingSheet.current &&
      openingSheet.current === v.sheet &&
      !allSheets.some((s) => s.id === v.sheet)
    )
      return
    openingSheet.current = ''
    // Pin the selection through renames and release it when leaving the page, even for a gap.
    if (following && stored !== defaults && v.sheet !== followedId) update({ sheet: followedId })
  }, [following, stored, allSheets, v.sheet, followedId])
  const [deleteSheetId, setDeleteSheetId] = useState('')
  const sheetToDelete = sheets.find((s) => s.id === deleteSheetId)
  const bookmarks = items<Bookmark>(live, 'bookmark').sort(bookmarkOrder)
  const pageBookmarks = bookmarks.filter((b) => b.page === v.page)
  const [bookmarkIds, setBookmarkIds] = useState<string[]>([])
  const [newBookmarkId, setNewBookmarkId] = useState('')
  useEffect(() => {
    if (!v.side || v.panel !== 'bookmarks') setNewBookmarkId('')
  }, [v.side, v.panel])
  const stickers = useMemo(() => stickerLibrary(live), [live])
  const presets = items<Preset>(live, 'preset').sort((a, b) => a.order - b.order)
  const directory = items<Extract<Value, { kind: 'toc' }>>(live, 'toc')[0]
  const own = directory?.items ?? []
  const systematicPage = directory?.systematicPage
  const [detected, setDetected] = useState<Pick<Chapter, 'page' | 'y'>>()
  const contents = useMemo(
    () =>
      directory?.items.find((c) => isSystematicTitle(c.name)) ??
      book.outline.find((c) => isSystematicTitle(c.name)) ??
      detected,
    [directory?.items, book.outline, detected],
  )
  const contentsPage = systematicPage ?? contents?.page
  function saveDirectory(patch: { items: Chapter[] } | { systematicPage: number | undefined }) {
    const key = id + ':toc'
    return transaction(async () => {
      const currentValue = current(await db.heads.get(key), book)
      const previous = currentValue?.kind === 'toc' ? currentValue : { kind: 'toc' as const, items: [] }
      await save(book, key, { ...previous, ...patch })
    })
  }
  const maps = items<Extract<Value, { kind: 'labels' }>>(live, 'labels')[0]?.items || []
  const toc = own.length ? own : book.outline
  const chapter = chapterAt(toc, v.page)
  const printed = (p: number) => label(p, book.labels, maps)
  const lookup = (t: string) =>
    pagesOf(book.count).find((n) => printed(n).toLowerCase() === t.trim().toLowerCase()) || 0
  const [modal, dialog] = useState<ModalName>('')
  const [tool, setTool] = useState<Tool>('read')
  const [selected, select] = useState('')
  const object = marks.find((m) => m.id === selected)
  const [editing, edit] = useState('')
  const [commentIds, stackComments] = useState<string[]>([])
  const card = marks.find((m) => m.id === editing)
  useEffect(() => {
    if (object?.sheet && object.sheet !== sheet?.id) select('')
    if (card?.sheet && card.sheet !== sheet?.id) edit('')
  }, [sheet?.id, object?.sheet, card?.sheet])
  function showComment(m: Item<Mark>, ids = [m.id]) {
    choose(tool === 'read' ? 'read' : 'select')
    select(m.id)
    edit(m.id)
    stackComments(ids)
    update({
      page: m.page,
      sheet: '',
      followSheets: false,
      ...(innerWidth <= 920 || (tablet && innerWidth <= 1100) ? { side: false } : {}),
    })
  }
  const [stickerId, pick] = useState('')
  const sticker = stickers.find((s) => s.id === stickerId)
  const [styles, storeStyles] = usePref<Partial<Record<Tool, Style>>>('styles', {})
  const [repeat, setRepeat] = usePref('repeat', true),
    [distort, setDistort] = usePref('distort', false),
    [paper, setPaper] = usePref('paper', sheetDefaults.paper)
  const [focus, setFocus] = useState(false),
    [presentation, present] = useState(false),
    [speed, scrollSpeed] = useState(0),
    [seconds, timer] = useState(0)
  const [selectedText, setText] = useState<{ page: number; words: Word[]; text: string } | null>(null)
  const [inkSelection, setInkSelection] = useState<{
    strokes: Item<Mark>[]
    size: Size
    rotation: number
    revisions: string[]
  }>()
  const [clip, setClip] = useState<{
    data: HTMLCanvasElement
    page: number
    text: string
    box: Box
  } | null>(null)
  const [candidate, addCandidate] = useState<Chapter>()
  const [draft, setDraft] = useState<{
    source?: Item<Collection>
    name: string
    description: string
    pages: number[]
    excludedSheets?: string[]
  }>()
  const [checked, check] = useState<number[]>([])
  const [jump, setJump] = useState({ page: v.page, y: v.y, seq: 0, x: 0 })
  const [progress, setProgress] = useState({ done: 0, scans: 0, active: false, page: 0 })
  const [query, search] = useState({ ...defaultSearch, scope: v.collection ? 'collection' : 'book' })
  const [space, hold] = useState(false)
  const [scale, reportScale] = useState(1)
  // Only an expanded sheet reports its automatic scale. The PDF keeps its own zoom.
  const [sheetFit, reportSheetFit] = useState<number>()
  const sheetScale = sheetFit === undefined ? undefined : (v.sheetZoom ?? sheetFit)
  function zoomSheet(scale?: number) {
    const { min, max } = sheetZoomRange
    update({
      sheetZoom: scale === undefined ? undefined : clamp(Math.round(scale * 100), min, max) / 100,
    })
  }
  const [zoomPastFit, setZoomPastFit] = useState(false)
  const [zoomBox, setZoomBox] = useState<{ page: number; box: Box }>()
  const [source, setSource] = useState<'pdf' | 'own'>(book.outline.length ? 'pdf' : 'own')
  const [editingSheet, setEditingSheet] = useState(
    !!initial.sheet || !!initial.collection || !!initial.followSheets,
  )
  const lastSheet = useRef(initial.sheet)
  const prev = useRef<Location[]>([]),
    next = useRef<Location[]>([])
  const undo = useRef<Change[][]>([]),
    redo = useRef<Change[][]>([])
  const copy = useRef<Mark>(null)
  const view = useRef(v)
  view.current = v
  const markerStyle = styles.marker || styleFor('marker')
  const style = styles[tool] || styleFor(tool)
  const changeStyle = (delta: Partial<Style>, which = tool) =>
    storeStyles((prev) => ({ ...prev, [which]: { ...styleFor(which), ...prev[which], ...delta } }))
  const choose = (t: Tool) => {
    if (t !== 'read') showFlow(false)
    setTool(t)
    edit('')
    select('')
    setText(null)
    setClip(null)
    if (!['read', 'hand'].includes(t)) update({ drawing: true })
  }
  useEffect(() => {
    if (tool === 'sticker' && !sticker) choose('select')
  }, [sticker, tool])
  // Each badge click starts a fresh sheet selection, even if Notes is already open.
  const [sheetListKey, setSheetListKey] = useState(0)
  const panel = (name: Panel | 'pageSheets') => {
    setSheetListKey((n) => (name === 'pageSheets' ? n + 1 : 0))
    update({ panel: name === 'pageSheets' ? 'notes' : name, side: true })
    dialog('')
  }
  useEffect(() => {
    if (!v.side) setSheetListKey(0)
  }, [v.side])
  const local = () =>
    db.views.put({ ...view.current, page: pageAnchor(book, view.current.page), id, visited: Date.now() })
  // Persist closing a sheet before a fast library visit and reload. Otherwise
  // the first tap on return could close a sheet that was meant to be closed already.
  // Reserve the delay for continuous view changes such as scrolling.
  const savedPlace = useRef(initial)
  useEffect(() => {
    const last = savedPlace.current
    if (
      last.page !== v.page ||
      last.collection !== v.collection ||
      last.sheet !== v.sheet ||
      last.followSheets !== v.followSheets ||
      last.layers !== v.layers ||
      last.layout !== v.layout
    ) {
      savedPlace.current = v
      void local().catch(alertError)
      return
    }
    const t = setTimeout(() => void local().catch(alertError), 140)
    return () => clearTimeout(t)
  }, [v])
  useEffect(() => {
    const flush = () => void local().catch(alertError)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      flush()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
      speech('cancel')
      void stopOCR()
    }
  }, [])
  useEffect(() => {
    const t = setTimeout(async () => {
      const pos = current(await db.heads.get(id + ':pos'), book)
      if (pos?.kind !== 'position' || pos.page !== v.page || Math.abs(pos.y - v.y) > 8)
        await save(book, id + ':pos', { kind: 'position', page: v.page, y: v.y })
    }, 650)
    return () => clearTimeout(t)
  }, [v.page, Math.round(v.y / 8)])
  function go(page: number, y = 0, remember = true, scope = v.collection, x = 0) {
    if (page < 1 || page > book.count) return
    if (remember) {
      prev.current.push({ page: v.page, y: v.y, collection: v.collection })
      next.current = []
    }
    if (scope && !collections.find((c) => c.id === scope)?.pages.includes(page)) scope = ''
    const keepCollectionBar = draft && v.panel === 'collections'
    update({
      page,
      y,
      collection: scope,
      ...(scope !== v.collection ? { sheet: '', followSheets: !!scope } : {}),
      ...(tablet && innerWidth < 1100 && v.panel !== 'directory' && !keepCollectionBar
        ? { side: false }
        : {}),
    })
    setJump((j) => ({ page, y, seq: j.seq + 1, x }))
  }
  function history(back: boolean) {
    const a = back ? prev : next,
      b = back ? next : prev,
      target = a.current.pop()
    if (!target) {
      notice('Keine weitere Position im Verlauf.')
      return
    }
    b.current.push({ page: v.page, y: v.y, collection: v.collection })
    go(target.page, target.y, false, target.collection)
  }
  function goToContents(manual = systematicPage) {
    const page = manual ?? contents?.page
    if (!page || page > book.count) return dialog('contentsTarget')
    window.dispatchEvent(new Event('flush'))
    if (sheetScale) openSheet()
    if (v.layout === 'grid') setLayout('single')
    dialog('')
    go(page, manual ? 0 : contents?.y)
  }
  function step(delta: number) {
    const i = pages.indexOf(v.page),
      n = clamp(i + delta, 0, pages.length - 1)
    go(pages[n], 0, false)
  }
  function useCollection(c?: Item<Collection>) {
    if (c) showFlow(false)
    if (c && collectionSheets(c, allSheets).length) choose('read')
    search((old) => ({ ...old, scope: c ? 'collection' : 'book' }))
    go(c?.pages[0] || v.page, 0, true, c?.id || '')
    update({ sheet: '', followSheets: !!c })
    setEditingSheet(!!c)
  }
  // A local edit or sync can remove the page being read from the active collection.
  useEffect(() => {
    if (!selectedCollection || selectedCollection.pages.includes(v.page)) return
    const remaining = selectedCollection.pages
    if (!remaining.length) {
      update({ collection: '', sheet: '', followSheets: false })
      search((old) => ({ ...old, scope: 'book' }))
      return
    }
    const page = remaining.find((n) => n > v.page) ?? remaining.at(-1)!
    update({ page, y: 0 })
    setJump((j) => ({ page, y: 0, seq: j.seq + 1, x: 0 }))
  }, [selectedCollection, v.page])
  function setLayout(layout: View['layout']) {
    showFlow(false)
    update({ layout, manual: true })
    dialog('')
  }
  function zoom(z: View['zoom']) {
    // Explicit zoom gestures may enlarge the book until the next split or layout change.
    setZoomPastFit((sheetPane || !!draft) && typeof z === 'number')
    update({ zoom: typeof z === 'number' ? clamp(z, 0.08, 6) : z })
  }
  async function apply(changes: Change[], back = false, replaced?: typeof inkSelection) {
    await transaction(async () => {
      if (replaced) {
        const latest = await db.heads.bulkGet(replaced.strokes.map((m) => m.id))
        if (latest.some((h, i) => !h || h.versions[0].rev !== replaced.revisions[i]))
          throw Error('Die Handschrift wurde inzwischen geändert. Bitte wähle sie erneut aus.')
      }
      for (const c of changes) {
        if (c.style) {
          // A blur may just have saved the last keystrokes. Style undo must also keep later edits.
          const latest = current(await db.heads.get(c.id), book)
          if (latest?.kind === 'mark') await save(book, c.id, { ...latest, ...(back ? c.old : c.next) })
        } else await save(book, c.id, back ? c.old : c.next)
      }
    })
  }
  async function record(changes: Change[], replaced?: typeof inkSelection) {
    await apply(changes, false, replaced)
    undo.current.push(changes)
    if (undo.current.length > 100) undo.current.shift()
    redo.current = []
  }
  async function commit(list: Item[], remove = false, replaced?: typeof inkSelection) {
    const changes = list.map((obj) => ({
      id: obj.id,
      old: current(live.find((h) => h.key === obj.id)),
      next: remove ? null : valueOf(obj),
    }))
    for (const stroke of replaced?.strokes ?? [])
      changes.push({ id: stroke.id, old: valueOf(stroke), next: null })
    await record(changes, replaced)
  }
  async function revert(back = true) {
    const a = back ? undo : redo,
      b = back ? redo : undo
    const list = a.current.pop()
    if (!list) return
    await apply(list, back)
    b.current.push(list)
    select('')
    edit('')
  }
  function write(obj: Item, base?: Clock) {
    return save(['sticker', 'preset'].includes(obj.kind) ? '*' : book, obj.id, valueOf(obj), false, base)
  }
  // Navigation can flush the title and text before either save has reached the live query.
  // Apply only the edited fields, keeping the editor's clock for concurrent text edits.
  function patchSheet(
    key: string,
    patch: Partial<Pick<Sheet, 'name' | 'size' | 'font' | 'paper' | 'text' | 'sections'>>,
    base?: Clock,
  ) {
    return transaction(async () => {
      const last = current(await db.heads.get(key), book)
      if (last?.kind === 'sheet') return save(book, key, { ...last, ...patch }, false, base)
    })
  }
  function updateSheet(
    key: string,
    patch: Partial<Pick<Sheet, 'name' | 'size' | 'font' | 'paper' | 'sections'>>,
  ) {
    void patchSheet(key, patch).catch(alertError)
  }
  function members(m: Item<Mark>) {
    return m.tool === 'marker' && m.markerGroup
      ? marks.filter(
          (other) =>
            other.tool === 'marker' &&
            other.markerGroup === m.markerGroup &&
            other.page === m.page &&
            other.sheet === m.sheet,
        )
      : [m]
  }
  function styleMarks(selected: Item<Mark>, delta: Partial<Style>) {
    window.dispatchEvent(new Event('flush'))
    const keys = Object.keys(delta) as (keyof Style)[]
    return record(
      members(selected).map((m) => ({
        id: m.id,
        style: true,
        old: Object.fromEntries(keys.map((key) => [key, m[key]])),
        next: delta,
      })),
    )
  }
  function changeMarker(delta: Partial<Style>, selected?: Item<Mark>) {
    changeStyle(delta, 'marker')
    if (selected?.tool === 'marker') return styleMarks(selected, delta)
  }
  function erase(targets: Item<Mark>[]) {
    // Surface has already resolved grouped lines against this page's paint stack.
    if (targets.length) return commit(targets, true)
  }
  function remove(obj: Item) {
    select('')
    edit('')
    return commit(obj.kind === 'mark' ? members(obj) : [obj], true)
  }
  function blank(tool: Tool, page: number, box: Box, sheet?: string): Item<Mark> {
    return {
      kind: 'mark',
      id: uid(),
      rotation: 0,
      tool,
      page,
      sheet,
      ...styleFor(tool),
      ...styles[tool],
      ...box,
    }
  }
  async function place(m: Item<Mark>) {
    await commit([m])
    if (m.tool === 'comment' && !m.sheet) return showComment(m)
    if (['text', 'comment', 'free', 'sticker'].includes(m.tool)) {
      choose('select')
      select(m.id)
      if (m.tool !== 'sticker') edit(m.id)
    } else if (!repeat) choose('read')
  }
  async function note(page = v.page, img?: string, ratio = 1) {
    const s: Item<Sheet> = {
      id: uid(),
      kind: 'sheet',
      page,
      paper,
      text: '',
      name: 'Notizblatt · ' + printed(page),
      size: props.noteSize,
      font: props.noteFont,
    }
    await write(s)
    if (img)
      await commit([
        {
          ...blank(
            'sticker',
            s.page,
            { x: 40, y: 70, w: Math.min(500, 660 * ratio), h: Math.min(500 / ratio, 660) },
            s.id,
          ),
          image: img,
        },
      ])
    if ((collection || following) && s.page !== v.page) go(s.page)
    openingSheet.current = s.id
    openSheet(s)
    setClip(null)
    dialog('')
  }
  function openSheet(s?: Item<Sheet>) {
    if (s) showFlow(false)
    if (s) lastSheet.current = s.id
    update({
      sheet: s?.id || '',
      followSheets: !!s && (following || (!!collection && !sheetPane)),
      drawing: s ? true : v.drawing,
    })
    setEditingSheet(!!s)
    choose('read')
  }
  function toggleFollowSheets() {
    window.dispatchEvent(new Event('flush'))
    update({ followSheets: !following, sheet: (following ? sheet : pageSheets[0])?.id ?? '' })
    if (!following && !collection && !tablet && innerWidth > 920) panel('pageSheets')
  }
  function toggleSheet() {
    if (sheetPane) return openSheet()
    if (pageSheets.length) openSheet(pageSheets.find((s) => s.id === lastSheet.current) ?? pageSheets[0])
    else void note().catch(alertError)
  }
  function confirmSheetRemoval(s: Item<Sheet>) {
    window.dispatchEvent(new Event('flush'))
    setDeleteSheetId(s.id)
    dialog('deleteSheet')
  }
  async function deleteSheet() {
    if (!sheetToDelete) return
    await commit([sheetToDelete, ...marks.filter((m) => m.sheet === sheetToDelete.id)], true)
    if (!following && view.current.sheet === sheetToDelete.id) openSheet()
  }
  function confirmBookmark(list: Item<Bookmark>[]) {
    setBookmarkIds(list.map((b) => b.id))
    dialog('bookmark')
  }
  function bookmark(toggle = false) {
    if (toggle && pageBookmarks.length) return confirmBookmark(pageBookmarks)
    const selection = selectedText?.page === v.page ? selectedText : null
    return write({
      id: uid(),
      kind: 'bookmark',
      page: selection?.page || v.page,
      y: selection?.words[0]?.y ?? v.y,
      name:
        selection?.text.slice(0, 60) ||
        [chapter?.name, 'S. ' + printed(v.page)].filter(Boolean).join(' · '),
      color: bookmarkColor,
    })
      .then(({ key }) => {
        panel('bookmarks')
        setNewBookmarkId(key)
      })
      .catch(alertError)
  }
  function newCollection(c?: Item<Collection>) {
    setDraft({
      source: c,
      name: c?.name ?? '',
      description: c?.description ?? '',
      pages: c?.pages ?? (checked.length ? collectionPages(checked) : [v.page]),
      excludedSheets: c?.excludedSheets,
    })
  }
  function togglePage(page: number, target?: Item<Collection>) {
    const toggle = (pages: number[]) =>
      pages.includes(page) ? pages.filter((n) => n !== page) : [...pages, page]
    if (target && target.id !== draft?.source?.id) {
      const pages = collectionPages(toggle(target.pages))
      const action = pages.includes(page)
        ? ' zu „' + target.name + '“ hinzugefügt.'
        : ' aus „' + target.name + '“ entfernt.'
      void write({ ...target, pages })
        .then(() => notice('Seite ' + printed(page) + action))
        .catch(alertError)
    } else if (draft) {
      setDraft((d) => d && { ...d, pages: collectionPages(toggle(d.pages)) })
    } else check(toggle)
  }
  function addHeading(depth: number) {
    const p = selectedText?.page || v.page
    const words = selectedText?.words
    const y = words?.length ? Math.min(...words.map((w) => w.y)) : v.y
    addCandidate({ page: p, depth, name: selectedText?.text || '', y })
    setText(null)
    window.getSelection()?.removeAllRanges()
    dialog('toc')
  }
  function takePreset(p: Preset) {
    choose(p.tool)
    changeStyle(p.style, p.tool)
    dialog('')
  }
  function copyObject() {
    if (object) {
      copy.current = valueOf(object) as Mark
      notice('Objekt kopiert.')
    } else if (selectedText) void navigator.clipboard.writeText(selectedText.text).catch(alertError)
  }
  function pasteObject() {
    const m = copy.current
    if (m)
      void place({
        ...m,
        markerGroup: undefined,
        id: uid(),
        x: m.x + 12,
        y: m.y + 12,
        page: sheet?.page || v.page,
        sheet: sheet?.id,
      })
  }
  function picked(page: number, words: Word[], text = extract(words)) {
    if (!text) return
    if (page !== v.page) update({ page })
    select('')
    setText({ page, words, text })
    setClip(null)
  }
  function markWords(t: Tool, page: number, words: Word[], sheet?: string) {
    const lines = byLine(words)
    const markerGroup = t === 'marker' && lines.length > 1 ? uid() : undefined
    return commit(
      lines.map((line) => ({
        ...blank(t, page, bounds(line), sheet),
        quote: extract(line),
        markerGroup,
      })),
    )
  }
  async function markup(t: Tool) {
    if (!selectedText) return
    const { page, words } = selectedText
    if (t === 'comment') {
      const p = words[0] || { x: 60, y: 70 }
      await place({
        ...blank(t, page, { x: p.x, y: p.y, w: 24, h: 24 }),
        text: selectedText.text + '\n',
      })
    } else if (words.length) await markWords(t, page, words)
    setText(null)
    window.getSelection()?.removeAllRanges()
  }
  async function allText(list: number[], startY = 0) {
    const texts: string[] = []
    for await (const p of readPages(book, list))
      texts.push(
        extract(startY && p.page === list[0] ? p.words.filter((w) => w.y + w.h >= startY) : p.words),
      )
    return texts.join('\n\n')
  }
  const [forcePage, force] = useState(0)
  useEffect(() => {
    if (v.paused && !forcePage) {
      setProgress((p) => ({ ...p, active: false, page: 0 }))
      return
    }
    const controller = new AbortController(),
      signal = controller.signal
    ;(async () => {
      let scans = 0,
        done = 0
      const order = forcePage ? [forcePage] : [...new Set([v.page, ...pagesOf(book.count)])]
      let firstHeading: number | undefined
      for (const n of order) {
        if (signal.aborted) return
        setProgress({ done, scans, active: true, page: n })
        const existing = await db.pages.get(pageKey(book, n))
        let idx = existing
        if (!existing || forcePage || (v.autoOCR && !existing.words.length && !existing.ocr)) {
          const p = await pdf.getPage(n)
          if (signal.aborted) return
          idx = await indexOne(
            book,
            p,
            v.autoOCR || forcePage ? v.language : undefined,
            !!forcePage,
            signal,
          )
          if (!signal.aborted) indexed.current?.(n, idx)
          if (Math.abs(view.current.page - n) > 3) p.cleanup()
        }
        if (signal.aborted) return
        // Reuse the normal PDF/OCR indexing pass, even when reading a collection.
        const heading = idx && n < (firstHeading ?? Infinity) && systematicHeading(idx.words)
        if (heading) {
          firstHeading = n
          setDetected((prior) => (prior && prior.page < n ? prior : { page: n, y: heading.y }))
        } else if (forcePage) setDetected((prior) => (prior?.page === n ? undefined : prior))
        if (!idx?.words.length && !idx?.ocr) scans++
        done++
        if (done % 4 === 0) await pause(15)
      }
      if (!signal.aborted) {
        setProgress({ done, scans, active: false, page: 0 })
        if (forcePage) force(0)
      }
    })().catch((e) => {
      if (!signal.aborted) {
        alertError(e)
        update({ paused: true })
        force(0)
      }
    })
    return () => controller.abort()
  }, [id, v.paused, v.autoOCR, v.language, forcePage])
  // Visiting hits must not recenter a relative range. Ordinary page turns follow the reader again.
  const [visit, setVisit] = useState<{ origin: number; target: number }>()
  const nearby = query.scope === 'selection' && !query.specific
  const keepOrigin = nearby && visit?.target === v.page && (!collection || pages.includes(visit.origin))
  const searchOrigin = keepOrigin ? visit.origin : v.page
  useEffect(() => {
    if (visit && !keepOrigin) setVisit(undefined)
  }, [visit, keepOrigin])
  const selection = useMemo(
    () =>
      query.scope === 'page' || query.scope === 'selection'
        ? searchSelection(query, searchOrigin, pages, book.count)
        : undefined,
    [query, searchOrigin, pages, book.count],
  )
  const searchKey = useMemo(() => {
    if (selection) return selection.pages.join(',')
    if (query.scope === 'chapter') return chapter?.name
    if (query.scope === 'collection') return pages.join(',')
    return ''
  }, [selection, query.scope, chapter?.name, pages])
  const searchPages = useMemo(() => {
    if (!query.q.trim()) return []
    const source = query.scope === 'collection' ? pages : bookPages
    return (
      selection?.pages ??
      source.filter(
        (n) =>
          (!query.from || n >= v.page) &&
          (query.scope !== 'chapter' || chapterAt(toc, n)?.name === chapter?.name),
      )
    )
  }, [query, searchKey, v.collection])
  const {
    results,
    hit,
    select: selectHit,
    status: searchStatus,
    indexed,
  } = usePageSearch(book, query, searchPages)
  function gotoHit(i: number) {
    if (!results.length) return
    const n = (i + results.length) % results.length,
      target = results[n]
    if (nearby) setVisit({ origin: searchOrigin, target: target.page })
    selectHit(target)
    go(target.page, Math.max(0, target.words[0].y - 80))
  }
  return {
    ...props,
    flow,
    showFlow,
    reading,
    setReading,
    id,
    v,
    view,
    update,
    pdfLayers,
    // Before the first query, "no sheets" and "no sticker overrides" are only placeholders.
    loadingSelection: stored === defaults,
    live,
    marks,
    allSheets,
    sheets,
    pageSheets,
    following,
    toggleFollowSheets,
    sheetPane,
    sheet,
    sheetToDelete,
    confirmSheetRemoval,
    deleteSheet,
    bookmarks,
    pageBookmarks,
    bookmarkIds,
    newBookmarkId,
    confirmBookmark,
    collections,
    collection,
    pages,
    stickers,
    presets,
    own,
    systematicPage,
    contentsPage,
    goToContents,
    saveDirectory,
    maps,
    toc,
    chapter,
    printed,
    lookup,
    modal,
    dialog,
    tool,
    choose,
    selected,
    select,
    object,
    editing,
    edit,
    card,
    commentIds,
    showComment,
    sticker,
    pick,
    style,
    changeStyle,
    styleMarks,
    markerStyle,
    changeMarker,
    erase,
    markWords,
    repeat,
    setRepeat,
    distort,
    setDistort,
    paper,
    setPaper,
    updateSheet,
    patchSheet,
    focus,
    setFocus,
    presentation,
    present,
    speed,
    scrollSpeed,
    seconds,
    timer,
    selectedText,
    setText,
    clip,
    setClip,
    candidate,
    addCandidate,
    draft,
    setDraft,
    newCollection,
    togglePage,
    checked: draft?.pages ?? checked,
    check,
    jump,
    setJump,
    progress,
    query,
    search,
    searchOrigin,
    searchSelection: selection,
    recenterSearch: () => setVisit(undefined),
    results,
    searchStatus,
    hit,
    space,
    hold,
    scale,
    reportScale,
    sheetScale,
    reportSheetFit,
    zoomSheet,
    zoomPastFit,
    setZoomPastFit,
    zoomBox,
    setZoomBox,
    source,
    setSource,
    editingSheet,
    setEditingSheet,
    panel,
    sheetListKey,
    local,
    go,
    history,
    step,
    useCollection,
    setLayout,
    zoom,
    commit,
    revert,
    write,
    remove,
    blank,
    place,
    note,
    openSheet,
    toggleSheet,
    bookmark,
    addHeading,
    takePreset,
    copyObject,
    pasteObject,
    picked,
    inkSelection,
    setInkSelection,
    markup,
    allText,
    force,
    gotoHit,
  }
}
export type Workspace = ReturnType<typeof useReader>
