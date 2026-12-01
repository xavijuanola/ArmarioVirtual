import { afterEach, describe, expect, it, vi } from 'vitest'
import { FROM_PHOTO_NOTE, itemFromPhoto, mergedItem, newId, replaceId, type Item, type ProcessedItem } from './db'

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

describe('merging duplicates', () => {
  const base = (id: string, o: Partial<Item> = {}): Item => ({
    id, images: { cutout: new Blob([id]), thumbnail: new Blob([id]) }, category: 'bottom', subcategory: 'jeans',
    colors: [{ name: 'black', hex: '#111', neutral: true }], pattern: 'solid', formality: 2, seasons: ['winter'], warmth: 3,
    style_scores: {}, confidences: {}, user_edited_fields: [], notes: '', times_worn: 0, last_worn: null,
    created_at: '2026-11-01T00:00:00.000Z', ...o,
  })
  it('replaces ids without duplicates', () => {
    expect(replaceId(['a', 'b', 'c'], 'b', 'a')).toEqual(['a', 'c'])
    expect(replaceId(['x'], 'b', 'a')).toEqual(['x'])
  })
  it('keeps the survivor photo and the user corrections of both', () => {
    const fromPhoto = base('old', { notes: FROM_PHOTO_NOTE, colors: [{ name: 'navy', hex: '#1f2a44', neutral: true }], user_edited_fields: ['colors'] })
    const product = base('new', { created_at: '2026-11-20T00:00:00.000Z', notes: 'Talla 32' })
    const m = mergedItem(product, fromPhoto)
    expect(m.id).toBe('new')
    expect(m.images).toBe(product.images)
    expect(m.colors[0].name).toBe('navy') // corrected on the other one
    expect(m.user_edited_fields).toEqual(['colors'])
    expect(m.notes).toBe('Talla 32') // the "created from a photo" note goes away
    expect(m.created_at).toBe('2026-11-01T00:00:00.000Z')
  })
})
