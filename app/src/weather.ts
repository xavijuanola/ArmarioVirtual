// Today's temperature from Open-Meteo (free, no key). Only a rounded location (~10 km) is sent; never photos.
import { useEffect, useState } from 'react'
import { todayISO } from './db'
import { getPrefs, setPrefs, usePrefs, type Place } from './prefs'

const CACHE = 'armario.weather'
const TIMEOUT_MS = 8000

export interface Forecast { date: string; lat: number; lon: number; min: number; max: number }

/** ~11 km: enough for the weather, not a home address. */
export const round = (v: number) => Math.round(v * 10) / 10

/** Temperature the outfit is chosen for: closer to the day's high (when one is out), not the night low. */
export const outfitTemperature = (f: Pick<Forecast, 'min' | 'max'>) => Math.round(0.6 * f.max + 0.4 * f.min)

async function getJson(url: string) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(url, { signal: ctrl.signal })
    if (!r.ok) throw new Error(`Error ${r.status}`)
    return await r.json()
  } finally {
    clearTimeout(timer)
  }
}

/** Look up a town by name (Open-Meteo geocoding). */
export async function findPlace(name: string): Promise<Place | null> {
  const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&format=json&name=${encodeURIComponent(name.trim())}`)
  const r = j.results?.[0]
  return r ? { name: r.name, lat: round(r.latitude), lon: round(r.longitude) } : null
}

/** The device's location, rounded. Asks the browser for permission. */
export function placeFromDevice(): Promise<Place> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Este navegador no da la ubicación'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ name: 'Tu zona', lat: round(p.coords.latitude), lon: round(p.coords.longitude) }),
      () => reject(new Error('Sin permiso de ubicación')),
      { maximumAge: 3_600_000, timeout: 15_000, enableHighAccuracy: false },
    )
  })
}

/** Today's min/max for the place, fetched at most once a day. */
export async function todayForecast(place: Place): Promise<Forecast> {
  const date = todayISO()
  try {
    const c: Forecast = JSON.parse(localStorage.getItem(CACHE) ?? 'null')
    if (c && c.date === date && c.lat === place.lat && c.lon === place.lon) return c
  } catch { /* refetch */ }
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`)
  const f: Forecast = { date, lat: place.lat, lon: place.lon, min: Math.round(j.daily.temperature_2m_min[0]), max: Math.round(j.daily.temperature_2m_max[0]) }
  localStorage.setItem(CACHE, JSON.stringify(f))
  return f
}

/** Today's forecast for the chosen place, or undefined (no place set, offline, still loading). */
export function useForecast(): Forecast | undefined {
  const { place } = usePrefs()
  const [f, setF] = useState<Forecast>()
  useEffect(() => {
    if (!place) return setF(undefined)
    let alive = true
    todayForecast(place).then((x) => alive && setF(x), () => alive && setF(undefined))
    return () => { alive = false }
  }, [place])
  return f
}

export const setPlace = (place: Place | null) => setPrefs({ place })
export const getPlace = () => getPrefs().place
