import { type Point, type Word } from './model'
import { byLine, bounds } from './text'

// Work in unscaled document coordinates. A short line still owns the white
// space to its right, even if a longer line above or below has text there.
export function textDrag(words: Word[], start: Point) {
  const rows = byLine(words).map((line, index) => {
    const box = bounds(line)
    const centers = line.map((w) => w.y + w.h / 2).sort((a, b) => a - b)
    return { ...box, center: centers[Math.floor(line.length / 2)], line, index }
  })
  type Row = (typeof rows)[number]
  function horizontalGap(row: Row, x: number) {
    return Math.max(0, row.x - x, x - row.x - row.w)
  }
  let first: Row | undefined
  for (const row of rows) {
    const dy = Math.abs(start.y - row.center)
    if (dy > row.h * 0.85) continue
    const best = first ? Math.abs(start.y - first.center) : Infinity
    if (
      dy < best ||
      (first && dy === best && horizontalGap(row, start.x) < horizontalGap(first, start.x))
    )
      first = row
  }
  if (!first || Math.abs(first.line[0].angle ?? 0) > 0.1) return
  const anchor = first
  return (end: Point) => {
    let last = anchor
    const dy = end.y - start.y
    // Enter the core of the next row before extending the selection. Starting
    // near the baseline must not turn a tiny diagonal into a second line.
    if (Math.abs(dy) >= anchor.h * 0.5) {
      const direction = Math.sign(dy)
      for (const row of rows) {
        const distance = (row.center - anchor.center) * direction
        if (distance < Math.min(row.h, anchor.h) * 0.5) continue
        if ((row.center - end.y) * direction > Math.min(row.h, distance) * 0.25) continue
        const advance = (row.center - last.center) * direction
        if (advance > 0 || (advance === 0 && horizontalGap(row, end.x) < horizontalGap(last, end.x)))
          last = row
      }
    }
    const reverse = last === anchor ? end.x < start.x : last.index < anchor.index
    const [left, right] = reverse ? [end, start] : [start, end]
    const [from, to] = reverse ? [last, anchor] : [anchor, last]
    const a = from.line.find((w) => w.x + w.w > left.x)
    const b = to.line.findLast((w) => w.x < right.x)
    const lo = a ? words.indexOf(a) : words.indexOf(from.line.at(-1)!) + 1
    const hi = b ? words.indexOf(b) + 1 : words.indexOf(to.line[0])
    return { words: words.slice(lo, hi), reverse, lo, hi }
  }
}
