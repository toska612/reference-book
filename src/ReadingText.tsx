import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BookOpen, ArrowRight, ScanText } from 'lucide-react'
import { db, pageKey } from './db'
import { indexOne } from './pdf'
import { family } from './fonts'
import { readingBlocks } from './reflow'
import { Btn, FontField, Field, Reset, alertError } from './ui'
import { readingDefaults, type Workspace } from './workspace'

const papers = {
  Automatisch: ['var(--paper)', 'var(--ink)'],
  Creme: ['#fff8ed', '#482f34'],
  Blush: ['#fcecef', '#4a2939'],
  Salbei: ['#edf4ea', '#2b4238'],
  Weiß: ['#fff', '#282327'],
  Nacht: ['#2f222c', '#fff4ec'],
}
export function ReadingControls({ r }: { r: Workspace }) {
  const { reading, setReading } = r
  return (
    <div className="readingControls" aria-label="Lesetext einstellen" role="group">
      <FontField
        label="Leseschrift"
        original={readingDefaults.font}
        value={reading.font}
        set={(font) => setReading({ ...reading, font })}
      />
      <div className="setting">
        <label className="field">
          Größe
          <select
            aria-label="Schriftgröße"
            value={reading.size}
            onChange={(e) => setReading({ ...reading, size: Number(e.target.value) })}
          >
            {Array.from({ length: 36 }, (_, i) => (
              <option key={i} value={13 + i}>
                {13 + i} px
              </option>
            ))}
          </select>
        </label>
        <Reset
          compact
          label="Schriftgröße"
          disabled={reading.size === readingDefaults.size}
          reset={() => setReading({ ...reading, size: readingDefaults.size })}
        />
      </div>
      <Field
        label="Zeilenabstand"
        original={readingDefaults.spacing}
        value={reading.spacing}
        options={{ '1.3': '1,3', '1.5': '1,5', '1.7': '1,7', '2.0': '2,0', '2.3': '2,3' }}
        set={(spacing) => setReading({ ...reading, spacing })}
      />
      <Field
        label="Hintergrund"
        original={readingDefaults.paper}
        value={reading.paper}
        options={Object.keys(papers)}
        set={(paper) => setReading({ ...reading, paper })}
      />
      <Reset compact label="Lesetext" reset={() => setReading(readingDefaults)} />
    </div>
  )
}

export function ReadingText({ r }: { r: Workspace }) {
  const { v, reading, id, pdf } = r
  const page = v.page
  const index = useLiveQuery(async () => (await db.pages.get(pageKey(r.book, page))) ?? null, [id, page])
  const blocks = useMemo(() => readingBlocks(index?.words ?? []), [index])
  const [background, color] = papers[reading.paper as keyof typeof papers] ?? papers.Automatisch
  const hit = r.results[r.hit]
  const target = hit?.page === page ? hit.words[0]?.line : undefined
  const ref = useRef<HTMLDivElement>(null)
  const pending = useRef(false)
  const pos = useRef(v.y)
  useLayoutEffect(() => {
    pos.current = v.y
  }, [r.jump.seq])
  const busy = r.progress.active && r.progress.page === page
  useEffect(() => {
    if (index !== null) return
    let cancelled = false
    pdf
      .getPage(page)
      .then((p) => {
        if (!cancelled) return indexOne(r.book, p)
      })
      .catch((e) => {
        if (!cancelled) alertError(e)
      })
    return () => {
      cancelled = true
    }
  }, [index, id, pdf, page])

  // Keep the paragraph in view when changing type size or jumping to a search hit.
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane || !blocks.length) return
    const list = Array.from(pane.querySelectorAll<HTMLElement>('[data-source-y]'))
    const closest = list.reduce((a, b) =>
      Math.abs(+b.dataset.sourceY! - pos.current) < Math.abs(+a.dataset.sourceY! - pos.current) ? b : a,
    )
    const match = pane.querySelector<HTMLElement>('.readingMatch')
    const anchor = match ?? closest
    pending.current = true
    pane.scrollTop = !match && pos.current <= 1 ? 0 : Math.max(0, anchor.offsetTop - 56)
    const frame = requestAnimationFrame(() => {
      pending.current = false
    })
    return () => cancelAnimationFrame(frame)
  }, [blocks, r.jump.seq, reading, target])

  useEffect(() => {
    if (!r.speed) return
    const t = setInterval(() => ref.current?.scrollBy(0, r.speed / 10), 100)
    return () => clearInterval(t)
  }, [r.speed])
  const end = r.pages.at(-1) === page
  return (
    <div
      ref={ref}
      className="readingText"
      onScroll={(e) => {
        if (pending.current) return
        const el = e.currentTarget
        const first = Array.from(el.querySelectorAll<HTMLElement>('[data-source-y]')).find(
          (n) => n.offsetTop + n.offsetHeight > el.scrollTop + 40,
        )
        const y = el.scrollTop < 4 ? 0 : first ? Number(first.dataset.sourceY) : pos.current
        if (pos.current !== y) {
          pos.current = y
          r.update({ y })
        }
      }}
    >
      <article style={{ background, color }}>
        <div className="textSource">
          <span>
            Seite {r.printed(page)} · {index?.ocr ? 'OCR' : 'PDF'} {page}
          </span>
          <Btn icon={BookOpen} onClick={() => r.showFlow(false)}>
            {r.pdfLayers.editions.length ? 'Zur Buchseite' : 'Originalseite'}
          </Btn>
        </div>
        {!index ? (
          <p>Seitentext wird geladen …</p>
        ) : blocks.length === 0 ? (
          <div className="emptySlot">
            {busy
              ? 'Texterkennung läuft …'
              : index.ocr
                ? 'Auf dieser Seite wurde kein Text erkannt.'
                : 'Diese Seite hat noch keine Textebene.'}
            {!busy && (
              <Btn icon={ScanText} className="primary" onClick={() => r.force(page)}>
                {index.ocr ? 'Erneut erkennen' : 'Text dieser Seite erkennen'}
              </Btn>
            )}
            <small>Die Erkennung läuft lokal. Bilder und Zeichnungen findest du im Original.</small>
          </div>
        ) : (
          <>
            <div
              className="flowBody"
              style={{
                fontSize: reading.size,
                lineHeight: reading.spacing,
                fontFamily: family(reading.font),
              }}
            >
              {blocks.map((b, i) => {
                const Tag = b.kind === 'columns' ? 'pre' : b.kind === 'heading' ? 'h3' : 'p'
                return (
                  <Tag
                    key={i}
                    data-source-y={b.y}
                    className={
                      b.kind + (target !== undefined && b.lines.includes(target) ? ' readingMatch' : '')
                    }
                  >
                    {b.text}
                  </Tag>
                )
              })}
            </div>
            <div className="textFoot">
              <small>
                {index.ocr ? 'Die Texterkennung kann Fehler enthalten. ' : ''}Prüfe Spalten, Tabellen und
                Fußnoten im Original.
              </small>
              {!end && (
                <Btn icon={ArrowRight} className="reverse" onClick={() => r.step(1)}>
                  Weiterlesen
                </Btn>
              )}
            </div>
          </>
        )}
      </article>
    </div>
  )
}
