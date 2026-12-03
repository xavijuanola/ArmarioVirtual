// Write a small wardrobe straight into IndexedDB (reload the page afterwards: Dexie caches live queries).
import type { Page } from '@playwright/test'

export interface SeedItem { id: string; category: string; subcategory: string; hex: string; name: string; worn: number | null; formality?: number }
export const itemId = (short: string) => `00000000-0000-4000-8000-0000000000${short}`

export async function seedItems(page: Page, wardrobe: SeedItem[]) {
  await page.evaluate(async ({ wardrobe, DAY }) => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const blob = (hex: string) => new Promise<Blob>((res) => {
      const c = document.createElement('canvas'); c.width = c.height = 64
      const g = c.getContext('2d')!; g.fillStyle = hex; g.fillRect(8, 8, 48, 48); c.toBlob((b) => res(b!), 'image/png')
    })
    const imgs = await Promise.all(wardrobe.map((w) => blob(w.hex)))
    const tx = db.transaction('items', 'readwrite')
    for (const [n, w] of wardrobe.entries()) {
      tx.objectStore('items').put({
        id: `00000000-0000-4000-8000-0000000000${w.id}`, images: { cutout: imgs[n], thumbnail: imgs[n] }, category: w.category, subcategory: w.subcategory,
        colors: [{ name: w.name, hex: w.hex, neutral: true }], pattern: 'solid', formality: w.formality ?? 2, seasons: ['spring', 'summer', 'autumn', 'winter'],
        warmth: 2, style_scores: {}, confidences: {}, user_edited_fields: [], notes: '', times_worn: w.worn ? 1 : 0,
        last_worn: w.worn ? new Date(Date.now() - w.worn * DAY).toISOString().slice(0, 10) : null,
        created_at: new Date(Date.now() - 100 * DAY).toISOString(),
      })
    }
    await new Promise((r) => { tx.oncomplete = r })
  }, { wardrobe, DAY: 86_400_000 })
}

export const BASIC: SeedItem[] = [
  { id: 'a1', category: 'top', subcategory: 'shirt', hex: '#f8f8f5', name: 'white', worn: 2 },
  { id: 'a2', category: 'top', subcategory: 't-shirt', hex: '#8a8a8a', name: 'grey', worn: 1 },
  { id: 'a3', category: 'bottom', subcategory: 'chinos', hex: '#1f2a44', name: 'navy', worn: 1 },
  { id: 'a4', category: 'shoes', subcategory: 'sneakers', hex: '#f8f8f5', name: 'white', worn: 1 },
  { id: 'a5', category: 'top', subcategory: 'polo', hex: '#3e5f8a', name: 'denim', worn: null },
]
