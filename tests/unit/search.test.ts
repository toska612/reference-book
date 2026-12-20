import { expect, test } from 'vitest'
import { pagesOf } from '../../src/model'
import { defaultSearch, pageSummary, searchSelection } from '../../src/text'

const selection = { ...defaultSearch, scope: 'selection', from: true }
const book = pagesOf(8)
const select = (patch: Partial<typeof selection>, page = 4, pages = book) =>
  searchSelection({ ...selection, ...patch }, page, pages, book.length)

test('Aktuelle Seite und Umgebung sind unabhängig vom Schalter „Ab aktueller Seite“', () => {
  expect(select({ scope: 'page' }).pages).toEqual([4])
  expect(select({ before: '3', after: '' }).pages).toEqual([1, 2, 3])
  expect(select({ before: '0' }).pages).toEqual([5, 6])
  expect(select({}).pages).toEqual([2, 3, 5, 6])
  expect(select({ includeCurrent: true }).pages).toEqual([2, 3, 4, 5, 6])
  expect(select({ before: '', after: '0', includeCurrent: true }).pages).toEqual([4])
})

test('Die Umgebung endet am Buchrand und leere oder ungültige Bereiche liefern keine Treffer', () => {
  expect(select({ after: '2000' }, 7).pages).toEqual([5, 6, 8])
  expect(select({ before: '250' }, 1).pages).toEqual([2, 3])
  expect(select({ before: '0' }, 8)).toMatchObject({ pages: [], error: expect.any(String) })
  expect(select({ after: '0' }, 1)).toMatchObject({ pages: [], error: expect.any(String) })
  for (const before of ['-2', '1.5', '0', '1e3', 'abc'])
    expect(select({ before, after: '0' })).toMatchObject({ pages: [], error: expect.any(String) })
})

test('Seitenlisten unterstützen Bereiche und doppelte Angaben in der Reihenfolge des Buches', () => {
  const list = (pageList: string) => select({ specific: true, pageList })
  expect(list('6, 2, 4 – 2; 7-8, 3').pages).toEqual([2, 3, 4, 6, 7, 8])
  expect(list('')).toEqual({ pages: [] })
  for (const input of ['0', '2, 7-9', '2,', '3-', '2a'])
    expect(list(input)).toMatchObject({ pages: [], error: expect.any(String) })
  expect(pageSummary([2, 3, 4, 6, 8])).toBe('2–4, 6, 8')
  expect(pageSummary([1, 3, 5, 7, 9])).toBe('1, 3, 5, …')
})

test('In Sammlungen zählen nur enthaltene Seiten und Listen verwenden die PDF-Nummern', () => {
  const pages = [1, 4, 6, 8]
  expect(select({ before: '1', after: '1' }, 4, pages).pages).toEqual([1, 6])
  expect(select({ specific: true, pageList: '2–7' }, 4, pages).pages).toEqual([4, 6])
  expect(select({ specific: true, pageList: '3, 7' }, 4, pages).error).toContain('Sammlung')
  expect(pages).toEqual([1, 4, 6, 8])
})
