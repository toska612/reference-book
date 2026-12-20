import type { Mark, Sheet } from './model'
import { family, loadFont } from './fonts'

export const A4 = { w: 595, h: 842 }
export const sheetZoomRange = { min: 40, max: 300, step: 10 }
export const sheetInset = { x: 28, y: 30 }
export const lineHeight = (s: Sheet) => s.size * 1.5

// The editor, its measuring copy and the printable lines use the same unscaled width.
export function writingStyle(s: Sheet) {
  return {
    fontFamily: family(s.font),
    fontSize: s.size + 'px',
    lineHeight: lineHeight(s) + 'px',
    padding: sheetInset.y + 'px ' + sheetInset.x + 'px',
    width: A4.w + 'px',
  }
}

export function markBounds(m: Mark) {
  const angle = (m.rotation * Math.PI) / 180
  const half = (Math.abs(m.h * Math.cos(angle)) + Math.abs(m.w * Math.sin(angle))) / 2
  const mid = m.y + m.h / 2
  return { top: mid - half, bottom: mid + half }
}

export function usedSections(textHeight: number, marks: Mark[]) {
  const bottom = marks.reduce((end, m) => Math.max(end, markBounds(m).bottom), textHeight)
  return Math.max(1, Math.ceil(bottom / A4.h))
}

// Read browser soft wraps rather than reflowing the text in a different PDF font.
// Explicit blank lines retain their coordinates. Only trailing whitespace is irrelevant to print.
export async function sheetLines(sheet: Sheet) {
  const text = sheet.text.replace(/\r\n?/g, '\n').trimEnd()
  if (!text) return []
  await loadFont(sheet.font)
  const mirror = document.createElement('div')
  mirror.className = 'sheetMeasure'
  Object.assign(mirror.style, writingStyle(sheet), { position: 'fixed' })
  const node = document.createTextNode(text)
  mirror.append(node)
  document.body.append(mirror)
  try {
    const range = document.createRange()
    function rowAt(i: number) {
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      return range.getBoundingClientRect().top
    }
    const rows: string[] = []
    let start = 0
    for (const paragraph of text.split('\n')) {
      const end = start + paragraph.length
      if (start === end) rows.push('')
      while (start < end) {
        const y = rowAt(start)
        let next = end
        if (rowAt(end - 1) > y + 1) {
          let low = start
          while (next - low > 1) {
            const mid = Math.floor((low + next) / 2)
            if (rowAt(mid) > y + 1) next = mid
            else low = mid
          }
        }
        rows.push(text.slice(start, next).replace(/\t/g, '    ').trimEnd())
        start = next
      }
      start = end + 1
    }
    return rows
  } finally {
    mirror.remove()
  }
}

export type SheetSlice = {
  top: number
  height: number
  lines: { y: number; text: string }[]
  marks: Mark[]
}

// Split at line boundaries. Empty stretches of paper never generate continuations.
// A sticker crossing a cut is painted with the same translation and clipped on both sides.
export function sheetSlices(sheet: Sheet, lines: string[], marks: Mark[]) {
  const pitch = lineHeight(sheet)
  const rows = lines
    .map((text, i) => ({ text, y: sheetInset.y + i * pitch }))
    .filter((l) => l.text.trim())
  const objects = marks.map((mark) => ({ mark, ...markBounds(mark) }))
  const slices: SheetSlice[] = []
  let top = 0
  let row = 0
  const last = objects.reduce((n, m) => Math.max(n, m.bottom), 0)
  while (row < rows.length || top < last) {
    const next = objects.reduce(
      (y, m) => (m.bottom > top ? Math.min(y, m.top) : y),
      rows[row]?.y ?? Infinity,
    )
    if (next >= top + A4.h) top += Math.floor((next - top) / A4.h) * A4.h
    let end = top + A4.h
    if (!Number.isFinite(end) || end <= top) throw Error('Ungültige Position auf dem Notizblatt.')
    const first = row
    while (row < rows.length && rows[row].y < end) {
      if (rows[row].y + pitch > end && rows[row].y > top) {
        end = rows[row].y
        break
      }
      row++
    }
    const onPage = objects.filter((m) => m.bottom > top && m.top < end).map((m) => m.mark)
    if (row > first || onPage.length) {
      slices.push({ top, height: end - top, lines: rows.slice(first, row), marks: onPage })
    }
    top = end
  }
  // An intentionally blank sheet still has its title and book reference.
  if (!slices.length) slices.push({ top: 0, height: A4.h, lines: [], marks: [] })
  return slices
}
