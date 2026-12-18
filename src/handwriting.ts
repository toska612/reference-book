import type { MillirecCharCnnCore } from 'millirec/char-cnn/core'
import type { Point } from './model'
import { recognize } from './pdf'
import { extract } from './text'

type Stroke = Point[]
type Group = { left: number; right: number; top: number; bottom: number; strokes: Stroke[] }
function extent(stroke: Stroke): Group {
  const area = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, strokes: [stroke] }
  for (const p of stroke) {
    area.left = Math.min(area.left, p.x)
    area.right = Math.max(area.right, p.x)
    area.top = Math.min(area.top, p.y)
    area.bottom = Math.max(area.bottom, p.y)
  }
  return area
}
function join(a: Group, b: Group) {
  a.left = Math.min(a.left, b.left)
  a.top = Math.min(a.top, b.top)
  a.right = Math.max(a.right, b.right)
  a.bottom = Math.max(a.bottom, b.bottom)
  a.strokes.push(...b.strokes)
}
const height = (a: Group) => a.bottom - a.top
// Cluster large strokes first, then attach crossbars, dots and accents.
// The order in IndexedDB is independent of the order on the paper.
export function inkLines(strokes: Stroke[]) {
  const rows: Group[] = []
  for (const s of strokes
    .filter((s) => s.length)
    .map(extent)
    .sort((a, b) => height(b) - height(a))) {
    const cy = (s.top + s.bottom) / 2
    let best: Group | undefined,
      distance = Infinity
    for (const row of rows) {
      const d = Math.abs(cy - (row.top + row.bottom) / 2)
      if (d < distance && d <= Math.max(3, 0.79 * height(row))) {
        distance = d
        best = row
      }
    }
    if (best) join(best, s)
    else rows.push(s)
  }
  return rows
    .sort((a, b) => a.top - b.top)
    .map((row) => {
      const chars: Group[] = []
      for (const s of row.strokes.map(extent).sort((a, b) => a.left - b.left)) {
        const prev = chars.at(-1)
        if (prev && s.left <= prev.right + height(row) * 0.028) join(prev, s)
        else chars.push(s)
      }
      return { row, chars }
    })
}
export const recognitionModes = {
  mixed: 'Druckschrift',
  capitals: 'Großbuchstaben',
  digits: 'Ziffern',
  ocr: 'Ganze Zeilen (OCR)',
}
export type InkMode = keyof typeof recognitionModes
let model: Promise<MillirecCharCnnCore> | undefined
async function classifier() {
  const { MillirecCharCnnCore } = await import('millirec/char-cnn/core')
  // Use the JS inference engine and locally packaged model weights.
  return MillirecCharCnnCore.create({ option: 'all', assetBase: '/engine/ink/', kernel: '' })
}
export async function readInk(strokes: Stroke[], mode: InkMode, language: string) {
  if (mode === 'ocr') {
    const canvas = inkPreview(strokes)
    const words = await recognize(canvas, language, { x: 0, y: 0, w: canvas.width, h: canvas.height })
    return extract(words, true).replaceAll('\t', ' ')
  }
  const engine = await (model ??= classifier().catch((error) => {
    model = undefined
    throw error
  }))
  const lines = []
  for (const { row, chars } of inkLines(strokes)) {
    let text = ''
    const caps =
      mode === 'capitals' ||
      (mode === 'mixed' && chars.length > 1 && chars.every((c) => height(c) > 0.77 * height(row)))
    for (const [i, c] of chars.entries()) {
      if (i && c.left - chars[i - 1].right > height(row) * 0.52) text += ' '
      const dots = c.strokes.filter(
        (s) => s.every((p) => p.y < c.top + height(c) * 0.23) && height(extent(s)) < height(c) * 0.15,
      )
      const umlaut = dots.length === 2 && mode !== 'digits'
      const input = umlaut ? c.strokes.filter((s) => !dots.includes(s)) : c.strokes
      const only = mode === 'digits' ? '0123456789' : caps ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : undefined
      const result = await engine.recognize(input, { only })
      let char = result?.[0]?.char ?? '?'
      if (umlaut && /[aou]/i.test(char)) char = (char + '\u0308').normalize('NFC')
      text += char
    }
    lines.push(text)
  }
  return lines.join('\n')
}

export function inkPreview(strokes: Stroke[]) {
  const canvas = document.createElement('canvas')
  const box = extent(strokes[0])
  for (const s of strokes.slice(1)) join(box, extent(s))
  const scale = Math.min(8, 1800 / (box.right - box.left || 1), 1000 / (height(box) || 1))
  canvas.width = Math.ceil((box.right - box.left) * scale) + 48
  canvas.height = Math.ceil(height(box) * scale) + 48
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.lineCap = g.lineJoin = 'round'
  g.lineWidth = Math.max(2, Math.min(14, (canvas.height - 48) / 15))
  for (const s of strokes) {
    g.beginPath()
    for (const p of s) g.lineTo(24 + (p.x - box.left) * scale, 24 + (p.y - box.top) * scale)
    const end = s.at(-1)!
    g.lineTo(24 + (end.x - box.left) * scale, 24 + (end.y - box.top) * scale)
    g.stroke()
  }
  return canvas
}
