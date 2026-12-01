// Mirror photo review: a recognized item and a garment the wardrobe does not have yet (proposed as new).
import { expect, test } from '@playwright/test'

const KNOWN = '00000000-0000-4000-8000-000000000001'
const NEW = '00000000-0000-4000-8000-0000000000a1'
const ENTRY = '00000000-0000-4000-8000-0000000000e1'

test('a garment first seen in a mirror photo is created when the day is saved', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.evaluate(async ({ known, fresh, entry }) => {
    const blob = (hex: string) => new Promise<Blob>((res) => {
      const c = document.createElement('canvas')
      c.width = c.height = 64
      const g = c.getContext('2d')!
      g.fillStyle = hex
      g.fillRect(8, 8, 48, 48)
      c.toBlob((b) => res(b!), 'image/png')
    })
    const navy = await blob('#1f2a44')
    const green = await blob('#3a7d44')
    const attrs = { pattern: 'solid', formality: 2, seasons: ['spring'], warmth: 2 }
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const tx = db.transaction(['items', 'queue'], 'readwrite')
    tx.objectStore('items').put({
      id: known, images: { cutout: navy, thumbnail: navy }, category: 'bottom', subcategory: 'chinos',
      colors: [{ name: 'navy', hex: '#1f2a44', neutral: true }], ...attrs, style_scores: {}, confidences: {},
      user_edited_fields: [], notes: '', times_worn: 0, last_worn: null, created_at: new Date().toISOString(),
    })
    tx.objectStore('queue').put({
      id: entry, kind: 'wear', photo: navy, status: 'review', date: '2026-11-30', created_at: new Date().toISOString(),
      wear: {
        photo: navy,
        regions: [
          { region: 'upper', crop: green, candidates: [], proposal: { id: fresh, item: {
            images: { cutout: green, thumbnail: green },
            attributes: { category: 'top', subcategory: 'shirt', colors: [{ name: 'green', hex: '#3a7d44', neutral: false }], ...attrs, notes: '' },
            style_scores: { casual: 0.2 }, confidences: {},
          } } },
          { region: 'lower', crop: navy, candidates: [{ item_id: known, similarity: 0.8 }] },
        ],
      },
    })
    await new Promise((r) => { tx.oncomplete = r })
  }, { known: KNOWN, fresh: NEW, entry: ENTRY })

  await page.goto(`/#/wear/${ENTRY}`)
  await expect(page.getByText('Nueva: Camisa')).toBeVisible()
  await page.getByRole('button', { name: 'Guardar el día (2)' }).click()
  await expect(page).toHaveURL(/#\/history$/)

  const saved = await page.evaluate(async ({ fresh, known }) => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const get = <T,>(store: string, key?: IDBValidKey) => new Promise<T>((r) => {
      const s = db.transaction(store).objectStore(store)
      const q = key === undefined ? s.getAll() : s.get(key)
      q.onsuccess = () => r(q.result as T)
    })
    const item = await get<{ subcategory: string; times_worn: number; last_worn: string; notes: string }>('items', fresh)
    const logs = await get<{ item_ids: string[]; date: string }[]>('wearlogs')
    return { item, logs, knownWorn: (await get<{ times_worn: number }>('items', known)).times_worn, queue: (await get<unknown[]>('queue')).length }
  }, { fresh: NEW, known: KNOWN })
  expect(saved.item).toMatchObject({ subcategory: 'shirt', times_worn: 1, last_worn: '2026-11-30' })
  expect(saved.item.notes).toMatch(/foto del día/)
  expect(saved.logs).toEqual([expect.objectContaining({ date: '2026-11-30', item_ids: expect.arrayContaining([NEW, KNOWN]) })])
  expect(saved.knownWorn).toBe(1)
  expect(saved.queue).toBe(0)
  expect(errors).toEqual([])
})
