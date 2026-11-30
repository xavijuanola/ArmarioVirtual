import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import OutfitCanvas from '../components/OutfitCanvas'
import { db, unlogWear, type Item } from '../db'

/** What I wore each day (wear log). */
export default function History() {
  const items = useLiveQuery(() => db.items.toArray(), [])
  const wearlogs = useLiveQuery(() => db.wearlogs.orderBy('date').reverse().toArray(), [])
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  if (!items || !wearlogs) return null
  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Historial</h1>
      {wearlogs.length === 0 ? (
        <p className="text-sm text-stone-500">Aún no hay días registrados. Usa «Me lo pongo hoy» en un outfit.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {wearlogs.map((w) => (
            <div key={w.id} className="space-y-2 rounded-2xl bg-white p-2">
              <OutfitCanvas items={resolve(w.item_ids)} thumbs />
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
