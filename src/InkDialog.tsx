import { useEffect, useMemo, useState } from 'react'
import { Check as Done } from 'lucide-react'
import { paths, rotated, wrap } from './art'
import { family, loadFont } from './fonts'
import { geometry, clamp, styleFor } from './model'
import { inkPreview, readInk, recognitionModes, type InkMode } from './handwriting'
import { Btn, Check, Field, FontField, Modal, Slider, Reset, alertError } from './ui'
import type { Workspace } from './workspace'

export function InkDialog({
  r,
  selection,
}: {
  r: Workspace
  selection: NonNullable<Workspace['inkSelection']>
}) {
  const { strokes, size, rotation } = selection
  const first = strokes[0]
  const g = useMemo(() => geometry(size, undefined, rotation), [size, rotation])
  const input = useMemo(
    () => strokes.map((m) => paths(m).map((p) => g.fromDoc(rotated(p, m, m.rotation)))),
    [g, strokes],
  )
  const preview = useMemo(() => inkPreview(input).toDataURL(), [input])
  const [mode, setMode] = useState<InkMode>('mixed')
  // Keep the user's corrections while comparing several recognition modes.
  const [drafts, setDrafts] = useState<Partial<Record<InkMode, string | null>>>({})
  const draft = drafts[mode]
  const text = draft ?? ''
  const status = draft === undefined ? 'reading' : draft === null ? 'error' : 'ready'
  const [save, saving] = useState(false)
  const [replace, toggle] = useState(true)
  const [style] = useState(() => r.blank('free', first.page, { x: 0, y: 0, w: 1, h: 1 }, first.sheet))
  const [font, change] = useState(family(style.font))
  const original = styleFor('free')
  const [pt, resize] = useState(style.size)
  const close = () => {
    if (!save) r.setInkSelection(undefined)
  }
  useEffect(() => {
    if (draft !== undefined) return
    let cancelled = false
    readInk(input, mode, r.v.language)
      .then((result) => {
        if (!cancelled) setDrafts((prev) => ({ ...prev, [mode]: result }))
      })
      .catch(() => {
        if (!cancelled) setDrafts((prev) => ({ ...prev, [mode]: null }))
      })
    return () => {
      cancelled = true
    }
  }, [mode, input, r.v.language, draft])
  async function apply() {
    saving(true)
    try {
      await loadFont(font)
      const measure = document.createElement('canvas').getContext('2d')!
      measure.font = pt + 'px ' + font
      const lengths = (s: string) => measure.measureText(s).width
      const lines = wrap(text.trim(), g.w - 14, lengths)
      const w = Math.min(g.w, Math.max(95, ...lines.map(lengths)) + 14)
      const h = 14 + lines.length * pt * 1.25
      if (h > g.h)
        throw Error('Zu viel Text für diese Seite. Verkleinere die Schrift oder wähle weniger Zeilen.')
      let x = g.w,
        y = g.h,
        bottom = 0
      for (const line of input)
        for (const p of line) {
          x = Math.min(x, p.x)
          y = Math.min(y, p.y)
          bottom = Math.max(bottom, p.y)
        }
      if (!replace) y = bottom + h + 10 < g.h ? bottom + 10 : y - h - 10
      const center = g.toDoc(clamp(x - 5, 0, g.w - w) + w / 2, clamp(y - 5, 0, g.h - h) + h / 2)
      const converted = {
        ...style,
        x: center.x - w / 2,
        y: center.y - h / 2,
        w,
        h,
        rotation: (360 - rotation) % 360,
        font,
        size: pt,
        text: text.trim(),
        color: first.color,
      }
      await r.commit([converted], false, replace ? selection : undefined)
      r.changeStyle({ font, size: pt }, 'free')
      r.choose('select')
      r.select(converted.id)
      r.setInkSelection(undefined)
    } catch (e) {
      saving(false)
      alertError(e)
    }
  }
  return (
    <Modal title="Handschrift erkennen" close={close}>
      <div className="form">
        <img className="handwriting" src={preview} alt="Ausgewählte Handschrift" />
        <Field
          label="Erkennung"
          value={mode}
          options={recognitionModes}
          set={(next) => setMode(next as InkMode)}
        />
        <small role="status">
          {status === 'reading'
            ? 'Wird auf diesem Gerät erkannt …'
            : status === 'error'
              ? 'Erkennung fehlgeschlagen. Wähle eine andere Erkennung oder gib den Text ein.'
              : 'Prüfe den Vorschlag. Getrennte Druckbuchstaben gelingen am besten. Für verbundene Schrift kannst du die Zeilen-OCR ausprobieren.'}
        </small>
        <textarea
          aria-label="Erkannter Text"
          rows={3}
          style={{ fontFamily: font, fontSize: Math.max(pt, 18) }}
          placeholder="Text ergänzen …"
          disabled={status === 'reading'}
          value={text}
          onChange={(e) => setDrafts({ ...drafts, [mode]: e.target.value })}
        />
        <FontField original={original.font} value={font} set={change} />
        <Slider label="Schriftgröße" original={original.size} min={8} max={56} value={pt} set={resize} />
        <Reset
          label="Schrift und Größe"
          reset={() => {
            change(original.font)
            resize(original.size)
          }}
        />
        <Check label="Ausgewählte Striche durch Text ersetzen" on={replace} set={toggle} />
        <div className="row wrap">
          <Btn disabled={save} onClick={close}>
            Abbrechen
          </Btn>
          <i />
          <Btn
            disabled={save || status === 'reading' || !text.trim()}
            className="primary"
            icon={Done}
            onClick={apply}
          >
            Als Freitext übernehmen
          </Btn>
        </div>
      </div>
    </Modal>
  )
}
