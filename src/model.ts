export type Point = { x: number; y: number; pressure?: number }
export type Size = { w: number; h: number }
export type Box = Point & Size
export type Word = Box & { s: string; line: number; angle?: number }
export type Chapter = { name: string; page: number; depth: number; y?: number }
export type BookPages = {
  edition?: { file: string; order: number[] }
  count: number
  size: number
  cover: string
  outline: Chapter[]
  labels: string[]
  first: Size
}
export type BookVersion = BookPages & { at: number; parent?: number }
export type Book = BookPages & {
  kind: 'book'
  trashedAt?: number
  title: string
  author: string
  history?: { active: number; versions: BookVersion[] }
  scan: boolean
}
export const tools = {
  read: 'Lesen',
  hand: 'Hand',
  select: 'Auswahl',
  pen: 'Stift',
  inkText: 'Handschrift erkennen',
  marker: 'Textmarker',
  erase: 'Radierer',
  underline: 'Unterstreichen',
  wave: 'Wellenlinie',
  strike: 'Durchstreichen',
  line: 'Linie',
  arrow: 'Pfeil',
  rect: 'Rechteck',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  text: 'Textfeld',
  free: 'Freitext',
  comment: 'Kommentar',
  sticker: 'Sticker',
  area: 'Ausschnitt',
  table: 'Tabelle',
  zoom: 'Bereichszoom',
  lens: 'Lupe',
  ocr: 'OCR-Bereich',
}
export type Tool = keyof typeof tools
export const penKinds = ['Kugelschreiber', 'Füller', 'Bleistift', 'Kalligrafiestift'] as const
export type PenKind = (typeof penKinds)[number]
export type Style = {
  penKind?: PenKind
  smoothing?: number
  color: string
  fill: string
  width: number
  alpha: number
  font: string
  size: number
  align: 'left' | 'center' | 'right'
  start: string
  end: string
  lock: boolean
  usePressure: boolean
}
export type Mark = Box &
  Style & {
    kind: 'mark'
    tool: Tool
    page: number
    sheet?: string
    rotation: number
    image?: string
    points?: Point[]
    text?: string
    quote?: string
    markerGroup?: string
    author?: string
  }
export type Sheet = {
  kind: 'sheet'
  sections?: number
  name: string
  page: number
  paper: string
  text: string
  chapter?: string
  font?: string
  size: number
}
export type Bookmark = { kind: 'bookmark'; name: string; page: number; y: number; color: string }
export type Sticker = {
  kind: 'sticker'
  addedAt?: number
  name: string
  src: string
  ratio: number
  set: string
  favorite: boolean
}
export type Preset = {
  kind: 'preset'
  name: string
  set: string
  tool: Tool
  style: Style
  order: number
  favorite: boolean
}
export type Collection = {
  kind: 'collection'
  name: string
  description?: string
  pages: number[]
  excludedSheets?: string[]
}
export type Mapping = { page: number; first: number; format: string; prefix: string }
export type IndexPage = Size & {
  id: string
  book: string
  page: number
  words: Word[]
  ocr: boolean
  crop?: Box
}
export type Value =
  | Book
  | Mark
  | Sheet
  | Bookmark
  | Sticker
  | Preset
  | Collection
  | { kind: 'toc'; items: Chapter[]; systematicPage?: number }
  | { kind: 'labels'; items: Mapping[] }
  | { kind: 'position'; page: number; y: number }
  | { kind: 'ocr'; index: IndexPage }
export type Item<T extends Value = Value> = T & { id: string }
export type Layout = 'single' | 'double' | 'cover' | 'grid'
export type Panel =
  'directory' | 'toc' | 'pages' | 'notes' | 'bookmarks' | 'collections' | 'search' | 'stickers'
