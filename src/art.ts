import type { Mark, Point, Box, Sheet } from './model'
import { bitmap } from './native'
import { family, loadFont } from './fonts'
import { smooth, drawInk, inkWidth } from './ink'
export const A4 = { w: 595, h: 842 }
export const papers = ['Punktiert', 'Liniert', 'Kariert', 'Blanko']
export function paper(g: CanvasRenderingContext2D, s: Sheet, screen: boolean, neutral = false) {
  g.fillStyle = screen ? '#fffaf1' : '#fff'
  g.fillRect(0, 0, 595, 842)
  g.strokeStyle = neutral ? '#ddd' : '#ecd6d7'
  g.fillStyle = neutral ? '#ccc' : '#ddbec5'
  g.lineWidth = 0.7
  g.beginPath()
  if (s.paper === 'Punktiert') {
    for (let y = 22; y < 830; y += 22) for (let x = 22; x < 585; x += 22) g.fillRect(x, y, 1.9, 1.9)
  } else if (s.paper !== 'Blanko') {
    for (let y = 22; y < 830; y += 22) {
      g.moveTo(12, y)
      g.lineTo(583, y)
    }
    if (s.paper === 'Kariert')
      for (let x = 22; x < 585; x += 22) {
        g.moveTo(x, 12)
        g.lineTo(x, 830)
      }
  }
  g.stroke()
}
export function wrap(text: string, width: number, measure: (t: string) => number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const w of para.match(/\S+\s*|\s+/gu) || []) {
      if (line && measure(line + w) > width) {
        lines.push(line)
        line = ''
      }
      if (measure(w) > width) {
        for (const c of w) {
          if (measure(line + c) > width) {
            lines.push(line)
            line = ''
          }
          line += c
        }
      } else line += w
    }
    lines.push(line)
  }
  return lines
}
export function sheetText(g: CanvasRenderingContext2D, s: Sheet) {
  g.fillStyle = '#49323d'
  g.font = s.size + 'px ' + family(s.font)
  g.textBaseline = 'top'
  wrap(s.text, 539, (t) => g.measureText(t).width).forEach((l, i) =>
    g.fillText(l, 28, 30 + i * s.size * 1.5),
  )
}
export function paths(m: Mark) {
  const pts =
    m.points?.map((p) => ({ x: m.x + p.x * m.w, y: m.y + p.y * m.h, pressure: p.pressure })) || []
  return m.tool === 'pen' ? smooth(pts, m.smoothing) : pts
}
export function markPath<T extends Mark>(points: Point[], style: T) {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(1, Math.max(...xs) - x),
    h = Math.max(1, Math.max(...ys) - y)
  return {
    ...style,
    x,
    y,
    w,
    h,
    points: points.map((p) => ({ x: (p.x - x) / w, y: (p.y - y) / h, pressure: p.pressure })),
  }
}
export const images = new Map<string, HTMLImageElement>()
export async function prepare(list: Mark[], sheet?: Sheet) {
  const needed = new Set(list.filter((m) => m.text).map((m) => m.font))
  if (sheet?.text) needed.add(family(sheet.font))
  await Promise.all([...needed].map(loadFont))
  for (const m of list)
    if (m.image && !images.has(m.image)) {
      if (images.size > 80) images.delete(images.keys().next().value!)
      images.set(m.image, await bitmap(m.image))
    }
}
export function paint(g: CanvasRenderingContext2D, m: Mark) {
  const { x, y, w, h, color, fill, width, tool } = m
  g.save()
  g.translate(x + w / 2, y + h / 2)
  g.rotate((m.rotation * Math.PI) / 180)
  g.translate(-x - w / 2, -y - h / 2)
  g.globalAlpha = m.alpha
  g.lineWidth = width
  g.lineJoin = g.lineCap = 'round'
  g.strokeStyle = color
  g.fillStyle = fill
  g.beginPath()
  const points = paths(m)
  function end(a: Point, b: Point, type: string) {
    if (type === 'none') return
    g.save()
    g.translate(a.x, a.y)
    g.rotate(Math.atan2(a.y - b.y, a.x - b.x))
    g.beginPath()
    const d = width * 3 + 5
    if (type === 'dot') g.arc(0, 0, d * 0.36, 0, Math.PI * 2)
    else {
      g.moveTo(-d, -d * 0.5)
      g.lineTo(0, 0)
      g.lineTo(-d, d * 0.5)
    }
    g.stroke()
    g.restore()
  }
  switch (tool) {
    case 'sticker': {
      const image = images.get(m.image || '')
      if (image) g.drawImage(image, x, y, w, h)
      break
    }
    case 'marker':
      g.fillStyle = color
      g.fillRect(x, y, w, h)
      break
    case 'underline':
    case 'strike':
    case 'wave': {
      const yy = tool === 'strike' ? y + h * 0.52 : y + h
      g.moveTo(x, yy)
      if (tool === 'wave') {
        for (let i = 1; i <= w; i++) g.lineTo(x + i, yy + 1.6 * Math.sin(i * 0.82))
      } else g.lineTo(x + w, yy)
      g.stroke()
      break
    }
    case 'text':
    case 'free':
    case 'comment': {
      if (tool === 'comment') {
        g.fillStyle = fill === 'transparent' ? '#f6dce5' : fill
        g.roundRect(x, y, w, h, 5)
        g.fill()
        g.stroke()
        for (let j = 1; j <= 2; j++) {
          g.beginPath()
          g.moveTo(x + 0.22 * w, y + (h * j) / 3)
          g.lineTo(x + w * (j === 1 ? 0.79 : 0.6), y + (h * j) / 3)
          g.stroke()
        }
      } else {
        if (tool === 'text') {
          g.roundRect(x, y, w, h, 4)
          g.fill()
          g.stroke()
        }
        g.font = m.size + 'px ' + family(m.font)
        g.fillStyle = color
        g.textAlign = m.align
        g.textBaseline = 'top'
        g.beginPath()
        g.rect(x, y, w, h)
        g.clip()
        const left = x + (m.align === 'left' ? 5 : m.align === 'center' ? w / 2 : w - 5)
        wrap(m.text || '', w - 10, (t) => g.measureText(t).width).forEach((l, i) =>
          g.fillText(l, left, y + 5 + i * m.size * 1.25),
        )
      }
      break
    }
    case 'rect':
      g.rect(x, y, w, h)
      g.fill()
      g.stroke()
      break
    case 'ellipse':
      g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
      g.fill()
      g.stroke()
      break
    case 'pen':
      drawInk(g, points, m)
      break
    default: {
      if (!points.length) break
      const a = points[0],
        b = points.at(-1)!
      if (points.length === 1) {
        g.fillStyle = color
        g.arc(a.x, a.y, width / 2, 0, Math.PI * 2)
        g.fill()
        break
      }
      g.moveTo(a.x, a.y)
      for (const p of points.slice(1)) g.lineTo(p.x, p.y)
      if (tool === 'polygon') {
        g.closePath()
        g.fill()
      }
      g.stroke()
      if (tool === 'line' || tool === 'arrow') {
        end(a, b, m.start)
        end(b, a, m.end)
      }
    }
  }
  g.restore()
}
export function rotated(p: Point, b: Box, degrees: number) {
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    x = b.x + b.w / 2,
    y = b.y + b.h / 2
  return { x: x + (p.x - x) * c - (p.y - y) * s, y: y + (p.x - x) * s + (p.y - y) * c }
}
export function hits(p: Point, m: Mark, margin = 3) {
  p = rotated(p, m, -m.rotation)
  const d = m.tool === 'marker' ? margin : margin + m.width * (m.tool === 'pen' ? 2 : 0.5)
  if (['underline', 'strike', 'wave'].includes(m.tool)) {
    const y =
      m.y +
      (m.tool === 'strike' ? m.h * 0.52 : m.h) +
      (m.tool === 'wave' ? 1.6 * Math.sin((p.x - m.x) * 0.82) : 0)
    return p.x >= m.x - d && p.x <= m.x + m.w + d && Math.abs(p.y - y) <= d
  }
  if (p.x < m.x - d || p.x > m.x + m.w + d || p.y < m.y - d || p.y > m.y + m.h + d) return false
  if (m.tool !== 'pen' && m.tool !== 'line' && m.tool !== 'arrow') return true
  const pts = paths(m)
  return pts.some((a, i) => {
    const b = pts[i + 1] || a,
      x = b.x - a.x,
      y = b.y - a.y
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)))
    const radius = m.tool === 'pen' ? margin + inkWidth(m, a, b) / 2 : d
    return Math.hypot(p.x - a.x - k * x, p.y - a.y - k * y) <= radius
  })
}
// Paint order decides ties. A near miss must never win over a direct hit.
export function hitTarget<T extends Mark>(marks: T[], p: Point, tolerance: number, eraser = false) {
  let nearby: T | undefined
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]
    if (eraser && !['pen', 'marker', 'underline', 'strike', 'wave'].includes(m.tool)) continue
    if (hits(p, m, 0)) return m
    if (!nearby && hits(p, m, tolerance)) nearby = m
  }
  return nearby
}
