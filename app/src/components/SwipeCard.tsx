import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'

export type SwipeDir = 1 | -1 // 1 = like (right), -1 = dislike (left)
export interface SwipeHandle { swipe: (dir: SwipeDir) => void }

const THRESHOLD = 100
const FLY_MS = 220

/** Tinder-style card: drag right to like, left to dislike (or call ref.swipe from buttons). */
export default function SwipeCard({ onSwipe, children, ref }: { onSwipe: (dir: SwipeDir) => void; children: ReactNode; ref?: Ref<SwipeHandle> }) {
  const [dx, setDx] = useState(0)
  const [leaving, setLeaving] = useState<SwipeDir | 0>(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  const dragging = start.current !== null

  const fly = (dir: SwipeDir) => {
    if (leaving) return
    setLeaving(dir)
    setTimeout(() => onSwipe(dir), FLY_MS)
  }
  useImperativeHandle(ref, () => ({ swipe: fly }))

  const x = leaving ? leaving * 600 : dx
  return (
    <div
      className="relative touch-pan-y select-none"
      style={{
        transform: `translateX(${x}px) rotate(${x / 25}deg)`,
        transition: dragging ? 'none' : `transform ${FLY_MS}ms ease-out`,
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return
        start.current = { x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => start.current && setDx(e.clientX - start.current.x)}
      onPointerUp={() => {
        start.current = null
        if (Math.abs(dx) > THRESHOLD) fly(dx > 0 ? 1 : -1)
        else setDx(0)
      }}
      onPointerCancel={() => { start.current = null; setDx(0) }}
      onDragStartCapture={(e) => e.preventDefault()} // native image drag would cancel the pointer stream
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
