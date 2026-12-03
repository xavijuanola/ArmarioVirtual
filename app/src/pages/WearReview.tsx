import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { BlobImage, Field, btnPrimary, btnSecondary, PageTitle } from '../components/ui'
import { activeItems, db, itemFromPhoto, logWear, todayISO, type Item } from '../db'
import { preselected } from '../processor'
import { CATEGORIES, subcategoryLabel, type Category } from '../taxonomy'

const REGION_LABEL: Record<string, string> = {
  outer: 'Chaqueta / abrigo / jersey', upper: 'Parte de arriba', lower: 'Parte de abajo', shoes: 'Calzado', hat: 'Gorro / gorra', scarf: 'Bufanda', bag: 'Bolso / mochila',
}

/** Confirm which wardrobe items the PC recognized in a mirror photo, then log them as that day's outfit. */
export default function WearReview() {
  const { id } = useParams()
  const navigate = useNavigate()
  const entry = useLiveQuery(async () => (await db.queue.get(id!)) ?? null, [id])
  const items = useLiveQuery(() => activeItems(), [])
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  const [picked, setPicked] = useState<string[] | null>(null)
  const [date, setDate] = useState(todayISO())
  const [adding, setAdding] = useState<Category | ''>('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (entry?.wear && picked === null) {
      // A clear match is preselected; a garment the wardrobe does not have yet is preselected as new.
      setPicked(entry.wear.regions.map((r) => preselected(r.candidates) ?? r.proposal?.id).filter((x): x is string => !!x))
      if (entry.date) setDate(entry.date)
    }
  }, [entry, picked])

  if (entry === undefined || !items) return null
  if (entry === null || !entry.wear || picked === null) {
    return <p className="text-stone-500">{entry === null ? 'Foto no encontrada.' : 'La foto aún no se ha procesado.'}</p>
  }
  const toggle = (itemId: string) => setPicked((p) => (p!.includes(itemId) ? p!.filter((x) => x !== itemId) : [...p!, itemId]))
  const proposals = entry.wear.regions.flatMap((r) => (r.proposal ? [itemFromPhoto(r.proposal.id, r.proposal.item)] : []))
  const newPicked = proposals.filter((it) => picked.includes(it.id))
  const shownIds = new Set([...entry.wear.regions.flatMap((r) => r.candidates.map((c) => c.item_id)), ...proposals.map((p) => p.id)])
  const extra = picked.filter((pid) => !shownIds.has(pid)).map((pid) => byId.get(pid)).filter((i): i is Item => !!i)

  const save = async () => {
    setSaving(true)
    try {
      const createdAt = new Date().toISOString()
      await logWear(picked, date, entry.wear!.photo, newPicked.map((it) => ({ ...it, created_at: createdAt })))
      await db.queue.delete(entry.id)
      navigate('/history', { replace: true })
    } finally {
      setSaving(false)
    }
  }

  const thumb = (it: Item, sim?: number, isNew = false) => (
    <button
      key={it.id}
      onClick={() => toggle(it.id)}
      className={`relative w-20 shrink-0 overflow-hidden rounded-xl bg-white ${picked.includes(it.id) ? 'ring-2 ring-emerald-600' : 'opacity-70'}`}
      title={subcategoryLabel(it.category, it.subcategory)}
    >
      <BlobImage blob={it.images.thumbnail} className="aspect-square w-full object-contain" />
      {isNew && <span className="absolute inset-x-0 bottom-0 truncate bg-emerald-700/90 px-1 py-0.5 text-center text-[10px] font-medium text-white">Nueva: {subcategoryLabel(it.category, it.subcategory)}</span>}
      {sim !== undefined && <span className="absolute right-1 bottom-1 rounded bg-white/90 px-1 text-[10px]">{Math.round(sim * 100)}%</span>}
      {picked.includes(it.id) && <span className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-xs text-white">✓</span>}
    </button>
  )

  return (
    <div className="space-y-4">
      <PageTitle>¿Qué llevas?</PageTitle>
      <BlobImage blob={entry.wear.photo} className="max-h-96 w-full rounded-2xl bg-stone-100 object-contain" />
      <p className="text-sm text-stone-500">
        Marca las prendas que llevas. Las que el PC ve claras ya vienen marcadas.
        {proposals.length > 0 && ' Las marcadas como «Nueva» no están en tu armario: se añadirán al guardar.'}
      </p>

      {entry.wear.regions.length === 0 && <p className="text-sm text-amber-700">No se reconoció ropa en la foto. Añade las prendas a mano.</p>}
      {entry.wear.regions.map((r) => (
        <div key={r.region} className="space-y-2 rounded-2xl bg-white p-3">
          <div className="flex items-center gap-2">
            <BlobImage blob={r.crop} className="h-12 w-12 rounded-lg bg-stone-100 object-contain" />
            <span className="text-sm font-medium">{REGION_LABEL[r.region] ?? r.region}</span>
          </div>
          {r.candidates.length || r.proposal ? (
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {r.proposal && thumb(proposals.find((p) => p.id === r.proposal!.id)!, undefined, true)}
              {r.candidates.map((c) => byId.get(c.item_id)).map((it, k) => it && thumb(it, r.candidates[k].similarity))}
            </div>
          ) : (
            <p className="text-xs text-stone-500">No hay prendas de este tipo en tu armario.</p>
          )}
        </div>
      ))}

      {extra.length > 0 && (
        <div className="space-y-2 rounded-2xl bg-white p-3">
          <div className="text-sm font-medium">Añadidas a mano</div>
          <div className="flex gap-2 overflow-x-auto">{extra.map((it) => thumb(it))}</div>
        </div>
      )}

      <div className="space-y-2 rounded-2xl bg-white p-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-stone-500">Añadir otra prenda:</span>
          <select className="rounded-lg border border-stone-300 p-1.5" value={adding} onChange={(e) => setAdding(e.target.value as Category | '')}>
            <option value="">Categoría…</option>
            {(Object.keys(CATEGORIES) as Category[]).map((c) => <option key={c} value={c}>{CATEGORIES[c]}</option>)}
          </select>
        </div>
        {adding && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {items.filter((i) => i.category === adding).map((it) => thumb(it))}
          </div>
        )}
      </div>

      <Field label="Día">
        <input type="date" className="rounded-xl border border-stone-300 p-2.5 text-sm" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value || todayISO())} />
      </Field>

      <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 -mx-5 grid grid-cols-2 gap-3 bg-stone-100/90 px-5 py-3 backdrop-blur-md">
        <button className={btnSecondary} disabled={saving} onClick={async () => { if (confirm('¿Descartar esta foto?')) { await db.queue.delete(entry.id); navigate('/history') } }}>Descartar</button>
        <button className={btnPrimary} disabled={saving || picked.length === 0} onClick={save}>Guardar el día ({picked.length})</button>
      </div>
    </div>
  )
}
