import { pagesOf, range, type Book, type IndexPage, type Word } from './model'
import { pageAnchor, pageNumber } from './pageOrder'
import { bounds, byLine, codePattern, joinCodes, extract, type Hit } from './text'

export type DirectoryPages = { systematic: number[]; alphabetical: number[] }
export type ReadPage = (page: number) => Promise<IndexPage>
export const allDirectoryPages = (d: DirectoryPages) => [...d.systematic, ...d.alphabetical]

export function parseDirectory(systematic: string, alphabetical: string, count: number) {
  const parse = (s: string) =>
    s.trim() ? range(s.trim().replace(/\s*[-–—]\s*/g, '-'), count).sort((a, b) => a - b) : []
  const d = { systematic: parse(systematic), alphabetical: parse(alphabetical) }
  const all = allDirectoryPages(d)
  if (!all.length) throw Error('Gib mindestens einen Seitenbereich ein.')
  if (new Set(all).size !== all.length) throw Error('Die Bereiche überschneiden sich.')
  return d
}

export function mapDirectory(d: DirectoryPages, convert: (n: number) => number): DirectoryPages {
  return {
    systematic: d.systematic.map(convert).filter(Boolean),
    alphabetical: d.alphabetical.map(convert).filter(Boolean),
  }
}

function heading(row: IndexPage) {
  const lines = byLine(row.words.filter((w) => w.y < row.h * 0.38))
  for (const [i, line] of lines.entries()) {
    for (const text of [extract(line), extract([...line, ...(lines[i + 1] ?? [])])]) {
      const key = text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/^[\divxlcdm]+[.)\s]+/, '')
        .replace(/[\s\u00ad‐‑–—.\-:]/g, '')
      if (key === 'systematischesinhaltsverzeichnis') return 'systematic'
      if (key === 'alphabetischesinhaltsverzeichnis') return 'alphabetical'
    }
  }
}

function codes(row: IndexPage) {
  return joinCodes(row.words).filter((w) => w.y < row.h * 0.91 && codePattern.test(w.s))
}

// The scan sometimes separates a capital from the rest of the same word
// ("G eschäftsordnung"). Join adjacent fragments for this view only.
export function directoryWords(words: Word[]) {
  const out: Word[] = []
  for (const w of joinCodes(words)) {
    const prev = out.at(-1)
    if (
      prev &&
      prev.line === w.line &&
      /^\p{Lu}$/u.test(prev.s) &&
      /^\p{Ll}/u.test(w.s) &&
      w.x > prev.x &&
      w.x - prev.x - prev.w < prev.h * 0.42
    ) {
      out[out.length - 1] = { ...prev, ...bounds([prev, w]), s: prev.s + w.s }
    } else out.push(w)
  }
  return out
}

export function directorySnippet(h: Hit, row?: IndexPage) {
  if (!row) return h.snippet
  const line = row.words.filter((w) => w.line === h.words[0].line)
  if (!line.length || line.length > 20) return h.snippet
  // Some scans store the margin numbers as a separate column. For a lone
  // number, include the label on the same visual row in the preview only.
  const [code] = line
  if (line.length === 1 && /^\d+(?:-\d+)?$/.test(code.s)) {
    const aligned = row.words.filter(
      (w) => Math.abs(w.y + w.h / 2 - (code.y + code.h / 2)) <= Math.min(w.h, code.h) * 0.4,
    )
    if (aligned.length <= 20 && aligned.some((w) => /\p{L}/u.test(w.s)))
      return extract(aligned.sort((a, b) => a.x - b.x))
  }
  return extract(line)
}

export async function detectDirectory(book: Book, read: ReadPage, hint?: number) {
  const starts: Partial<Record<keyof DirectoryPages, number>> = {}
  // Probe known page anchors first. Both headings must be present in the PDF.
  const possible = new Set([
    hint ?? 0,
    pageNumber(book, 15),
    pageNumber(book, 19),
    ...pagesOf(Math.min(40, book.count)),
  ])
  for (const n of possible) {
    if (n < 1 || n > book.count) continue
    const type = heading(await read(n))
    if (type) starts[type] ??= n
    if (starts.systematic && starts.alphabetical) break
  }
  const { systematic, alphabetical } = starts
  const d: DirectoryPages = { systematic: [], alphabetical: [] }
  if (systematic && alphabetical && systematic < alphabetical && alphabetical - systematic < 100) {
    for (let n = systematic; n < alphabetical; n++) {
      if (
        pageAnchor(book, n) < 100000 ||
        pageAnchor(book, systematic) >= 100000 ||
        codes(await read(n)).length >= 2
      )
        d.systematic.push(n)
    }
  } else if (systematic) d.systematic = [systematic]
  if (alphabetical) {
    d.alphabetical = [alphabetical]
    for (let n = alphabetical + 1; n <= Math.min(book.count, alphabetical + 32); n++) {
      const row = await read(n)
      const numbers = codes(row)
      // The first regulation has its identifier in the running header instead.
      if (numbers.some((w) => w.y < row.h * 0.075)) break
      if (numbers.filter((w) => w.x > row.w * 0.58).length < 2) {
        if (pageAnchor(book, n) >= 100000 && pageAnchor(book, alphabetical) < 100000) continue
        break
      }
      d.alphabetical.push(n)
    }
  }
  return d
}
