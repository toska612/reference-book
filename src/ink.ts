import type { Point, Style } from './model'

// Preserve the sampled points in the archive. Smooth in page coordinates so
// zoom, the eraser, the recognition crop and PDF output all see the same path.
export function smooth(points: Point[], level = 0) {
  if (!level || points.length < 3) return points
  let result = points
  for (let pass = 0; pass < 3; pass++) {
    const strength = (level / 100) * 0.72
    result = result.map((p, i, all) => {
      const a = all[i - 1],
        b = all[i + 1]
      if (!a || !b) return p
      const dx = (a.x + b.x) / 2 - p.x,
        dy = (a.y + b.y) / 2 - p.y
      // Limit movement at the pointed corners of letters such as M and V.
      const k = strength / Math.max(1, Math.hypot(dx, dy) / 2.5)
      return { x: p.x + k * dx, y: p.y + k * dy, pressure: p.pressure }
    })
  }
  return result
}

export function inkWidth(s: Style, a: Point, b: Point) {
  const width = s.width * (s.usePressure ? 0.4 + 1.2 * (b.pressure || 0.5) : 1)
  const dx = b.x - a.x,
    dy = b.y - a.y
  const length = Math.hypot(dx, dy) || 1
  switch (s.penKind) {
    case 'Kalligrafiestift':
      // Width of an angled chisel across the direction of travel.
      return width * (0.36 + (1.94 * Math.abs(0.6 * dx + 0.8 * dy)) / length)
    case 'Füller':
      return width * (0.68 + 0.72 * Math.max(0, dy / length) + (0.16 * Math.abs(dy)) / length)
    case 'Bleistift':
      return width * 1.14
    default:
      return width
  }
}

export function drawInk(g: CanvasRenderingContext2D, points: Point[], s: Style) {
  const first = points[0]
  if (!first) return
  g.save()
  g.strokeStyle = g.fillStyle = s.color
  g.lineJoin = g.lineCap = 'round'
  g.globalAlpha = s.alpha
  if (s.penKind === 'Bleistift') g.globalAlpha *= 0.54
  g.beginPath()
  if (points.length === 1) {
    g.arc(first.x, first.y, s.width / 2, 0, Math.PI * 2)
    g.fill()
  } else if (!s.usePressure && (!s.penKind || s.penKind === 'Kugelschreiber')) {
    g.lineWidth = s.width
    g.moveTo(first.x, first.y)
    for (let i = 1; i < points.length; i++) g.lineTo(points[i].x, points[i].y)
    g.stroke()
  } else {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      const w = inkWidth(s, a, b)
      g.beginPath()
      g.lineWidth = w
      if (s.penKind === 'Bleistift') {
        // Fine graphite strands. Repeatable instead of new noise on every frame.
        const dx = b.x - a.x,
          dy = b.y - a.y,
          len = Math.hypot(dx, dy) || 1
        g.lineWidth = Math.max(0.24, w * 0.23)
        for (let j = 0; j < 5; j++) {
          const offset = ((j - 2 + Math.sin(61 * i + 13 * j) * 0.45) * w * 0.22) / len
          g.moveTo(a.x - dy * offset, a.y + dx * offset)
          g.lineTo(b.x - dy * offset, b.y + dx * offset)
        }
      } else {
        g.moveTo(a.x, a.y)
        g.lineTo(b.x, b.y)
      }
      g.stroke()
    }
  }
  g.restore()
}
