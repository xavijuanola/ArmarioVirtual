import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import OutfitCanvas from '../components/OutfitCanvas'
import { BlobImage, btnPrimary, PageTitle, SettingsLink } from '../components/ui'
import { db, todayISO, unlogWear, type Item } from '../db'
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
  if (!items || !wearlogs || !photos) return null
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
        <div className="grid grid-cols-2 gap-3">
          {wearlogs.map((w) => (
            <div key={w.id} className="space-y-2 rounded-2xl bg-white p-2">
              {w.photo ? (
                <div className="space-y-1">
                  <BlobImage blob={w.photo} className="aspect-[3/4] w-full rounded-2xl bg-stone-100 object-cover" />
                  <div className="flex gap-1 overflow-x-auto">
                    {resolve(w.item_ids).map((i) => <BlobImage key={i.id} blob={i.images.thumbnail} className="h-9 w-9 shrink-0 rounded-md bg-stone-50 object-contain" />)}
                  </div>
                </div>
              ) : (
                <OutfitCanvas items={resolve(w.item_ids)} thumbs />
              )}
              <div className="flex items-center justify-between px-1 text-sm">
                <span className="font-medium first-letter:uppercase">
                  {new Date(w.date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })}
                </span>
                <button className="text-xs text-stone-400 underline" onClick={() => confirm('¿Borrar este día del historial?') && unlogWear(w.id!)}>Borrar</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
