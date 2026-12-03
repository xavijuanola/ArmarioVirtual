import { useState } from 'react'
import { setStatus, todayISO, type Item } from '../db'
import { daysBetween } from '../engine/score'
import { shareListing, VINTED_URL } from '../vinted'
import { btnPrimary, btnSecondary, Sheet } from './ui'

const euros = (n?: number | null) => (n == null ? '' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} €`)
const parseEuros = (s: string) => {
  const n = Number(s.replace(',', '.'))
  return s.trim() && Number.isFinite(n) && n >= 0 ? n : null
}
const fmtDate = (d: string) => new Date(d + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

/** Sell on Vinted / sold / given away, and bringing the item back to the wardrobe. */
export default function StatusPanel({ item }: { item: Item }) {
  const [sheet, setSheet] = useState<'' | 'sell' | 'sold' | 'gone'>('')
  const [amount, setAmount] = useState('')
  const [msg, setMsg] = useState('')
  const st = item.status
  const today = todayISO()

  const open = (s: typeof sheet, initial?: number | null) => {
    setAmount(initial == null ? '' : String(initial))
    setSheet(s)
  }
  const share = async () => setMsg(await shareListing(item))

  return (
    <>
      {!st && (
        <div className="flex gap-4 text-sm">
          <button className="underline" onClick={() => open('sell')}>Vender en Vinted</button>
          <button className="text-stone-500 underline" onClick={() => setSheet('gone')}>Donar o tirar</button>
        </div>
      )}
      {st?.state === 'selling' && (
        <div className="space-y-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          <p>
            En venta desde el {fmtDate(st.since)} ({daysBetween(st.since, today)} días){st.asking != null && `, pides ${euros(st.asking)}`}.
            No sale en el armario ni en las propuestas.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button className={btnPrimary} onClick={() => open('sold', st.asking)}>Vendida</button>
            <button className={btnSecondary} onClick={share}>Copiar anuncio</button>
          </div>
          <div className="flex gap-4">
            <a className="underline" href={VINTED_URL} target="_blank" rel="noreferrer">Abrir Vinted</a>
            <button className="underline" onClick={() => open('sell', st.asking)}>Cambiar precio</button>
            <button className="ml-auto underline" onClick={() => setStatus(item.id, null)}>Volver al armario</button>
          </div>
          {msg && <p>{msg}</p>}
        </div>
      )}
      {st?.state === 'sold' && (
        <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-800">
          <span className="flex-1">Vendida el {fmtDate(st.sold_on ?? st.since)}{st.sold_price != null && ` por ${euros(st.sold_price)}`}.</span>
          <button className="underline" onClick={() => setStatus(item.id, { ...st, state: 'selling', sold_on: undefined, sold_price: undefined })}>Deshacer</button>
        </div>
      )}
      {st?.state === 'gone' && (
        <div className="flex items-center gap-3 rounded-2xl bg-stone-200/60 p-4 text-sm text-stone-700">
          <span className="flex-1">Retirada del armario el {fmtDate(st.since)}.</span>
          <button className="underline" onClick={() => setStatus(item.id, null)}>Recuperar</button>
        </div>
      )}

      <Sheet open={sheet === 'sell'} onClose={() => setSheet('')} title="Vender en Vinted">
        <div className="space-y-4 text-sm">
          <p className="text-stone-500">
            Sale del armario y de las propuestas mientras está a la venta. Te preparo el texto del anuncio y la foto; lo publicas tú en Vinted.
          </p>
          <label className="flex items-center gap-3">
            <span className="w-28 font-medium">Precio (opcional)</span>
            <input inputMode="decimal" className="w-28 rounded-full border border-stone-300 bg-stone-100 px-4 py-2" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="€" aria-label="Precio de venta" />
          </label>
          <button className={`${btnPrimary} w-full`} onClick={async () => {
            await setStatus(item.id, { ...(st?.state === 'selling' ? st : { state: 'selling', since: today }), asking: parseEuros(amount) })
            setSheet('')
            if (st?.state !== 'selling') void share()
          }}>
            {st?.state === 'selling' ? 'Guardar precio' : 'Poner en venta y copiar anuncio'}
          </button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'sold'} onClose={() => setSheet('')} title="¡Vendida!">
        <div className="space-y-4 text-sm">
          <label className="flex items-center gap-3">
            <span className="w-28 font-medium">Precio final</span>
            <input inputMode="decimal" className="w-28 rounded-full border border-stone-300 bg-stone-100 px-4 py-2" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="€" aria-label="Precio final" />
          </label>
          <button className={`${btnPrimary} w-full`} onClick={async () => {
            await setStatus(item.id, { ...(st ?? { since: today }), state: 'sold', sold_price: parseEuros(amount), sold_on: today })
            setSheet('')
          }}>Guardar en Vendidas</button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'gone'} onClose={() => setSheet('')} title="Donar o tirar">
        <div className="space-y-4 text-sm">
          <p className="text-stone-500">Sale del armario y de las propuestas. Se guarda en «Retiradas» con su historial y puedes recuperarla cuando quieras.</p>
          <button className={`${btnPrimary} w-full`} onClick={async () => { await setStatus(item.id, { state: 'gone', since: today }); setSheet('') }}>Retirar del armario</button>
        </div>
      </Sheet>
    </>
  )
}
