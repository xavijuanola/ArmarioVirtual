import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Object URL for a Blob. iOS Safari intermittently fails to load object URLs of Blobs read from
 * IndexedDB ("?" image), so the bytes are first copied into an in-memory Blob. `retry` re-creates it.
 */
export function useObjectUrl(blob: Blob | undefined): [string | undefined, () => void] {
  const [url, setUrl] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    let u: string | undefined
    let cancelled = false
    blob
      .arrayBuffer()
      .then((buf) => {
        if (cancelled) return
        u = URL.createObjectURL(new Blob([buf], { type: blob.type }))
        setUrl(u)
      })
      .catch(() => !cancelled && setUrl(undefined))
    return () => {
      cancelled = true
      if (u) URL.revokeObjectURL(u)
    }
  }, [blob, attempt])
  return [url, () => setAttempt((a) => (a < 3 ? a + 1 : a))]
}

export function BlobImage({ blob, className, alt = '', style }: { blob?: Blob; className?: string; alt?: string; style?: CSSProperties }) {
  const [url, retry] = useObjectUrl(blob)
  return url ? (
    <img src={url} alt={alt} className={className} style={style} draggable={false} onError={retry} />
  ) : (
    <div className={className} style={style} />
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
        active ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-transparent text-stone-700'
      }`}
    >
      {children}
    </button>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm text-stone-500">{label}</div>
      {children}
    </div>
  )
}

export function Scale({ value, onChange, labels }: { value: number; onChange: (v: number) => void; labels: [string, string] }) {
  return (
    <div>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            className={`h-9 flex-1 rounded-lg border text-sm ${
              n === value ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-stone-400">
        <span>{labels[0]}</span>
        <span>{labels[1]}</span>
      </div>
    </div>
  )
}

export const btn = 'rounded-full px-5 py-3 text-sm font-medium transition-transform active:scale-[0.98] disabled:opacity-40'
export const btnPrimary = `${btn} bg-stone-900 text-white`
export const btnSecondary = `${btn} border border-stone-300 bg-white`

/** Page title in the display face; `aside` sits on the right (e.g. the settings link). */
export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 pt-2 pb-1">
      <h1 className="font-display text-[2.6rem] leading-none font-normal">{children}</h1>
      {aside}
    </div>
  )
}

/** Small round icon link to Ajustes, shown in the header of the main screens. */
export function SettingsLink() {
  return (
    <a href="#/settings" aria-label="Ajustes" className="grid h-10 w-10 place-items-center rounded-full text-stone-600 hover:bg-stone-200">
      <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="10" cy="17" r="2" />
      </svg>
    </a>
  )
}

/** Bottom sheet over a dimmed page; closes on backdrop tap. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <button aria-label="Cerrar" className="absolute inset-0 bg-stone-900/30" onClick={onClose} />
      <div className="animate-sheet absolute inset-x-0 bottom-0 mx-auto max-h-[85dvh] max-w-xl overflow-y-auto rounded-t-3xl bg-white px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-stone-300" />
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="font-display text-2xl">{title}</h2>
          <button className="text-sm text-stone-500 underline" onClick={onClose}>Listo</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
