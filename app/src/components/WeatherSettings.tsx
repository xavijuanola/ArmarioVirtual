import { useState } from 'react'
import { usePrefs } from '../prefs'
import { findPlace, outfitTemperature, placeFromDevice, setPlace, useForecast } from '../weather'
import { btnSecondary } from './ui'

/** Where to take today's temperature from (Open-Meteo). */
export default function WeatherSettings() {
  const { place } = usePrefs()
  const forecast = useForecast()
  const [name, setName] = useState('')
  const [msg, setMsg] = useState('')
  const run = async (f: () => Promise<unknown>) => {
    setMsg('Buscando…')
    try { await f(); setMsg('') } catch (e) { setMsg((e as Error).message || 'No se pudo') }
  }
  return (
    <section className="space-y-3 rounded-3xl bg-white p-5 text-sm">
      <h2 className="font-medium">Tiempo</h2>
      <p className="text-xs text-stone-500">
        Las propuestas de «Hoy» usan la temperatura del día. Se pide a Open-Meteo solo con la ubicación redondeada (unos 10 km); nunca se envían fotos.
      </p>
      {place ? (
        <div className="flex items-center gap-3">
          <span className="flex-1">
            {place.name}{forecast && `: hoy ${forecast.min}–${forecast.max} °C (propuestas para ${outfitTemperature(forecast)} °C)`}
          </span>
          <button className="text-stone-500 underline" onClick={() => setPlace(null)}>Quitar</button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <input className="min-w-0 flex-1 rounded-full border border-stone-300 bg-stone-100 px-4 py-2" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ciudad o pueblo" aria-label="Ciudad" />
            <button className={btnSecondary} disabled={!name.trim()} onClick={() => run(async () => {
              const p = await findPlace(name)
              if (!p) throw new Error('No encuentro ese sitio')
              setPlace(p)
            })}>Buscar</button>
          </div>
          <button className="underline" onClick={() => run(async () => setPlace(await placeFromDevice()))}>Usar mi ubicación</button>
        </>
      )}
      {msg && <p className="text-stone-500">{msg}</p>}
    </section>
  )
}
