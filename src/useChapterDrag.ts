import { useEffect, useRef, type PointerEvent } from 'react'
import { clamp } from './model'

// Keep the input rows in place until release so editing text never starts a drag.
export function useChapterDrag(move: (from: number, to: number) => void) {
  const list = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: number
    update: (y: number) => void
    finish: (save: boolean) => void
  } | null>(null)
  useEffect(() => () => drag.current?.finish(false), [])

  function start(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    const pane = list.current!
    const rows = Array.from(pane.children) as HTMLElement[]
    const row = rows[from]
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const offset = event.clientY - row.getBoundingClientRect().top
    let pointerY = event.clientY
    let to = from
    let frame = 0
    row.classList.add('dragging')
    function preview() {
      const { top, bottom } = pane.getBoundingClientRect()
      // Scroll even when the mouse is held still near the edge of a long directory.
      const speed = pointerY < top + 28 ? pointerY - top - 28 : Math.max(0, pointerY - bottom + 28)
      const before = pane.scrollTop
      pane.scrollTop += clamp(speed / 2, -15, 15)
      const y = pane.scrollTop + pointerY - top
      const position = clamp(y - offset, 0, pane.scrollHeight - row.offsetHeight)
      row.style.translate = '0 ' + (position - row.offsetTop) + 'px'
      delete rows[to].dataset.drop
      while (to > 0 && y < rows[to].offsetTop) to--
      while (to < rows.length - 1 && y >= rows[to + 1].offsetTop) to++
      if (to !== from) rows[to].dataset.drop = to < from ? 'before' : 'after'
      if (pane.scrollTop !== before) frame = requestAnimationFrame(preview)
    }
    drag.current = {
      id: event.pointerId,
      update(y) {
        pointerY = y
        cancelAnimationFrame(frame)
        preview()
      },
      finish(save) {
        cancelAnimationFrame(frame)
        row.style.removeProperty('translate')
        row.classList.remove('dragging')
        delete rows[to].dataset.drop
        drag.current = null
        if (save && from !== to) move(from, to)
      },
    }
  }
  const handle = (index: number) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => start(e, index),
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag.current?.id === e.pointerId) drag.current.update(e.clientY)
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag.current?.id === e.pointerId) drag.current.finish(true)
    },
    onLostPointerCapture: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag.current?.id === e.pointerId) drag.current.finish(false)
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      const dest = index + (e.key === 'ArrowUp' ? -1 : 1)
      const target = list.current?.children[dest]?.querySelector<HTMLButtonElement>('.chapterGrip')
      if (!target || drag.current) return
      move(index, dest)
      target.focus()
    },
  })
  return { list, handle }
}
