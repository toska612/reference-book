import { useEffect, useRef, useState } from 'react'
import {
  MousePointer2,
  PenLine,
  Highlighter,
  Eraser,
  TextCursorInput,
  Type,
  MessageSquare,
  Sticker,
  Undo2,
  Redo2,
  Hand,
  SlidersHorizontal,
  Trash2,
  Copy,
  Clipboard,
  RotateCw,
  Plus,
  Star,
  ArrowUp,
  ArrowDown,
  X,
  Check,
  Save,
  Volume2,
  BookmarkPlus,
  MoreHorizontal,
  ImageDown,
  NotebookPen,
  MousePointer,
  ChevronDown,
  SquareDashedMousePointer,
} from 'lucide-react'
import { type Workspace } from './workspace'
import {
  tools,
  colors,
  markerColors,
  styleFor,
  uid,
  penKinds,
  type PenKind,
  type Tool,
  type Style,
  type Item,
  type Mark,
} from './model'
import { drawInk, smooth } from './ink'
import {
  Btn,
  Modal,
  Rename,
  Reset,
  ColorField,
  Check as Toggle,
  Field,
  FontField,
  Slider,
  alertError,
} from './ui'
import { CardHandle } from './CardHandle'
import { family } from './fonts'
import { readAloud, output, png } from './native'
import { db, pageKey, save } from './db'
const basics = {
  read: MousePointer,
  select: MousePointer2,
  hand: Hand,
  pen: PenLine,
  marker: Highlighter,
  erase: Eraser,
  free: TextCursorInput,
  text: Type,
  comment: MessageSquare,
  sticker: Sticker,
  area: SquareDashedMousePointer,
}
const others: Tool[] = [
  'underline',
  'wave',
  'strike',
  'line',
  'arrow',
  'rect',
  'ellipse',
  'polygon',
  'area',
  'table',
  'zoom',
  'lens',
  'ocr',
  'inkText',
]
const penColors = [...markerColors.slice(0, 4), ['Tinte', colors[4]], ['Altrosa', colors[5]]]
function InkPalette({ r, mark, pen = false }: { r: Workspace; mark?: Item<Mark>; pen?: boolean }) {
  const { color, alpha, width } = mark || (pen ? r.style : r.markerStyle)
  const palette = pen ? penColors : markerColors
  const colorLabel = pen ? 'Stiftfarbe' : 'Markerfarbe'
  const sliderLabel = pen ? 'Strichstärke' : 'Deckkraft'
  const pointer = useRef(-1)
  const [preview, setPreview] = useState<number>()
  const value = preview ?? (pen ? width : Math.round(alpha * 100))
  const formatted = pen ? value.toLocaleString('de') + ' pt' : value + ' %'
  function change(delta: Partial<Style>) {
    if (!pen) r.changeMarker(delta, mark)?.catch(alertError)
    else if (mark) void r.styleMarks(mark, delta).catch(alertError)
    else r.changeStyle(delta, 'pen')
  }
  const setValue = (n: number) => change(pen ? { width: n } : { alpha: n / 100 })
  const custom = !palette.some(([, c]) => c === color)
  return (
    <div className="markerPalette" role="group" aria-label={colorLabel}>
      {palette.map(([name, c]) => (
        <button
          key={c}
          className={'swatch ' + (color === c ? 'chosen' : '')}
          aria-label={name}
          title={name}
          aria-pressed={color === c}
          onClick={() => change({ color: c })}
        >
          <span style={{ background: c }}>
            {color === c && (
              <Check
                size={16}
                strokeWidth={2.6}
                color={colors.slice(4).includes(c) ? 'white' : undefined}
              />
            )}
          </span>
        </button>
      ))}
      <label
        className={'customInk ' + (custom ? 'chosen' : '')}
        style={{ color }}
        title={'Eigene ' + colorLabel}
      >
        <input
          type="color"
          aria-label={'Eigene ' + colorLabel}
          value={color}
          onChange={(e) => change({ color: e.target.value })}
        />
        <Plus size={15} />
      </label>
      <label className="opacity" title={sliderLabel}>
        <input
          type="range"
          min={pen ? 0.5 : 5}
          max={pen ? 20 : Math.max(60, Math.round(alpha * 100))}
          step={pen ? 0.5 : 5}
          value={value}
          aria-label={sliderLabel}
          aria-valuetext={formatted}
          onChange={(e) => {
            const next = +e.target.value
            if (e.target.hasPointerCapture?.(pointer.current)) setPreview(next)
            else setValue(next)
          }}
          onPointerDown={(e) => {
            pointer.current = e.pointerId
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onLostPointerCapture={(e) => {
            if (preview !== undefined) {
              setValue(+e.currentTarget.value)
              setPreview(undefined)
            }
          }}
        />
        <output>{formatted}</output>
      </label>
      <Reset
        compact
        label={pen ? 'Stift · Gestaltung' : 'Textmarker'}
        reset={() => change(styleFor(pen ? 'pen' : 'marker'))}
      />
    </div>
  )
}
export function Toolbar({ r }: { r: Workspace }) {
  const m = r.object
  const tool = m?.tool || r.tool
  const configurable = ![
    'hand',
    'select',
    'read',
    'erase',
    'lens',
    'zoom',
    'area',
    'table',
    'ocr',
    'inkText',
  ].includes(m?.tool || r.tool)
  return (
    <div className="toolbar strip">
      {(Object.keys(basics) as (keyof typeof basics)[]).map((k) => (
        <Btn
          key={k}
          label={tools[k]}
          icon={basics[k]}
          active={r.tool === k}
          onClick={() => {
            if (k === 'sticker') {
              r.panel('stickers')
              return
            }
            r.choose(k)
          }}
        />
      ))}
      <Btn
        label="Weitere Werkzeuge"
        icon={ChevronDown}
        active={others.includes(r.tool)}
        onClick={() => r.dialog('selection')}
      >
        {others.includes(r.tool) ? tools[r.tool] : null}
      </Btn>
      <b className="split" />
      <div className="toolOptions">
        {tool === 'inkText' && <small className="inkHint">Rahmen um deine Handschrift ziehen</small>}
        {tool === 'pen' && (
          <select
            aria-label="Schreibgerät"
            value={(m || r.style).penKind ?? penKinds[0]}
            onChange={(e) => {
              const penKind = e.target.value as PenKind
              if (m) void r.styleMarks(m, { penKind }).catch(alertError)
              else r.changeStyle({ penKind })
            }}
          >
            {penKinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        )}
        {!m && ['free', 'text', 'comment'].includes(tool) && (
          <FontField value={r.style.font} set={(font) => r.changeStyle({ font })} />
        )}
        {configurable && (
          <>
            {tool === 'marker' || tool === 'pen' ? (
              <InkPalette r={r} mark={m} pen={tool === 'pen'} />
            ) : (
              colors.map((c) => (
                <button
                  key={c}
                  className={'swatch ' + ((m || r.style).color === c ? 'chosen' : '')}
                  aria-label={'Farbe ' + c}
                  onClick={() =>
                    m
                      ? void r.styleMarks(m, { color: c }).catch(alertError)
                      : r.changeStyle({ color: c })
                  }
                >
                  <span style={{ background: c }} />
                </button>
              ))
            )}
            <Btn label="Werkzeug einstellen" icon={SlidersHorizontal} onClick={() => r.dialog('styles')}>
              {tool !== 'pen' &&
                (['free', 'comment', 'text'].includes(tool)
                  ? (m || r.style).size
                  : (m || r.style).width) + ' pt'}
            </Btn>
            {tool !== 'marker' && tool !== 'pen' && (
              <Reset
                compact
                label={tools[tool] + ' · Gestaltung'}
                reset={() => {
                  const original = styleFor(tool)
                  if (m) void r.styleMarks(m, original).catch(alertError)
                  r.changeStyle(original, tool)
                }}
              />
            )}
          </>
        )}
      </div>
      <Btn label="Rückgängig" icon={Undo2} kbd="⌘Z" onClick={() => r.revert()} />
      <Btn label="Wiederholen" icon={Redo2} kbd="⇧⌘Z" onClick={() => r.revert(false)} />
      {r.presets
        .filter((p) => p.favorite)
        .map((p, i) => (
          <Btn key={p.id} icon={Star} kbd={'⌥' + (i + 1)} onClick={() => r.takePreset(p)}>
            {p.name}
          </Btn>
        ))}
    </div>
  )
}
export function ToolsMenu({ r }: { r: Workspace }) {
  return (
    <Modal title="Werkzeuge" close={() => r.dialog('')}>
      <div className="toolGrid">
        {(Object.keys(tools) as Tool[]).map((k) => (
          <Btn
            key={k}
            active={k === r.tool}
            onClick={() => {
              r.dialog('')
              if (k === 'sticker') r.panel('stickers')
              else r.choose(k)
              if (k === 'inkText')
                r.notice('Ziehe einen Rahmen um die Handschrift auf der Buchseite oder dem Notizblatt.')
            }}
          >
            {tools[k]}
          </Btn>
        ))}
      </div>
      <div className="row wrap">
        <Btn
          onClick={async () => {
            const p = await db.pages.get(pageKey(r.book, r.v.page))
            if (p?.words.length) r.picked(r.v.page, p.words)
            else r.notice('Noch kein Text verfügbar.')
            r.dialog('')
          }}
        >
          Seitentext auswählen
        </Btn>
        <Btn
          onClick={async () => {
            r.picked(r.v.page, [], await r.allText(r.pages))
            r.dialog('')
          }}
        >
          Gesamten Text auswählen
        </Btn>
      </div>
    </Modal>
  )
}
function InkSample({ style }: { style: Style }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const g = canvas.current!.getContext('2d')!
    g.clearRect(0, 0, 800, 144)
    const points = Array.from({ length: 230 }, (_, i) => {
      const t = i / 7
      return {
        x: 38 + 3.1 * i - 33 * Math.sin(t),
        y: 72 + 41 * Math.cos(t) + 2 * Math.sin(i * 3),
        pressure: 0.5 + 0.32 * Math.sin(t),
      }
    })
    drawInk(g, smooth(points, style.smoothing), { ...style, width: style.width * 2 })
  }, [style])
  return <canvas className="inkSample" width="800" height="144" ref={canvas} aria-label="Schriftprobe" />
}
export function Styles({ r }: { r: Workspace }) {
  const [editing, edit] = useState<Workspace['presets'][number]>()
  const m = r.object,
    [s, set] = useState<Style>(() => {
      const {
        color,
        fill,
        width,
        alpha,
        font,
        size,
        align,
        start,
        end,
        lock,
        usePressure,
        penKind,
        smoothing,
      } = m || r.style
      return {
        color,
        fill,
        width,
        alpha,
        font,
        size,
        align,
        start,
        end,
        lock,
        usePressure,
        penKind,
        smoothing,
      }
    })
  const [name, label] = useState(''),
    [group, groupName] = useState('Meine Stifte')
  const change = (v: Partial<Style>) => set({ ...s, ...v })
  const ends = { none: 'Ohne', dot: 'Punkt', arrow: 'Spitze' }
  const tool = m?.tool || r.tool
  const original = styleFor(tool)
  const isText = ['text', 'free', 'comment'].includes(tool)
  function sort(i: number, j: number) {
    const a = [...r.presets]
    a.splice(j, 0, ...a.splice(i, 1))
    a.forEach((v, order) => void r.write({ ...v, order }))
  }
  return (
    <Modal title={tools[tool] + ' · Einstellungen'} close={() => r.dialog('')}>
      <div className="form">
        {tool === 'pen' && (
          <>
            <InkSample style={s} />
            <Field
              label="Stiftart"
              original={original.penKind}
              options={[...penKinds]}
              value={s.penKind ?? penKinds[0]}
              set={(v) => change({ penKind: v as PenKind })}
            />
            <Slider
              label="Glättung"
              original={original.smoothing}
              value={s.smoothing ?? 0}
              set={(smoothing) => change({ smoothing })}
            />
          </>
        )}
        {isText && (
          <>
            <div
              className="fontSample"
              style={{
                fontFamily: family(s.font),
                fontSize: Math.max(s.size, 22),
                color: s.color,
                textAlign: s.align,
              }}
            >
              Meine Notizen
            </div>
            <FontField value={s.font} original={original.font} set={(font) => change({ font })} />
            <Slider
              label="Schriftgröße"
              original={original.size}
              min={8}
              max={56}
              value={s.size}
              set={(size) => change({ size })}
            />
            <Field
              label="Ausrichtung"
              original={original.align}
              options={{ left: 'Links', center: 'Mittig', right: 'Rechts' }}
              value={s.align}
              set={(a) => change({ align: a as Style['align'] })}
            />
          </>
        )}
        <div className="colorFields">
          <ColorField
            label="Farbe"
            original={original.color}
            value={s.color}
            set={(color) => change({ color })}
          />
          {tool !== 'pen' && tool !== 'free' && (
            <>
              <ColorField
                label="Füllung"
                original={original.fill}
                value={s.fill}
                set={(fill) => change({ fill })}
              />
              <Toggle
                label="Transparent"
                on={s.fill === 'transparent'}
                set={(b) => change({ fill: b ? 'transparent' : '#f6dce5' })}
              />
            </>
          )}
        </div>
        {tool !== 'free' && (
          <Slider
            label="Strichstärke"
            original={original.width}
            min={0.5}
            max={20}
            step={0.5}
            value={s.width}
            set={(width) => change({ width })}
          />
        )}
        <Slider
          label="Deckkraft"
          original={original.alpha}
          min={0.05}
          max={tool === 'marker' ? Math.max(0.6, s.alpha) : 1}
          step={0.05}
          value={s.alpha}
          set={(alpha) => change({ alpha })}
        />
        {['line', 'arrow'].includes(tool) && (
          <>
            <Field
              label="Anfang"
              original={original.start}
              value={s.start}
              set={(start) => change({ start })}
              options={ends}
            />
            <Field
              label="Ende"
              original={original.end}
              value={s.end}
              set={(end) => change({ end })}
              options={ends}
            />
          </>
        )}
        {['line', 'arrow', 'ellipse', 'rect'].includes(tool) && (
          <Toggle
            label="Gleiche Seiten oder 45°-Schritte"
            original={original.lock}
            on={s.lock}
            set={(lock) => change({ lock })}
          />
        )}
        {tool === 'pen' && (
          <Toggle
            label="Stiftdruck verwenden (gerätabhängig)"
            original={original.usePressure}
            on={s.usePressure}
            set={(usePressure) => change({ usePressure })}
          />
        )}
        <Toggle label="Werkzeug aktiv lassen" original={true} on={r.repeat} set={r.setRepeat} />
        {tool === 'sticker' && (
          <Toggle
            label="Sticker verzerren erlauben"
            original={false}
            on={r.distort}
            set={r.setDistort}
          />
        )}
        <div className="resetActions">
          <Reset label="Gestaltung" reset={() => set(original)} />
          <Btn
            icon={Check}
            className="primary"
            onClick={() => {
              if (tool === 'marker') r.changeMarker(s, m)?.catch(alertError)
              else {
                if (m) void r.styleMarks(m, s).catch(alertError)
                r.changeStyle(s, tool)
              }
              r.dialog('')
            }}
          >
            Übernehmen
          </Btn>
        </div>
        <h3>Werkzeugsets</h3>
        {editing && (
          <Rename
            title="Werkzeug bearbeiten"
            item={editing}
            close={() => edit(undefined)}
            save={(fields) => r.write({ ...editing, ...fields })}
          />
        )}
        <div className="row">
          <input aria-label="Set" value={group} onChange={(e) => groupName(e.target.value)} />
          <input placeholder="Name" value={name} onChange={(e) => label(e.target.value)} />
          <Btn
            icon={Plus}
            label="Werkzeug speichern"
            disabled={!name}
            onClick={() => {
              void r.write({
                kind: 'preset',
                id: uid(),
                name,
                style: s,
                set: group,
                order: r.presets.length,
                tool,
                favorite: true,
              })
              label('')
            }}
          />
        </div>
        {r.presets.map((p, i) => (
          <div className="row wrap" key={p.id}>
            <Btn onClick={() => r.takePreset(p)}>
              {p.set} · {p.name}
            </Btn>
            <Btn label="Umbenennen" icon={PenLine} onClick={() => edit(p)} />
            <Btn
              label="Favorit"
              icon={Star}
              active={p.favorite}
              onClick={() => r.write({ ...p, favorite: !p.favorite })}
            />
            <Btn label="Hoch" icon={ArrowUp} disabled={!i} onClick={() => sort(i, i - 1)} />
            <Btn
              label="Runter"
              icon={ArrowDown}
              disabled={i === r.presets.length - 1}
              onClick={() => sort(i, i + 1)}
            />
            <Btn label="Löschen" icon={Trash2} onClick={() => save('*', p.id, null)} />
          </div>
        ))}
      </div>
    </Modal>
  )
}
export function CommentPane({ r }: { r: Workspace }) {
  const m = r.card
  if (!m || m.tool !== 'comment' || m.sheet) return null
  return (
    <aside className="commentPane" aria-label="Randkommentar">
      <Card key={m.id} r={r} m={m} margin />
    </aside>
  )
}
function Card({ r, m, margin }: { r: Workspace; m: Item<Mark>; margin?: boolean }) {
  const group = margin ? r.commentIds.flatMap((id) => r.marks.find((n) => n.id === id) ?? []) : []
  const [value, set] = useState(m.text || ''),
    current = useRef(m),
    saving = useRef(0),
    dirty = useRef(false)
  const revision = r.live.find((h) => h.key === m.id)?.versions[0]
  const base = useRef(revision?.clock)
  // A fast reopen may mount the editor before the previous save reaches the live query.
  useEffect(() => {
    if (dirty.current || saving.current) return
    base.current = revision?.clock
    set(m.text || '')
  }, [revision?.rev, m.text])
  current.current = { ...m, text: value }
  function flush() {
    if (dirty.current) {
      dirty.current = false
      saving.current++
      r.write(current.current, base.current)
        .then((v) => (base.current = v.clock))
        .catch((e) => {
          dirty.current = true
          alertError(e)
        })
        .finally(() => saving.current--)
    }
  }
  useEffect(() => {
    const t = setTimeout(flush, 260)
    return () => clearTimeout(t)
  }, [value])
  useEffect(() => {
    window.addEventListener('flush', flush)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      flush()
      window.removeEventListener('flush', flush)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
    }
  }, [])
  return (
    <div
      className={margin ? 'card sideCard' : 'card floating'}
      style={
        margin
          ? {
              backgroundColor: m.fill === 'transparent' ? undefined : m.fill,
              backgroundImage: m.fill === '#fce5eb' ? undefined : 'none',
            }
          : {
              background: m.fill === 'transparent' ? 'var(--soft)' : m.fill,
              borderColor: m.color === colors[4] ? 'var(--line)' : m.color,
              color: m.color === colors[4] && m.fill === 'transparent' ? 'var(--ink)' : m.color,
            }
      }
    >
      <div className="row">
        <CardHandle title={tools[m.tool]} page={r.printed(m.page)} margin={!!margin} />
        <Btn
          icon={SlidersHorizontal}
          label="Kartengestaltung"
          onClick={() => {
            r.select(m.id)
            r.dialog('styles')
          }}
        />
        <Btn
          icon={X}
          label="Kommentar schließen"
          onClick={() => {
            flush()
            r.edit('')
            r.select('')
          }}
        />
      </div>
      {group.length > 1 && (
        <div className="commentTabs strip" aria-label="Kommentare an dieser Stelle">
          {group.map((n, i) => (
            <Btn
              key={n.id}
              active={m.id === n.id}
              label={'Kommentar ' + (i + 1) + ' von ' + group.length}
              onClick={() => {
                flush()
                r.showComment(n, r.commentIds)
              }}
            >
              {i + 1}
            </Btn>
          ))}
        </div>
      )}
      <textarea
        autoFocus
        value={value}
        aria-label="Notiztext"
        placeholder="Deine Gedanken …"
        onChange={(e) => {
          dirty.current = true
          current.current.text = e.target.value
          set(e.target.value)
        }}
        onBlur={flush}
        style={{
          fontSize: m.size,
          fontFamily: family(m.font),
          textAlign: m.align,
          color: (margin || m.fill === 'transparent') && m.color === colors[4] ? 'var(--ink)' : m.color,
          backgroundColor: m.fill === 'transparent' ? 'var(--white)' : undefined,
        }}
      />
      <div className="row">
        <small>Wird automatisch lokal gespeichert</small>
        <i />
        <Btn
          icon={Trash2}
          label={tools[m.tool] + ' löschen'}
          onClick={() => {
            dirty.current = false
            void r.remove(current.current).catch(alertError)
          }}
        >
          Löschen
        </Btn>
      </div>
    </div>
  )
}
export function Context({ r }: { r: Workspace }) {
  const m = r.object,
    card = r.card,
    sel = r.selectedText,
    c = r.clip
  const [more, set] = useState(false)
  if (card?.tool === 'comment' && !card.sheet) return null
  if (card) return <Card r={r} m={card} key={card.id} />
  if (sel)
    return (
      <div className="context floating wrap row">
        {sel.words.length > 0 && (
          <div className="selectionInk">
            <InkPalette r={r} />
          </div>
        )}
        <Btn
          label="Kopieren"
          icon={Copy}
          onClick={async () => {
            await navigator.clipboard.writeText(sel.text)
            r.notice('Text kopiert.')
          }}
        >
          Kopieren
        </Btn>
        {sel.words.length > 0 && (
          <Btn className="primary" icon={Highlighter} onClick={() => r.markup('marker')}>
            Markieren
          </Btn>
        )}
        <Btn icon={MessageSquare} onClick={() => r.markup('comment')}>
          Kommentieren
        </Btn>
        <Btn label="Vorlesen" icon={Volume2} onClick={() => readAloud(sel.text)} />
        <Btn icon={BookmarkPlus} onClick={() => r.addHeading(0)}>
          Als Kapitel hinzufügen
        </Btn>
        <Btn label="Mehr" icon={MoreHorizontal} onClick={() => set(!more)} />
        {more && (
          <>
            <Btn onClick={() => r.addHeading(1)}>Unterkapitel</Btn>
            <Btn onClick={() => r.bookmark()}>Lesezeichen</Btn>
            {(['underline', 'wave', 'strike'] as Tool[]).map((t) => (
              <Btn key={t} onClick={() => r.markup(t)}>
                {tools[t]}
              </Btn>
            ))}
          </>
        )}
        <Btn
          icon={X}
          label="Auswahl aufheben"
          onClick={() => {
            r.setText(null)
            getSelection()?.removeAllRanges()
          }}
        />
      </div>
    )
  if (c)
    return (
      <div className="context floating row wrap">
        <Btn
          icon={NotebookPen}
          onClick={() => r.note(c.page, c.data.toDataURL(), c.data.width / c.data.height)}
        >
          In Notizblatt
        </Btn>
        <Btn
          icon={Copy}
          onClick={async () => {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': await png(c.data) })])
            r.notice('Bild kopiert.')
          }}
        >
          Bild kopieren
        </Btn>
        <Btn icon={ImageDown} onClick={async () => output(await png(c.data), 'Ausschnitt.png')}>
          Speichern
        </Btn>
        {c.text && (
          <Btn onClick={() => navigator.clipboard.writeText(c.text)}>Text / Tabelle kopieren</Btn>
        )}
        <Btn icon={X} label="Schließen" onClick={() => r.setClip(null)} />
      </div>
    )
  if (!m) return null
  return (
    <div className="context floating row wrap">
      <strong>{tools[m.tool]}</strong>
      {m.tool === 'marker' && !r.v.drawing && <InkPalette r={r} mark={m} />}
      {['text', 'free', 'comment'].includes(m.tool) && (
        <Btn icon={Type} label="Text bearbeiten" onClick={() => r.edit(m.id)} />
      )}
      <Btn
        label="Drehen"
        icon={RotateCw}
        onClick={() => r.commit([{ ...m, rotation: (m.rotation + 15) % 360 }])}
      >
        15°
      </Btn>
      {m.rotation !== 0 && (
        <Reset
          compact
          label="Drehung"
          reset={() => void r.commit([{ ...m, rotation: 0 }]).catch(alertError)}
        />
      )}
      <Btn icon={SlidersHorizontal} label="Objekt einstellen" onClick={() => r.dialog('styles')} />
      <Btn icon={Copy} label="Kopieren" onClick={r.copyObject} />
      <Btn icon={Clipboard} label="Einfügen" onClick={r.pasteObject} />
      <Btn icon={Trash2} label="Löschen" onClick={() => r.remove(m)}>
        Löschen
      </Btn>
      <Btn icon={X} label="Auswahl aufheben" onClick={() => r.select('')} />
    </div>
  )
}
