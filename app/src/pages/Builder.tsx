import { useLiveQuery } from 'dexie-react-hooks'
import { usePrefs } from '../prefs'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import OutfitCanvas from '../components/OutfitCanvas'
import ScoreCard from '../components/ScoreCard'
import StyleChips from '../components/StyleChips'
import { BlobImage, btnPrimary, Field } from '../components/ui'
import { activeItems, db, newId, type Item } from '../db'
import { itemAllowed, slotOf } from '../engine/rules'
import { scoreOutfit } from '../engine/score'
import { styleByName, type Slot } from '../engine/styles'
import { subcategoryLabel } from '../taxonomy'

const SLOTS: { slot: Slot; label: string; optional?: boolean }[] = [
  { slot: 'top', label: 'Arriba' },
  { slot: 'bottom', label: 'Abajo' },
  { slot: 'shoes', label: 'Calzado' },
  { slot: 'layer', label: 'Abrigo / punto', optional: true },
  { slot: 'socks', label: 'Calcetines', optional: true },
  { slot: 'accessory', label: 'Accesorio', optional: true },
]

/** Manual outfit builder: one item per slot, composed on a canvas, scored live. */
export default function Builder() {
  const { styles } = usePrefs()
  const navigate = useNavigate()
  const items = useLiveQuery(() => activeItems(), [])
  const [sel, setSel] = useState<Partial<Record<Slot, string>>>({})
  const [active, setActive] = useState<Slot>('top')
  const [styleName, setStyleName] = useState('casual')
  const [name, setName] = useState('')
  const [occasion, setOccasion] = useState('')
  const style = styleByName(styles, styleName)!

  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  const chosen = Object.values(sel).map((id) => byId.get(id!)).filter((i): i is Item => !!i)
  const result = useMemo(
    () => (chosen.length ? scoreOutfit(chosen, { style, complete: true, wardrobe: items }) : null),
    [chosen, style, items],
  )
  if (!items) return null

  const candidates = items.filter((i) => slotOf(i) === active)
  const toggle = (it: Item) => setSel((s) => ({ ...s, [active]: s[active] === it.id ? undefined : it.id }))

  const save = async () => {
    await db.outfits.add({
      id: newId(),
      item_ids: chosen.map((i) => i.id),
      name: name.trim() || `Outfit ${new Date().toLocaleDateString('es-ES')}`,
      style: style.name,
      occasion: occasion.trim(),
      source: 'manual',
      favorite: false,
      rating: 0,
      explanation: '',
      created_at: new Date().toISOString(),
    })
    navigate('/outfits')
  }

  return (
    <div className="space-y-4">
      <StyleChips value={styleName} onChange={setStyleName} />
      <OutfitCanvas items={chosen} />
      {result && <ScoreCard result={result} style={style} />}

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {SLOTS.map(({ slot, label, optional }) => {
          const it = sel[slot] ? byId.get(sel[slot]!) : undefined
          return (
            <button
              key={slot}
              onClick={() => setActive(slot)}
              className={`flex shrink-0 items-center gap-2 rounded-xl border px-2 py-1.5 text-sm ${active === slot ? 'border-stone-900 bg-white' : 'border-stone-300 bg-stone-50'}`}
            >
              {it ? <BlobImage blob={it.images.thumbnail} className="h-8 w-8 object-contain" /> : <span className="h-8 w-8 rounded-lg border border-dashed border-stone-300" />}
              {label}
              {optional && !it && <span className="text-xs text-stone-400">(opc.)</span>}
            </button>
          )
        })}
      </div>

      {candidates.length === 0 ? (
        <p className="text-sm text-stone-500">No tienes prendas para este hueco.</p>
      ) : (
        <div className="grid grid-cols-4 gap-2">
          {candidates.map((it) => {
            const ok = itemAllowed(it, style)
            return (
              <button
                key={it.id}
                onClick={() => toggle(it)}
                className={`relative overflow-hidden rounded-xl bg-white ${sel[active] === it.id ? 'ring-2 ring-stone-900' : ''} ${ok ? '' : 'opacity-40'}`}
                title={subcategoryLabel(it.category, it.subcategory)}
              >
                <BlobImage blob={it.images.thumbnail} className="aspect-square w-full object-contain" />
                {!ok && <span className="absolute top-1 right-1 rounded bg-amber-100 px-1 text-[10px] text-amber-900">no {style.label.toLowerCase()}</span>}
              </button>
            )
          })}
        </div>
      )}

      <div className="space-y-3 rounded-2xl bg-white p-4">
        <Field label="Nombre">
          <input className="w-full rounded-xl border border-stone-300 p-2.5 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Cena con amigos" />
        </Field>
        <Field label="Ocasión / etiquetas">
          <input className="w-full rounded-xl border border-stone-300 p-2.5 text-sm" value={occasion} onChange={(e) => setOccasion(e.target.value)} placeholder="Ej.: trabajo, viernes" />
        </Field>
        <button className={`${btnPrimary} w-full`} disabled={chosen.length < 2} onClick={save}>Guardar outfit</button>
      </div>
    </div>
  )
}
