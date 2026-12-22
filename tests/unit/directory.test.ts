import { matches, defaultSearch } from '../../src/text'
import { expect, test } from 'vitest'
import type { Book, IndexPage, Word } from '../../src/model'
import {
  detectDirectory,
  directoryWords,
  directorySnippet,
  mapDirectory,
  parseDirectory,
} from '../../src/directory'
import { extendedBook, insertionPlan, pageNumber, pageAnchor } from '../../src/pageOrder'

const directoryMatches = (row: IndexPage, q: string) => matches(row, { ...defaultSearch, q })
const book: Book = {
  kind: 'book',
  count: 25,
  title: 'Beispiel',
  author: '',
  size: 1,
  cover: '',
  labels: [],
  outline: [],
  scan: false,
  first: { w: 595, h: 842 },
}
const word = (s: string, x: number, y: number): Word => ({ s, x, y, line: y, h: 12, w: 6 * s.length })
const row = (page: number, ...words: Word[]): IndexPage => ({
  ...book.first,
  id: 'p' + page,
  page,
  words,
  ocr: false,
  book: 'test',
})
function read(n: number) {
  switch (n) {
    case 1:
      return row(n, word('Systematisches Inhaltsverzeichnis ... 15', 20, 90))
    case 15:
      return row(n, word('Systematisches Inhalts-', 60, 60), word('verzeichnis', 60, 90))
    case 19:
      return row(n, word('Alphabetisches Inhaltsverzeichnis', 60, 60))
    case 20:
    case 21:
    case 22:
      return row(n, word('2010', 470, 90), word('2159-7', 470, 125))
    case 23:
      return row(n, word('0100', 475, 31), word('2010', 470, 90), word('2014', 470, 125))
    default:
      return row(n)
  }
}
test('Beide gedruckten Verzeichnisse erkennen und vor der ersten Vorschrift enden', async () => {
  const detected = await detectDirectory(book, async (n) => read(n))
  expect(detected).toEqual({ systematic: [15, 16, 17, 18], alphabetical: [19, 20, 21, 22] })
  expect(await detectDirectory(book, async (n) => row(n))).toEqual({ systematic: [], alphabetical: [] })
})
test('Eingefügte Fremdseiten verschieben die Übersicht und die selbst gewählten Seiten', async () => {
  const updated = extendedBook(
    book,
    '123456789',
    20,
    insertionPlan(book.count, 3, [
      { from: 1, to: 1, after: 2 },
      { from: 2, to: 2, after: 16 },
      { from: 3, to: 3, after: 20 },
    ]),
    [],
  )
  const manual = parseDirectory('15 – 18', '19, 20-22', 25)
  const expected = { systematic: [16, 17, 19, 20], alphabetical: [21, 22, 24, 25] }
  expect(mapDirectory(manual, (n) => pageNumber(updated, n))).toEqual(expected)
  expect(
    await detectDirectory(updated, async (n) => ({ ...read(pageAnchor(updated, n)), page: n })),
  ).toEqual(expected)
  expect(() => parseDirectory('5, 6', '6', 25)).toThrow('überschneiden')
  expect(() => parseDirectory('', '', 25)).toThrow()
  expect(() => parseDirectory('1-26', '', 25)).toThrow()
})
test('OCR-Ziffern einer Kennzahl verbinden, mehrere Treffer und Wortgruppen erhalten', () => {
  const p = row(
    3,
    word('11', 30, 100),
    word('02', 43, 100),
    word('1102', 440, 200),
    word('11', 20, 250),
    word('02', 470, 250),
    word('Eine', 20, 300),
    word('Ordnung', 60, 300),
  )
  expect(directoryMatches(p, '1102').map((h) => h.words[0].y)).toEqual([100, 200])
  expect(directoryMatches(p, 'eine Ordnung')).toHaveLength(1)
})

