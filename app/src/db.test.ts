import { afterEach, describe, expect, it, vi } from 'vitest'
import { FROM_PHOTO_NOTE, itemFromPhoto, newId, type ProcessedItem } from './db'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('newId', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns a v4 UUID in a secure context', () => {
    expect(newId()).toMatch(V4)
  })

  it('falls back to getRandomValues when randomUUID is unavailable', () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    const ids = new Set(Array.from({ length: 100 }, newId))
    expect(ids.size).toBe(100)
    for (const id of ids) expect(id).toMatch(V4)
  })
})

describe('itemFromPhoto', () => {
  it('keeps every prediction editable and notes where the item came from', () => {
    const img = new Blob(['x'])
    const p: ProcessedItem = {
      images: { cutout: img, thumbnail: img },
      attributes: { category: 'shoes', subcategory: 'sneakers', colors: [{ name: 'white', hex: '#fff', neutral: true }],
        pattern: 'solid', formality: 2, seasons: ['summer'], warmth: 2, notes: '' },
      style_scores: { casual: 0.3 }, confidences: { category: 0.8 },
    }
    const it = itemFromPhoto('id-1', p, '2026-12-01T10:00:00.000Z')
    expect(it).toMatchObject({ id: 'id-1', category: 'shoes', subcategory: 'sneakers', user_edited_fields: [],
      notes: FROM_PHOTO_NOTE, times_worn: 0, last_worn: null, style_scores: { casual: 0.3 } })
  })
})
