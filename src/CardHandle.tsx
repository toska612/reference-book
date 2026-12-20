import { useLayoutEffect, useRef } from 'react'
import { GripVertical } from 'lucide-react'
import { clamp } from './model'
import { Bow } from './ui'

// Only move the editor. Its annotation stays in the page's original PDF coordinates.
export function CardHandle({ title, page, margin }: { title: string; page: string; margin: boolean }) {
  const handle = useRef<HTMLButtonElement>(null)
  const offset = useRef({ x: 0, y: 0 })
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const card = () => handle.current!.closest<HTMLElement>('.card')!

  function reset() {
    offset.current = { x: 0, y: 0 }
    card().style.removeProperty('translate')
    card().style.removeProperty('--drawer-height')
    move(0, 0)
  }
  function move(dx: number, dy: number) {
    const el = card()
    const pane = el.parentElement!
    const box = el.getBoundingClientRect()
    const pos = offset.current
    const bounds = margin
      ? pane.getBoundingClientRect()
      : { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
    const drawer = margin && matchMedia('(max-width: 1000px)').matches
    if (drawer && dy) {
      // On narrow screens the comment lives below the page. Drag its top edge.
      const height = clamp(box.height - dy, 214, pane.parentElement!.clientHeight * 0.68 - 16)
      el.style.setProperty('--drawer-height', height + 'px')
    }
    pos.x =
      !margin || drawer ? pos.x + clamp(dx, bounds.left + 8 - box.left, bounds.right - 8 - box.right) : 0
    pos.y =
      drawer || (margin && box.height + 36 > pane.clientHeight)
        ? 0
        : pos.y + clamp(dy, bounds.top + 8 - box.top, bounds.bottom - 8 - box.bottom)
    el.style.translate = pos.x + 'px ' + pos.y + 'px'
  }
  useLayoutEffect(() => {
    const el = card()
    const fit = () => move(0, 0)
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    observer.observe(el.parentElement!)
    window.addEventListener('resize', fit)
    return () => {
      window.removeEventListener('resize', fit)
      observer.disconnect()
    }
  }, [])

  return (
    <h3>
      <button
        ref={handle}
        type="button"
        className="cardGrip"
        aria-label={title + ' verschieben'}
        title="Ziehen oder Pfeiltasten zum Verschieben · Doppelklick oder Pos1 zum Zurücksetzen"
        onDoubleClick={reset}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || d.id !== e.pointerId) return
          move(e.clientX - d.x, e.clientY - d.y)
          d.x = e.clientX
          d.y = e.clientY
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 40 : 10
          if (e.key === 'Home') reset()
          else if (e.key === 'ArrowUp') move(0, -step)
          else if (e.key === 'ArrowDown') move(0, step)
          else if (e.key === 'ArrowLeft') move(-step, 0)
          else if (e.key === 'ArrowRight') move(step, 0)
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <GripVertical size={17} />
        <Bow size={28} />
        <span>
          {title} · {page}
        </span>
      </button>
    </h3>
  )
}
