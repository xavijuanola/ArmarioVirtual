// The same garment saved twice: merging keeps one item with both histories.
import { expect, test } from '@playwright/test'

const A = '00000000-0000-4000-8000-0000000000c1' // product photo
const B = '00000000-0000-4000-8000-0000000000c2' // created from a mirror photo

test('merging two items moves wear history and outfits to the one kept', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.evaluate(async ({ A, B }) => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const img = new Blob([new Uint8Array([1])], { type: 'image/webp' })
    const item = (id: string, notes: string, worn: string) => ({
      id, images: { cutout: img, thumbnail: img }, category: 'bottom', subcategory: 'jeans', colors: [{ name: 'denim', hex: '#3e5f8a', neutral: true }],
      pattern: 'solid', formality: 2, seasons: ['winter'], warmth: 3, style_scores: {}, confidences: {}, user_edited_fields: [], notes,
      times_worn: 1, last_worn: worn, created_at: '2026-11-01T00:00:00.000Z',
    })
    const tx = db.transaction(['items', 'wearlogs', 'outfits'], 'readwrite')
    tx.objectStore('items').put(item(A, 'Talla 32', '2026-11-10'))
    tx.objectStore('items').put(item(B, 'Creada desde una foto del día.', '2026-11-20'))
    tx.objectStore('wearlogs').add({ item_ids: [A], date: '2026-11-10' })
    tx.objectStore('wearlogs').add({ item_ids: [B], date: '2026-11-20' })
    tx.objectStore('outfits').put({ id: 'o1', item_ids: [B], name: '', style: 'casual', occasion: '', source: 'generated', favorite: false, rating: 1, explanation: '', created_at: '2026-11-20T00:00:00.000Z' })
    await new Promise((r) => { tx.oncomplete = r })
  }, { A, B })

  await page.goto(`/#/item/${A}`)
  await page.reload()
  await page.getByRole('button', { name: /Fusionar con otra prenda/ }).click()
  await page.locator('button[title="jeans"]').click()
  await page.getByRole('button', { name: 'Fusionar y quedarme esta foto' }).click()
  await expect(page.getByText(/Puesta 2 veces · última: 2026-11-20/)).toBeVisible()

  const state = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const all = <T,>(s: string) => new Promise<T[]>((r) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result) })
    return { items: await all<{ id: string; notes: string }>('items'), logs: await all<{ item_ids: string[] }>('wearlogs'), outfits: await all<{ item_ids: string[] }>('outfits') }
  })
  expect(state.items).toEqual([expect.objectContaining({ id: A, notes: 'Talla 32' })])
  expect(state.logs.map((l) => l.item_ids)).toEqual([[A], [A]])
  expect(state.outfits[0].item_ids).toEqual([A])
  expect(errors).toEqual([])
})
