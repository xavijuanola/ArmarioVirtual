import { describe, expect, it } from 'vitest'
import { forgotten, idleDays, inLaundry, reviewOrder } from './availability'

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

describe('reviewOrder', () => {
  it('puts the longest unworn first and skips items answered recently', () => {
    const today = '2026-12-01'
    const items = [
      item('worn', { last_worn: '2026-11-28' }),
      item('never', { created_at: '2026-03-01T10:00:00Z' }),
      item('old', { last_worn: '2026-06-01' }),
      item('kept', { last_worn: '2026-01-01' }),
      item('unsure', { last_worn: '2026-02-01' }),
    ]
    const answers = { kept: { a: 'keep' as const, d: '2026-11-01' }, unsure: { a: 'unsure' as const, d: '2026-11-01' } }
    const order = reviewOrder(items, answers, today, { keep: 90, unsure: 21 }).map((i) => i.id)
    expect(order).toEqual(['unsure', 'never', 'old', 'worn'])
  })
})
