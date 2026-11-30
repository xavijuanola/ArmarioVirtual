import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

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
      className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
        active ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700'
      }`}
    >
      {children}
    </button>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium tracking-wide text-stone-500 uppercase">{label}</div>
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

export const btn = 'rounded-xl px-4 py-3 text-sm font-medium disabled:opacity-40'
export const btnPrimary = `${btn} bg-stone-900 text-white`
export const btnSecondary = `${btn} border border-stone-300 bg-white`
