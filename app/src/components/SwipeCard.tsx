import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'

export type SwipeDir = 1 | -1 // 1 = like (right), -1 = dislike (left)
export interface SwipeHandle { swipe: (dir: SwipeDir) => void }

const THRESHOLD = 100
const FLY_MS = 220
const INTENT_PX = 10 // movement needed before deciding between swipe and scroll

/**
 * Tinder-style card: drag right to like, left to dislike (or call ref.swipe from buttons).
 * Touch: the first few pixels decide the gesture. Mostly horizontal (even diagonal) = swipe, and the
 * page scroll is blocked; mostly vertical = normal scroll. Mouse uses pointer events.
 */
export default function SwipeCard({ onSwipe, children, ref }: { onSwipe: (dir: SwipeDir) => void; children: ReactNode; ref?: Ref<SwipeHandle> }) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [leaving, setLeaving] = useState<SwipeDir | 0>(0)
  const el = useRef<HTMLDivElement>(null)
  const dxRef = useRef(0)
  const onSwipeRef = useRef(onSwipe)
  onSwipeRef.current = onSwipe
  const leavingRef = useRef(false)

  const move = (v: number) => { dxRef.current = v; setDx(v) }
  const fly = (dir: SwipeDir) => {
    if (leavingRef.current) return
    leavingRef.current = true
    setLeaving(dir)
    setTimeout(() => onSwipeRef.current(dir), FLY_MS)
  }
  const release = () => {
    setDragging(false)
    if (Math.abs(dxRef.current) > THRESHOLD) fly(dxRef.current > 0 ? 1 : -1)
    else move(0)
  }
  useImperativeHandle(ref, () => ({ swipe: fly }))

  // Touch handling needs a non-passive touchmove listener to be able to cancel the page scroll.
  useEffect(() => {
    const node = el.current!
    let start: { x: number; y: number } | null = null
    let mode: 'undecided' | 'swipe' | 'scroll' = 'undecided'
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || (e.target as HTMLElement).closest('button')) return
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      mode = 'undecided'
    }
    const onMove = (e: TouchEvent) => {
      if (!start) return
      const x = e.touches[0].clientX - start.x
      const y = e.touches[0].clientY - start.y
      if (mode === 'undecided') {
        if (Math.abs(x) < INTENT_PX && Math.abs(y) < INTENT_PX) return
        mode = Math.abs(x) >= Math.abs(y) * 0.6 ? 'swipe' : 'scroll'
        if (mode === 'swipe') setDragging(true)
      }
      if (mode === 'swipe') {
        e.preventDefault()
        move(x)
      }
    }
    const onEnd = () => {
      if (start && mode === 'swipe') release()
      start = null
    }
    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: false })
    node.addEventListener('touchend', onEnd)
    node.addEventListener('touchcancel', onEnd)
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onEnd)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const mouseStart = useRef<number | null>(null)
  const x = leaving ? leaving * 600 : dx
  return (
    <div
      ref={el}
      className="relative select-none"
      style={{
        transform: `translateX(${x}px) rotate(${x / 25}deg)`,
        transition: dragging ? 'none' : `transform ${FLY_MS}ms ease-out`,
      }}
      onPointerDown={(e) => {
        if (e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('button')) return
        mouseStart.current = e.clientX
        setDragging(true)
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => mouseStart.current !== null && move(e.clientX - mouseStart.current)}
      onPointerUp={() => {
        if (mouseStart.current === null) return
        mouseStart.current = null
        release()
      }}
      onDragStartCapture={(e) => e.preventDefault()} // native image drag would cancel the gesture
    >
      {children}
      {Math.abs(x) > 40 && (
        <div className={`pointer-events-none absolute top-6 rounded-lg border-4 px-3 py-1 text-2xl font-bold ${x > 0 ? 'left-6 -rotate-12 border-emerald-500 text-emerald-600' : 'right-6 rotate-12 border-red-500 text-red-600'}`}>
          {x > 0 ? 'ME GUSTA' : 'NO'}
        </div>
      )}
    </div>
  )
}
