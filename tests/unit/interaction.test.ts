import { test, expect } from 'vitest'
import { inkWidth, smooth } from '../../src/ink'
import { readingBlocks } from '../../src/reflow'
import { hitTarget, markPath } from '../../src/art'
import { commentGroups, geometry, styleFor, type Mark, type Item, markerColors } from '../../src/model'
const mark: Item<Mark> = {
  id: 'a',
  kind: 'mark',
  page: 1,
  tool: 'marker',
  rotation: 0,
  x: 10,
  y: 15,
  w: 100,
  h: 18,
  ...styleFor('marker'),
}
test('palette has six distinct named tones at a readable initial opacity', () => {
  expect(new Set(markerColors.map((a) => a[1])).size).toBe(6)
  expect(mark.alpha).toBe(0.3)
  expect(mark.color).toBe(markerColors[0][1])
})
test('actual stroke beats the bounding box, overlap follows paint order, rotation and eligibility', () => {
  const top = markPath(
    [
      { x: 10, y: 15 },
      { x: 110, y: 33 },
    ],
    { ...mark, id: 'b', tool: 'pen' as const },
  )
  const comment = { ...mark, tool: 'comment' as const },
    sticker = { ...mark, tool: 'sticker' as const }
  const stack = [mark, top, comment, sticker]
  expect(hitTarget(stack, { x: 11, y: 31 }, 3, true)).toBe(mark)
  expect(hitTarget(stack, { x: 60, y: 24 }, 3, true)).toBe(top)
  expect(hitTarget([mark, { ...mark, id: 'above', y: 34 }], { x: 60, y: 32 }, 5, true)).toBe(mark)
  expect(hitTarget([comment, sticker], { x: 60, y: 24 }, 5, true)).toBeUndefined()
  const turned = { ...mark, rotation: 90 }
  expect(hitTarget([turned], { x: 60, y: 55 }, 0, true)).toBe(turned)
  expect(hitTarget([turned], { x: 90, y: 22 }, 0, true)).toBeUndefined()
})
test('margin anchors are projected, clamped and clustered only in display pixels', () => {
  const g = geometry({ w: 595, h: 842 }, { x: 30, y: 20, w: 535, h: 802 }, 90)
  const group = [60, 80, 150, 500].map((x, i) => ({
    ...mark,
    tool: 'comment' as const,
    x,
    id: String(i),
  }))
  expect(commentGroups(group, g, 1).map((a) => [a.top, a.marks.length])).toEqual([
    [8, 2],
    [98, 1],
    [448, 1],
  ])
  expect(commentGroups(group, g, 3)).toHaveLength(4)
  expect(commentGroups(group, g, 0.1).map((a) => a.top)).toEqual([0])
})

test('Glättung lässt Original, Druck und Endpunkte intakt, alte Stifte behalten ihre Breite', () => {
  const points = [
    { x: 1, y: 0 },
    { x: 2, y: 4, pressure: 0.8 },
    { x: 3, y: 0 },
  ]
  expect(smooth(points)).toBe(points)
  const result = smooth(points, 85)
  expect(points[1].y).toBe(4)
  expect(result[0]).toEqual(points[0])
  expect(result[2]).toEqual(points[2])
  expect(result[1].pressure).toBe(0.8)
  expect(result[1].y).toBeLessThan(4)
  const old = { ...styleFor('pen'), penKind: undefined, smoothing: undefined }
  expect(inkWidth(old, points[0], points[1])).toBe(old.width)
  const nib = { ...old, penKind: 'Füller' as const }
  expect(inkWidth(nib, points[0], points[1])).toBeGreaterThan(inkWidth(nib, points[1], points[0]))
  const brush = { ...old, penKind: 'Kalligrafiestift' as const }
  expect(inkWidth(brush, points[0], { x: 5, y: -3 })).toBeLessThan(
    inkWidth(brush, points[0], { x: 5, y: 3 }),
  )
})

test('Lesetext hält Quellzeilen, Tabellen und Fußnoten beim Umbruch auseinander', () => {
  const word = (s: string, line: number, y: number, h = 12, x = 5) => ({ s, line, y, x, h, w: 40 })
  const words = [
    word('Garten', 1, 5, 21),
    word('Blumen-', 2, 40),
    word('wiese', 3, 55),
    word('Rose', 4, 90),
    word('Rot', 4, 90, 12, 120),
    word('Klee', 5, 105),
    word('Grün', 5, 105, 12, 120),
    word('Anmerkung', 6, 154, 8),
  ]
  const before = structuredClone(words)
  expect(readingBlocks(words)).toEqual([
    { kind: 'heading', text: 'Garten', y: 5, lines: [1] },
    { kind: 'paragraph', text: 'Blumenwiese', y: 40, lines: [2, 3] },
    { kind: 'columns', text: 'Rose\tRot\nKlee\tGrün', y: 90, lines: [4, 5] },
    { kind: 'small', text: 'Anmerkung', y: 154, lines: [6] },
  ])
  expect(words).toEqual(before)
  expect(readingBlocks([])).toEqual([])
})