test('Verzeichnistreffer verwenden ihre eigene Zeile und belassen den gespeicherten Scan unverändert', () => {
  const original = row(
    19,
    word('A', 80, 160),
    word('bgeordnetenhaus', 88, 160),
    word('1102', 475, 160),
    word('Vertrag', 85, 184),
  )
  const copy = { ...original, words: directoryWords(original.words) }
  expect(directoryMatches(copy, 'Abgeordnetenhaus')).toHaveLength(1)
  expect(directorySnippet(directoryMatches(copy, '1102')[0], copy)).toBe('Abgeordnetenhaus 1102')
  expect(original.words.map((w) => w.s)).toEqual(['A', 'bgeordnetenhaus', '1102', 'Vertrag'])
})

test('Vier einzeln erkannte Ziffern in einer Zeile sind auch in der Buchsuche ein Treffer', () => {
  const p = row(
    12,
    ...['1', '1', '0', '2', '51'].map((s, i) => word(s, 100 + 8 * i, 100)),
    word('1', 30, 120),
    word('102', 280, 120),
  )
  const hits = matches(p, { ...defaultSearch, q: '1102' })
  expect(hits).toHaveLength(1)
  expect(hits[0].words[0]).toMatchObject({ s: '1102', x: 100, w: 30 })
  expect(p.words[0].s).toBe('1')
})

test('Ganze Zahlen schließen längere Nummern, Unterziffern und Buchstabenzusätze aus', () => {
  const values = [
    '22',
    '§22',
    '(22)',
    '22.',
    '122',
    '220',
    '22a',
    'ü22',
    '22,50',
    '1.22',
    '22-1',
    '22/7',
  ]
  const p = row(1, ...values.map((s, i) => word(s, 10, i * 18)))
  const q = { ...defaultSearch, q: '22' }
  expect(matches(p, q)).toHaveLength(values.length)
  expect(matches(p, { ...q, whole: true }).map((h) => h.words[0].s)).toEqual(values.slice(0, 4))
  expect(matches(p, { ...q, q: '22-1', whole: true })).toHaveLength(1)
})

test('Ganze Wörter beachten Umlaute, Phrasen, alle und beliebige Suchwörter', () => {
  const p = row(
    1,
    word('Größe', 10, 10),
    word('22', 70, 10),
    word('Übergröße', 10, 40),
    word('22a', 100, 40),
  )
  const q = { ...defaultSearch, q: 'größe 22', whole: true }
  expect(matches(p, q)[0].words).toEqual(p.words.slice(0, 2))
  expect(matches(p, { ...q, sensitive: true })).toHaveLength(0)
  expect(matches(p, { ...q, mode: 'all' })).toHaveLength(2)
  expect(matches(p, { ...q, mode: 'all', q: 'grö 22' })).toHaveLength(0)
  expect(matches(p, { ...q, mode: 'any', q: 'grö 22' })).toHaveLength(1)
  expect(matches(p, { ...q, q: '.*' })).toHaveLength(0)
})

test('Kurze OCR-Zahlen werden von angrenzenden Ziffern und der nächsten Spalte unterschieden', () => {
  const p = row(
    1,
    word('11', 10, 20),
    word('22', 23, 20),
    word('2', 70, 20),
    word('2', 78, 20),
    word('22', 210, 20),
    word('07', 320, 20),
  )
  const q = { ...defaultSearch, q: '22', whole: true }
  expect(matches(p, q).map((h) => h.words)).toEqual([p.words.slice(2, 4), p.words.slice(4, 5)])
})

test('Treffervorschau zeigt die Beschriftung zur separaten Nummernspalte im VSV', () => {
  const p = row(
    17,
    word('22', 83, 152),
    word('2242', 83, 167),
    word('Kulturelle', 151, 151),
    word('Angelegenheiten', 208, 151),
    word('Gesetz', 151, 166),
  )
  const hit = matches(p, { ...defaultSearch, q: '22', whole: true })[0]
  expect(directorySnippet(hit, p)).toBe('22 Kulturelle Angelegenheiten')
  expect(hit.words).toEqual([p.words[0]])
  expect(p.words[1].s).toBe('2242')
})
