// Stats and "Qué me falta" work offline from local data.
import { expect, test } from '@playwright/test'
import { BASIC, itemId, seedItems } from './seed'

test('stats and gap report', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await seedItems(page, BASIC)
  await page.goto(`/#/item/${itemId('a1')}`)
  await page.reload()
  await page.getByLabel('Precio de compra').fill('30')
  await page.getByLabel('Precio de compra').blur()
  await expect(page.getByText('30 € por puesta')).toBeVisible()

  await page.goto('/#/wardrobe')
  await page.getByRole('link', { name: 'Estadísticas' }).click()
  await expect(page.getByText('sin estrenar')).toBeVisible()
  await expect(page.getByText(/Has apuntado 30 € en 1 prenda/)).toBeVisible()

  await page.goto('/#/huecos')
  await expect(page.getByRole('heading', { name: 'Casual' })).toBeVisible()
  // The seeded wardrobe has a single pair of shoes: more shoes or tops are what add outfits.
  await expect(page.getByText(/Lo que más te sumaría: .* \+\d+ conjuntos?/).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('"¿por qué no?" stores the reason of a dislike', async ({ page }) => {
  await page.goto('/')
  await seedItems(page, BASIC)
  await page.reload()
  await page.getByRole('button', { name: 'No me gusta' }).click()
  await page.getByRole('button', { name: 'Una prenda' }).click()
  await page.getByRole('button', { name: 'Zapatillas' }).click()
  await expect(page.getByText('Apuntado. Lo tendré en cuenta en las próximas.')).toBeVisible()
  const saved = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    return new Promise<{ rating: number; reason: string; reason_item: string }[]>((r) => { const q = db.transaction('outfits').objectStore('outfits').getAll(); q.onsuccess = () => r(q.result) })
  })
  expect(saved).toEqual([expect.objectContaining({ rating: -1, reason: 'item', reason_item: itemId('a4') })])
})
