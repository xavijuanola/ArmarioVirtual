// With the PC processor stopped and the browser offline, every feature except processing photos and
// LLM explanations must work: the app shell comes from the service worker, data from IndexedDB.
import { expect, test, type Page } from '@playwright/test'

const UNREACHABLE_PC = 'http://localhost:8798' // nothing listens here

// A small hand-built wardrobe, drawn in the browser and written straight into IndexedDB.
const WARDROBE = [
  { key: 'shirt', category: 'top', subcategory: 'shirt', color: ['white', '#f8f8f5', true], formality: 3, warmth: 2 },
  { key: 'tee', category: 'top', subcategory: 't-shirt', color: ['grey', '#8a8a8a', true], formality: 2, warmth: 1 },
  { key: 'chinos', category: 'bottom', subcategory: 'chinos', color: ['navy', '#1f2a44', true], formality: 3, warmth: 2 },
  { key: 'jeans', category: 'bottom', subcategory: 'jeans', color: ['denim', '#3e5f8a', true], formality: 2, warmth: 3 },
  { key: 'loafers', category: 'shoes', subcategory: 'loafers', color: ['brown', '#6b4423', true], formality: 3, warmth: 2 },
  { key: 'sneakers', category: 'shoes', subcategory: 'sneakers', color: ['white', '#f8f8f5', true], formality: 2, warmth: 2 },
  { key: 'sweater', category: 'knitwear', subcategory: 'sweater', color: ['burgundy', '#6d1a2b', false], formality: 3, warmth: 4 },
]

async function seed(page: Page) {
  await page.evaluate(async ({ wardrobe, pc }) => {
    const blob = (hex: string) => new Promise<Blob>((res) => {
      const c = document.createElement('canvas')
      c.width = c.height = 128
      const g = c.getContext('2d')!
      g.fillStyle = hex
      g.fillRect(24, 16, 80, 96)
      c.toBlob((b) => res(b!), 'image/png')
    })
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    const records = await Promise.all(wardrobe.map(async (w, n) => {
      const img = await blob(w.color[1] as string)
      return {
        id: `00000000-0000-4000-8000-00000000000${n}`, images: { cutout: img, thumbnail: img },
        category: w.category, subcategory: w.subcategory,
        colors: [{ name: w.color[0], hex: w.color[1], neutral: w.color[2] }], pattern: 'solid',
        formality: w.formality, seasons: ['spring', 'summer', 'autumn', 'winter'], warmth: w.warmth,
        style_scores: {}, confidences: {}, user_edited_fields: [], notes: '', times_worn: 0, last_worn: null,
        created_at: new Date(Date.now() - n * 1000).toISOString(),
      }
    }))
    const tx = db.transaction('items', 'readwrite')
    records.forEach((r) => tx.objectStore('items').put(r))
    await new Promise((r) => { tx.oncomplete = r })
    localStorage.setItem('armario.processor', JSON.stringify({ url: pc, token: '' }))
  }, { wardrobe: WARDROBE, pc: UNREACHABLE_PC })
}

const countOf = (page: Page, store: string) => page.evaluate(async (store) => {
  const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
  return new Promise<number>((r) => { const q = db.transaction(store).objectStore(store).count(); q.onsuccess = () => r(q.result) })
}, store)

const pngFile = (name: string) => ({
  name, mimeType: 'image/png',
  // 1x1 PNG
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
})

test('everything but processing and /explain works offline', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  // First visit online: the service worker installs and precaches the app.
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await seed(page)

  // Now offline, PC unreachable. Reload: the shell must come from the service worker.
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Me lo pongo hoy' })).toBeVisible()
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  expect(await page.evaluate(() => fetch('/favicon-probe').then(() => 'online', () => 'offline'))).toBe('offline')

  // Generator deck: like one, wear the next.
  await expect(page.getByRole('button', { name: 'Me gusta', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Me gusta', exact: true }).click()
  await expect.poll(() => countOf(page, 'outfits')).toBe(1)
  await page.getByRole('button', { name: 'Me lo pongo hoy' }).click()
  await expect.poll(() => countOf(page, 'wearlogs')).toBe(1)

  // Wardrobe: grid, style filter, item edit.
  await page.goto('/#/wardrobe')
  await expect(page.getByText('7 de 7 prendas')).toBeVisible()
  await page.getByRole('button', { name: 'Filtros' }).click()
  await page.locator('select[aria-label=Estilo]').selectOption('deportivo')
  await page.getByRole('button', { name: 'Listo' }).click()
  await expect(page.getByText(/de 7 prendas/)).not.toHaveText('7 de 7 prendas')
  await page.getByRole('button', { name: 'Filtros (1)' }).click()
  await page.locator('select[aria-label=Estilo]').selectOption('')
  await page.getByRole('button', { name: 'Listo' }).click()
  await page.locator('a[href^="#/item/"]').first().click()
  await page.getByPlaceholder('Marca, talla, cómo queda…').fill('Mi favorita')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByText('7 de 7 prendas')).toBeVisible()

  // Manual builder.
  await page.goto('/#/outfits/new')
  for (const [slot, title] of [['Arriba', 'Camisa'], ['Abajo', 'Chinos'], ['Calzado', 'Mocasines']]) {
    await page.getByRole('button', { name: new RegExp('^' + slot) }).first().click()
    await page.locator(`button[title="${title}"]`).click()
  }
  await expect(page.getByText(/Colores neutros/)).toBeVisible()
  await page.getByRole('button', { name: 'Guardar outfit' }).click()
  await expect(page.getByText('Todos (3)')).toBeVisible() // liked + worn today (both saved) + this one

  // Does this match?
  await page.goto('/#/outfits/match')
  await page.locator('button[title="Vaqueros"]').click()
  await page.locator('button[title="Zapatillas"]').click()
  await expect(page.locator('.rounded-full.border-4')).toHaveText(/\d+/)

  // History (wear log).
  await page.goto('/#/history')
  await expect(page.locator('main').getByText(/^\w+, \d+ \w+/)).toHaveCount(1)

  // Export works offline.
  await page.goto('/#/settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar .zip' }).click()
  expect((await download).suggestedFilename()).toMatch(/^armario-.*\.zip$/)

  // Processing needs the PC: photos wait in the queue.
  await page.goto('/#/add')
  await page.locator('input[type=file][multiple]').setInputFiles(pngFile('new.png'))
  await expect(page.getByText('En cola')).toBeVisible()
  await expect(page.getByText(/PC no disponible/)).toBeVisible()
  await page.goto('/#/history')
  await page.locator('main input[type=file]').setInputFiles(pngFile('mirror.png'))
  await expect(page.getByText('Esperando al PC para reconocer las prendas')).toBeVisible()

  expect(errors).toEqual([])
})
