import { test, expect } from 'vitest'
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
