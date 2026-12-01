import { useLiveQuery } from 'dexie-react-hooks'
import { usePrefs } from '../prefs'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BlobImage, Chip } from '../components/ui'
import { db, laundryDone, todayISO, type Item } from '../db'
import { forgotten, idleDays, inLaundry } from '../engine/availability'
import { itemAllowed } from '../engine/rules'
import { normalizedStyleScores } from '../engine/score'
import { styleByName } from '../engine/styles'
import { CATEGORIES, PALETTE, PALETTE_BY_NAME, PATTERNS, SEASONS, subcategoryLabel, type Category, type Season } from '../taxonomy'

const select = 'min-w-0 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm'

function searchText(it: Item): string {
  return [
    CATEGORIES[it.category],
    subcategoryLabel(it.category, it.subcategory),
    it.subcategory,
    PATTERNS[it.pattern],
    ...it.colors.map((c) => PALETTE_BY_NAME[c.name]?.label ?? c.name),
    it.notes,
  ]
    .join(' ')
    .toLowerCase()
}

export default function Wardrobe() {
  const { styles, laundryDays, forgottenDays } = usePrefs()
  const today = todayISO()
  const [view, setView] = useState<'' | 'laundry' | 'forgotten'>('')
  const items = useLiveQuery(() => db.items.orderBy('created_at').reverse().toArray(), [])
  const [category, setCategory] = useState<Category | ''>('')
  const [color, setColor] = useState('')
  const [season, setSeason] = useState<Season | ''>('')
  const [formality, setFormality] = useState(0)
  const [styleName, setStyleName] = useState('')
  const toReview = useLiveQuery(() => db.queue.where('status').equals('review').filter((e) => e.kind !== 'wear').count(), [], 0)
  const [q, setQ] = useState('')

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const style = styleByName(styles, styleName)
    const base = view === 'forgotten' ? forgotten(items ?? [], today, forgottenDays, laundryDays)
      : view === 'laundry' ? (items ?? []).filter((it) => inLaundry(it, today, laundryDays)) : items ?? []
    const list = base.filter(
      (it) =>
        (!category || it.category === category) &&
        (!color || it.colors.some((c) => c.name === color)) &&
        (!season || it.seasons.includes(season)) &&
        (!formality || it.formality === formality) &&
        (!style || itemAllowed(it, style)) &&
        (!needle || searchText(it).includes(needle)),
    )
    if (!style || view === 'forgotten') return list
    // Items that fit the style best first (embedding scores, normalized across the wardrobe).
    const fit = normalizedStyleScores(items ?? [], style.name)
    return [...list].sort((a, b) => (fit.get(b.id) ?? 0.5) - (fit.get(a.id) ?? 0.5))
  }, [items, category, color, season, formality, styleName, styles, q, view, today, laundryDays, forgottenDays])
  const nLaundry = useMemo(() => (items ?? []).filter((it) => inLaundry(it, today, laundryDays)).length, [items, today, laundryDays])
  const nForgotten = useMemo(() => forgotten(items ?? [], today, forgottenDays, laundryDays).length, [items, today, forgottenDays, laundryDays])

  if (!items) return null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Armario</h1>
        <Link to="/add" className="rounded-xl bg-stone-900 px-3 py-2 text-sm font-medium text-white">+ Añadir</Link>
      </div>
      {toReview > 0 && (
        <Link to="/review" className="block rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
          {toReview} {toReview === 1 ? 'prenda lista' : 'prendas listas'} para revisar →
        </Link>
      )}
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar prenda…"
        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm"
      />
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={!category} onClick={() => setCategory('')}>Todo</Chip>
        {(Object.keys(CATEGORIES) as Category[]).map((c) => (
          <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? '' : c)}>
            {CATEGORIES[c]}
          </Chip>
        ))}
      </div>
      {(nLaundry > 0 || nForgotten > 0 || view) && (
        <div className="flex flex-wrap items-center gap-2">
          <Chip active={view === 'laundry'} onClick={() => setView(view === 'laundry' ? '' : 'laundry')}>🧺 Para lavar ({nLaundry})</Chip>
          <Chip active={view === 'forgotten'} onClick={() => setView(view === 'forgotten' ? '' : 'forgotten')}>💤 Olvidadas ({nForgotten})</Chip>
          {view === 'laundry' && nLaundry > 0 && (
            <button className="ml-auto text-sm font-medium underline" onClick={async () => { await laundryDone(); setView('') }}>Lavadora hecha</button>
          )}
        </div>
      )}
      {view === 'forgotten' && (
        <p className="text-xs text-stone-500">Prendas que no te pones desde hace {forgottenDays} días o más. Toca una y pulsa «Outfits con esta prenda».</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <select className={select} value={styleName} onChange={(e) => setStyleName(e.target.value)} aria-label="Estilo">
          <option value="">Estilo</option>
          {styles.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
        </select>
        <select className={select} value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color">
          <option value="">Color</option>
          {PALETTE.map((p) => <option key={p.name} value={p.name}>{p.label}</option>)}
        </select>
        <select className={select} value={season} onChange={(e) => setSeason(e.target.value as Season | '')} aria-label="Temporada">
          <option value="">Temporada</option>
          {(Object.keys(SEASONS) as Season[]).map((s) => <option key={s} value={s}>{SEASONS[s]}</option>)}
        </select>
        <select className={select} value={formality} onChange={(e) => setFormality(Number(e.target.value))} aria-label="Formalidad">
          <option value={0}>Formalidad</option>
          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Formalidad {n}</option>)}
        </select>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
          Tu armario está vacío. <Link to="/add" className="font-medium text-stone-900 underline">Añade tu primera prenda</Link>.
          <div className="mt-2">¿Ya tenías prendas? Recupéralas en <Link to="/settings" className="font-medium text-stone-900 underline">Ajustes → Restaurar desde el PC</Link>.</div>
        </div>
      ) : (
        <>
          <div className="text-xs text-stone-500">{shown.length} de {items.length} prendas</div>
          <div className="grid grid-cols-3 gap-2">
            {shown.map((it) => (
              <Link key={it.id} to={`/item/${it.id}`} className="relative overflow-hidden rounded-xl bg-white">
                <BlobImage blob={it.images.thumbnail} className={`aspect-square w-full object-contain ${inLaundry(it, today, laundryDays) ? 'opacity-40' : ''}`} alt={subcategoryLabel(it.category, it.subcategory)} />
                {inLaundry(it, today, laundryDays) && <span className="absolute top-1 right-1 text-lg" title="Para lavar">🧺</span>}
                {view === 'forgotten' && <span className="absolute top-1 left-1 rounded bg-white/90 px-1 text-[10px] text-stone-600">{idleDays(it, today)} días</span>}
                <div className="flex items-center gap-1 px-2 py-1.5">
                  {it.colors.slice(0, 3).map((c) => (
                    <span key={c.name} className="h-2.5 w-2.5 shrink-0 rounded-full border border-stone-300" style={{ background: c.hex }} />
                  ))}
                  <span className="truncate text-xs text-stone-600">{subcategoryLabel(it.category, it.subcategory)}</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
