import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ItemForm from '../components/ItemForm'
import StatusPanel from '../components/StatusPanel'
import { canTryOn, TryOnSheet } from '../components/TryOn'
import { BlobImage, btnPrimary, btnSecondary } from '../components/ui'
import { db, EDITABLE_FIELDS, FROM_PHOTO_NOTE, mergeItems, setLaundry, todayISO, type Item, type ItemAttributes } from '../db'
import { inLaundry } from '../engine/availability'
import { usePrefs } from '../prefs'
import { subcategoryLabel } from '../taxonomy'
import { resizeImage } from '../images'
import { getPrefs, styleTexts } from '../prefs'
import { processPhoto } from '../processor'
import { UPLOAD_PX } from '../queue'

const pickAttrs = (it: ItemAttributes): ItemAttributes =>
  Object.fromEntries(EDITABLE_FIELDS.map((f) => [f, it[f]])) as unknown as ItemAttributes

export default function ItemDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const item = useLiveQuery(() => db.items.get(id!), [id])
  const [attrs, setAttrs] = useState<ItemAttributes>()
  const photoInput = useRef<HTMLInputElement>(null)
  const { laundryDays } = usePrefs()
  const [rephoto, setRephoto] = useState('')
  const [merging, setMerging] = useState(false)
  const [trying, setTrying] = useState(false)
  const [mergeWith, setMergeWith] = useState<Item>()
  const sameCategory = useLiveQuery(
    () => (item && merging ? db.items.where('category').equals(item.category).filter((i) => i.id !== item.id).toArray() : []),
    [item?.id, item?.category, merging],
  )

  useEffect(() => {
    if (item && !attrs) setAttrs(pickAttrs(item))
  }, [item, attrs])

  if (item === undefined || !attrs) return null
  if (!item) return <p className="text-stone-500">Prenda no encontrada.</p>

  const changed = EDITABLE_FIELDS.filter((f) => JSON.stringify(attrs[f]) !== JSON.stringify(item[f]))

  const save = async () => {
    await db.items.update(item.id, {
      ...attrs,
      user_edited_fields: [...new Set([...item.user_edited_fields, ...changed])],
    })
    navigate(-1)
  }
  // New photo, same item: keeps its history and outfits; fields the user edited are kept too.
  const replacePhoto = async (file: File | undefined) => {
    if (!file) return
    setRephoto('Procesando en el PC…')
    try {
      const p = await processPhoto(item.id, await resizeImage(file, UPLOAD_PX, 0.9), styleTexts(getPrefs().styles))
      const fresh = Object.fromEntries(EDITABLE_FIELDS
        .filter((f) => f !== 'notes' && !item.user_edited_fields.includes(f))
        .map((f) => [f, p.attributes[f]])) as Partial<Item>
      const notes = item.notes === FROM_PHOTO_NOTE ? '' : item.notes
      await db.items.update(item.id, { ...fresh, notes, images: p.images, style_scores: p.style_scores, confidences: p.confidences })
      setAttrs({ ...attrs, ...fresh, notes } as ItemAttributes)
      setRephoto('')
    } catch (e) {
      setRephoto(`No se pudo cambiar la foto: ${(e as Error).message}`)
    }
  }
  const merge = async (keepThis: boolean) => {
    if (!mergeWith) return
    const [survivor, other] = keepThis ? [item.id, mergeWith.id] : [mergeWith.id, item.id]
    await mergeItems(survivor, other)
    setMerging(false)
    setMergeWith(undefined)
    setAttrs(undefined)
    navigate(`/item/${survivor}`, { replace: true })
  }
  const remove = async () => {
    if (!confirm('¿Eliminar esta prenda? No se puede deshacer.')) return
    await db.items.delete(item.id)
    navigate('/wardrobe', { replace: true })
  }

  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <BlobImage blob={item.images.cutout} className="max-h-96 w-full rounded-3xl bg-white object-contain p-6" />
      <input ref={photoInput} type="file" accept="image/*" hidden onChange={(e) => { replacePhoto(e.target.files?.[0]); e.target.value = '' }} />
      <div className="flex items-center gap-3 text-sm">
        <button className="underline disabled:opacity-50" disabled={rephoto === 'Procesando en el PC…'} onClick={() => photoInput.current?.click()}>Cambiar foto</button>
        {rephoto && <span className="text-stone-500">{rephoto}</span>}
      </div>
      <h1 className="font-display text-[1.9rem] leading-tight">{subcategoryLabel(item.category, item.subcategory)}</h1>
      <div className="text-sm text-stone-500">
        Puesta {item.times_worn} {item.times_worn === 1 ? 'vez' : 'veces'}
        {item.last_worn && ` · última: ${item.last_worn}`} · añadida {item.created_at.slice(0, 10)}
      </div>
      {!item.status && <div className="grid grid-cols-2 gap-3">
        <button className={btnPrimary} onClick={() => navigate(`/?lock=${item.id}`)}>Outfits con esta prenda</button>
        {inLaundry(item, todayISO(), laundryDays)
          ? <button className={`${btnSecondary} bg-sky-50`} onClick={() => setLaundry(item.id, false)}>Ya está limpia</button>
          : <button className={btnSecondary} onClick={() => setLaundry(item.id, true)}>Para lavar</button>}
      </div>}
      {canTryOn(item) && <button className={`${btnSecondary} w-full`} onClick={() => setTrying(true)}>Pruébatela</button>}
      <TryOnSheet open={trying} onClose={() => setTrying(false)} items={[item]} />
      <StatusPanel item={item} />
      <label className="flex items-center gap-3 text-sm">
        <span className="text-stone-500">Me costó</span>
        <input
          key={item.price ?? 'none'}
          inputMode="decimal"
          aria-label="Precio de compra"
          className="w-24 rounded-full border border-stone-300 bg-stone-100 px-3 py-1.5"
          defaultValue={item.price ?? ''}
          placeholder="€"
          onBlur={(e) => {
            const v = e.target.value.trim().replace(',', '.')
            const n = v ? Number(v) : null
            if (n === null || (Number.isFinite(n) && n >= 0)) void db.items.update(item.id, { price: n })
          }}
        />
        {item.price != null && item.times_worn > 0 && <span className="text-stone-500">{(item.price / item.times_worn).toLocaleString('es-ES', { maximumFractionDigits: 2 })} € por puesta</span>}
      </label>
      <div className="space-y-2">
        <button className="text-sm underline" onClick={() => { setMerging(!merging); setMergeWith(undefined) }}>
          {merging ? 'Cancelar fusión' : '¿La tienes repetida? Fusionar con otra prenda…'}
        </button>
        {merging && (
          <div className="space-y-3 rounded-2xl bg-white p-3 text-sm">
            <p className="text-stone-500">Elige la otra prenda. Se juntan su historial y sus outfits, y te quedas con una sola foto.</p>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {sameCategory?.map((o) => (
                <button key={o.id} onClick={() => setMergeWith(o)}
                  className={`w-20 shrink-0 overflow-hidden rounded-xl bg-stone-50 ${mergeWith?.id === o.id ? 'ring-2 ring-emerald-600' : ''}`}
                  title={o.subcategory}>
                  <BlobImage blob={o.images.thumbnail} className="aspect-square w-full object-contain" />
                </button>
              ))}
              {sameCategory?.length === 0 && <span className="text-stone-500">No hay otras prendas de esta categoría.</span>}
            </div>
            {mergeWith && (
              <div className="grid grid-cols-2 gap-2">
                <button className={btnSecondary} onClick={() => merge(true)}>Fusionar y quedarme esta foto</button>
                <button className={btnSecondary} onClick={() => merge(false)}>Fusionar y quedarme la otra foto</button>
              </div>
            )}
          </div>
        )}
      </div>
      <ItemForm value={attrs} onChange={setAttrs} />
      <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 -mx-5 grid grid-cols-2 gap-3 bg-stone-100/90 px-5 py-3 backdrop-blur-md">
        <button className={`${btnSecondary} text-red-700`} onClick={remove}>Eliminar</button>
        <button className={btnPrimary} onClick={save} disabled={changed.length === 0}>Guardar cambios</button>
      </div>
    </div>
  )
}
