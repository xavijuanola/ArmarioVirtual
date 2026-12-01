import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ItemForm from '../components/ItemForm'
import { BlobImage, btnPrimary, btnSecondary } from '../components/ui'
import { db, EDITABLE_FIELDS, FROM_PHOTO_NOTE, setLaundry, todayISO, type Item, type ItemAttributes } from '../db'
import { inLaundry } from '../engine/availability'
import { usePrefs } from '../prefs'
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
  const remove = async () => {
    if (!confirm('¿Eliminar esta prenda? No se puede deshacer.')) return
    await db.items.delete(item.id)
    navigate('/wardrobe', { replace: true })
  }

  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <BlobImage blob={item.images.cutout} className="max-h-96 w-full rounded-2xl bg-white object-contain" />
      <input ref={photoInput} type="file" accept="image/*" hidden onChange={(e) => { replacePhoto(e.target.files?.[0]); e.target.value = '' }} />
      <div className="flex items-center gap-3 text-sm">
        <button className="underline disabled:opacity-50" disabled={rephoto === 'Procesando en el PC…'} onClick={() => photoInput.current?.click()}>Cambiar foto</button>
        {rephoto && <span className="text-stone-500">{rephoto}</span>}
      </div>
      <div className="text-xs text-stone-500">
        Puesta {item.times_worn} {item.times_worn === 1 ? 'vez' : 'veces'}
        {item.last_worn && ` · última: ${item.last_worn}`} · añadida {item.created_at.slice(0, 10)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <button className={btnPrimary} onClick={() => navigate(`/?lock=${item.id}`)}>Outfits con esta prenda</button>
        {inLaundry(item, todayISO(), laundryDays)
          ? <button className={`${btnSecondary} bg-sky-50`} onClick={() => setLaundry(item.id, false)}>🧺 Ya está limpia</button>
          : <button className={btnSecondary} onClick={() => setLaundry(item.id, true)}>🧺 Para lavar</button>}
      </div>
      <ItemForm value={attrs} onChange={setAttrs} />
      <div className="sticky bottom-20 grid grid-cols-2 gap-3 pt-2">
        <button className={`${btnSecondary} text-red-700`} onClick={remove}>Eliminar</button>
        <button className={btnPrimary} onClick={save} disabled={changed.length === 0}>Guardar cambios</button>
      </div>
    </div>
  )
}
