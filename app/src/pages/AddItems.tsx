import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ItemForm, { emptyAttributes } from '../components/ItemForm'
import { BlobImage, btnPrimary, btnSecondary } from '../components/ui'
import { db, EDITABLE_FIELDS, type ItemAttributes } from '../db'
import { resizeImage } from '../images'

export default function AddItems() {
  const navigate = useNavigate()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<File[]>([])
  const [attrs, setAttrs] = useState<ItemAttributes>(emptyAttributes)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(0)

  const addFiles = (list: FileList | null) => {
    if (list?.length) setPending((p) => [...p, ...Array.from(list)])
  }
  const next = () => {
    setPending((p) => p.slice(1))
    setAttrs((a) => ({ ...a, colors: [], notes: '' })) // keep category etc. for batches
  }

  const save = async () => {
    const photo = pending[0]
    setSaving(true)
    try {
      await db.items.add({
        id: crypto.randomUUID(),
        images: { cutout: photo, thumbnail: await resizeImage(photo, 256) },
        ...attrs,
        style_scores: {},
        confidences: {},
        user_edited_fields: [...EDITABLE_FIELDS], // every attribute was set by hand
        times_worn: 0,
        last_worn: null,
        created_at: new Date().toISOString(),
      })
      setSaved((n) => n + 1)
      next()
    } catch (e) {
      alert(`No se pudo guardar: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const inputs = (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
    </>
  )

  if (pending.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Añadir prendas</h1>
        {inputs}
        {saved > 0 && (
          <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            {saved} {saved === 1 ? 'prenda guardada' : 'prendas guardadas'}.{' '}
            <button className="font-medium underline" onClick={() => navigate('/')}>Ver armario</button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <button className={`${btnPrimary} py-8`} onClick={() => camera.current?.click()}>Hacer foto</button>
          <button className={`${btnSecondary} py-8`} onClick={() => gallery.current?.click()}>Elegir de la galería</button>
        </div>
        <p className="text-sm text-stone-500">Puedes elegir varias fotos a la vez. Una prenda por foto.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {inputs}
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Etiquetar</h1>
        <span className="text-sm text-stone-500">{pending.length} pendiente{pending.length > 1 ? 's' : ''}</span>
      </div>
      <BlobImage blob={pending[0]} className="max-h-72 w-full rounded-2xl bg-white object-contain" />
      <ItemForm value={attrs} onChange={setAttrs} />
      <div className="sticky bottom-20 grid grid-cols-2 gap-3 pt-2">
        <button className={btnSecondary} onClick={next} disabled={saving}>Descartar</button>
        <button className={btnPrimary} onClick={save} disabled={saving || attrs.colors.length === 0}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  )
}
