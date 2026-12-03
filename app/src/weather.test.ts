import { afterEach, describe, expect, it, vi } from 'vitest'
import { findPlace, outfitTemperature, round } from './weather'

afterEach(() => vi.unstubAllGlobals())

describe('weather', () => {
  it('rounds the location to about 10 km', () => {
    expect(round(41.38879)).toBe(41.4)
    expect(round(2.15899)).toBe(2.2)
  })

  it('chooses clothes for a temperature closer to the high', () => {
    expect(outfitTemperature({ min: 10, max: 20 })).toBe(16)
  })

  it('sends only the typed name to the geocoder and keeps a rounded position', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ results: [{ name: 'Girona', latitude: 41.98311, longitude: 2.82493 }] })))
    vi.stubGlobal('fetch', fetch)
    expect(await findPlace(' Girona ')).toEqual({ name: 'Girona', lat: 42, lon: 2.8 })
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/geocoding-api\.open-meteo\.com.*name=Girona$/)
  })
})
