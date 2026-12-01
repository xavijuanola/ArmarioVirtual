import { useLiveQuery } from 'dexie-react-hooks'
import { usePrefs } from '../prefs'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BlobImage, Chip, PageTitle, SettingsLink, Sheet } from '../components/ui'
import { db, laundryDone, todayISO, type Item } from '../db'
import { forgotten, idleDays, inLaundry } from '../engine/availability'
import { itemAllowed } from '../engine/rules'
import { normalizedStyleScores } from '../engine/score'
import { styleByName } from '../engine/styles'
import { CATEGORIES, PALETTE, PALETTE_BY_NAME, PATTERNS, SEASONS, subcategoryLabel, type Category, type Season } from '../taxonomy'

const select = 'min-w-0 rounded-full border border-stone-300 bg-white px-3 py-2.5 text-sm'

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
  const [sheet, setSheet] = useState(false)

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

  const filters = (styleName ? 1 : 0) + (color ? 1 : 0) + (season ? 1 : 0) + (formality ? 1 : 0)

  return (
    <div className="space-y-4">
      <PageTitle aside={<SettingsLink />}>Armario</PageTitle>
      {toReview > 0 && (
        <Link to="/review" className="flex items-center justify-between rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>{toReview} {toReview === 1 ? 'prenda lista' : 'prendas listas'} para revisar</span>
          <span className="font-medium underline">Revisar</span>
        </Link>
      )}
      <div className="flex gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar prenda…"
          className="min-w-0 flex-1 rounded-full border border-stone-300 bg-white px-4 py-2.5 text-sm"
        />
        <button
          onClick={() => setSheet(true)}
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm ${filters ? 'border-emerald-600 bg-emerald-50 text-emerald-700' : 'border-stone-300 text-stone-600'}`}
        >
          Filtros{filters ? ` (${filters})` : ''}
        </button>
      </div>
      <nav className="-mx-5 flex gap-5 overflow-x-auto border-b border-stone-200 px-5 text-sm" aria-label="Categorías">
        {([['', 'Todo'], ...Object.entries(CATEGORIES)] as [Category | '', string][]).map(([c, label]) => (
          <button key={c} onClick={() => setCategory(c)} aria-pressed={category === c}
            className={`-mb-px shrink-0 border-b-2 pt-1 pb-2.5 ${category === c ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500'}`}>
            {label}
          </button>
        ))}
      </nav>
      {(nLaundry > 0 || nForgotten > 0 || view) && (
        <div className="flex flex-wrap items-center gap-2">
          <Chip active={view === 'laundry'} onClick={() => setView(view === 'laundry' ? '' : 'laundry')}>Para lavar ({nLaundry})</Chip>
          <Chip active={view === 'forgotten'} onClick={() => setView(view === 'forgotten' ? '' : 'forgotten')}>Olvidadas ({nForgotten})</Chip>
          {view === 'laundry' && nLaundry > 0 && (
            <button className="ml-auto text-sm font-medium underline" onClick={async () => { await laundryDone(); setView('') }}>Lavadora hecha</button>
          )}
        </div>
      )}
      {view === 'forgotten' && (
        <p className="text-sm text-stone-500">No te las pones desde hace {forgottenDays} días o más. Abre una y pulsa «Outfits con esta prenda».</p>
      )}

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Filtros">
        <div className="grid grid-cols-2 gap-3">
          <select className={select} value={styleName} onChange={(e) => setStyleName(e.target.value)} aria-label="Estilo">
            <option value="">Cualquier estilo</option>
            {styles.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
          </select>
          <select className={select} value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color">
            <option value="">Cualquier color</option>
            {PALETTE.map((p) => <option key={p.name} value={p.name}>{p.label}</option>)}
          </select>
          <select className={select} value={season} onChange={(e) => setSeason(e.target.value as Season | '')} aria-label="Temporada">
            <option value="">Cualquier temporada</option>
            {(Object.keys(SEASONS) as Season[]).map((s) => <option key={s} value={s}>{SEASONS[s]}</option>)}
          </select>
          <select className={select} value={formality} onChange={(e) => setFormality(Number(e.target.value))} aria-label="Formalidad">
            <option value={0}>Cualquier formalidad</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Formalidad {n}</option>)}
          </select>
        </div>
        {filters > 0 && (
          <button className="mt-4 text-sm text-stone-500 underline" onClick={() => { setStyleName(''); setColor(''); setSeason(''); setFormality(0) }}>Quitar filtros</button>
        )}
      </Sheet>

      {items.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
          Tu armario está vacío. <Link to="/add" className="font-medium text-stone-900 underline">Añade tu primera prenda</Link>.
          <div className="mt-2">¿Ya tenías prendas? Recupéralas en <Link to="/settings" className="font-medium text-stone-900 underline">Ajustes → Restaurar desde el PC</Link>.</div>
        </div>
      ) : (
        <>
          <div className="text-sm text-stone-500">{shown.length} de {items.length} prendas</div>
          <div className="grid grid-cols-3 gap-x-2 gap-y-4">
            {shown.map((it) => {
              const washing = inLaundry(it, today, laundryDays)
              return (
                <Link key={it.id} to={`/item/${it.id}`} className="group">
                  <div className="relative overflow-hidden rounded-2xl bg-white">
                    <BlobImage blob={it.images.thumbnail} className={`aspect-[4/5] w-full object-contain p-1.5 ${washing ? 'opacity-35' : ''}`} alt={subcategoryLabel(it.category, it.subcategory)} />
                    {washing && <span className="absolute inset-x-0 bottom-2 text-center text-xs text-stone-600">Lavando</span>}
                    {view === 'forgotten' && <span className="absolute top-1.5 left-1.5 rounded-full bg-stone-100 px-1.5 text-[10px] text-stone-600">{idleDays(it, today)} días</span>}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
                    <span className="flex shrink-0 -space-x-1">
                      {it.colors.slice(0, 3).map((c) => (
                        <span key={c.name} className="h-2.5 w-2.5 rounded-full ring-1 ring-stone-100" style={{ background: c.hex }} />
                      ))}
                    </span>
                    <span className="truncate text-xs text-stone-600">{subcategoryLabel(it.category, it.subcategory)}</span>
                  </div>
                </Link>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
