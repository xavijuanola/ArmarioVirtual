import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BlobImage, btnPrimary, btnSecondary, PageTitle, Sheet } from '../components/ui'
import { activeItems, setStatus, todayISO } from '../db'
import { idleDays, reviewOrder } from '../engine/availability'
import { subcategoryLabel } from '../taxonomy'

// Answers are remembered so the next review starts with items not looked at recently.
const KEY = 'armario.reviewed'
const SKIP_DAYS = { keep: 90, unsure: 21 }
type Answer = keyof typeof SKIP_DAYS

function loadAnswers(): Record<string, { a: Answer; d: string }> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} }
}

const fmt = (d: string) => new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })

/** Walk through the wardrobe one item at a time: keep it, not sure, or out (sell on Vinted / give away). */
export default function WardrobeReview() {
  const navigate = useNavigate()
  const today = todayISO()
  const items = useLiveQuery(() => activeItems(), [])
  const [answers] = useState(loadAnswers)
  // The order is fixed when the screen opens, so items do not jump around while answering.
  const [order, setOrder] = useState<string[]>()
  const [pos, setPos] = useState(0)
  const [out, setOut] = useState(false)
  const [tally, setTally] = useState({ keep: 0, unsure: 0, out: 0 })
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])

  useEffect(() => {
    if (items && !order) setOrder(reviewOrder(items, answers, today, SKIP_DAYS).map((i) => i.id))
  }, [items, order, answers, today])

  if (!items || !order) return null
  const ids = order
  const item = ids.slice(pos).map((id) => byId.get(id)).find(Boolean)
  const remaining = ids.slice(pos).filter((id) => byId.has(id)).length

  const answer = (a: Answer | 'out') => {
    if (!item) return
    if (a !== 'out') {
      answers[item.id] = { a, d: today }
      localStorage.setItem(KEY, JSON.stringify(answers))
    }
    setTally((t) => ({ ...t, [a]: t[a] + 1 }))
    setPos(ids.indexOf(item.id) + 1)
  }
  const leave = async (state: 'selling' | 'gone') => {
    if (!item) return
    await setStatus(item.id, { state, since: today })
    setOut(false)
    answer('out')
  }

  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <PageTitle>Repasar armario</PageTitle>
      {!item ? (
        <div className="space-y-3 rounded-2xl bg-white p-6 text-sm text-stone-600">
          <p className="font-display text-2xl text-stone-900">Repaso terminado.</p>
          <p>Te quedas {tally.keep}, dudas con {tally.unsure} y sacas {tally.out}.</p>
          {tally.out > 0 && <p>Las que pusiste a la venta están en Armario → «En venta».</p>}
          <p className="text-stone-400">Las que te quedas no vuelven a salir en {SKIP_DAYS.keep} días; las dudosas, en {SKIP_DAYS.unsure}.</p>
          <button className={`${btnPrimary} w-full`} onClick={() => navigate('/wardrobe')}>Ir al armario</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-stone-500">Quedan {remaining}. Primero las que menos te pones.</p>
          <div className="animate-settle rounded-[2rem] bg-white p-4" key={item.id}>
            <BlobImage blob={item.images.cutout} className="mx-auto max-h-[min(36dvh,22rem)] w-full object-contain" alt={item.subcategory} />
            <h2 className="mt-3 font-display text-3xl">{subcategoryLabel(item.category, item.subcategory)}</h2>
            <dl className="mt-2 grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-stone-500">La añadiste</dt><dd>{fmt(item.created_at)}</dd>
              <dt className="text-stone-500">Última vez</dt><dd>{item.last_worn ? `${fmt(item.last_worn)} (hace ${idleDays(item, today)} días)` : 'Nunca'}</dd>
              <dt className="text-stone-500">Puesta</dt><dd>{item.times_worn} {item.times_worn === 1 ? 'vez' : 'veces'}</dd>
            </dl>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button className={btnSecondary} onClick={() => setOut(true)}>Fuera</button>
            <button className={btnSecondary} onClick={() => answer('unsure')}>No sé</button>
            <button className={btnPrimary} onClick={() => answer('keep')}>Me la quedo</button>
          </div>
        </>
      )}
      <Sheet open={out} onClose={() => setOut(false)} title="¿Qué hacemos con ella?">
        <div className="grid gap-3 text-sm">
          <button className={btnPrimary} onClick={() => leave('selling')}>Vender en Vinted</button>
          <button className={btnSecondary} onClick={() => leave('gone')}>Donar o tirar</button>
          <p className="text-stone-500">En los dos casos sale del armario y de las propuestas, pero no se borra: la puedes recuperar. Para preparar el anuncio, ábrela desde «En venta».</p>
        </div>
      </Sheet>
    </div>
  )
}
