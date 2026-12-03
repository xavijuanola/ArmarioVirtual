import { describe, expect, it } from 'vitest'
import { snapshotToZip, zipToSnapshot, type Snapshot } from './backup'
import type { Item } from './db'

const item = (id: string): Item => ({
  id,
  images: {
    cutout: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
    thumbnail: new Blob([new Uint8Array([4, 5])], { type: 'image/webp' }),
  },
  category: 'top',
  subcategory: 'shirt',
  colors: [{ name: 'navy', hex: '#1f2a44', neutral: true }],
  pattern: 'solid',
  formality: 3,
  seasons: ['spring', 'autumn'],
  warmth: 2,
  style_scores: {},
  confidences: {},
  user_edited_fields: ['category'],
  notes: 'camisa azul',
  times_worn: 1,
  last_worn: '2026-11-01',
  created_at: '2026-11-30T10:00:00.000Z',
})

describe('backup zip', () => {
  it('round-trips items, images, outfits and wear logs', async () => {
    const snap: Snapshot = {
      items: [item('a'), item('b')],
      outfits: [
        {
          id: 'o1', item_ids: ['a', 'b'], name: 'Lunes', style: 'casual', occasion: '',
          source: 'manual', favorite: true, rating: 1, explanation: '', created_at: '2026-11-30',
        },
      ],
      wearlogs: [{ id: 1, item_ids: ['a'], date: '2026-11-29' }],
    }
    const back = zipToSnapshot(await snapshotToZip(snap))
    expect(back.outfits).toEqual(snap.outfits)
    expect(back.wearlogs).toEqual(snap.wearlogs)
    expect(back.items).toHaveLength(2)
    const { images, ...rest } = back.items[0]
    const { images: _orig, ...origRest } = snap.items[0]
    expect(rest).toEqual(origRest)
    expect(images.cutout.type).toBe('image/jpeg')
    expect(images.thumbnail.type).toBe('image/webp')
    expect([...new Uint8Array(await images.cutout.arrayBuffer())]).toEqual([1, 2, 3])
  })

  it('round-trips wear-log photos and settings', async () => {
    const photo = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/webp' })
    const snap: Snapshot = {
      items: [item('a')],
      outfits: [],
      wearlogs: [{ id: 1, item_ids: ['a'], date: '2026-11-29', photo }, { id: 2, item_ids: ['a'], date: '2026-11-30' }],
      prefs: { styles: [], recencyDays: 5 },
    }
    const back = zipToSnapshot(await snapshotToZip(snap))
    expect(back.wearlogs[1]).toEqual(snap.wearlogs[1])
    expect(back.wearlogs[0].photo!.type).toBe('image/webp')
    expect([...new Uint8Array(await back.wearlogs[0].photo!.arrayBuffer())]).toEqual([9, 8, 7])
    expect(back.prefs).toEqual({ styles: [], recencyDays: 5 })
  })

  it('round-trips the try-on body photo and leaves it out when there is none', async () => {
    const body = new Blob([new Uint8Array([5, 5, 5])], { type: 'image/jpeg' })
    const back = zipToSnapshot(await snapshotToZip({ items: [], outfits: [], wearlogs: [], body }))
    expect(back.body!.type).toBe('image/jpeg')
    expect([...new Uint8Array(await back.body!.arrayBuffer())]).toEqual([5, 5, 5])
    expect(zipToSnapshot(await snapshotToZip({ items: [], outfits: [], wearlogs: [] })).body).toBeUndefined()
  })

  it('rejects zips that are not Armario backups', async () => {
    const { zipSync, strToU8 } = await import('fflate')
    expect(() => zipToSnapshot(zipSync({ 'data.json': strToU8('{"format":"x"}') }))).toThrow()
  })
})
