import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouse,
  type PointerEvent as ReactPointer,
} from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bookmark, NotebookPen, Check, X } from 'lucide-react'
import { db, pageKey } from './db'
import {
  geometry,
  rect,
  resize,
  manualCrop,
  clamp,
  type Point,
  type Box,
  type Item,
  type Mark,
  type Sheet,
  type Sticker,
  type Word,
  type Size,
  type View,
} from './model'
import { hitTarget, markPath, paint, paper, prepare, rotated, images, paths } from './art'
import {
  indexOne,
  render,
  type Page,
  type PDF,
  optional,
  raster,
  findCrop,
  slice,
  recognize,
  destination,
  size,
} from './pdf'
import { inside, extract, bounds, byLine } from './text'
import { textDrag } from './textDrag'
import { external, tablet } from './native'
import { alertError, Btn } from './ui'
import { A4, markBounds, writingStyle, lineHeight, sheetInset } from './sheetLayout'
import type { Workspace } from './workspace'
export function cropFor(v: View, s: Size, crop?: Box) {
  return v.crop === 'auto' ? crop : v.crop === 'manual' ? manualCrop(s, v.edges) : undefined
}
export const filters: Record<string, string> = {
  Original: 'none',
  Creme: 'sepia(.26)',
  Blush: 'sepia(.32) hue-rotate(293deg)',
  Dunkel: 'invert(.9) hue-rotate(180deg)',
  Umkehr: 'invert(1)',
  Schwarzweiß: 'grayscale(1)',
  Kontrast: 'contrast(1.6)',
  Eigene: 'url(#eigene)',
}
export function scanFilter(v: View) {
  const effects = [filters[v.filter]]
  if (v.brightness !== 100) effects.push('brightness(' + v.brightness + '%)')
  if (v.contrast !== 100) effects.push('contrast(' + v.contrast + '%)')
  return effects.filter((e) => e && e !== 'none').join(' ') || 'none'
}
export function Filter({ v }: { v: View }) {
  const channel = (i: number) =>
    [v.dark, v.light].map((s) => parseInt(s.slice(i, i + 2), 16) / 255).join(' ')
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }}>
      <filter id="eigene" colorInterpolationFilters="sRGB">
        <feColorMatrix type="saturate" values="0" />
        <feComponentTransfer>
          <feFuncR type="table" tableValues={channel(1)} />
          <feFuncG type="table" tableValues={channel(3)} />
          <feFuncB type="table" tableValues={channel(5)} />
        </feComponentTransfer>
      </filter>
    </svg>
  )
}
export function useNear() {
  const ref = useRef<HTMLDivElement>(null),
    [near, set] = useState(false)
  useEffect(() => {
    const obs = new IntersectionObserver(([entry]) => set(entry.isIntersecting), {
      rootMargin: '650px 240px',
    })
    if (ref.current) obs.observe(ref.current)
    return () => obs.disconnect()
  }, [])
  return [ref, near] as const
}
export const PdfCanvas = memo(function PdfCanvas({
  p,
  z,
  config,
  filter = 'none',
}: {
  p: Page
  z: number
  config?: ReturnType<PDF['getOptionalContentConfig']>
  filter?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    let active = true
    const task = render(p, c, z, config)
    task.promise.catch((e) => {
      if (active && e.name !== 'RenderingCancelledException') alertError(e)
    })
    return () => {
      active = false
      task.cancel()
      c.width = 0
    }
  }, [p, z, config])
  return <canvas className="under" style={{ filter }} ref={ref} />
})
export function Thumbnail({
  pdf,
  page,
  width = 230,
  config,
}: {
  pdf: PDF
  page: number
  width?: number
  config?: ReturnType<PDF['getOptionalContentConfig']>
}) {
  const [ref, near] = useNear(),
    [p, set] = useState<Page>()
  useEffect(() => {
    let on = true
    if (near)
      pdf
        .getPage(page)
        .then((a) => {
          if (on) set(a)
        })
        .catch((e) => {
          if (on) alertError(e)
        })
    return () => {
      on = false
    }
  }, [near, page, pdf])
  return (
    <div ref={ref} className="thumb" style={{ aspectRatio: p ? size(p).w / size(p).h : 595 / 842 }}>
      {p && near && <PdfCanvas p={p} z={width / size(p).w} config={config} />}
    </div>
  )
}
export const TextLayer = memo(function TextLayer({ words }: { words: Word[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const nodes = Array.from(ref.current!.children) as HTMLElement[]
    const widths = nodes.map((n) => n.offsetWidth)
    nodes.forEach(
      (n, i) =>
        (n.style.transform =
          'rotate(' +
          (words[i].angle || 0) +
          'rad) scaleX(' +
          words[i].w / Math.max(1, widths[i]) +
          ')'),
    )
  }, [words])
  return (
    <div className="words" ref={ref}>
      {words.map((w, i) => (
        <span
          key={i}
          data-word={i}
          style={{ left: w.x, top: w.y, height: w.h, fontSize: w.h, lineHeight: 1 }}
        >
          {w.s}{' '}
        </span>
      ))}
    </div>
  )
})
type Link = { box: Box; url?: string; dest?: unknown; title?: string }
function Links({ p, r }: { p: Page; r: Workspace }) {
  const [links, set] = useState<Link[]>([])
  useEffect(() => {
    let on = true
    const vp = p.getViewport({ scale: 1 })
    p.getAnnotations()
      .then((list) => {
        if (on)
          set(
            list
              .filter((a) => a.subtype === 'Link' && (a.url || a.dest))
              .map((a) => {
                const [x, y] = vp.convertToViewportPoint(a.rect[0], a.rect[1]),
                  [u, v] = vp.convertToViewportPoint(a.rect[2], a.rect[3])
                return {
                  box: rect({ x, y }, { x: u, y: v }),
                  url: a.url,
                  dest: a.dest,
                  title: a.titleObj?.str,
                }
              }),
          )
      })
      .catch((e) => {
        if (on) alertError(e)
      })
    return () => {
      on = false
    }
  }, [p])
  return (
    <>
      {links.map((a, i) => (
        <button
          key={i}
          className={'pdf-link ' + (r.v.links ? 'lit' : '')}
          title={a.url || a.title || 'PDF-Verweis'}
          style={boxStyle(a.box)}
          onClick={async () => {
            if (a.url) {
              if (confirm('Externen Link öffnen?\n' + a.url)) external(a.url)
            } else {
              const d = await destination(r.pdf, a.dest)
              if (d) r.go(d.page, d.y)
            }
          }}
        />
      ))}
    </>
  )
}
const boxStyle = (b: Box) => ({ left: b.x, top: b.y, width: b.w, height: b.h })
const textTools = ['underline', 'wave', 'strike', 'marker']
type Drag = {
  start: Point
  initial?: Item<Mark>
  corner?: string
  points: Point[]
  draft?: Item<Mark>
  pan?: Point
  pointer: number
  erased?: Set<string>
  text?: ReturnType<typeof textDrag>
}
type OverlayProps = {
  s: Size
  z: number
  marks: Mark[]
  sheet?: Sheet
  top?: number
}

