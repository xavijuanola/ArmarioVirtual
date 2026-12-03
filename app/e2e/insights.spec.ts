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

test('today uses the temperature from the forecast', async ({ page }) => {
  await page.route('https://geocoding-api.open-meteo.com/**', (r) => r.fulfill({ json: { results: [{ name: 'Girona', latitude: 41.98, longitude: 2.82 }] } }))
  let asked = ''
  await page.route('https://api.open-meteo.com/**', (r) => {
    asked = r.request().url()
    return r.fulfill({ json: { daily: { temperature_2m_min: [6.2], temperature_2m_max: [13.4] } } })
  })
  await page.goto('/')
  await seedItems(page, BASIC)
  await page.goto('/#/settings')
  await page.reload()
  await page.getByLabel('Ciudad').fill('Girona')
  await page.getByRole('button', { name: 'Buscar' }).click()
  await expect(page.getByText('Girona: hoy 6–13 °C (propuestas para 10 °C)')).toBeVisible()
  expect(asked).toMatch(/latitude=42&longitude=2\.8&/)
  await page.goto('/')
  await expect(page.getByText('6–13 °C')).toBeVisible()
  await page.getByRole('button', { name: 'Ajustar propuestas' }).click()
  await expect(page.getByText('10 °C según el tiempo de hoy')).toBeVisible()
})

test('try-on: body photo in Ajustes, then an item on me', async ({ page }) => {
  const PC = 'http://pc.test'
  let sent: string[] = []
  await page.route(`${PC}/**`, async (r) => {
    const url = r.request().url()
    if (url.endsWith('/health')) return r.fulfill({ json: { status: 'ok', token_required: false, token_ok: true, user: 'xavi', models_loaded: {}, stored_embeddings: 0 } })
    if (url.endsWith('/tryon')) {
      sent = (r.request().postDataBuffer()?.toString('latin1') ?? '').match(/Content-Disposition: form-data; name="(\w+)"/g) ?? []
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
      return r.fulfill({ json: { image_jpeg: png, timings_ms: { total: 1 } } })
    }
    return r.fulfill({ status: 404, json: { detail: 'not found' } })
  })
  await page.goto('/')
  await seedItems(page, BASIC)
  await page.goto('/#/settings')
  await page.reload()
  await page.getByPlaceholder(/ts\.net/).fill(PC)
  await page.getByRole('button', { name: 'Guardar y comprobar' }).click()
  await expect(page.getByText(/^Conectado como/)).toBeVisible()
  const photo = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 600
    const g = c.getContext('2d')!; g.fillStyle = '#ddd'; g.fillRect(0, 0, 300, 600); g.fillStyle = '#345'; g.fillRect(100, 100, 100, 400)
    return c.toDataURL('image/jpeg').split(',')[1]
  }), 'base64')
  await page.locator('#probador input[type=file]').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: photo })
  await expect(page.getByAltText('Tu foto para el probador')).toBeVisible()

  await page.goto(`/#/item/${itemId('a1')}`)
  await page.getByRole('button', { name: 'Pruébatela' }).click()
  await expect(page.getByRole('button', { name: 'Guardar imagen' })).toBeVisible()
  expect(sent.map((x) => x.split('name=')[1])).toEqual(['"person"', '"garments"', '"categories"'])
})
