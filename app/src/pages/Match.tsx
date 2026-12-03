import { useLiveQuery } from 'dexie-react-hooks'
import { usePrefs } from '../prefs'
import { useMemo, useState } from 'react'
import ScoreCard from '../components/ScoreCard'
import StyleChips from '../components/StyleChips'
import { BlobImage, Chip } from '../components/ui'
import { db, isActive } from '../db'
import { scoreOutfit } from '../engine/score'
import { styleByName } from '../engine/styles'
import { CATEGORIES, subcategoryLabel, type Category } from '../taxonomy'

/** "¿Combina?": pick 2+ items (optionally a style) and get a score + explanation. Fully offline. */
export default function Match() {
  const { styles } = usePrefs()
  const items = useLiveQuery(async () => (await db.items.orderBy('created_at').reverse().toArray()).filter(isActive), [])
  const [picked, setPicked] = useState<string[]>([])
  const [styleName, setStyleName] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const style = styleByName(styles, styleName)

  const chosen = useMemo(() => (items ?? []).filter((i) => picked.includes(i.id)), [items, picked])
  const result = useMemo(
    () => (chosen.length >= 2 ? scoreOutfit(chosen, { style, wardrobe: items }) : null),
    [chosen, style, items],
  )
  if (!items) return null

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const shown = items.filter((i) => !category || i.category === category)

  return (
    <div className="space-y-4">
      <StyleChips value={styleName} onChange={setStyleName} optional />
      {result ? (
        <ScoreCard result={result} style={style} />
      ) : (
        <p className="rounded-2xl bg-white p-4 text-sm text-stone-500">Elige al menos dos prendas.</p>
      )}
      {picked.length > 0 && (
        <div className="flex items-center gap-2">
          <div className="flex flex-1 gap-1 overflow-x-auto">
            {chosen.map((i) => <BlobImage key={i.id} blob={i.images.thumbnail} className="h-10 w-10 shrink-0 rounded-lg bg-white object-contain" />)}
          </div>
          <button className="text-sm underline" onClick={() => setPicked([])}>Limpiar</button>
        </div>
      )}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={!category} onClick={() => setCategory('')}>Todo</Chip>
        {(Object.keys(CATEGORIES) as Category[]).map((c) => (
          <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? '' : c)}>{CATEGORIES[c]}</Chip>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {shown.map((it) => (
          <button
            key={it.id}
            onClick={() => toggle(it.id)}
            className={`overflow-hidden rounded-xl bg-white ${picked.includes(it.id) ? 'ring-2 ring-stone-900' : ''}`}
            title={subcategoryLabel(it.category, it.subcategory)}
          >
            <BlobImage blob={it.images.thumbnail} className="aspect-square w-full object-contain" />
          </button>
        ))}
      </div>
    </div>
  )
}
