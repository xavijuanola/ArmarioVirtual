import { useLiveQuery } from 'dexie-react-hooks'
import { usePrefs } from '../prefs'
import { useMemo, useState } from 'react'
import OutfitCanvas from '../components/OutfitCanvas'
import { BlobImage, Chip } from '../components/ui'
import { db, logWear, todayISO, type Item } from '../db'
import { explain } from '../engine/explain'
import { scoreOutfit } from '../engine/score'
import { styleByName } from '../engine/styles'

/** Saved outfits, favorites and the wear log. */
export default function History() {
  const { styles } = usePrefs()
  const outfits = useLiveQuery(() => db.outfits.orderBy('created_at').reverse().toArray(), [])
  const items = useLiveQuery(() => db.items.toArray(), [])
  const wearlogs = useLiveQuery(() => db.wearlogs.orderBy('date').reverse().toArray(), [])
  const [view, setView] = useState<'outfits' | 'favorites' | 'log'>('outfits')
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  if (!outfits || !items || !wearlogs) return null

  const today = todayISO()
  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)
  const wornToday = (ids: string[]) => wearlogs.some((w) => w.date === today && w.item_ids.length === ids.length && ids.every((id) => w.item_ids.includes(id)))
  const kept = outfits.filter((o) => o.rating >= 0) // dislikes only feed the preference model
  const list = view === 'favorites' ? kept.filter((o) => o.favorite) : kept

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Historial</h1>
      <div className="flex gap-2">
        <Chip active={view === 'outfits'} onClick={() => setView('outfits')}>Outfits ({kept.length})</Chip>
        <Chip active={view === 'favorites'} onClick={() => setView('favorites')}>Favoritos</Chip>
        <Chip active={view === 'log'} onClick={() => setView('log')}>Registro de uso</Chip>
      </div>

      {view !== 'log' && (list.length === 0 ? (
        <p className="text-sm text-stone-500">{view === 'favorites' ? 'Aún no tienes favoritos.' : 'Aún no tienes outfits. Dale ♥ a los que te gusten en «Para ti».'}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {list.map((o) => {
            const its = resolve(o.item_ids)
            const style = styleByName(styles, o.style)
            const r = scoreOutfit(its, { style, complete: true, wardrobe: items })
            const missing = o.item_ids.length - its.length
            return (
              <div key={o.id} className="space-y-2 rounded-2xl bg-white p-2">
                <OutfitCanvas items={its} thumbs />
                <div className="px-1">
                  <div className="flex items-start justify-between gap-1">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{o.name}</div>
                      <div className="truncate text-xs text-stone-500">{style?.label ?? o.style}{o.occasion && ` · ${o.occasion}`} · {r.score}</div>
                    </div>
                    <button aria-label="Favorito" className={`text-lg leading-none ${o.favorite ? 'text-amber-500' : 'text-stone-300'}`} onClick={() => db.outfits.update(o.id, { favorite: !o.favorite })}>★</button>
                  </div>
                  <p className="mt-1 line-clamp-3 text-xs text-stone-600">{o.explanation || explain(r, style)}</p>
                  {missing > 0 && <p className="text-xs text-amber-700">{missing} prenda(s) eliminada(s)</p>}
                  <div className="mt-2 flex justify-between text-xs">
                    {wornToday(o.item_ids)
                      ? <span className="text-emerald-700">Puesto hoy</span>
                      : <button className="font-medium underline" disabled={!its.length} onClick={() => logWear(its.map((i) => i.id))}>Me lo pongo hoy</button>}
                    <button className="text-stone-400 underline" onClick={() => confirm('¿Eliminar este outfit?') && db.outfits.delete(o.id)}>Eliminar</button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ))}

      {view === 'log' && (wearlogs.length === 0 ? (
        <p className="text-sm text-stone-500">Nada registrado. Usa «Me lo pongo hoy» en un outfit.</p>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-2xl bg-white">
          {wearlogs.map((w) => (
            <li key={w.id} className="flex items-center gap-3 p-3">
              <span className="w-24 shrink-0 text-sm">{new Date(w.date + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              <div className="flex flex-1 gap-1 overflow-x-auto">
                {resolve(w.item_ids).map((i) => <BlobImage key={i.id} blob={i.images.thumbnail} className="h-10 w-10 shrink-0 rounded-lg bg-stone-50 object-contain" />)}
              </div>
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
