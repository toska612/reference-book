import { expect, test } from 'vitest'
import { textDrag } from '../../src/textDrag'
import type { Word } from '../../src/model'

const words: Word[] = [
  { s: 'Oben', line: 1, x: 10, y: 0, w: 140, h: 10 },
  { s: 'Blaue', line: 2, x: 10, y: 11, w: 24, h: 10 },
  { s: 'Blumen', line: 2, x: 40, y: 11, w: 30, h: 10 },
  { s: 'Unten', line: 3, x: 10, y: 22, w: 140, h: 10 },
]

test('Freiraum hinter einem Wort gehört auch bei enger Schrift zur Startzeile', () => {
  const back = textDrag(words, { x: 143, y: 16 })!
  expect(back({ x: 80, y: 10 }).words).toEqual([])
  expect(back({ x: 37, y: 9 }).words).toEqual([words[2]])
  expect(back({ x: 10, y: 23 }).words).toEqual(words.slice(1, 3))
  const forward = textDrag(words, { x: 37, y: 20 })!
  expect(forward({ x: 127, y: 24 }).words).toEqual([words[2]])
  expect(textDrag(words, { x: 23, y: 80 })).toBeUndefined()
})

test('Bewusste Zeilenwechsel folgen der Leserichtung, auch rückwärts und wieder zurück', () => {
  const start = { x: 35, y: 16 },
    end = { x: 48, y: 27 }
  const down = textDrag(words, start)!
  expect(down(end).words).toEqual(words.slice(2))
  expect(down({ x: 48, y: 16 }).words).toEqual([words[2]])
  expect(textDrag(words, end)!(start)).toMatchObject({ reverse: true, words: words.slice(2) })
  expect(textDrag(words, { x: 97, y: 5 })!(end).words).toEqual(words)
})