export type View = {
  layout: Layout
  manual: boolean
  zoom: number | 'page' | 'width' | 'auto'
  gap: number
  cols: number
  rtl: boolean
  rotate: number
  continuous: boolean
  crop: 'off' | 'auto' | 'manual'
  edges: number[]
  brightness: number
  contrast: number
  filter: string
  light: string
  dark: string
  bg: string
  backgrounds?: Partial<Record<'light' | 'dark', string>>
  links: boolean
  bars: boolean
  controls: boolean
  panel: Panel
  side: boolean
  sideWidth: number
  sheetWidth: number
  sheetHeightPercent: number
  sheetZoom?: number
  sheet: string
  followSheets?: boolean
  collection: string
  page: number
  y: number
  visited: number
  layers: string[]
  language: string
  paused: boolean
  autoOCR: boolean
  drawing: boolean
}
export const scanDefaults = () => ({
  zoom: 'width' as const,
  rotate: 0,
  crop: 'off' as const,
  edges: [5, 5, 5, 5],
  brightness: 100,
  contrast: 100,
  filter: 'Original',
  light: '#fff9f6',
  dark: '#49323d',
  bg: '#f3ebe9',
})
export const fresh = (width: number, tablet: boolean, outline = false): View => ({
  ...scanDefaults(),
  layout: 'single',
  manual: false,
  gap: 12,
  cols: tablet ? Math.min(5, Math.max(2, Math.floor(width / 240))) : 3,
  rtl: false,
  continuous: true,
  links: false,
  bars: true,
  controls: true,
  panel: outline ? 'toc' : 'pages',
  side: !tablet,
  sideWidth: 260,
  sheetWidth: 360,
  sheetHeightPercent: 55,
  sheet: '',
  collection: '',
  page: 1,
  y: 0,
  visited: Date.now(),
  layers: [],
  language: 'deu+eng',
  paused: false,
  autoOCR: false,
  drawing: false,
})
export const colors = ['#fa87ae', '#b199e9', '#79c8a9', '#ffab79', '#49323d', '#9e4768']
export const bookmarkColor = colors[5]
export const bookmarkOrder = (a: Bookmark, b: Bookmark) => a.page - b.page || a.y - b.y
export const sheetDefaults = { paper: 'Punktiert', size: 16, font: 'Inter' }
export const markerColors = [
  ['Rosa', colors[0]],
  ['Lavendel', colors[1]],
  ['Salbei/Mint', colors[2]],
  ['Pfirsich', colors[3]],
  ['Buttergelb', '#f7d855'],
  ['Hellblau', '#79bff2'],
] as const
export const styleFor = (tool: Tool): Style => ({
  ...(tool === 'pen' ? { penKind: 'Kugelschreiber', smoothing: 40 } : {}),
  color: tool === 'marker' ? colors[0] : tool === 'underline' ? colors[5] : colors[4],
  fill: tool === 'comment' ? '#fce5eb' : 'transparent',
  width: 1.5,
  alpha: tool === 'marker' ? 0.3 : 1,
  font: 'Inter',
  size: 16,
  align: 'left',
  start: 'none',
  end: tool === 'arrow' ? 'arrow' : 'none',
  lock: false,
  usePressure: false,
})
export const uid = () => crypto.randomUUID() as string
export const pagesOf = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
export function rows(pages: number[], layout: Layout, cols: number, rtl = false) {
  const n = layout === 'single' ? 1 : layout === 'grid' ? cols : 2,
    result: number[][] = []
  let i = 0
  if (layout === 'cover' && pages.length) result.push([pages[i++]])
  for (; i < pages.length; i += n) {
    const row = pages.slice(i, i + n)
    result.push(rtl ? row.reverse() : row)
  }
  return result
}
export function geometry(s: Size, crop: Box | undefined, rotation: number) {
  const { x, y, w, h } = crop ?? { x: 0, y: 0, ...s }
  const matrix = [
    [1, 0, 0, 1, -x, -y],
    [0, 1, -1, 0, h + y, -x],
    [-1, 0, 0, -1, w + x, h + y],
    [0, -1, 1, 0, -y, w + x],
  ][rotation / 90]
  const [a, b, c, d, e, f] = matrix
  return {
    w: rotation % 180 ? h : w,
    h: rotation % 180 ? w : h,
    matrix,
    toDoc: (u: number, v: number) => ({ x: a * (u - e) + b * (v - f), y: c * (u - e) + d * (v - f) }),
    fromDoc: (p: Point) => ({ x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f }),
  }
}
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi))
export const rect = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})
export const commentGutter = 48
export function commentGroups(list: Item<Mark>[], g: ReturnType<typeof geometry>, z: number) {
  const anchors = list
    .map((mark) => ({ mark, top: clamp(g.fromDoc(mark).y * z - 22, 0, g.h * z - 44) }))
    .sort((a, b) => a.top - b.top || a.mark.x - b.mark.x || a.mark.id.localeCompare(b.mark.id))
  const groups: { top: number; marks: Item<Mark>[] }[] = []
  for (const { mark, top } of anchors) {
    const last = groups.at(-1)
    if (last && top - last.top < 44) last.marks.push(mark)
    else groups.push({ top, marks: [mark] })
  }
  return groups
}
export function resize(start: Box, p: Point, corner: string, lock: boolean): Box {
  const left = corner.includes('l'),
    top = corner.includes('t'),
    x = left ? start.x + start.w : start.x,
    y = top ? start.y + start.h : start.y
  let w = Math.max(3, (p.x - x) * (left ? -1 : 1)),
    h = Math.max(3, (p.y - y) * (top ? -1 : 1))
  if (lock) {
    const f = Math.max(w / start.w, h / start.h)
    w = start.w * f
    h = start.h * f
  }
  return { x: left ? x - w : x, y: top ? y - h : y, w, h }
}
export function manualCrop(s: Size, [l, t, r, b]: number[]): Box {
  return {
    x: (l * s.w) / 100,
    y: (t * s.h) / 100,
    w: ((100 - l - r) * s.w) / 100,
    h: ((100 - t - b) * s.h) / 100,
  }
}
export function collectionPages(pages: number[]) {
  return [...new Set(pages)].sort((a, b) => a - b)
}
export function range(text: string, max: number) {
  const out = new Set<number>()
  for (const part of text.trim().split(/[,; ]+/)) {
    const m = part.match(/^(\d+)(?:[-–](\d+))?$/)
    if (!m) throw Error('PDF-Seiten als Liste oder Bereich angeben, z. B. 1, 3-5.')
    const a = Number(m[1]),
      b = Number(m[2] || a)
    if (Math.min(a, b) < 1 || Math.max(a, b) > max) throw Error('Seite außerhalb des Buchs.')
    for (let i = a; ; i += a < b ? 1 : -1) {
      out.add(i)
      if (i === b) break
    }
  }
  return [...out]
}
