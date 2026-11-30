import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import ItemForm from '../components/ItemForm'
import { BlobImage, btnPrimary, btnSecondary } from '../components/ui'
import { db, EDITABLE_FIELDS, type ItemAttributes } from '../db'

const pickAttrs = (it: ItemAttributes): ItemAttributes =>
  Object.fromEntries(EDITABLE_FIELDS.map((f) => [f, it[f]])) as unknown as ItemAttributes

export default function ItemDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const item = useLiveQuery(() => db.items.get(id!), [id])
  const [attrs, setAttrs] = useState<ItemAttributes>()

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
  const remove = async () => {
    if (!confirm('¿Eliminar esta prenda? No se puede deshacer.')) return
    await db.items.delete(item.id)
    navigate('/wardrobe', { replace: true })
  }

  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <BlobImage blob={item.images.cutout} className="max-h-96 w-full rounded-2xl bg-white object-contain" />
      <div className="text-xs text-stone-500">
        Puesta {item.times_worn} {item.times_worn === 1 ? 'vez' : 'veces'}
        {item.last_worn && ` · última: ${item.last_worn}`} · añadida {item.created_at.slice(0, 10)}
      </div>
      <button className={`${btnPrimary} w-full`} onClick={() => navigate(`/?lock=${item.id}`)}>Outfits con esta prenda</button>
      <ItemForm value={attrs} onChange={setAttrs} />
      <div className="sticky bottom-20 grid grid-cols-2 gap-3 pt-2">
        <button className={`${btnSecondary} text-red-700`} onClick={remove}>Eliminar</button>
        <button className={btnPrimary} onClick={save} disabled={changed.length === 0}>Guardar cambios</button>
      </div>
    </div>
  )
}
