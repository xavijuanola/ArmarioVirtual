import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { db, type Item } from '../db'
import { resizeImage } from '../images'
import { tryOnPhoto } from '../processor'
import { useProcessorStatus } from '../queue'
import { BlobImage, btnPrimary, btnSecondary, Sheet } from './ui'

/** Garment categories the try-on model can dress (no shoes, socks or accessories). */
export const TRY_ON_CATEGORIES = ['top', 'knitwear', 'outerwear', 'bottom']
export const canTryOn = (i: Pick<Item, 'category'>) => TRY_ON_CATEGORIES.includes(i.category)
const SECONDS_PER_GARMENT = 6

/** "Pruébatelo": the user's photo wearing the given garments, generated on the PC. */
export function TryOnSheet({ open, onClose, items }: { open: boolean; onClose: () => void; items: Pick<Item, 'id' | 'category' | 'images'>[] }) {
  const body = useLiveQuery(() => db.profile.get('me'), [])
  const pc = useProcessorStatus()
  const [result, setResult] = useState<Blob>()
  const [state, setState] = useState<'' | 'busy' | string>('')
  const [attempt, setAttempt] = useState(0)
  const wearable = items.filter(canTryOn).slice(0, 3)
  const key = `${wearable.map((i) => i.id).join()}#${attempt}`
  const ran = useRef('')

  useEffect(() => {
    if (!open || !body || !wearable.length || ran.current === key) return
    ran.current = key
    setResult(undefined)
    setState('busy')
    tryOnPhoto(body.photo, wearable.map((i) => ({ image: i.images.cutout, category: i.category })))
      .then((b) => { setResult(b); setState('') })
      .catch((e: Error) => setState(`No se pudo: ${e.message}`))
  }, [open, body, key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) ran.current = '' }, [open])

  const save = async () => {
    if (!result) return
    const file = new File([result], 'armario-probador.jpg', { type: 'image/jpeg' })
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => undefined)
  }

  return (
    <Sheet open={open} onClose={onClose} title="Probador">
      {body === undefined ? null : !body ? (
        <div className="space-y-3 text-sm text-stone-600">
          <p>Para probarte la ropa necesito una foto tuya de cuerpo entero. Se guarda en este móvil y solo se envía a tu PC al probar algo.</p>
          <Link to="/settings#probador" className={`${btnPrimary} inline-block`} onClick={onClose}>Añadir mi foto</Link>
        </div>
      ) : !wearable.length ? (
        <p className="text-sm text-stone-600">Solo se pueden probar prendas de arriba, de abajo, abrigos y punto. Calzado y accesorios, no.</p>
      ) : (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-3xl bg-white">
            <BlobImage blob={result ?? body.photo} className={`aspect-[3/4] w-full object-cover ${state === 'busy' ? 'opacity-40 blur-[2px]' : ''}`} alt="Tú con la ropa puesta" />
            {state === 'busy' && (
              <div className="absolute inset-0 grid place-items-center text-center text-sm font-medium">
                <span>Vistiéndote… unos {wearable.length * SECONDS_PER_GARMENT} segundos{pc.reachable === false ? ' (el PC no responde)' : ''}</span>
              </div>
            )}
          </div>
          {state && state !== 'busy' && <p className="text-sm text-red-700">{state}</p>}
          <div className="flex gap-2 overflow-x-auto">
            {wearable.map((i) => <BlobImage key={i.id} blob={i.images.thumbnail} className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain" />)}
          </div>
          <p className="text-xs text-stone-500">Es una imagen generada por la IA a partir de tu foto: sirve para ver colores y conjunto, no la talla ni cómo te quedará exactamente.</p>
          {result && <button className={`${btnSecondary} w-full`} onClick={save}>Guardar imagen</button>}
          {state && state !== 'busy' && <button className={`${btnSecondary} w-full`} onClick={() => setAttempt((a) => a + 1)}>Reintentar</button>}
        </div>
      )}
    </Sheet>
  )
}

/** Ajustes → Probador: take or replace the full-body photo used for the try-on. */
export function BodyPhotoSettings() {
  const body = useLiveQuery(() => db.profile.get('me'), [])
  const input = useRef<HTMLInputElement>(null)
  const set = async (f?: File) => {
    if (!f) return
    await db.profile.put({ id: 'me', photo: await resizeImage(f, 1536, 0.9), updated_at: new Date().toISOString() })
  }
  return (
    <section id="probador" className="space-y-3 rounded-3xl bg-white p-5 text-sm">
      <h2 className="font-medium">Probador</h2>
      <p className="text-xs text-stone-500">
        Una foto tuya de pie, de frente y de cuerpo entero, con ropa ajustada, buena luz y fondo liso. La IA de tu PC te pone encima la ropa que elijas.
        La foto se guarda en este móvil (y en las copias de seguridad) y solo se envía al PC al probar algo; el PC no la guarda.
      </p>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { void set(e.target.files?.[0]); e.target.value = '' }} />
      {body ? (
        <div className="flex items-end gap-4">
          <BlobImage blob={body.photo} className="h-40 w-30 rounded-2xl bg-stone-100 object-cover" alt="Tu foto para el probador" />
          <div className="flex flex-col gap-2">
            <button className="underline" onClick={() => input.current?.click()}>Cambiar foto</button>
            <button className="text-red-700 underline" onClick={() => db.profile.delete('me')}>Quitar</button>
          </div>
        </div>
      ) : (
        <button className={btnSecondary} onClick={() => input.current?.click()}>Añadir mi foto</button>
      )}
    </section>
  )
}