function Overlay({ s, z, marks, sheet, top = 0 }: OverlayProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = canvas.current!
    const k = Math.min(z * devicePixelRatio, 3, Math.sqrt(6000000 / (s.w * s.h)))
    const visible = sheet
      ? marks.filter((m) => {
          const bounds = markBounds(m)
          return bounds.bottom + m.width >= top && bounds.top - m.width <= top + s.h
        })
      : marks
    let on = true
    function draw() {
      if (!on) return
      c.width = Math.ceil(s.w * k)
      c.height = Math.ceil(s.h * k)
      const ctx = c.getContext('2d')!
      ctx.scale(c.width / s.w, c.height / s.h)
      if (sheet) paper(ctx, sheet, true)
      ctx.translate(0, -top)
      for (const mark of visible) paint(ctx, mark)
    }
    if (visible.some((m) => m.text || (m.image && !images.has(m.image))))
      prepare(visible).then(draw).catch(alertError)
    else draw()
    return () => {
      on = false
    }
  }, [z, s.w, s.h, marks, sheet?.paper, top])
  return <canvas className="overlay" style={sheet ? { top, height: s.h } : undefined} ref={canvas} />
}

// Each part of the sheet has the same document coordinates. Keep only the visible
// parts and their neighbors in memory, even for notes longer than a canvas can be.
function SheetPaper(props: OverlayProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState({ first: 0, last: 1 })
  const count = props.s.h / A4.h
  useLayoutEffect(() => {
    const scroller = ref.current!.closest('.sheetBody')!
    const height = A4.h * props.z
    function refresh() {
      const first = Math.max(0, Math.floor(scroller.scrollTop / height) - 1)
      const last = Math.ceil((scroller.scrollTop + scroller.clientHeight) / height)
      setVisible((old) => (old.first === first && old.last === last ? old : { first, last }))
    }
    refresh()
    const observer = new ResizeObserver(refresh)
    observer.observe(scroller)
    scroller.addEventListener('scroll', refresh)
    return () => {
      scroller.removeEventListener('scroll', refresh)
      observer.disconnect()
    }
  }, [props.z, count])
  const tiles = []
  for (let n = visible.first; n <= visible.last && n < count; n++)
    tiles.push(<Overlay {...props} key={n} top={n * A4.h} s={A4} />)
  return (
    <div ref={ref} aria-hidden="true">
      {tiles}
    </div>
  )
}

