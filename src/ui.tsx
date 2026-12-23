import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react'
import {
  X,
  type LucideIcon,
  GripVertical,
  ChevronDown,
  FolderOpen,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { APP } from './native'
import { family, fonts } from './fonts'
export function Reset({
  label,
  reset,
  disabled,
  compact,
}: {
  label: string
  reset: () => void
  disabled?: boolean
  compact?: boolean
}) {
  return (
    <Btn
      className="reset"
      label={label + ' zurücksetzen'}
      icon={RotateCcw}
      onClick={reset}
      disabled={disabled}
    >
      {compact ? null : 'Zurücksetzen'}
    </Btn>
  )
}
function Setting<T>({
  label,
  original,
  value,
  set,
  children,
}: {
  label: string
  original?: T
  value: T
  set: (v: T) => void
  children: ReactNode
}) {
  if (original === undefined) return children
  return (
    <div className="setting">
      {children}
      <Reset compact label={label} disabled={original === value} reset={() => set(original)} />
    </div>
  )
}
export function ColorField({
  label,
  value,
  original,
  set,
}: {
  label: string
  value: string
  original: string
  set: (v: string) => void
}) {
  return (
    <Setting label={label} original={original} value={value} set={set}>
      <label className="field">
        {label}
        <input
          type="color"
          aria-label={label}
          value={value === 'transparent' ? '#ffffff' : value}
          onChange={(e) => set(e.target.value)}
        />
      </label>
    </Setting>
  )
}
export function FontField({
  label = 'Schrift',
  value,
  set,
  original,
}: {
  label?: string
  value?: string
  set: (font: string) => void
  original?: string
}) {
  return (
    <Setting label={label} original={original} value={family(value)} set={set}>
      <label className="field fontField">
        {label}
        <select
          aria-label={label}
          value={family(value)}
          onChange={(e) => set(e.target.value)}
          style={{ fontFamily: family(value) }}
        >
          {fonts.map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>
              {f === 'serif' ? 'Serifen' : f === 'monospace' ? 'Schreibmaschine' : f}
            </option>
          ))}
        </select>
      </label>
    </Setting>
  )
}
export function Wordmark() {
  return (
    <span className="wordmark" aria-label={APP} role="img">
      <b>+</b>
      <span>°</span>
      <span className="georgian">
        ღ
        <svg viewBox="0 0 32 26" aria-hidden="true">
          <path
            d="M13 24C5 24 2.5 20 2.5 13S5 3 9.5 3C14 3 16 7 16 13C16 7 18 3 22.5 3C27 3 29.5 6 29.5 13S27 24 19 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="4.3"
          />
        </svg>
      </span>{' '}
      <em>wiktoria</em>
      <sup>¹⁷</sup>
      <span className="star">★</span>
    </span>
  )
}
export function Bow({ size = 38 }: { size?: number }) {
  return <img alt="" className="bow" width={size} src="/bow.png" />
}
export function Btn({
  icon: Icon,
  label,
  active,
  kbd,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon
  label?: string
  active?: boolean
  kbd?: string
}) {
  const title = label || (typeof children === 'string' ? children : undefined)
  return (
    <button
      type="button"
      {...rest}
      className={[rest.className, active ? 'active' : '', !children ? 'icon' : '']
        .filter(Boolean)
        .join(' ')}
      aria-label={title}
      aria-pressed={active}
      title={title ? title + (kbd ? ' · ' + kbd : '') : undefined}
    >
      {Icon && <Icon size={19} strokeWidth={1.75} />}
      {children}
      {kbd && children && <kbd>{kbd}</kbd>}
    </button>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="row heading">
        <Bow />
        <h2>{title}</h2>
        <i />
        <Btn label="Schließen" icon={X} onClick={close} />
      </div>
      {children}
    </dialog>
  )
}
export function Rename({
  title,
  item,
  stickerSets,
  remove,
  save,
  close,
}: {
  title: string
  item: { name: string; set: string; src?: string }
  stickerSets?: string[]
  remove?: () => void
  save: (fields: { name: string; set: string }) => Promise<unknown>
  close: () => void
}) {
  const [name, change] = useState(item.name),
    [group, move] = useState(item.set),
    [newSet, setNewSet] = useState('')
  const creating = stickerSets && group === ''
  const target = (creating ? newSet : group).trim()
  const reserved = creating && ['Alle', 'Favoriten'].includes(target)
  const valid = !!name.trim() && !!target && !reserved
  return (
    <Modal title={title} close={close}>
      <form
        className={stickerSets ? 'form stickerEditor' : 'form'}
        onSubmit={(event) => {
          event.preventDefault()
          if (valid) save({ name: name.trim(), set: target }).then(close).catch(alertError)
        }}
      >
        {stickerSets && <img className="stickerPreview" src={item.src} alt="" />}
        <label className={stickerSets ? 'stickerName' : 'field'}>
          Name
          <input autoFocus required value={name} onChange={(e) => change(e.target.value)} />
        </label>
        {stickerSets ? (
          <>
            <label>
              Set
              <span className="stickerSet">
                <FolderOpen size={18} aria-hidden="true" />
                <select value={group} onChange={(e) => move(e.target.value)}>
                  {stickerSets.map((set) => (
                    <option key={set} value={set}>
                      {set}
                    </option>
                  ))}
                  <option value="">＋ Neues Set …</option>
                </select>
                <ChevronDown size={18} aria-hidden="true" />
              </span>
            </label>
            {creating && (
              <label>
                Name des neuen Sets
                <input
                  autoFocus
                  required
                  aria-invalid={reserved}
                  value={newSet}
                  onChange={(e) => setNewSet(e.target.value)}
                  placeholder="z. B. Lieblingsmotive"
                />
              </label>
            )}
            {reserved && (
              <small role="alert">„{target}“ ist ein Filter. Wähle einen anderen Namen.</small>
            )}
          </>
        ) : (
          <label className="field">
            Set
            <input required value={group} onChange={(e) => move(e.target.value)} />
          </label>
        )}
        <div className="resetActions">
          {remove && (
            <Btn icon={Trash2} className="removeSticker" onClick={remove}>
              Sticker löschen
            </Btn>
          )}
          <Btn type="submit" className="primary" disabled={!valid}>
            Speichern
          </Btn>
        </div>
      </form>
    </Modal>
  )
}
export function Check({
  label,
  on,
  set,
  original,
}: {
  label: string
  on: boolean
  set: (b: boolean) => void
  original?: boolean
}) {
  return (
    <Setting label={label} original={original} value={on} set={set}>
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
        {label}
      </label>
    </Setting>
  )
}
export function Field({
  label,
  value,
  set,
  options,
  original,
}: {
  label: string
  value: string
  set: (s: string) => void
  options: Record<string, string> | string[]
  original?: string
}) {
  return (
    <Setting label={label} original={original} value={value} set={set}>
      <label className="field">
        {label}
        <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
          {(Array.isArray(options) ? options.map((s) => [s, s]) : Object.entries(options)).map(
            ([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ),
          )}
        </select>
      </label>
    </Setting>
  )
}
export function Slider({
  label,
  value,
  set,
  min = 0,
  max = 100,
  step = 1,
  original,
}: {
  label: string
  value: number
  set: (n: number) => void
  min?: number
  max?: number
  step?: number
  original?: number
}) {
  return (
    <Setting label={label} original={original} value={value} set={set}>
      <label className="field">
        {label} · {value}
        <input
          aria-label={label}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => set(+e.target.value)}
        />
      </label>
    </Setting>
  )
}
export function Grip({
  resize,
  horizontal = false,
}: {
  resize: (delta: number) => void
  horizontal?: boolean
}) {
  const start = useRef(0)
  const grip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Resizing uses pointer capture. A native fling can otherwise consume the next tap.
    const el = grip.current!
    const preventScroll = (e: TouchEvent) => e.preventDefault()
    el.addEventListener('touchstart', preventScroll, { passive: false })
    return () => el.removeEventListener('touchstart', preventScroll)
  }, [])
  return (
    <div
      ref={grip}
      className="grip"
      role="separator"
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-label={horizontal ? 'Höhe ändern' : 'Breite ändern'}
      onPointerDown={(e) => {
        start.current = horizontal ? e.clientY : e.clientX
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          const pos = horizontal ? e.clientY : e.clientX
          resize(pos - start.current)
          start.current = pos
        }
      }}
    >
      <GripVertical size={12} />
    </div>
  )
}
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, set] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const n = ref.current
    if (!n) return
    const obs = new ResizeObserver(() => set({ w: n.clientWidth, h: n.clientHeight }))
    obs.observe(n)
    return () => obs.disconnect()
  }, [])
  return [ref, size] as const
}
export function usePref<T>(key: string, initial: T, restore?: (saved: T) => T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial
      return restore ? restore(saved) : saved
    } catch {
      return initial
    }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue] as const
}
export function failure(e: unknown) {
  const s = e instanceof Error ? e.message : String(e)
  if (/password/i.test(s))
    return 'Diese Datei benötigt ein Passwort. Bitte eine entsperrte Kopie importieren.'
  if (/quota/i.test(s)) return 'Nicht genug lokaler Speicher. Bitte Platz schaffen und erneut speichern.'
  if (/invalid pdf|malformed|missing pdf|formaterror/i.test(s))
    return 'Die PDF ist beschädigt oder nicht lesbar.'
  return s
}
export type Notice = (s: string) => void
export const alertError = (e: unknown) =>
  window.dispatchEvent(new CustomEvent('reader-error', { detail: failure(e) }))
export const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
