import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageTitle } from '../components/ui'
import { activeItems } from '../db'
import { COUNT_CAP, countLabel, wardrobeGaps } from '../engine/gaps'
import type { Slot } from '../engine/styles'
import { usePrefs } from '../prefs'
import { PALETTE_BY_NAME, subcategoryLabel } from '../taxonomy'

const SLOT: Record<Slot, string> = { top: 'arriba', bottom: 'abajo', shoes: 'calzado', layer: 'abrigo o punto', socks: 'calcetines', accessory: 'accesorio' }

/** Per style: how many complete outfits the wardrobe makes, and the one plain piece that would add the most. */
export default function Gaps() {
  const navigate = useNavigate()
  const items = useLiveQuery(() => activeItems(), [])
  const { styles } = usePrefs()
  const gaps = useMemo(() => (items ? wardrobeGaps(items, styles) : []), [items, styles])
  if (!items) return null

  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <PageTitle>Qué me falta</PageTitle>
      <p className="text-sm text-stone-500">
        Conjuntos completos (arriba, abajo y calzado) que puedes montar en cada estilo con lo que tienes, y la prenda lisa que más conjuntos nuevos te daría.
      </p>
      <div className="space-y-3">
        {gaps.map((g) => {
          const style = styles.find((s) => s.name === g.style)!
          const empty = (Object.entries(g.perSlot) as [Slot, number][]).filter(([, n]) => n === 0).map(([s]) => SLOT[s])
          const s = g.suggestion
          return (
            <section key={g.style} className="rounded-2xl bg-white p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-2xl">{style.label}</h2>
                <span className="text-sm"><span className="font-display text-3xl">{countLabel(g.count)}</span> {g.count === 1 ? 'conjunto' : 'conjuntos'}</span>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                {(Object.entries(g.perSlot) as [Slot, number][]).map(([slot, n]) => `${n} de ${SLOT[slot]}`).join(' · ')}
              </p>
              {empty.length > 0 && <p className="mt-2 text-sm text-amber-700">No tienes nada de {empty.join(' ni de ')} que valga para este estilo.</p>}
              {s && (
                <p className="mt-2 flex items-center gap-2 text-sm">
                  <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-stone-300" style={{ background: PALETTE_BY_NAME[s.color].hex }} />
                  <span>
                    {g.count === 0 ? 'Para empezar' : 'Lo que más te sumaría'}: {subcategoryLabel(s.category, s.subcategory).toLowerCase()} en {PALETTE_BY_NAME[s.color].label.toLowerCase()},{' '}
                    <span className="font-medium text-emerald-700">+{countLabel(s.gain)} {s.gain === 1 ? 'conjunto' : 'conjuntos'}</span>
                  </span>
                </p>
              )}
              {!s && g.count >= COUNT_CAP && <p className="mt-2 text-sm text-stone-500">Bien cubierto.</p>}
            </section>
          )
        })}
      </div>
    </div>
  )
}