export function Surface({
  r,
  page,
  s,
  z,
  p,
  crop,
  sheet,
  onTextHeight,
  config,
}: {
  r: Workspace
  page: number
  s: Size
  z: number
  p?: Page
  crop?: Box
  sheet?: Item<Sheet>
  onTextHeight?: (height: number) => void
  config?: ReturnType<PDF['getOptionalContentConfig']>
}) {
  const { v, tool } = r
  const ref = useRef<HTMLDivElement>(null),
    drag = useRef<Drag | null>(null)
  const [preview, draft] = useState<Item<Mark>[]>(),
    [area, setArea] = useState<Box>(),
    [polygon, poly] = useState<Point[]>([]),
    [lens, setLens] = useState<{ x: number; y: number; data: string }>()
  const idx = useLiveQuery(
    () => (sheet ? undefined : db.pages.get(pageKey(r.book, page))),
    [page, r.id, sheet?.id],
  )
  const words = idx?.words
  const g = geometry(s, crop, sheet ? 0 : v.rotate)
  const [erased, previewErase] = useState<Set<string>>()
  const marks = useMemo(
    () =>
      r.marks.filter(
        (m) =>
          m.page === page && (m.sheet || '') === (sheet?.id || '') && (sheet || m.tool !== 'comment'),
      ),
    [r.marks, page, sheet?.id],
  )
  const tmp = preview?.[0]
  const visible = useMemo(() => {
    const current = preview ? [...marks.filter((m) => m.id !== tmp?.id), ...preview] : marks
    return erased ? current.filter((m) => !erased.has(m.id)) : current
  }, [marks, preview, erased])
  const chosen = marks.find((m) => m.id === r.selected)
  const active = tmp && tmp.id === chosen?.id ? tmp : chosen
  const read = tool === 'read' && !r.space
  const grid = !sheet && v.layout === 'grid'
  const notes = r.sheets.filter((n) => n.page === page)
  const sheetOpen = r.sheet?.page === page
  const bookmarks = sheet ? [] : r.bookmarks.filter((b) => b.page === page)
  const textEdit = sheet && r.editingSheet && read
  useEffect(() => {
    if (sheet || !p || idx || v.paused) return
    const controller = new AbortController()
    indexOne(r.book, p, undefined, false, controller.signal).catch((e) => {
      if (!controller.signal.aborted) alertError(e)
    })
    return () => controller.abort()
  }, [p, !!idx, v.paused])
  useEffect(() => {
    drag.current = null
    poly([])
    previewErase(undefined)
    draft(undefined)
    setArea(undefined)
    setLens(undefined)
  }, [tool, r.space])
  useEffect(() => {
    // A second finger can land on the opposite page of the spread.
    function cancelPinch(e: TouchEvent) {
      if (e.touches.length < 2 || !drag.current || !['erase', 'marker', 'inkText'].includes(tool)) return
      drag.current = null
      draft(undefined)
      previewErase(undefined)
      setArea(undefined)
    }
    document.addEventListener('touchstart', cancelPinch, { passive: true })
    return () => document.removeEventListener('touchstart', cancelPinch)
  }, [tool])
  function point(e: { clientX: number; clientY: number; pressure?: number }): Point {
    const b = ref.current!.getBoundingClientRect(),
      a = g.toDoc((e.clientX - b.left) / z, (e.clientY - b.top) / z)
    return { x: clamp(a.x, 0, s.w), y: clamp(a.y, 0, s.h), pressure: e.pressure }
  }
  function putSticker(st: Item<Sticker>, pos: Point) {
    const w = Math.min(s.w * 0.15, s.h * 0.9 * st.ratio),
      h = w / st.ratio
    void r.place({
      ...r.blank(
        'sticker',
        page,
        { x: clamp(pos.x - w / 2, 0, s.w - w), y: clamp(pos.y - h / 2, 0, s.h - h), w, h },
        sheet?.id,
      ),
      image: st.src,
    })
  }
  function eraseTo(d: Drag, a: Point) {
    // Sample between pointer events. Keep the original hit stack for the entire gesture.
    const from = d.points[0],
      dx = a.x - from.x,
      dy = a.y - from.y
    const steps = Math.max(1, Math.ceil((Math.hypot(dx, dy) * z) / 3))
    const ids = d.erased!,
      before = ids.size
    for (let i = 1; i <= steps; i++) {
      const target = hitTarget(
        marks,
        { x: from.x + (dx * i) / steps, y: from.y + (dy * i) / steps },
        3 / z,
        true,
      )
      if (!target || ids.has(target.id)) continue
      ids.add(target.id)
      if (target.markerGroup)
        for (const m of marks)
          if (m.tool === 'marker' && m.markerGroup === target.markerGroup) ids.add(m.id)
    }
    d.points[0] = a
    if (ids.size !== before) previewErase(new Set(ids))
  }
  function start(e: ReactPointer<HTMLDivElement>) {
    if (e.button !== 0 || grid || textEdit || (e.target as Element).closest('button,textarea')) return
    const a = point(e),
      touch = e.pointerType === 'touch'
    if (!e.isPrimary) return
    if (!sheet && page !== v.page) r.update({ page })
    if (r.card?.tool === 'comment' && !r.card.sheet) {
      r.edit('')
      r.select('')
    }
    const corner = (e.target as HTMLElement).dataset.corner
    const m = corner ? chosen : hitTarget(marks, a, 4 / z)
    const hand = r.space || tool === 'hand'
    const selectable =
      tool === 'select' || (read && m && ['comment', 'text', 'free', 'sticker'].includes(m.tool))
    const d: Drag = { pointer: e.pointerId, start: a, points: [a] }
    if (read && !selectable) {
      if (!m) {
        r.select('')
        r.setText(null)
      }
      // Touch keeps the browser's long-press handles and scrolling.
      if (!touch && !e.shiftKey && words?.length && (e.target as Element).closest('.words')) {
        d.text = textDrag(words, a)
        if (d.text) {
          drag.current = d
          ;(e.target as Element).setPointerCapture(e.pointerId)
        }
      }
      return
    }
    if (
      hand ||
      (touch && !m && tool === 'select') ||
      (touch &&
        !selectable &&
        ![
          'sticker',
          'comment',
          'text',
          'free',
          'area',
          'table',
          'zoom',
          'ocr',
          'inkText',
          'lens',
          'erase',
          'marker',
        ].includes(tool))
    ) {
      if (hand && touch) return
      if (tool === 'select') r.select('')
      d.pan = { x: e.clientX, y: e.clientY }
    } else if (selectable) {
      r.select(m?.id || '')
      if (!m) return
      if (m.tool === 'comment' || (read && m.tool !== 'sticker')) r.edit(m.id)
      if (!corner && r.selected !== m.id) {
        if (read && m.tool === 'sticker') r.choose('select')
        r.select(m.id)
        return
      }
      d.initial = m
      d.corner = corner
    } else if (tool === 'sticker') {
      if (r.sticker) putSticker(r.sticker, a)
      return
    } else if (['comment', 'text', 'free'].includes(tool)) {
      const w = tool === 'comment' ? 26 : Math.min(200, s.w),
        h = tool === 'comment' ? 26 : 68
      void r.place({
        ...r.blank(
          tool,
          page,
          tool === 'comment' && !sheet
            ? { x: a.x, y: a.y, w, h }
            : { x: Math.min(a.x, s.w - w), y: Math.min(a.y, s.h - h), w, h },
          sheet?.id,
        ),
        text: '',
      })
      return
    } else if (tool === 'polygon') {
      const points = [...polygon, a]
      poly(points)
      draft([markPath(points, r.blank(tool, page, { x: 0, y: 0, w: 1, h: 1 }, sheet?.id))])
      return
    } else if (tool === 'erase') {
      d.erased = new Set()
      eraseTo(d, a)
    } else if (textTools.includes(tool) && words?.length) {
      d.text = textDrag(words, a)
    }
    drag.current = d
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  function markedWords(d: Drag, end: Point) {
    if (d.text) return d.text(end).words
    const box = rect(d.start, end)
    return words?.filter((w) => inside(w, box)) ?? []
  }
  function selectRange(d: Drag, end: Point) {
    const sel = window.getSelection()
    const layer = ref.current?.querySelector('.words')
    if (!d.text || !words || !sel || !layer) return
    if (Math.hypot(d.start.x - end.x, d.start.y - end.y) * z < 3 && sel.isCollapsed) return
    const { words: chosen, reverse, lo, hi } = d.text(end)
    if (!chosen.length) return sel.removeAllRanges()
    const box = ref.current!.getBoundingClientRect()
    // Keep character-level selection inside a word. Project the cursor onto
    // the chosen line before asking the browser for the nearest glyph.
    const caret = (index: number, x: number, fallback: number): [Node, number] => {
      const w = words[index]
      const node = layer.children[index].firstChild!
      if (x > w.x && x < w.x + w.w) {
        const p = g.fromDoc({ x, y: w.y + w.h / 2 })
        const hit = document.caretPositionFromPoint?.(box.left + p.x * z, box.top + p.y * z)
        if (hit?.offsetNode === node) return [node, hit.offset]
      }
      return [node, fallback]
    }
    if (words[lo] !== chosen[0]) return
    const a = caret(lo, reverse ? end.x : d.start.x, 0)
    const b = caret(hi - 1, reverse ? d.start.x : end.x, words[hi - 1].s.length)
    if (reverse) sel.setBaseAndExtent(...b, ...a)
    else sel.setBaseAndExtent(...a, ...b)
  }
  function move(e: ReactPointer<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (d.pan) {
      const scroller = ref.current?.closest('.document,.sheetBody')
      scroller?.scrollBy(d.pan.x - e.clientX, d.pan.y - e.clientY)
      d.pan = { x: e.clientX, y: e.clientY }
      return
    }
    let a = point(e)
    const b = d.start,
      m = d.initial
    if (read && d.text) {
      selectRange(d, a)
      return
    }
    if (m) {
      if (d.corner) {
        const local = rotated(a, m, -m.rotation)
        const box = resize(m, local, d.corner, m.tool === 'sticker' ? !r.distort : m.lock)
        const center = rotated({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, m, m.rotation)
        d.draft = { ...m, ...box, x: center.x - box.w / 2, y: center.y - box.h / 2 }
      } else
        d.draft = {
          ...m,
          x: clamp(m.x + a.x - b.x, 0, Math.max(0, s.w - m.w)),
          y: clamp(m.y + a.y - b.y, 0, Math.max(0, s.h - m.h)),
        }
    } else if (tool === 'erase') {
      eraseTo(d, a)
      return
    } else if (tool === 'lens') {
      const src = ref.current?.querySelector<HTMLCanvasElement>('.under')
      if (src) {
        const data = slice(
          src,
          { x: a.x - 38 / z, y: a.y - 38 / z, w: 76 / z, h: 76 / z },
          s,
        ).toDataURL()
        setLens({ x: e.clientX, y: e.clientY, data })
      }
      return
    } else {
      if ((r.style.lock || e.shiftKey) && ['line', 'arrow', 'ellipse', 'rect'].includes(tool)) {
        const dx = a.x - b.x,
          dy = a.y - b.y,
          l = Math.hypot(dx, dy),
          n = Math.max(Math.abs(dx), Math.abs(dy)),
          t = (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) * Math.PI) / 4
        a = ['line', 'arrow'].includes(tool)
          ? { x: b.x + l * Math.cos(t), y: b.y + l * Math.sin(t) }
          : { x: b.x + (Math.sign(dx) || 1) * n, y: b.y + (Math.sign(dy) || 1) * n }
      }
      const box = rect(b, a)
      if (['area', 'zoom', 'table', 'ocr', 'inkText'].includes(tool)) {
        setArea(box)
        return
      }
      if (tool === 'pen') {
        const samples = e.nativeEvent.getCoalescedEvents?.() || []
        for (const sample of samples) d.points.push(point(sample))
        const last = d.points.at(-1)!
        if (a.x !== last.x || a.y !== last.y) d.points.push(a)
      }
      const seed = r.blank(tool, page, box, sheet?.id)
      if (textTools.includes(tool) && words?.length) {
        const lines = byLine(markedWords(d, a))
        if (lines.length) {
          d.draft = undefined
          draft(lines.map((line) => ({ ...seed, ...bounds(line) })))
          return
        }
      }
      d.draft = ['pen', 'line', 'arrow'].includes(tool)
        ? markPath(tool === 'pen' ? d.points : [b, a], seed)
        : seed
    }
    draft(d.draft ? [d.draft] : undefined)
  }
  async function finish(e: ReactPointer<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    drag.current = null
    if (read && d.text) {
      selectRange(d, point(e))
      selection()
      return
    }
    draft(undefined)
    setArea(undefined)
    setLens(undefined)
    if (d.pan) return
    if (d.erased) {
      eraseTo(d, point(e))
      try {
        await r.erase(marks.filter((m) => d.erased!.has(m.id)))
      } finally {
        previewErase(undefined)
      }
      return
    }
    if (d.initial) {
      if (d.draft) await r.commit([d.draft])
      return
    }
    const end = point(e)
    const box = rect(d.start, end)
    if (tool === 'inkText') {
      const strokes = marks.filter(
        (m) =>
          m.tool === 'pen' &&
          m.points?.length &&
          paths(m).every((p) => {
            const a = rotated(p, m, m.rotation)
            return a.x >= box.x && a.y >= box.y && a.x <= box.x + box.w && a.y <= box.y + box.h
          }),
      )
      if (strokes.length) {
        const versions = new Map(r.live.map((h) => [h.key, h.versions[0].rev]))
        r.setInkSelection({
          strokes,
          size: s,
          rotation: sheet ? 0 : v.rotate,
          revisions: strokes.map((m) => versions.get(m.id)!),
        })
      } else r.notice('Ziehe einen Rahmen vollständig um deine Stiftstriche.')
      return
    }
    if (['area', 'table', 'zoom', 'ocr'].includes(tool) && p && box.w > 2 && box.h > 2) {
      if (tool === 'zoom') {
        r.setZoomBox({ page, box })
        r.choose('read')
        return
      }
      r.choose('read')
      const data = slice(await raster(p, 3, config), box, s)
      if (tool === 'ocr') {
        r.notice('Ausschnitt wird lokal erkannt …')
        const found = await recognize(data, v.language, box)
        if (found.length) r.picked(page, found)
        else r.notice('Kein Text erkannt.')
      } else
        r.setClip({
          data,
          page,
          box,
          text: extract(words?.filter((w) => inside(w, box)) || [], tool === 'table'),
        })
      return
    }
    if (textTools.includes(tool)) {
      const overlap = markedWords(d, end)
      if (overlap.length) {
        await r.markWords(tool, page, overlap, sheet?.id)
        if (!r.repeat) r.choose('read')
        return
      }
    }
    if (d.draft) await r.place(d.draft)
    else if (tool === 'pen')
      await r.place(markPath([d.start], r.blank(tool, page, { ...d.start, w: 1, h: 1 }, sheet?.id)))
  }
  function selection() {
    const sel = window.getSelection()
    if (
      !read ||
      drag.current?.text ||
      !sel?.rangeCount ||
      sel.isCollapsed ||
      !words ||
      !ref.current ||
      !ref.current.contains(sel.anchorNode)
    )
      return
    const range = sel.getRangeAt(0)
    const chosen = [...ref.current.querySelectorAll('span[data-word]')].flatMap((n, i) => {
      const text = n.firstChild!
      if (!range.intersectsNode(text)) return []
      if (range.startContainer === text && range.startOffset === words[i].s.length) return []
      if (range.endContainer === text && !range.endOffset) return []
      return [words[i]]
    })
    const text = sel.toString().trim()
    if (chosen.length) r.picked(page, chosen, chosen.length === 1 ? text : extract(chosen))
  }
  useEffect(() => {
    if (!read || sheet) return
    let t: ReturnType<typeof setTimeout>
    const fn = () => {
      clearTimeout(t)
      t = setTimeout(selection, 180)
    }
    document.addEventListener('selectionchange', fn)
    return () => {
      document.removeEventListener('selectionchange', fn)
      clearTimeout(t)
    }
  }, [read, words])
  const hitsHere = r.results.filter((h) => h.page === page)
  const transform = 'matrix(' + g.matrix.join(',') + ')'
  return (
    <div
      ref={ref}
      className={
        'surface ' +
        (read ? 'reading ' : '') +
        (grid ? 'overview ' : '') +
        (r.space || tool === 'hand' ? 'panning' : '')
      }
      data-page={sheet ? undefined : page}
      data-sheet={sheet?.id}
      style={{
        width: g.w * z,
        height: g.h * z,
        touchAction: read || tool === 'hand' || grid ? 'pan-x pan-y' : 'none',
      }}
      onPointerDown={start}
      onMouseDown={(e) => {
        if (!read || !drag.current?.text) return
        if (e.detail > 1) {
          drag.current = null
          return
        }
        // A native mouse drag would replace the aligned range after each move.
        e.preventDefault()
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        window.getSelection()?.removeAllRanges()
      }}
      onPointerMove={move}
      onPointerUp={(e) => {
        if (read && !sheet) selection()
        void finish(e).catch(alertError)
      }}
      onPointerCancel={() => {
        drag.current = null
        previewErase(undefined)
        draft(undefined)
        setArea(undefined)
        setLens(undefined)
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const st = r.stickers.find((t) => t.id === e.dataTransfer.getData('text/buch-sticker'))
        if (st) putSticker(st, point(e))
      }}
      onDoubleClick={() => {
        if (chosen && ['text', 'free', 'comment'].includes(chosen.tool)) r.edit(chosen.id)
      }}
      onContextMenu={(e) => {
        if (!textEdit && r.object) {
          e.preventDefault()
          r.dialog('styles')
        }
      }}
      onClick={(e) => {
        if (
          read &&
          !grid &&
          !(e.target as Element).closest('button,textarea') &&
          !window.getSelection()?.toString()
        ) {
          const m = hitTarget(marks, point(e), 1 / z)
          if (m?.tool === 'marker') {
            r.setText(null)
            r.select(m.id)
          }
        }
        if (grid) {
          r.setLayout('single')
          r.go(page)
        }
      }}
    >
      <div
        className="layer"
        style={{ width: s.w, height: s.h, transform: 'scale(' + z + ') ' + transform }}
      >
        {p && (
          <PdfCanvas
            p={p}
            z={z * Math.max(devicePixelRatio, 1.35)}
            config={config}
            filter={scanFilter(v)}
          />
        )}
        {sheet ? (
          <SheetPaper s={s} z={z} sheet={sheet} marks={visible} />
        ) : (
          <Overlay s={s} z={z} marks={visible} />
        )}
        {!grid &&
          !sheet &&
          hitsHere.flatMap((h, i) =>
            h.words.map((w, j) => (
              <div
                key={i + '-' + j}
                className={'hit ' + (r.results[r.hit] === h ? 'target' : '')}
                style={boxStyle(w)}
              />
            )),
          )}
        {read && words && !grid && <TextLayer words={words} />}
        {read && p && !grid && <Links p={p} r={r} />}
        {sheet && (
          <SheetInput
            r={r}
            sheet={sheet}
            editing={!!textEdit}
            hasArtwork={marks.length > 0}
            measure={onTextHeight!}
          />
        )}
        {area && <div className="crop" style={boxStyle(area)} />}
        {active && (
          <div
            className="selection"
            data-testid="selected"
            style={{
              ...boxStyle(active),
              transform: 'rotate(' + active.rotation + 'deg)',
              outlineWidth: 1.6 / z,
            }}
          >
            {['tl', 'tr', 'bl', 'br'].map((k) => (
              <div
                key={k}
                className={'handle ' + k}
                data-corner={k}
                style={{ width: (tablet ? 44 : 23) / z, height: (tablet ? 44 : 23) / z }}
              />
            ))}
          </div>
        )}
      </div>
      {grid && (
        <button
          className="gridPick"
          aria-pressed={r.checked.includes(page)}
          aria-label={'Seite ' + page + ' auswählen'}
          onClick={(e) => {
            e.stopPropagation()
            r.togglePage(page)
          }}
        >
          {r.checked.includes(page) ? <Check /> : r.printed(page)}
        </button>
      )}
      {bookmarks.length > 0 && (
        <Btn
          className="pageBadge bookmarkBadge"
          label={
            bookmarks.length +
            ' Lesezeichen auf Seite ' +
            r.printed(page) +
            ' · Umbenennen oder entfernen'
          }
          aria-haspopup="dialog"
          onClick={(e) => {
            e.stopPropagation()
            r.confirmBookmark(bookmarks)
          }}
        >
          <span>
            <Bookmark />
            <b>{bookmarks.length}</b>
          </span>
        </Btn>
      )}
      {!grid && notes.length > 0 && !sheet && (
        <Btn
          className="pageBadge noteBadge"
          label={
            sheetOpen
              ? 'Notizblatt schließen'
              : notes.length === 1
                ? 'Notizblatt öffnen'
                : notes.length + ' Notizblätter auf Seite ' + r.printed(page) + ' anzeigen'
          }
          aria-expanded={sheetOpen}
          onClick={() => {
            if (sheetOpen) return r.openSheet()
            if (page !== v.page) r.update({ page, y: 0 })
            if (notes.length === 1) r.openSheet(notes[0])
            else r.panel('pageSheets')
          }}
        >
          <span>
            <NotebookPen />
            <b>{notes.length}</b>
          </span>
        </Btn>
      )}
      {polygon.length > 0 && (
        <div className="floating polygon">
          <Btn
            disabled={polygon.length < 3}
            icon={Check}
            onClick={() => {
              if (tmp) void r.place(tmp)
              poly([])
              draft(undefined)
            }}
          >
            Schließen
          </Btn>
          <Btn
            label="Abbrechen"
            icon={X}
            onClick={() => {
              poly([])
              draft(undefined)
            }}
          />
        </div>
      )}
      {lens && (
        <img
          className="lens"
          alt="Lupe"
          src={lens.data}
          style={{ left: lens.x - 96, top: lens.y - 205 }}
        />
      )}
    </div>
  )
}
function SheetInput({
  r,
  sheet,
  editing,
  hasArtwork,
  measure,
}: {
  r: Workspace
  sheet: Item<Sheet>
  editing: boolean
  hasArtwork: boolean
  measure: (height: number) => void
}) {
  const mirror = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const reveal = useRef(false)
  // Preview blank rows and indentation in the input only. The measuring copy,
  // saved text and export don't include them until the first actual edit.
  const [gap, previewGap] = useState<{ at: number; padding: string }>()
  function followSelection(field: HTMLTextAreaElement) {
    if (!gap?.padding) return
    const { selectionStart: start, selectionEnd: end } = field
    const limit = gap.at + gap.padding.length
    if (start === end && start >= gap.at && start <= limit) {
      if (start < limit) previewGap({ at: gap.at, padding: gap.padding.slice(0, start - gap.at) })
      return
    }
    // Moving back into real text (e.g. Ctrl+Home) abandons the preview.
    // Preserve native selections across its removal, including drag and Ctrl+A.
    field.setRangeText('', gap.at, limit, 'preserve')
    previewGap(undefined)
  }
  function placeCaret(e: ReactMouse<HTMLTextAreaElement>) {
    if (!editing || e.button !== 0 || e.shiftKey) return
    const { currentTarget: field, clientX, clientY } = e
    const box = field.getBoundingClientRect()
    const scale = A4.w / box.width
    const y = (clientY - box.top) * scale
    const pitch = lineHeight(sheet)
    const copy = mirror.current!
    const currentRows = Math.round((copy.offsetHeight - 2 * sheetInset.y) / pitch)
    const maxRows = Math.floor((field.clientHeight - 2 * sheetInset.y) / pitch)
    const row = Math.min(maxRows, 1 + Math.floor((y - sheetInset.y) / pitch))
    const rows = Math.max(0, row - currentRows)
    // On Windows a press below the text can move the selection into the last
    // line or select its last word. Handle blank paper before that native edit.
    // Touch generates mousedown only after a tap, so swiping can still scroll.
    let at = field.selectionStart
    if (rows) {
      if (e.type !== 'mousedown') return
      e.preventDefault()
      field.focus({ preventScroll: true })
      at = text.length
    } else {
      if (e.type !== 'click' || field.selectionStart !== field.selectionEnd) return
      if (gap && at > gap.at) at = Math.max(gap.at, at - gap.padding.length)
    }
    let padding = '\n'.repeat(rows)
    // Let the browser position the caret inside existing text. Beyond the end
    // of a line, allow typing beside artwork without moving any objects.
    if (hasArtwork && (at === text.length || text[at] === '\n')) {
      let end = sheetInset.x
      if (!rows && at && text[at - 1] !== '\n') {
        const range = document.createRange()
        range.setStart(copy.firstChild!, at - 1)
        range.setEnd(copy.firstChild!, at)
        end = (range.getBoundingClientRect().right - box.left) * scale
      }
      const x = Math.min((clientX - box.left) * scale, A4.w - sheetInset.x - sheet.size)
      if (x - end > sheet.size) {
        const ctx = document.createElement('canvas').getContext('2d')!
        const style = getComputedStyle(field)
        ctx.font = style.fontSize + ' ' + style.fontFamily
        padding += ' '.repeat(Math.round((x - end) / ctx.measureText(' ').width))
      }
    }
    if (padding || gap) previewGap({ at, padding })
  }
  useLayoutEffect(() => {
    if (!gap) return
    const pos = gap.at + gap.padding.length
    input.current!.setSelectionRange(pos, pos)
  }, [gap])
  const [draft, set] = useState<string>(),
    text = draft ?? sheet.text,
    latest = useRef(sheet.text),
    revision = r.live.find((h) => h.key === sheet.id)?.versions[0],
    base = useRef(revision?.clock),
    dirty = useRef(false)
  // Follow synchronized revisions while idle, including when the tool is read-only.
  // Keep the local edit until it is visible in the live query.
  useLayoutEffect(() => {
    if (dirty.current || (draft !== undefined && draft !== sheet.text)) return
    base.current = revision?.clock
    if (draft !== undefined) set(undefined)
  }, [revision, draft, sheet.text])
  // Measure the text separately. Temporarily shrinking the textarea to measure
  // its scrollHeight would scroll the caret independently of the paper.
  useLayoutEffect(() => {
    const copy = mirror.current!
    const observer = new ResizeObserver(() => measure(copy.offsetHeight))
    observer.observe(copy)
    return () => observer.disconnect()
  }, [measure])
  useLayoutEffect(() => {
    const copy = mirror.current!
    const field = input.current!
    measure(copy.offsetHeight)
    field.scrollTop = 0
    if (!reveal.current) return
    reveal.current = false
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== field) return
      const scroller = field.closest('.sheetBody')!
      const bounds = scroller.getBoundingClientRect()
      const range = document.createRange()
      range.setStart(copy.firstChild!, Math.min(field.selectionEnd, text.length))
      range.collapse(true)
      const caret = range.getBoundingClientRect()
      const left = bounds.left + scroller.clientLeft
      const right = left + scroller.clientWidth
      if (caret.right > right - 12) scroller.scrollLeft += caret.right - right + 12
      else if (caret.left < left + 12) scroller.scrollLeft += caret.left - left - 12
      if (caret.bottom > bounds.bottom - 12) scroller.scrollTop += caret.bottom - bounds.bottom + 12
      else if (caret.top < bounds.top + 12) scroller.scrollTop += caret.top - bounds.top - 12
    })
    return () => cancelAnimationFrame(frame)
  }, [text, sheet.size, sheet.font, measure])
  function flush() {
    if (dirty.current) {
      dirty.current = false
      r.patchSheet(sheet.id, { text: latest.current }, base.current)
        .then((v) => {
          if (v) base.current = v.clock
        })
        .catch((e) => {
          dirty.current = true
          alertError(e)
        })
    }
  }
  useEffect(() => {
    const t = setTimeout(flush, 280)
    return () => clearTimeout(t)
  }, [text])
  useEffect(() => {
    const cb = () => flush()
    window.addEventListener('flush', cb)
    document.addEventListener('visibilitychange', cb)
    return () => {
      cb()
      window.removeEventListener('flush', cb)
      document.removeEventListener('visibilitychange', cb)
    }
  }, [])
  const style = writingStyle(sheet)
  return (
    <>
      <div className="sheetMeasure" ref={mirror} aria-hidden="true" style={style}>
        {text + '\u200b'}
      </div>
      <textarea
        ref={input}
        className="sheetInput"
        aria-label="Notizblatt-Text"
        readOnly={!editing}
        tabIndex={editing ? 0 : -1}
        value={gap ? text.slice(0, gap.at) + gap.padding + text.slice(gap.at) : text}
        style={style}
        onMouseDown={placeCaret}
        onClick={placeCaret}
        onSelect={(e) => followSelection(e.currentTarget)}
        onKeyDown={(e) => {
          if (gap?.padding && e.key === 'Backspace' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            previewGap({ at: gap.at, padding: gap.padding.slice(0, -1) })
          }
        }}
        onScroll={(e) => {
          if (e.currentTarget.scrollTop) e.currentTarget.scrollTop = 0
        }}
        onChange={(e) => {
          dirty.current = true
          reveal.current = true
          previewGap(undefined)
          latest.current = e.target.value
          set(e.target.value)
        }}
        onBlur={() => {
          previewGap(undefined)
          flush()
        }}
      />
    </>
  )
}
