import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BlobImage, btnPrimary, btnSecondary, PageTitle } from '../components/ui'
import { db, type QueueEntry } from '../db'
import { enqueue, retry, runQueue, useProcessorStatus } from '../queue'

const STATUS_LABEL: Record<QueueEntry['status'], string> = {
  pending: 'En cola',
  processing: 'Procesando…',
  review: 'Lista para revisar',
  error: 'Error',
}

export default function AddItems() {
  const navigate = useNavigate()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  const [several, setSeveral] = useState(false)
  const queue = useLiveQuery(() => db.queue.orderBy('created_at').filter((e) => e.kind !== 'wear').toArray(), [])
  const pc = useProcessorStatus()
  const toReview = queue?.filter((e) => e.status === 'review').length ?? 0
  const waiting = queue?.filter((e) => e.status === 'pending' || e.status === 'processing').length ?? 0

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return
    setAdding(true)
    try {
      await enqueue(Array.from(list), several)
    } catch (e) {
      alert(`No se pudo añadir: ${(e as Error).message}`)
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageTitle>Añadir prendas</PageTitle>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />

      <div className="grid grid-cols-2 gap-3">
        <button className={`${btnPrimary} py-8`} disabled={adding} onClick={() => camera.current?.click()}>Hacer foto</button>
        <button className={`${btnSecondary} py-8`} disabled={adding} onClick={() => gallery.current?.click()}>Elegir de la galería</button>
      </div>
      <label className="flex items-start gap-3 rounded-2xl bg-white p-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-5 w-5 accent-stone-900" checked={several} onChange={(e) => setSeveral(e.target.checked)} />
        <span>
          <span className="block font-medium">Varias prendas en cada foto</span>
          <span className="block text-stone-500">Extiéndelas sobre la cama o el suelo sin que se toquen; el PC las separa y revisas cada una.</span>
        </span>
      </label>
      <p className="text-sm text-stone-500">
        {several ? 'Deja un hueco de un palmo entre prenda y prenda.' : 'Una prenda por foto, sobre un fondo liso. Puedes elegir varias fotos a la vez.'}
      </p>

      {toReview > 0 && (
        <button className={`${btnPrimary} w-full bg-emerald-700`} onClick={() => navigate('/review')}>
          Revisar {toReview} {toReview === 1 ? 'prenda' : 'prendas'}
        </button>
      )}

      {waiting > 0 && (
        <div className={`rounded-xl p-3 text-sm ${pc.reachable ? 'bg-sky-50 text-sky-900' : 'bg-amber-50 text-amber-900'}`}>
          {pc.reachable
            ? `PC conectado. ${pc.message}`
            : `PC no disponible (${pc.message}). Las fotos se procesarán solas cuando vuelva a estar accesible.`}{' '}
          {!pc.busy && <button className="font-medium underline" onClick={() => runQueue()}>Reintentar ahora</button>}
        </div>
      )}

      {!!queue?.length && (
        <ul className="divide-y divide-stone-200 rounded-2xl bg-white">
          {queue.map((e) => (
            <li key={e.id} className="flex items-center gap-3 p-3">
              <BlobImage blob={e.result?.images.thumbnail ?? e.photo} className="h-14 w-14 shrink-0 rounded-lg bg-stone-100 object-contain" />
              <div className="min-w-0 flex-1">
                <div className={`text-sm font-medium ${e.status === 'error' ? 'text-red-700' : ''}`}>
                  {e.kind === 'split' && e.status !== 'error' ? (e.status === 'processing' ? 'Separando prendas…' : 'En cola: varias prendas') : STATUS_LABEL[e.status]}
                </div>
                {e.error && <div className="truncate text-xs text-stone-500">{e.error}</div>}
              </div>
              <div className="flex shrink-0 gap-3 text-sm">
                {e.status === 'review' && <Link className="font-medium underline" to={`/review/${e.id}`}>Revisar</Link>}
                {e.status === 'error' && <button className="underline" onClick={() => retry(e.id)}>Reintentar</button>}
                {(e.status === 'pending' || e.status === 'error') && e.kind !== 'split' && (
                  <Link className="underline" to={`/review/${e.id}`}>A mano</Link>
                )}
                {e.status !== 'processing' && (
                  <button className="text-stone-500 underline" onClick={() => db.queue.delete(e.id)}>Quitar</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
