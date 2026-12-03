// Selling on Vinted and the wardrobe review: items leave the wardrobe without being deleted.
import { expect, test } from '@playwright/test'
import { BASIC, itemId, seedItems } from './seed'

test('an item put on sale leaves the wardrobe, then is sold', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await seedItems(page, BASIC)
  await page.goto(`/#/item/${itemId('a5')}`)
  await page.reload()

  await page.getByRole('button', { name: 'Vender en Vinted' }).click()
  await page.getByLabel('Precio de venta').fill('15')
  await page.getByRole('button', { name: 'Poner en venta y copiar anuncio' }).click()
  await expect(page.getByText(/En venta desde el .*, pides 15 €/)).toBeVisible()

  await page.goto('/#/wardrobe')
  await expect(page.getByText('4 de 4 prendas')).toBeVisible()
  await page.getByRole('button', { name: 'En venta (1)' }).click()
  await page.getByRole('link', { name: 'Polo' }).click()
  await page.getByRole('button', { name: 'Vendida' }).click()
  await page.getByLabel('Precio final').fill('12,5')
  await page.getByRole('button', { name: 'Guardar en Vendidas' }).click()
  await expect(page.getByText(/Vendida el .* por 12,5 €/)).toBeVisible()

  await page.goto('/#/wardrobe')
  await page.getByRole('button', { name: 'Vendidas (1)' }).click()
  await expect(page.getByText('Has ganado 12,5 € con 1 prenda.')).toBeVisible()
  expect(errors).toEqual([])
})

test('wardrobe review: keep, not sure, give away', async ({ page }) => {
  await page.goto('/')
  await seedItems(page, BASIC)
  await page.goto('/#/repaso')
  await page.reload()
  // Never-worn polo comes first.
  await expect(page.getByRole('heading', { name: 'Polo' })).toBeVisible()
  await page.getByRole('button', { name: 'Fuera' }).click()
  await page.getByRole('button', { name: 'Donar o tirar' }).click()
  await page.getByRole('button', { name: 'Me la quedo' }).click()
  await page.getByRole('button', { name: 'No sé' }).click()
  await page.getByRole('button', { name: 'Me la quedo' }).click()
  await page.getByRole('button', { name: 'Me la quedo' }).click()
  await expect(page.getByText('Te quedas 3, dudas con 1 y sacas 1.')).toBeVisible()
  await page.goto('/#/wardrobe')
  await expect(page.getByRole('button', { name: 'Retiradas (1)' })).toBeVisible()
})
