import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ListTree,
  Minus,
  Plus,
} from 'lucide-react'
import { type Book, type Item, type Size, clamp } from './model'
import { type Page, type PDF, size } from './pdf'
import { PdfCanvas } from './Surface'
import { Btn, Modal, alertError, useSize } from './ui'
import { useZoomGestures } from './useZoomGestures'
import { current, db } from './db'

export function PageField({
  label,
  value,
  total,
  go,
}: {
  label: string
  value: number
  total: number
  go: (n: number) => void
}) {
  const [draft, set] = useState<string>()
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={draft ?? value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => set(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.currentTarget.value = ''
          e.currentTarget.blur()
        }
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const n = Number(e.currentTarget.value)
        if (draft !== undefined && Number.isInteger(n) && n >= 1 && n <= total) go(n)
        set(undefined)
      }}
    />
  )
}

// Render the same PDF canvases as the reader, without its editing layers or saved view changes.
function Leaf({
  pdf,
  page,
  width,
  measure,
}: {
  pdf: PDF
  page: number
  width: number
  measure: (s: Size) => void
}) {
  const [p, set] = useState<Page>()
  useEffect(() => {
    let live = true,
      loaded: Page | undefined
    pdf
      .getPage(Math.abs(page))
      .then((value) => {
        if (!live) return
        loaded = value
        set(value)
        measure(size(value))
      })
      .catch((e) => {
        if (live) alertError(e)
      })
    return () => {
      live = false
      loaded?.cleanup()
    }
  }, [pdf, page])
  return p && <PdfCanvas p={p} z={width / size(p).w} />
}

type Props = {
  book: Item<Book>
  original: PDF
  extra: PDF
  sequence: number[]
  page: number
  jump: { n: number }
  select: (n: number) => void
  go: (n: number) => void
}

export function PlacementBook({ book, original, extra, sequence, page, jump, select, go }: Props) {
  const [ref, screen] = useSize<HTMLDivElement>()
  const [top, scroll] = useState(0)
  const [known, sizes] = useState<Record<number, Size>>({})
  const [zoom, scale] = useState<number>()
  const [contents, show] = useState(false)
  const [chapters, setChapters] = useState(book.outline)
  useEffect(() => {
    void db.heads.get(book.id + ':toc').then((head) => {
      const toc = current(head, book)
      if (toc?.kind === 'toc') setChapters([...toc.items, ...book.outline])
    })
  }, [book.id])
  const fit = Math.min(1.38, Math.max(100, screen.w - 48) / book.first.w)
  const z = zoom ?? fit
  useZoomGestures(ref, z, scale, 0.12, 4)
  const width = Math.round(book.first.w * z)
  // Keep the PDF page at the viewport's top fixed as real sizes arrive, even in a mixed-size PDF.
  const layout = useMemo(() => {
    let height = 0
    const rows = sequence.map((n) => {
      const s = known[n] ?? book.first
      const h = (width * s.h) / s.w
      const row = { n, y: height, h }
      height += h + 24
      return row
    })
    return { rows, height }
  }, [sequence, known, book.first, width])
  const seen = useRef<typeof jump | null>(null)
  const position = useRef({ n: page, offset: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !screen.w) return
    const explicit = seen.current !== jump
    if (explicit) position.current = { n: jump.n, offset: 0 }
    seen.current = jump
    const pos = position.current
    const row = layout.rows.find((a) => a.n === pos.n) ?? layout.rows.find((a) => a.n === page)
    if (!row) return
    el.scrollTop = row.y + pos.offset * row.h
    scroll(el.scrollTop)
    if (explicit && width <= screen.w) el.scrollLeft = 0
  }, [layout, jump, screen.w, screen.h])
  const step = (delta: number) => go(clamp(page + delta, 1, book.count))
  return (
    <section className="placementBook" aria-label="Buch">
      <div
        ref={ref}
        className="document"
        tabIndex={0}
        aria-label="Buchseiten"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            step(e.key === 'ArrowRight' ? 1 : -1)
          }
        }}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop
          scroll(top)
          const row =
            layout.rows.find((a) => a.y + a.h + 20 > top + Math.min(170, screen.h * 0.33, a.h * 0.4)) ??
            layout.rows.at(-1)
          if (!row) return
          position.current = { n: row.n, offset: (top - row.y) / row.h }
          if (row.n !== page) select(row.n)
        }}
      >
        <div
          className="canvasSpace"
          style={{
            height: Math.max(layout.height, (layout.rows.at(-1)?.y ?? 0) + screen.h),
            width: Math.max(screen.w, width + 36),
          }}
        >
          {screen.w > 0 &&
            layout.rows
              .filter((a) => a.y + a.h >= top - screen.h * 0.55 && a.y <= top + screen.h * 1.6)
              .map(({ n, y, h }) => (
                <div className="spread" key={n} style={{ top: y + 12, height: h, width: '100%' }}>
                  <div
                    className={'surface' + (n < 0 ? ' newLeaf' : '')}
                    data-page={n}
                    style={{ width, height: h }}
                    onClick={() => select(n)}
                  >
                    <Leaf
                      pdf={n < 0 ? extra : original}
                      page={n}
                      width={width}
                      measure={(s) =>
                        sizes((prev) =>
                          prev[n]?.w === s.w && prev[n]?.h === s.h ? prev : { ...prev, [n]: s },
                        )
                      }
                    />
                    <small className="pageTag">{n < 0 ? 'Neu · Ergänzung ' + -n : 'S. ' + n}</small>
                  </div>
                </div>
              ))}
        </div>
      </div>
      <footer className="strip">
        <Btn label="Anfang" icon={ChevronsLeft} disabled={page === 1} onClick={() => go(1)} />
        <Btn label="Vorherige Seite" icon={ChevronLeft} disabled={page === 1} onClick={() => step(-1)} />
        <PageField label="Buchseite" value={page} total={book.count} go={go} />
        <small>von {book.count}</small>
        <Btn
          label="Nächste Seite"
          icon={ChevronRight}
          disabled={page === book.count}
          onClick={() => step(1)}
        />
        <Btn
          label="Ende"
          icon={ChevronsRight}
          disabled={page === book.count}
          onClick={() => go(book.count)}
        />
        {!!chapters.length && (
          <Btn label="Inhaltsverzeichnis" icon={ListTree} onClick={() => show(true)} />
        )}
        <i />
        <Btn
          icon={Minus}
          label="Verkleinern"
          disabled={z <= 0.12}
          onClick={() => scale(Math.max(0.12, z - 0.1))}
        />
        <Btn label="An Breite anpassen" onClick={() => scale(undefined)}>
          {Math.round(z * 100)} %
        </Btn>
        <Btn
          icon={Plus}
          label="Vergrößern"
          disabled={z >= 4}
          onClick={() => scale(Math.min(4, z + 0.1))}
        />
      </footer>
      {contents && (
        <Modal title="Inhaltsverzeichnis" close={() => show(false)}>
          <div className="form versionList">
            {chapters.map((c, i) => (
              <Btn
                key={i}
                style={{ paddingLeft: 10 + Math.min(5, c.depth) * 10 }}
                onClick={() => {
                  go(c.page)
                  show(false)
                }}
              >
                {c.name}
                <i />
                <small>{c.page}</small>
              </Btn>
            ))}
          </div>
        </Modal>
      )}
    </section>
  )
}
