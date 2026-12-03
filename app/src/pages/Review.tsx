import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ItemForm, { emptyAttributes } from '../components/ItemForm'
import { BlobImage, btnPrimary, btnSecondary, PageTitle } from '../components/ui'
import { activeItems, db, EDITABLE_FIELDS, mergeItems, type ItemAttributes, type QueueEntry } from '../db'
import { resizeImage } from '../images'
import { editedFields, likelyDuplicates } from '../processor'
import { CATEGORIES, PATTERNS, subcategoryLabel } from '../taxonomy'

const LOW_CONFIDENCE = 0.5
const pct = (v?: number) => (v == null ? '' : ` ${Math.round(v * 100)} %`)

/** Confirm or fix what the processor predicted (or tag by hand if the photo was not processed), then save. */
export default function Review() {
  const { id } = useParams()
  const navigate = useNavigate()
  // /review shows the oldest processed entry; /review/:id a specific one (also unprocessed, for manual tagging).
  const entry = useLiveQuery(
    async () =>
      (id ? await db.queue.get(id) : (await db.queue.where('status').equals('review').filter((e) => e.kind !== 'wear').sortBy('created_at'))[0]) ?? null,
    [id],
  )
  const [attrs, setAttrs] = useState<ItemAttributes>(emptyAttributes)
  const [loadedId, setLoadedId] = useState<string>()
  const [saving, setSaving] = useState(false)
  const items = useLiveQuery(() => activeItems(), [])

  useEffect(() => {
    if (entry && entry.id !== loadedId) {
      setAttrs(entry.result ? structuredClone(entry.result.attributes) : emptyAttributes())
      setLoadedId(entry.id)
    }
  }, [entry, loadedId])

  if (entry === undefined) return null // loading
  if (entry === null) {
    return (
      <div className="space-y-4">
        <PageTitle>Revisar</PageTitle>
        <p className="text-stone-500">No hay prendas pendientes de revisar.</p>
        <button className={btnSecondary} onClick={() => navigate('/add')}>Volver</button>
      </div>
    )
  }
  if (entry.id !== loadedId) return null

  const done = () => navigate(id ? '/add' : '/review', { replace: true })

  // same: the garment is already in the wardrobe; keep 'new' or 'old' photo (the other item is merged into it).
  const save = async (e: QueueEntry, same?: { id: string; keep: 'new' | 'old' }) => {
    setSaving(true)
    try {
      const r = e.result
      // Unprocessed photo tagged by hand: stored as-is, like Phase 1 manual items.
      const images = r ? r.images : { cutout: e.photo, thumbnail: await resizeImage(e.photo, 256) }
      await db.transaction('rw', db.items, db.queue, async () => {
        await db.items.add({
          id: e.id,
          images,
          ...attrs,
          style_scores: r?.style_scores ?? {},
          confidences: r?.confidences ?? {},
          user_edited_fields: r ? editedFields(r.attributes, attrs) : [...EDITABLE_FIELDS],
          times_worn: 0,
          last_worn: null,
          created_at: new Date().toISOString(),
        })
        await db.queue.delete(e.id)
      })
      if (same) await (same.keep === 'new' ? mergeItems(e.id, same.id) : mergeItems(same.id, e.id))
      done()
    } catch (err) {
      alert(`No se pudo guardar: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const discard = async () => {
    if (!confirm('¿Descartar esta foto?')) return
    await db.queue.delete(entry.id)
    done()
  }

  const r = entry.result
  const dupes = likelyDuplicates(r?.similar, new Map((items ?? []).map((i) => [i.id, i])))
    .map((d) => ({ ...d, item: items!.find((i) => i.id === d.item_id)! }))
  const c = r?.confidences ?? {}
  const low = Object.entries(c).filter(([, v]) => v < LOW_CONFIDENCE).length > 0

  return (
    <div className="space-y-4">
      <PageTitle>{r ? 'Revisar prenda' : 'Etiquetar a mano'}</PageTitle>
      <BlobImage blob={r?.images.cutout ?? entry.photo} className="max-h-72 w-full rounded-2xl bg-white object-contain" />
      {r && (
        <div className={`rounded-xl p-3 text-sm ${low ? 'bg-amber-50 text-amber-900' : 'bg-stone-100 text-stone-700'}`}>
          Detectado: {CATEGORIES[r.attributes.category]}{pct(c.category)} · {subcategoryLabel(r.attributes.category, r.attributes.subcategory)}
          {pct(c.subcategory)} · {PATTERNS[r.attributes.pattern]}{pct(c.pattern)}.
          {low && ' Confianza baja: revisa los campos.'}
        </div>
      )}
      {dupes.map((d) => (
        <div key={d.item_id} className="space-y-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-950">
          <div className="flex items-center gap-3">
            <BlobImage blob={d.item.images.thumbnail} className="h-16 w-16 shrink-0 rounded-lg bg-white object-contain" />
            <div>
              <div className="font-medium">¿Ya la tienes?</div>
              <div className="text-xs">Se parece mucho a tu {subcategoryLabel(d.item.category, d.item.subcategory).toLowerCase()} ({Math.round(d.similarity * 100)} %), puesta {d.item.times_worn} {d.item.times_worn === 1 ? 'vez' : 'veces'}.</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className={`${btnSecondary} bg-white text-xs`} disabled={saving} onClick={() => save(entry, { id: d.item_id, keep: 'new' })}>Es la misma: usar esta foto</button>
            <button className={`${btnSecondary} bg-white text-xs`} disabled={saving} onClick={() => save(entry, { id: d.item_id, keep: 'old' })}>Es la misma: dejar la foto antigua</button>
          </div>
          <div className="text-xs text-sky-800">Si es otra prenda, guárdala normal.</div>
        </div>
      ))}
      <ItemForm value={attrs} onChange={setAttrs} />
      <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 -mx-5 grid grid-cols-2 gap-3 bg-stone-100/90 px-5 py-3 backdrop-blur-md">
        <button className={btnSecondary} onClick={discard} disabled={saving}>Descartar</button>
        <button className={btnPrimary} onClick={() => save(entry)} disabled={saving || attrs.colors.length === 0}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  )
}
