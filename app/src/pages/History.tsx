import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import OutfitCanvas from '../components/OutfitCanvas'
import { BlobImage, btnPrimary, PageTitle, SettingsLink } from '../components/ui'
import { db, todayISO, unlogWear, type Item, type WearLog } from '../db'
import { enqueueWear, retry, useProcessorStatus } from '../queue'

/** What I wore each day (wear log), plus "foto de hoy": a mirror photo the PC turns into that day's outfit. */
export default function History() {
  const items = useLiveQuery(() => db.items.toArray(), [])
  const wearlogs = useLiveQuery(() => db.wearlogs.orderBy('date').reverse().toArray(), [])
  const photos = useLiveQuery(() => db.queue.orderBy('created_at').filter((e) => e.kind === 'wear').toArray(), [])
  const pc = useProcessorStatus()
  const camera = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  const [month, setMonth] = useState(() => todayISO().slice(0, 7)) // YYYY-MM
  const [picked, setPicked] = useState<string>()
  if (!items || !wearlogs || !photos) return null
  // Selected day: the one tapped, else the latest logged day of the month shown.
  const day = picked?.startsWith(month) ? picked : wearlogs.find((w) => w.date.startsWith(month))?.date
  const setDay = (d: string) => setPicked(d)
  const dayLogs = day ? wearlogs.filter((w) => w.date === day) : []
  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)

  const onPhoto = async (f?: File) => {
    if (!f) return
    setAdding(true)
    try { await enqueueWear(f, todayISO()) } finally { setAdding(false) }
  }

  return (
    <div className="space-y-4">
      <PageTitle aside={<SettingsLink />}>Historial</PageTitle>
      <input ref={camera} type="file" accept="image/*" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
      <button className={`${btnPrimary} w-full`} disabled={adding} onClick={() => camera.current?.click()}>Foto del espejo de hoy</button>

      {photos.map((e) => (
        <div key={e.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 text-sm">
          <BlobImage blob={e.wear?.photo ?? e.photo} className="h-14 w-14 shrink-0 rounded-lg bg-stone-100 object-cover" />
          <div className="min-w-0 flex-1">
            {e.status === 'review' ? <span className="font-medium">Prendas reconocidas</span>
              : e.status === 'error' ? <span className="text-red-700">Error: {e.error}</span>
              : <span>{pc.reachable ? 'Reconociendo prendas…' : 'Esperando al PC para reconocer las prendas'}</span>}
          </div>
          {e.status === 'review' && <Link className="font-medium underline" to={`/wear/${e.id}`}>Revisar</Link>}
          {e.status === 'error' && <button className="underline" onClick={() => retry(e.id)}>Reintentar</button>}
          {e.status !== 'processing' && <button className="text-stone-400 underline" onClick={() => db.queue.delete(e.id)}>Quitar</button>}
        </div>
      ))}

      {wearlogs.length === 0 ? (
        <p className="text-sm text-stone-500">Aún no hay días registrados. Hazte una foto o usa «Me lo pongo hoy» en un outfit.</p>
      ) : (
        <>
          <Calendar month={month} setMonth={setMonth} logs={wearlogs} resolve={resolve} selected={day} onSelect={setDay} />
          {(dayLogs.length ? dayLogs : []).map((w) => (
            <div key={w.id} className="space-y-2 rounded-2xl bg-white p-2">
              {w.photo ? (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <BlobImage blob={w.photo} className="aspect-[3/4] w-full rounded-2xl bg-stone-100 object-cover" />
                  <div className="flex flex-col gap-1">
                    {resolve(w.item_ids).map((i) => <BlobImage key={i.id} blob={i.images.thumbnail} className="h-14 w-14 shrink-0 rounded-md bg-stone-50 object-contain" />)}
                  </div>
                </div>
              ) : (
                <OutfitCanvas items={resolve(w.item_ids)} />
              )}
              <div className="flex items-center justify-between px-1 text-sm">
                <span className="font-medium first-letter:uppercase">
                  {new Date(w.date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}
                </span>
                <button className="text-xs text-stone-400 underline" onClick={() => confirm('¿Borrar este día del historial?') && unlogWear(w.id!)}>Borrar</button>
              </div>
            </div>
          ))}
          {!dayLogs.length && day && <p className="text-center text-sm text-stone-500">Nada apuntado el {new Date(day + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}.</p>}
        </>
      )}
    </div>
  )
}

/** Month grid (Monday first): each logged day shows its mirror photo or the thumbnail of its first garment. */
function Calendar({ month, setMonth, logs, resolve, selected, onSelect }: {
  month: string; setMonth: (m: string) => void; logs: WearLog[]; resolve: (ids: string[]) => Item[]
  selected?: string; onSelect: (d: string) => void
}) {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = new Date(y, m, 0).getDate()
  const lead = (first.getDay() + 6) % 7
  const shift = (k: number) => { const d = new Date(y, m - 1 + k, 1); setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  const byDate = new Map<string, WearLog>()
  for (const w of logs) if (w.date.startsWith(month) && !byDate.has(w.date)) byDate.set(w.date, w)
  const today = todayISO()
  return (
    <section className="rounded-2xl bg-white p-3">
      <div className="mb-2 flex items-center justify-between">
        <button aria-label="Mes anterior" className="h-9 w-9 rounded-full text-lg" onClick={() => shift(-1)}>‹</button>
        <h2 className="font-display text-xl first-letter:uppercase">{first.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</h2>
        <button aria-label="Mes siguiente" className="h-9 w-9 rounded-full text-lg disabled:opacity-30" disabled={month >= today.slice(0, 7)} onClick={() => shift(1)}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-stone-400">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <div key={d}>{d}</div>)}
        {Array.from({ length: lead }, (_, k) => <div key={`e${k}`} />)}
        {Array.from({ length: days }, (_, k) => {
          const date = `${month}-${String(k + 1).padStart(2, '0')}`
          const w = byDate.get(date)
          const thumb = w ? w.photo ?? resolve(w.item_ids)[0]?.images.thumbnail : undefined
          return (
            <button key={date} onClick={() => onSelect(date)} aria-label={`Día ${k + 1}${w ? ', con outfit' : ''}`} aria-pressed={selected === date}
              className={`relative aspect-square overflow-hidden rounded-lg ${w ? 'bg-stone-100' : ''} ${selected === date ? 'ring-2 ring-stone-900' : ''}`}>
              {thumb && <BlobImage blob={thumb} className={`h-full w-full ${w?.photo ? 'object-cover' : 'object-contain p-0.5'}`} />}
              <span className={`absolute top-0.5 left-1 text-[10px] ${thumb ? 'rounded bg-white/80 px-0.5 text-stone-700' : date === today ? 'font-semibold text-stone-900' : 'text-stone-500'}`}>{k + 1}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
