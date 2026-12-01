// "Para lavar" keeps an item out of the proposals; forgotten items get an outfit card of their own.
import { expect, test, type Page } from '@playwright/test'

const DAY = 86_400_000
const WARDROBE = [
  { id: 'a1', category: 'top', subcategory: 'shirt', hex: '#f8f8f5', name: 'white', worn: 2 },
  { id: 'a2', category: 'top', subcategory: 't-shirt', hex: '#8a8a8a', name: 'grey', worn: 1 },
  { id: 'a3', category: 'bottom', subcategory: 'chinos', hex: '#1f2a44', name: 'navy', worn: 1 },
  { id: 'a4', category: 'shoes', subcategory: 'sneakers', hex: '#f8f8f5', name: 'white', worn: 1 },
  { id: 'a5', category: 'top', subcategory: 'polo', hex: '#3e5f8a', name: 'denim', worn: null }, // never worn, added 100 days ago
]

async function seed(page: Page) {
  await page.evaluate(async ({ wardrobe, DAY }) => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const blob = (hex: string) => new Promise<Blob>((res) => {
      const c = document.createElement('canvas'); c.width = c.height = 64
      const g = c.getContext('2d')!; g.fillStyle = hex; g.fillRect(8, 8, 48, 48); c.toBlob((b) => res(b!), 'image/png')
    })
    const imgs = await Promise.all(wardrobe.map((w) => blob(w.hex)))
    const tx = db.transaction('items', 'readwrite')
    for (const [n, w] of wardrobe.entries()) {
      const img = imgs[n]
      tx.objectStore('items').put({
        id: `00000000-0000-4000-8000-0000000000${w.id}`, images: { cutout: img, thumbnail: img }, category: w.category, subcategory: w.subcategory,
        colors: [{ name: w.name, hex: w.hex, neutral: true }], pattern: 'solid', formality: 2, seasons: ['spring', 'summer', 'autumn', 'winter'],
        warmth: 2, style_scores: {}, confidences: {}, user_edited_fields: [], notes: '', times_worn: w.worn ? 1 : 0,
        last_worn: w.worn ? new Date(Date.now() - w.worn * DAY).toISOString().slice(0, 10) : null,
        created_at: new Date(Date.now() - 100 * DAY).toISOString(),
      })
    }
    await new Promise((r) => { tx.oncomplete = r })
  }, { wardrobe: WARDROBE, DAY })
}

const outfitItems = (page: Page) => page.evaluate(async () => {
  const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
  const all: { item_ids: string[]; created_at: string }[] = await new Promise((r) => {
    const q = db.transaction('outfits').objectStore('outfits').getAll(); q.onsuccess = () => r(q.result)
  })
  return all.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((o) => o.item_ids)
})

test('items in the wash are left out; forgotten ones are suggested', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await seed(page)
  await page.reload()

  // Forgotten polo: one card in the deck is built around it.
  await expect(page.getByRole('button', { name: 'Me gusta', exact: true })).toBeVisible()
  for (let i = 0; i < 6 && !(await page.getByText(/días que no te pones polo/).isVisible()); i++) {
    await page.getByRole('button', { name: 'No me gusta' }).click()
    await page.waitForTimeout(300)
  }
  await expect(page.getByText(/Hace 100 días que no te pones polo/)).toBeVisible()

  // Put the shirt in the wash.
  await page.goto('/#/wardrobe')
  await expect(page.getByText('Olvidadas (1)')).toBeVisible()
  await page.locator('a[href="#/item/00000000-0000-4000-8000-0000000000a1"]').click()
  await page.getByRole('button', { name: 'Para lavar', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Ya está limpia' })).toBeVisible()
  await page.goto('/#/wardrobe')
  await page.getByText('Para lavar (1)').click()
  await expect(page.locator('main a[href^="#/item/"]')).toHaveCount(1)

  // A fresh deck never proposes it (every disliked card is stored with its items).
  await page.goto('/#/')
  await page.reload()
  const before = await outfitItems(page)
  for (let i = 0; i < 6; i++) {
    if (!(await page.getByRole('button', { name: 'No me gusta' }).isVisible())) break
    await page.getByRole('button', { name: 'No me gusta' }).click()
    await page.waitForTimeout(300)
  }
  const after = (await outfitItems(page)).slice(before.length)
  expect(after.length).toBeGreaterThan(0)
  expect(after.flat()).not.toContain('00000000-0000-4000-8000-0000000000a1')

  // Washing machine done: back in the wardrobe.
  await page.goto('/#/wardrobe')
  await page.getByText('Para lavar (1)').click()
  await page.getByRole('button', { name: 'Lavadora hecha' }).click()
  await expect(page.getByText('Para lavar (0)')).toBeVisible()
  await expect(page.getByText('5 de 5 prendas')).toBeVisible()
  expect(errors).toEqual([])
})
