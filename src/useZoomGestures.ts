import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { clamp } from './model'

// Listen only on the active scroll area, so regular wheel scrolling stays native.
export function useZoomGestures(
  ref: RefObject<HTMLDivElement | null>,
  scale: number,
  change: ((scale: number, x: number, y: number) => void) | undefined,
  min = 0.08,
  max = 6,
) {
  const zoomRef = useRef(scale)
  zoomRef.current = scale
  const active = !!change
  const zoomAt = useEffectEvent((next: number, x: number, y: number) => {
    zoomRef.current = clamp(next, min, max)
    change?.(zoomRef.current, x, y)
  })
  useEffect(() => {
    if (!active) return
    const el = ref.current!
    let start = 0,
      base = 1,
      last = 0
    const distance = (t: TouchList) =>
      Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    function begin(e: TouchEvent) {
      if (e.touches.length === 2) {
        start = distance(e.touches)
        base = zoomRef.current
        last = (e.touches[0].clientY + e.touches[1].clientY) / 2
      }
    }
    function move(e: TouchEvent) {
      if (start && e.touches.length === 2) {
        e.preventDefault()
        const y = (e.touches[0].clientY + e.touches[1].clientY) / 2
        el.scrollTop += last - y
        last = y
        const x = (e.touches[0].clientX + e.touches[1].clientX) / 2
        zoomAt((base * distance(e.touches)) / start, x, y)
      }
    }
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        zoomAt(zoomRef.current * Math.exp(-e.deltaY * 0.008), e.clientX, e.clientY)
      }
    }
    el.addEventListener('touchstart', begin, { passive: true })
    el.addEventListener('touchmove', move, { passive: false })
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('touchstart', begin)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('wheel', wheel)
    }
  }, [ref, active])
}
