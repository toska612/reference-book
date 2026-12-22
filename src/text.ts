import { range, type Box, type Chapter, type IndexPage, type Mapping, type Word } from './model'
import { findTerm } from './searchTerms'
import { db, pageKey, type BookRef } from './db'
export const clean = (s: string) =>
  s
    .replace(/\u00ad/g, '')
    .replace(/(\p{L})[-‐]\s*\n\s*(?=\p{Ll})/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()
export function extract(words: Word[], table = false) {
  let out = '',
    prev: Word | undefined
  for (const w of words) {
    if (prev) out += w.line !== prev.line ? '\n' : table && w.x - (prev.x + prev.w) > w.h ? '\t' : ' '
    out += w.s
    prev = w
  }
  return table ? out : clean(out)
}
export const inside = (w: Box, b: Box) =>
  w.x + w.w / 2 >= b.x &&
  w.x + w.w / 2 <= b.x + b.w &&
  w.y + w.h / 2 >= b.y &&
  w.y + w.h / 2 <= b.y + b.h
export function byLine(words: Word[]) {
  const lines = new Map<number, Word[]>()
  for (const w of words) {
    if (!lines.has(w.line)) lines.set(w.line, [])
    lines.get(w.line)!.push(w)
  }
  return [...lines.values()]
}
export function bounds(ws: Box[]): Box {
  const x = Math.min(...ws.map((w) => w.x)),
    y = Math.min(...ws.map((w) => w.y))
  return {
    x,
    y,
    w: Math.max(...ws.map((w) => w.x + w.w)) - x,
    h: Math.max(...ws.map((w) => w.y + w.h)) - y,
  }
}
export const defaultSearch = {
  q: '',
  mode: 'phrase',
  sensitive: false,
  whole: false,
  from: false,
  scope: 'book',
  before: '2',
  after: '2',
  includeCurrent: false,
  specific: false,
  pageList: '',
}
export type Query = typeof defaultSearch
type PageSelection = { pages: number[]; error?: string }

// Relative counts use the visible reading order. Explicit numbers always refer to the PDF.
export function searchSelection(q: Query, page: number, pages: number[], count: number): PageSelection {
  if (q.scope === 'page') return { pages: [page] }
  if (q.specific) {
    if (!q.pageList.trim()) return { pages: [] }
    try {
      const input = q.pageList.replace(/\s+/g, ' ').replace(/ ?[-–—] ?/g, '-')
      const requested = new Set(range(input, count))
      const selected = pages.filter((n) => requested.has(n))
      return selected.length
        ? { pages: selected }
        : { pages: [], error: 'Keine dieser Seiten ist in der Sammlung.' }
    } catch (e) {
      return { pages: [], error: (e as Error).message }
    }
  }
  if (![q.before, q.after].every((n) => /^\d*$/.test(n) && Number.isSafeInteger(Number(n))))
    return { pages: [], error: 'Bitte ganze Zahlen ab 0 eingeben.' }
  const at = pages.indexOf(page)
  if (at < 0) return { pages: [] }
  const start = Math.max(0, at - Number(q.before))
  const selected = pages.slice(start, at + Number(q.after) + 1)
  if (!q.includeCurrent) selected.splice(at - start, 1)
  if (!selected.length)
    return {
      pages: [],
      error:
        Number(q.before) || Number(q.after)
          ? 'In dieser Richtung gibt es keine weiteren Seiten.'
          : 'Gib eine Anzahl ein oder beziehe die aktuelle Seite ein.',
    }
  return { pages: selected }
}

export function pageSummary(pages: number[]) {
  const parts: string[] = []
  for (let i = 0; i < pages.length; i++) {
    if (parts.length === 3) return parts.join(', ') + ', …'
    const first = pages[i]
    while (pages[i + 1] === pages[i] + 1) i++
    parts.push(first === pages[i] ? String(first) : first + '–' + pages[i])
  }
  return parts.join(', ')
}

export const codePattern = /^\d{4}(?:-\d{1,3})?$/
const digits = (s: string) => s.replace(/[‐‑–—]/g, '-').replace(/\s/g, '')
// OCR sometimes splits a marginal code into individual digits. Restrict joins to
// adjacent fragments in the same row, never to numbers across different columns.
export function joinCodes(ws: Word[]) {
  const out: Word[] = []
  for (let i = 0; i < ws.length; i++) {
    const first = ws[i]
    if (!/^[0-9]/.test(first.s)) {
      out.push(first)
      continue
    }
    let j = i
    let code = digits(first.s)
    while (j + 1 < ws.length && code.length < 8) {
      const a = ws[j],
        b = ws[j + 1]
      const next = digits(b.s)
      if (
        !/^[0-9-]+$/.test(next) ||
        b.line !== first.line ||
        Math.abs(b.y - first.y) > first.h * 0.55 ||
        b.x < a.x ||
        b.x - a.x - a.w > first.h * 0.45
      )
        break
      if (codePattern.test(code) && !next.startsWith('-')) break
      code += next
      j++
    }
    if (!codePattern.test(code) || j === i) {
      out.push(first)
      continue
    }
    out.push({ ...first, ...bounds(ws.slice(i, j + 1)), s: code })
    i = j
  }
  return out
}

export type Hit = { page: number; words: Word[]; snippet: string }
export function matches(index: IndexPage, q: Query): Hit[] {
  const normal = (s: string) => (q.sensitive ? s : s.toLocaleLowerCase('de'))
  const needle = normal(clean(q.q))
  if (!needle) return []
  const positions: number[] = [],
    ws = codePattern.test(needle) ? joinCodes(index.words) : index.words
  let text = ''
  for (const [i, w] of ws.entries()) {
    const previous = ws[i - 1]
    // A very small gap can split one printed number into several OCR words.
    // Preserve the original boxes for highlighting and leave separate columns alone.
    const joinedDigits =
      q.whole &&
      previous &&
      previous.line === w.line &&
      /\d$/.test(previous.s) &&
      /^\d/.test(w.s) &&
      w.x > previous.x &&
      w.x - previous.x - previous.w <= Math.min(previous.h, w.h) * 0.18
    if (previous && previous.line !== w.line && /[\p{L}][-‐]$/u.test(text) && /^\p{Ll}/u.test(w.s)) {
      text = text.slice(0, -1)
      positions.pop()
    } else if (i && !joinedDigits) {
      text += ' '
      positions.push(i)
    }
    const word = normal(w.s.replace(/\u00ad/g, ''))
    text += word
    for (let j = 0; j < word.length; j++) positions.push(i)
  }
  const terms = q.mode === 'phrase' ? [needle] : [...new Set(needle.split(' '))]
  const hits = new Map<number, Hit>()
  for (const term of terms) {
    let at = findTerm(text, term, q.whole)
    if (at < 0 && q.mode === 'all') return []
    while (at >= 0) {
      const start = positions[at],
        end = positions[at + term.length - 1] + 1
      hits.set(start, {
        page: index.page,
        words: ws.slice(start, end),
        snippet: extract(ws.slice(Math.max(start - 3, 0), end + 5)),
      })
      at = findTerm(text, term, q.whole, at + term.length)
    }
  }
  return [...hits.entries()].sort(([a], [b]) => a - b).map(([, h]) => h)
}
export async function* readPages(book: BookRef, pages: number[]) {
  for (let i = 0; i < pages.length; i += 18) {
    const batch = await db.pages.bulkGet(pages.slice(i, i + 18).map((p) => pageKey(book, p)))
    for (const [j, row] of batch.entries()) if (row) yield { ...row, page: pages[i + j] }
  }
}
export function roman(n: number) {
  if (n <= 0 || n > 3999) return String(n)
  let s = ''
  for (const [v, k] of [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ] as const)
    while (n >= v) {
      s += k
      n -= v
    }
  return s
}
export function label(page: number, original: string[], maps: Mapping[]) {
  const m = maps.filter((a) => a.page <= page).sort((a, b) => b.page - a.page)[0]
  if (!m) return original[page - 1] || String(page)
  const n = m.first + page - m.page
  return m.prefix + (m.format === 'i' ? roman(n).toLowerCase() : m.format === 'I' ? roman(n) : String(n))
}
const chapterPosition = (a: Chapter, b: Chapter) => a.page - b.page || (a.y ?? 0) - (b.y ?? 0)
export function chapterAt(toc: Chapter[], p: number, y = Infinity) {
  return toc
    .filter((t) => t.page < p || (t.page === p && (t.y || 0) <= y))
    .sort(chapterPosition)
    .at(-1)
}
// Anchor a new selection to its nearest predecessor without undoing manual moves.
export function insertChapter(list: Chapter[], chapter: Chapter) {
  let after = -1
  for (const [i, entry] of list.entries()) {
    const position = chapterPosition(entry, chapter)
    if (position > 0 || (position === 0 && entry.depth > chapter.depth)) continue
    if (after < 0 || chapterPosition(entry, list[after]) >= 0) after = i
  }
  return [...list.slice(0, after + 1), chapter, ...list.slice(after + 1)]
}

// Match the heading itself, not a reference in running text or another directory.
export function isSystematicTitle(title: string) {
  const text = title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^\s*(?:[ivxlcdm]+|\d+)[.)\s]+/, '')
  return text.replace(/[\s\u00ad‐‑–—.\-:]/g, '') === 'systematischesinhaltsverzeichnis'
}
export function systematicHeading(words: Word[]) {
  if (!words.some((w) => /sys|^sy?$/i.test(w.s))) return
  const lines = byLine(words)
  for (let i = 0; i < lines.length; i++) {
    const text = extract(lines[i])
    if (!/s\s*y\s*s/i.test(text)) continue
    if (isSystematicTitle(text) || (lines[i + 1] && isSystematicTitle(text + extract(lines[i + 1]))))
      return lines[i][0]
  }
}
export function suggestions(index: IndexPage, printed: boolean, lookup: (s: string) => number) {
  const lines = byLine(index.words),
    heights = index.words.map((w) => w.h).sort((a, b) => a - b),
    mid = heights[Math.floor(heights.length / 2)] || 12
  const result: Chapter[] = []
  for (const line of lines) {
    const s = extract(line),
      h = Math.max(...line.map((w) => w.h))
    if (!s || s.length > 150) continue
    const m = s.match(/^(.+?)(?:\s+|[.·…]{2,})\s*(\d+|[ivxlcdm]+)$/i)
    const num = s.match(/^\d+(?:\.\d+)*\.?\s+/)
    const depth = num ? (num[0].match(/\.\d/g) || []).length : 0
    if (printed && m)
      result.push({ name: m[1].replace(/[.·…\s]+$/, '').trim(), page: lookup(m[2]), depth })
    else if (
      !printed &&
      s.length < 92 &&
      (h > mid * 1.23 || num || /^(Kapitel|Teil|Abschnitt)\s/i.test(s))
    )
      result.push({ name: s, page: index.page, y: line[0].y, depth })
  }
  return result
}
