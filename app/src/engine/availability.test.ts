import { describe, expect, it } from 'vitest'
import { forgotten, idleDays, inLaundry } from './availability'

const item = (id: string, o: { laundry_since?: string | null; last_worn?: string | null; created_at?: string }) =>
  ({ id, laundry_since: o.laundry_since ?? null, last_worn: o.last_worn ?? null, created_at: o.created_at ?? '2026-01-01T09:00:00.000Z' })

describe('laundry', () => {
  it('keeps an item out for a few days, then it comes back by itself', () => {
    const it = item('a', { laundry_since: '2026-12-01' })
    expect(inLaundry(it, '2026-12-01', 4)).toBe(true)
    expect(inLaundry(it, '2026-12-04', 4)).toBe(true)
    expect(inLaundry(it, '2026-12-05', 4)).toBe(false)
    expect(inLaundry(item('b', {}), '2026-12-01')).toBe(false)
  })
})

describe('forgotten', () => {
  it('lists items idle for long enough, longest first, never ones in the wash', () => {
    const today = '2026-12-01'
    const items = [
      item('recent', { last_worn: '2026-11-20' }),
      item('old', { last_worn: '2026-09-01' }),
      item('never', { created_at: '2026-06-01T10:00:00.000Z' }), // never worn, added long ago
      item('new', { created_at: '2026-11-28T10:00:00.000Z' }), // never worn but just added
      item('washing', { last_worn: '2026-08-01', laundry_since: '2026-11-30' }),
    ]
    expect(forgotten(items, today, 45).map((i) => i.id)).toEqual(['never', 'old'])
    expect(idleDays(items[1], today)).toBe(91)
  })
})
