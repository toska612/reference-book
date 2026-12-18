import type { Word } from './model'
import { byLine, clean, extract } from './text'

export type ReadingBlock = {
  kind: 'heading' | 'paragraph' | 'small' | 'columns'
  y: number
  text: string
  lines: number[]
}

// Respect the order of the embedded text / OCR. Never infer new column order
// from y alone: footnotes and parallel columns may otherwise be interleaved.
export function readingBlocks(words: Word[]) {
  const blocks: ReadingBlock[] = []
  if (!words.length) return blocks
  const heights = words.map((w) => w.h).sort((a, b) => a - b)
  const base = heights[Math.floor(heights.length / 2)] || 12
  let last: Word | undefined
  for (const row of byLine(words)) {
    const first = row[0]
    const columns = row.some((w, i) => i > 0 && w.x - row[i - 1].x - row[i - 1].w > base * 1.6)
    const kind = columns
      ? 'columns'
      : first.h > base * 1.28
        ? 'heading'
        : first.h < base * 0.79
          ? 'small'
          : 'paragraph'
    const text = extract(row, columns)
    const prev = blocks.at(-1)
    const newParagraph =
      !last ||
      !prev ||
      prev.kind !== kind ||
      kind === 'heading' ||
      first.y < last.y - base * 0.4 ||
      first.y - last.y > base * 1.85 ||
      Math.abs(first.x - last.x) > base * 2 ||
      /^(?:§|[•▪◦–]|\(\d+[a-z]?\)|\d+[.)]\s|[a-z]\)\s)/i.test(text)
    if (newParagraph) {
      blocks.push({ kind, text, y: first.y, lines: [first.line] })
    } else {
      prev.text = columns ? prev.text + '\n' + text : clean(prev.text + '\n' + text)
      prev.lines.push(first.line)
    }
    last = first
  }
  return blocks
}
