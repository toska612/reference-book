import { expect, test } from 'vitest'
import { insertChapter, isSystematicTitle, systematicHeading } from '../../src/text'
import type { Chapter } from '../../src/model'

test('Kapitel und Unterkapitel folgen Seite und Höhe, auch bei gleicher Position', () => {
  const top = { name: 'Anfang', page: 1, depth: 0 }
  const parent = { name: 'A', page: 2, y: 120, depth: 0 }
  const child = { ...parent, name: 'A.1', depth: 1 }
  const next = { ...child, name: 'A.2', y: 180 }
  const end = { name: 'B', page: 3, y: 10, depth: 0 }
  const entries = [end, child, next, top, parent].reduce(insertChapter, [] as Chapter[])
  expect(entries).toEqual([top, parent, child, next, end])
  const manual = [parent, next, child, top, end]
  const added = { ...child, y: 200, name: 'A.3' }
  expect(insertChapter(manual, added)).toEqual([parent, next, added, child, top, end])
})

test('Systematisches Inhaltsverzeichnis erkennt auch OCR-Zeilenumbrüche, aber keine Verweise', () => {
  const scan = (...lines: string[]) =>
    systematicHeading(lines.map((s, line) => ({ s, line, y: 25 * line, x: 25, w: 240, h: 12 })))
  expect(isSystematicTitle('II. Systematisches Inhaltsverzeichnis')).toBe(true)
  expect(scan('Seite IV', 'Systematisches', 'Inhaltsverzeichnis')?.y).toBe(25)
  expect(scan('SYSTEMATISCHES INHALTS-', 'VERZEICHNIS')?.y).toBe(0)
  expect(scan('Inhaltsverzeichnis', 'Systematisches Inhaltsverzeichnis .... 20')).toBeUndefined()
  expect(scan('Siehe systematisches Inhaltsverzeichnis')).toBeUndefined()
  expect(scan('Alphabetisches Inhaltsverzeichnis')).toBeUndefined()
})
