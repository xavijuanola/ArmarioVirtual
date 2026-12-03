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
  await expect(page.getByText(/Lo que más te sumaría: .* \+\d+ conjuntos/).first()).toBeVisible()
  expect(errors).toEqual([])
})
