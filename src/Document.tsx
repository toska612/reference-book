import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Workspace } from './workspace'
import {
  commentGutter,
  commentGroups,
  clamp,
  geometry,
  rows,
  scanDefaults,
  sheetDefaults,
  type Box,
  type Size,
  type View,
} from './model'
import { type Page, size, raster, findCrop } from './pdf'
import { Surface, cropFor, Filter } from './Surface'
import { useSize, Btn, Bow, Grip, Field, FontField, Slider, Reset, alertError } from './ui'
import { db, pageKey } from './db'
import { tablet } from './native'
import { papers } from './art'
import { useZoomGestures } from './useZoomGestures'
import { A4, sheetZoomRange, usedSections } from './sheetLayout'
import {
  ArrowDownToLine,
  Minus,
  Layers,
  Link2,
  MessageSquareText,
  X,
  Maximize2,
  Minimize2,
  Type,
  PenLine,
  Plus,
  Trash2,
} from 'lucide-react'
type Info = Size & { crop?: Box }
function LoadedPage({
  r,
  n,
  z,
  s,
  change,
}: {
  r: Workspace
  n: number
  z: number
  s: Info
  change: (n: number, s: Info) => void
}) {
  const [p, set] = useState<Page>()
  useEffect(() => {
    let active = true,
      used: Page | undefined
    ;(async () => {
      const p = await r.pdf.getPage(n)
      if (!active) return
      used = p
      set(p)
      const dims = size(p)
      let crop = s.crop
      if (r.v.crop === 'auto' && !crop) {
        const key = pageKey(r.book, n),
          idx = await db.pages.get(key)
        crop = idx?.crop || findCrop(await raster(p, 420 / dims.w), dims)
        if (!idx?.crop) await db.pages.update(key, { crop })
      }
      if (active && (dims.w !== s.w || dims.h !== s.h || crop !== s.crop)) change(n, { ...dims, crop })
    })().catch((e) => {
      if (active) alertError(e)
    })
    return () => {
      active = false
      used?.cleanup()
    }
  }, [n, r.v.crop])
  return (
    <Surface
      r={r}
      page={n}
      z={z}
      s={s}
      p={p}
      crop={cropFor(r.v, s, s.crop)}
      config={r.pdfLayers.config}
    />
  )
}
export function Document({ r }: { r: Workspace }) {
  const { v } = r,
    [ref, screen] = useSize<HTMLDivElement>(),
    [known, setKnown] = useState<Record<number, Info>>({})
  const [top, setTop] = useState(0),
    lastLayout = useRef<View['layout']>('single')
  const layout = r.presentation ? 'single' : v.layout,
    continuous = !r.presentation && v.continuous
  const cols = layout === 'grid' ? v.cols : layout === 'single' ? 1 : 2
  const order = useMemo(() => rows(r.pages, layout, v.cols, v.rtl), [r.pages, layout, v.cols, v.rtl])
  const singleIndex = continuous
    ? -1
    : Math.max(
        0,
        order.findIndex((row) => row.includes(v.page)),
      )
  const margins = layout !== 'grid' && !r.presentation
  const split = (r.sheetPane || !!r.draft) && !r.focus && !r.presentation
  const fitSplit = split && !r.zoomPastFit
  useLayoutEffect(() => {
    if (!r.sheetScale) r.setZoomPastFit(false)
  }, [screen.w, split, layout, v.rotate, v.crop, v.edges])
  const scene = useMemo(() => {
    const margin = layout === 'grid' ? 20 : margins ? commentGutter + 4 : 16,
      available = Math.max(50, screen.w - margin * 2 - 12 * (cols - 1)),
      height = Math.max(50, screen.h - 32)
    let y = 16,
      w = screen.w
    const entries = (continuous ? order : [order[singleIndex] || []]).map((row) => {
      const boxes = row.map((n) => {
        const s = known[n] || r.book.first
        return { n, s, g: geometry(s, cropFor(v, s, s.crop), v.rotate) }
      })
      const total = boxes.reduce((a, b) => a + b.g.w, 0),
        max = Math.max(...boxes.map((b) => b.g.h), 1)
      const fit = available / Math.max(1, (total * cols) / Math.max(1, boxes.length))
      const requested =
        layout === 'grid'
          ? fit
          : r.presentation || v.zoom === 'page'
            ? Math.min(fit, height / max)
            : v.zoom === 'auto'
              ? Math.min(fit, 1.35)
              : typeof v.zoom === 'number'
                ? v.zoom
                : fit
      // Fit the complete row beside an editor without overwriting the saved reading zoom.
      const z = fitSplit ? Math.min(fit, requested) : requested
      const h = max * z,
        width = total * z + 12 * (row.length - 1)
      const entry = { boxes, z, y, h, width }
      y += h + v.gap
      w = Math.max(w, width + margin * 2)
      return entry
    })
    // Even the last row can be shorter than the viewport at low zoom.
    const lastTop = (entries.at(-1)?.y ?? 16) - 16
    return { entries, height: Math.max(y + 16 - v.gap, lastTop + screen.h), w }
  }, [
    order,
    known,
    screen.w,
    screen.h,
    continuous,
    singleIndex,
    fitSplit,
    v.zoom,
    v.rotate,
    v.crop,
    v.edges,
    v.gap,
    r.presentation,
  ])
  const current = scene.entries.find((e) => e.boxes.some((b) => b.n === v.page)) || scene.entries[0]
  const z = current?.z || 1
  useLayoutEffect(() => {
    r.reportScale(z)
  }, [z])
  // Revealing a saved bookmark should not split the spread being bookmarked.
  const keepSpread = !!r.newBookmarkId && layout === 'cover' && innerWidth >= 1050
  useEffect(() => {
    if (!v.manual && screen.w > 0 && !r.card && !split)
      r.update({
        layout:
          (screen.w >= 1050 || keepSpread) && (!tablet || innerWidth > innerHeight) ? 'cover' : 'single',
      })
  }, [screen.w, v.manual, split, keepSpread])
  const ignoring = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !current || !screen.w) return
    const target = current.boxes.find((b) => b.n === v.page)
    if (!target) return
    const explicit = r.jump.page === v.page && r.jump.seq !== jumpSeen.current
    const y = explicit ? r.jump.y : v.y
    const projected = target.g.fromDoc({ x: r.jump.x, y })
    ignoring.current = true
    el.scrollTop = current.y - 16 + Math.max(0, v.rotate === 0 ? projected.y * z : 0)
    if (explicit && r.jump.x > 0) el.scrollLeft = Math.max(0, projected.x * z)
    else if (r.jump.page === v.page && y === 0 && !r.jump.x) {
      // The top-left corner may be off screen after panning or on the right
      // side of a zoomed spread. Include the same inset as at the top.
      const left = current.boxes
        .slice(0, current.boxes.indexOf(target))
        .reduce((x, box) => x + box.g.w * z + 12, (scene.w - current.width) / 2)
      el.scrollLeft = Math.max(0, left - 16)
    } else if (lastLayout.current !== layout) el.scrollLeft = 0
    lastLayout.current = layout
    jumpSeen.current = r.jump.seq
    setTop(el.scrollTop)
    const f = requestAnimationFrame(() => {
      ignoring.current = false
    })
    return () => cancelAnimationFrame(f)
  }, [scene, r.jump.seq])
  const jumpSeen = useRef(-1)
  useEffect(() => {
    if (r.zoomBox && screen.w) {
      const { box, page } = r.zoomBox
      r.zoom(Math.min((screen.w - 48) / box.w, (screen.h - 32) / box.h))
      r.go(page, box.y, true, v.collection, box.x)
      r.setZoomBox(undefined)
    }
  }, [r.zoomBox])
  useZoomGestures(ref, z, r.zoom)
  useEffect(() => {
    if (!r.speed) return
    const el = ref.current!
    let pos = el.scrollTop,
      t = performance.now(),
      frame = 0
    function tick(now: number) {
      pos += (r.speed * (now - t)) / 1000
      t = now
      el.scrollTop = pos
      if (pos + el.clientHeight >= el.scrollHeight) r.scrollSpeed(0)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [r.speed])
  return (
    <div
      ref={ref}
      className={'document ' + (v.bars ? '' : 'noBars')}
      style={{ background: v.bg === scanDefaults().bg ? undefined : v.bg }}
      onScroll={(e) => {
        const y = e.currentTarget.scrollTop
        setTop(y)
        if (ignoring.current) return
        const pos =
          scene.entries.find((a) => a.y + a.h > y + Math.min(screen.h * 0.35, 170)) ||
          scene.entries.at(-1)
        if (!pos) return
        const b = pos.boxes.find((b) => b.n === v.page) || pos.boxes[v.rtl ? pos.boxes.length - 1 : 0]
        if (!b) return
        const dy = v.rotate ? 0 : Math.max(0, b.g.toDoc(0, (y + 16 - pos.y) / pos.z).y)
        if (v.page !== b.n || Math.abs(v.y - dy) > 1) r.update({ page: b.n, y: dy })
      }}
    >
      <Filter v={v} />
      <div
        className={'canvasSpace ' + (r.presentation ? 'present' : '')}
        style={{ height: scene.height, width: scene.w }}
      >
        {scene.entries
          .filter((row) => row.y + row.h >= top - screen.h * 0.8 && row.y <= top + screen.h * 1.9)
          .map((row) => (
            <div
              className="spread"
              key={row.boxes.map((b) => b.n).join('-')}
              style={{ top: row.y, height: row.h, width: scene.w }}
            >
              {row.boxes.map(({ n, s, g }, i) => {
                const comments = margins
                  ? r.marks.filter((m) => m.page === n && !m.sheet && m.tool === 'comment')
                  : []
                const left = i === 0 && row.boxes.length > 1
                return (
                  <div key={n} className="bookPage">
                    <LoadedPage
                      r={r}
                      n={n}
                      s={s}
                      z={row.z}
                      change={(n, s) => setKnown((prev) => ({ ...prev, [n]: s }))}
                    />
                    {commentGroups(comments, g, row.z).map(({ top, marks }) => {
                      const [first] = marks,
                        count = marks.length,
                        open = marks.some((m) => m.id === r.editing)
                      const label =
                        (count > 1 ? count + ' Kommentare' : 'Kommentar') + ' auf Seite ' + r.printed(n)
                      return (
                        <button
                          key={first.id}
                          className={'marginComment ' + (left ? 'left' : 'right')}
                          aria-label={label}
                          aria-expanded={open}
                          title={label}
                          style={{ top }}
                          onClick={() => {
                            if (open) {
                              r.select('')
                              r.edit('')
                            } else
                              r.showComment(
                                first,
                                marks.map((m) => m.id),
                              )
                          }}
                        >
                          <span>
                            <MessageSquareText size={18} />
                            {count > 1 && <b>{count}</b>}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          ))}
      </div>
    </div>
  )
}
export function SheetPane({ r }: { r: Workspace }) {
  const sheet = r.sheet,
    pane = useRef<HTMLElement>(null),
    [big, enlarge] = useState(false),
    [ref, screen] = useSize<HTMLDivElement>()
  const [settings, show] = useState(false)
  const [textHeight, measure] = useState(0)
  const used = useMemo(
    () =>
      usedSections(
        textHeight,
        r.marks.filter((m) => m.sheet === sheet?.id),
      ),
    [textHeight, r.marks, sheet?.id],
  )
  const sections = Math.max(used, sheet?.sections ?? 1)
  const fit = clamp((screen.w - 24) / A4.w, sheetZoomRange.min / 100, 1.55)
  const zoom = big ? (r.v.sheetZoom ?? fit) : fit
  useLayoutEffect(() => {
    if (!big) return
    r.reportSheetFit(fit)
    return () => r.reportSheetFit(undefined)
  }, [big, fit])
  const previousZoom = useRef(zoom)
  const anchor = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null)
  function zoomAt(scale: number, clientX: number, clientY: number) {
    const box = ref.current!.querySelector('.surface')!.getBoundingClientRect()
    const next = Math.round(scale * 100) / 100
    anchor.current =
      next === zoom
        ? null
        : {
            x: (clientX - box.left) / zoom,
            y: (clientY - box.top) / zoom,
            clientX,
            clientY,
          }
    r.zoomSheet(next)
  }
  useZoomGestures(
    ref,
    zoom,
    big ? zoomAt : undefined,
    sheetZoomRange.min / 100,
    sheetZoomRange.max / 100,
  )
  const reveal = useRef(0)
  useLayoutEffect(() => {
    const body = ref.current
    if (!body) return
    if (reveal.current && sections > reveal.current) {
      body.scrollTop = reveal.current * A4.h * zoom - Math.min(90, body.clientHeight * 0.18)
      reveal.current = 0
    } else if (previousZoom.current !== zoom) {
      const point = anchor.current
      if (big && point) {
        const box = body.querySelector('.surface')!.getBoundingClientRect()
        body.scrollLeft += box.left + point.x * zoom - point.clientX
        body.scrollTop += box.top + point.y * zoom - point.clientY
      } else {
        // Keep the horizontal reading position when the paper outgrows the viewport.
        const center = body.clientWidth / 2
        const ratio = zoom / previousZoom.current
        const inset = (scale: number) => Math.max(6, center - (A4.w * scale) / 2)
        const x = body.scrollLeft + center - inset(previousZoom.current)
        body.scrollLeft = x * ratio + inset(zoom) - center
        body.scrollTop *= ratio
      }
    }
    anchor.current = null
    previousZoom.current = zoom
  }, [sections, zoom])
  // A scroll can replace this pane before the title input receives a blur event.
  const pendingTitle = useRef('')
  function flushTitle() {
    const name = pendingTitle.current.trim()
    pendingTitle.current = ''
    if (sheet && name && name !== sheet.name) r.updateSheet(sheet.id, { name })
  }
  useEffect(() => {
    window.addEventListener('flush', flushTitle)
    return () => {
      flushTitle()
      window.removeEventListener('flush', flushTitle)
    }
  }, [sheet?.id, sheet?.name])
  const stacked = innerWidth <= 920
  const barWidth = big ? { width: Math.max(600, A4.w * zoom), maxWidth: '100%' } : undefined
  const followButton = (
    <Btn
      className="followSheets"
      icon={Link2}
      active={r.following}
      label="Mitblättern"
      aria-description="Beim Seitenwechsel das passende Notizblatt anzeigen"
      onClick={r.toggleFollowSheets}
    >
      <span>Mitblättern</span>
    </Btn>
  )
  return (
    <aside
      ref={pane}
      className={'sheetPane ' + (big ? 'big' : '')}
      style={{
        left:
          big && !stacked && r.v.side && ['stickers', 'bookmarks'].includes(r.v.panel)
            ? r.v.sideWidth
            : undefined,
      }}
    >
      {!big && (
        <Grip
          horizontal={stacked}
          resize={(delta) => {
            const el = pane.current!
            const { width, height } = el.getBoundingClientRect()
            if (stacked) {
              const percent = ((height - delta) * 100) / el.closest('.readingArea')!.clientHeight
              r.update({ sheetHeightPercent: clamp(percent, 30, 75) })
            } else r.update({ sheetWidth: clamp(width - delta, 300, innerWidth * 0.7) })
          }}
        />
      )}
      {!sheet ? (
        <>
          <div className="row sheetBar" style={barWidth}>
            <h3>Notizblatt</h3>
            <i />
            {followButton}
            <Btn label="Blatt schließen" icon={X} onClick={() => r.openSheet()} />
          </div>
          <div className="sheetGap">
            <Bow size={52} />
            <h3>Seite {r.printed(r.v.page)}</h3>
            <p>
              {r.collection
                ? 'Zu dieser Seite gehört in der Sammlung noch kein Notizblatt.'
                : 'Zu dieser Seite gibt es noch kein Notizblatt.'}
            </p>
            <Btn className="primary" icon={Plus} onClick={() => r.note()}>
              Notizblatt anlegen
            </Btn>
          </div>
        </>
      ) : (
        <>
          <div className="sheetBar sheetControls" style={barWidth}>
            <div className="sheetHeading">
              <Btn
                label="Papier und Schrift"
                icon={Type}
                active={settings}
                onClick={() => show(!settings)}
              />
              <input
                aria-label="Blatttitel"
                className="title"
                key={sheet.id}
                defaultValue={sheet.name}
                onChange={(e) => (pendingTitle.current = e.target.value)}
                onBlur={(e) => {
                  e.target.value = e.target.value.trim() || sheet.name
                  flushTitle()
                }}
              />
            </div>
            <div className="sheetTools">
              <Btn
                active={r.tool === 'read' && r.editingSheet}
                onClick={() => {
                  r.choose('read')
                  r.setEditingSheet(true)
                }}
                icon={Type}
              >
                Text
              </Btn>
              <Btn active={r.tool === 'pen'} onClick={() => r.choose('pen')} icon={PenLine}>
                Stift
              </Btn>
            </div>
            <div className="sheetActions">
              <div className="sheetAdd">
                {!big && followButton}
                <Btn
                  label="Notizblatt zu Sammlungen hinzufügen oder entfernen"
                  icon={Layers}
                  disabled={!!r.draft}
                  onClick={() => r.manageSheet(sheet)}
                />
                <Btn icon={Plus} label="Weiteres Blatt" onClick={() => r.note()} />
              </div>
              <div className="sheetWindow">
                {!big && (
                  <Btn
                    label="Notizblatt löschen"
                    icon={Trash2}
                    onClick={() => r.confirmSheetRemoval(sheet)}
                  />
                )}
                <Btn
                  label={big ? 'Notizblatt verkleinern' : 'Notizblatt vergrößern'}
                  icon={big ? Minimize2 : Maximize2}
                  onClick={() => enlarge(!big)}
                />
                <Btn label="Blatt schließen" icon={X} onClick={() => r.openSheet()} />
              </div>
            </div>
          </div>
          {(r.collection || r.following) && sheet.page === r.v.page && r.pageSheets.length > 1 && (
            <label className="field pageSheetPicker">
              Notizblatt
              <select
                aria-label="Notizblatt auf dieser Seite"
                value={sheet.id}
                onChange={(e) => r.openSheet(r.pageSheets.find((s) => s.id === e.target.value))}
              >
                {r.pageSheets.map((s, i) => (
                  <option value={s.id} key={s.id}>
                    {i + 1} · {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {settings && (
            <>
              <Field
                label="Papier"
                original={sheetDefaults.paper}
                value={sheet.paper}
                options={papers}
                set={(paper) => {
                  r.setPaper(paper)
                  r.updateSheet(sheet.id, { paper })
                }}
              />
              <FontField
                original={sheetDefaults.font}
                value={sheet.font}
                set={(font) => {
                  r.setNoteFont(font)
                  r.updateSheet(sheet.id, { font })
                }}
              />
              <Slider
                label="Schriftgröße"
                original={sheetDefaults.size}
                min={10}
                max={42}
                value={sheet.size}
                set={(size) => {
                  r.setNoteSize(size)
                  r.updateSheet(sheet.id, { size })
                }}
              />
              <Reset
                label="Papier und Schrift"
                reset={() => {
                  r.setPaper(sheetDefaults.paper)
                  r.setNoteFont(sheetDefaults.font)
                  r.setNoteSize(sheetDefaults.size)
                  r.updateSheet(sheet.id, sheetDefaults)
                }}
              />
            </>
          )}
          <div className="sheetBody" ref={ref}>
            <Surface
              key={sheet.id}
              r={r}
              page={sheet.page}
              s={{ w: A4.w, h: sections * A4.h }}
              sheet={sheet}
              onTextHeight={measure}
              z={zoom}
            />
            <div className="row extendSheet">
              <Btn
                icon={ArrowDownToLine}
                onClick={() => {
                  reveal.current = sections
                  r.updateSheet(sheet.id, { sections: sections + 1 })
                }}
              >
                Blatt verlängern
              </Btn>
              {sections > used && (
                <Btn
                  icon={Minus}
                  label="Leeren Abschnitt entfernen"
                  onClick={() => r.updateSheet(sheet.id, { sections: sections - 1 })}
                />
              )}
            </div>
          </div>
          {!big && (
            <Btn onClick={() => r.go(sheet.page)}>
              S. {r.printed(sheet.page)} · {sheet.paper} · Zur Buchstelle
            </Btn>
          )}
        </>
      )}
    </aside>
  )
}
