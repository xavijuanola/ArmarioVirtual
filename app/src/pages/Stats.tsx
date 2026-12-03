import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BlobImage, PageTitle } from '../components/ui'
import { db, isActive, todayISO, type Item } from '../db'
import { CATEGORIES, PALETTE_BY_NAME, subcategoryLabel, type Category } from '../taxonomy'

const eur = (n: number) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} €`
const name = (i: Item) => subcategoryLabel(i.category, i.subcategory)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4">
      <h2 className="font-display text-2xl">{title}</h2>
      {children}
    </section>
  )
}

function ItemRow({ item, value }: { item: Item; value: string }) {
  return (
    <Link to={`/item/${item.id}`} className="flex items-center gap-3 text-sm">
      <BlobImage blob={item.images.thumbnail} className="h-11 w-11 shrink-0 rounded-lg bg-stone-50 object-contain" />
      <span className="min-w-0 flex-1 truncate">{name(item)}</span>
      <span className="text-stone-600 tabular-nums">{value}</span>
    </Link>
  )
}

/** Horizontal bar with the number written next to it (the bar is a reading aid, the number is the data). */
function Bar({ label, n, max, swatch }: { label: string; n: number; max: number; swatch?: string }) {
  return (
    <div className="flex items-center gap-3 text-sm" title={`${label}: ${n}`}>
      <span className="flex w-32 shrink-0 items-center gap-2 truncate">
        {swatch && <span className="h-3 w-3 shrink-0 rounded-full ring-1 ring-stone-300" style={{ background: swatch }} />}
        {label}
      </span>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100">
        <span className="block h-full rounded-full bg-stone-700" style={{ width: `${(100 * n) / Math.max(1, max)}%` }} />
      </span>
      <span className="w-8 text-right tabular-nums text-stone-600">{n}</span>
    </div>
  )
}

/** What I wear and what I don't, colors and categories, cost per wear and Vinted totals. */
export default function Stats() {
  const navigate = useNavigate()
  const all = useLiveQuery(() => db.items.toArray(), [])
  const wearlogs = useLiveQuery(() => db.wearlogs.toArray(), [])

  const s = useMemo(() => {
    if (!all || !wearlogs) return undefined
    const items = all.filter(isActive)
    const month = todayISO().slice(0, 7)
    const byWorn = [...items].sort((a, b) => b.times_worn - a.times_worn)
    const colors = new Map<string, number>()
    for (const i of items) if (i.colors[0]) colors.set(i.colors[0].name, (colors.get(i.colors[0].name) ?? 0) + 1)
    const cats = new Map<Category, number>()
    for (const i of items) cats.set(i.category, (cats.get(i.category) ?? 0) + 1)
    const priced = all.filter((i) => i.price != null && i.price > 0)
    const perWear = priced.filter(isActive).map((i) => ({ item: i, cpw: i.price! / Math.max(1, i.times_worn) })).sort((a, b) => a.cpw - b.cpw)
    const selling = all.filter((i) => i.status?.state === 'selling')
    const sold = all.filter((i) => i.status?.state === 'sold')
    return {
      items,
      daysThisMonth: new Set(wearlogs.filter((w) => w.date.startsWith(month)).map((w) => w.date)).size,
      top: byWorn.filter((i) => i.times_worn > 0).slice(0, 5),
      never: items.filter((i) => i.times_worn === 0),
      colors: [...colors].sort((a, b) => b[1] - a[1]),
      cats: [...cats].sort((a, b) => b[1] - a[1]),
      spent: priced.reduce((a, i) => a + i.price!, 0),
      perWear,
      selling,
      asking: selling.reduce((a, i) => a + (i.status?.asking ?? 0), 0),
      sold,
      earned: sold.reduce((a, i) => a + (i.status?.sold_price ?? 0), 0),
    }
  }, [all, wearlogs])
  if (!s) return null

  const maxColor = s.colors[0]?.[1] ?? 1
  const maxCat = s.cats[0]?.[1] ?? 1
  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <PageTitle>Estadísticas</PageTitle>
      <div className="grid grid-cols-3 gap-2 text-center">
        {([[s.items.length, 'prendas'], [s.daysThisMonth, 'días apuntados este mes'], [s.never.length, 'sin estrenar']] as const).map(([n, l]) => (
          <div key={l} className="rounded-2xl bg-white px-2 py-3">
            <div className="font-display text-3xl">{n}</div>
            <div className="text-xs text-stone-500">{l}</div>
          </div>
        ))}
      </div>

      <Section title="Lo que más te pones">
        {s.top.length ? s.top.map((i) => <ItemRow key={i.id} item={i} value={`${i.times_worn} ${i.times_worn === 1 ? 'vez' : 'veces'}`} />)
          : <p className="text-sm text-stone-500">Aún no hay días apuntados. Usa «Me lo pongo hoy» o la foto del espejo.</p>}
      </Section>

      {s.never.length > 0 && (
        <Section title="Nunca puestas">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {s.never.map((i) => (
              <Link key={i.id} to={`/item/${i.id}`} className="w-16 shrink-0" title={name(i)}>
                <BlobImage blob={i.images.thumbnail} className="aspect-square w-full rounded-lg bg-stone-50 object-contain" />
              </Link>
            ))}
          </div>
          <Link to="/repaso" className="text-sm underline">Repasar armario</Link>
        </Section>
      )}

      <Section title="Colores">
        <p className="text-xs text-stone-500">Color principal de cada prenda.</p>
        {s.colors.slice(0, 8).map(([c, n]) => <Bar key={c} label={PALETTE_BY_NAME[c]?.label ?? c} n={n} max={maxColor} swatch={PALETTE_BY_NAME[c]?.hex} />)}
        {s.colors.length > 8 && <p className="text-xs text-stone-500">Y {s.colors.length - 8} colores más con menos prendas.</p>}
      </Section>

      <Section title="Por tipo">
        {s.cats.map(([c, n]) => <Bar key={c} label={CATEGORIES[c]} n={n} max={maxCat} />)}
      </Section>

      <Section title="Coste por puesta">
        {s.perWear.length ? (
          <>
            <p className="text-sm text-stone-600">
              Has apuntado {eur(s.spent)} en {s.perWear.length} {s.perWear.length === 1 ? 'prenda' : 'prendas'}. Lo que pagaste entre las veces que te la has puesto:
            </p>
            {s.perWear.slice(0, 3).map(({ item, cpw }) => <ItemRow key={item.id} item={item} value={`${eur(cpw)} / puesta`} />)}
            {s.perWear.length > 3 && (
              <>
                <p className="pt-1 text-xs text-stone-500">Las que más te cuestan cada vez:</p>
                {s.perWear.slice(-3).reverse().filter((x) => !s.perWear.slice(0, 3).includes(x)).map(({ item, cpw }) => <ItemRow key={item.id} item={item} value={`${eur(cpw)} / puesta`} />)}
              </>
            )}
          </>
        ) : (
          <p className="text-sm text-stone-500">Apunta lo que te costó una prenda en su ficha («Me costó») y aquí verás cuánto te sale cada vez que te la pones.</p>
        )}
      </Section>

      {(s.selling.length > 0 || s.sold.length > 0) && (
        <Section title="Vinted">
          <p className="text-sm text-stone-600">
            {s.selling.length} en venta{s.asking ? ` (pides ${eur(s.asking)} en total)` : ''} · {s.sold.length} {s.sold.length === 1 ? 'vendida' : 'vendidas'} por {eur(s.earned)}.
          </p>
        </Section>
      )}
    </div>
  )
}
