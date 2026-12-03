// Upload queue against the real processor: photo queued while the PC is off, processed once it is up.
import { expect, test } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const PROCESSOR_PORT = 8799
const PROCESSOR_URL = `http://localhost:${PROCESSOR_PORT}`
const TOKEN = 'e2e-token'
const processorDir = resolve(import.meta.dirname, '../../processor')

let proc: ChildProcess | undefined
let dataDir: string

async function startProcessor() {
  proc = spawn('uv', ['run', 'uvicorn', 'armario_processor.main:create_app', '--factory', '--port', String(PROCESSOR_PORT)], {
    cwd: processorDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ARMARIO_DATA_DIR: dataDir, // throwaway embeddings db
      HF_HOME: join(processorDir, 'data/models/hf'), // reuse downloaded weights
      U2NET_HOME: join(processorDir, 'data/models/rembg'),
      ARMARIO_TOKEN: TOKEN,
      ARMARIO_ALLOWED_ORIGINS: 'http://localhost:4174',
    },
  })
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${PROCESSOR_URL}/health`)).ok) return
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('processor did not start')
}

test.beforeAll(() => { dataDir = mkdtempSync(join(tmpdir(), 'armario-e2e-')) })
test.afterAll(() => { proc?.kill(); rmSync(dataDir, { recursive: true, force: true }) })

test('photo waits in the queue while the PC is off, then is processed and reviewed', async ({ page }) => {
  await page.goto('/#/settings')
  await page.getByPlaceholder(/ts\.net/).fill(PROCESSOR_URL)
  await page.locator('input[type=password]').fill(TOKEN)
  await page.getByRole('button', { name: 'Guardar y comprobar' }).click()
  await expect(page.getByText('PC no disponible')).toBeVisible()

  // A synthetic "garment": navy rectangle on a light background, drawn in the browser.
  const jpeg = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1600
    c.height = 1200
    const g = c.getContext('2d')!
    g.fillStyle = '#e1e1dc'
    g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = '#1e2a46'
    g.fillRect(500, 250, 600, 750)
    return c.toDataURL('image/jpeg', 0.92).split(',')[1]
  })

  await page.goto('/#/add')
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'shirt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg, 'base64') })
  await expect(page.getByText('En cola')).toBeVisible()
  await expect(page.getByText(/PC no disponible/)).toBeVisible()

  await startProcessor()
  await page.getByRole('button', { name: 'Reintentar ahora' }).click()
  await page.getByRole('button', { name: /Revisar 1 prenda/ }).click({ timeout: 60_000 })

  await expect(page.getByText(/^Detectado:/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Azul marino' })).toHaveClass(/ring-2/) // color from k-means
  await page.getByRole('button', { name: 'Guardar' }).click()

  await page.goto('/#/wardrobe')
  await expect(page.locator('main img')).toHaveCount(1)
  const item = await page.evaluate(async () => {
    const req = indexedDB.open('armario')
    const db: IDBDatabase = await new Promise((r) => { req.onsuccess = () => r(req.result) })
    const all: any[] = await new Promise((r) => {
      const q = db.transaction('items').objectStore('items').getAll()
      q.onsuccess = () => r(q.result)
    })
    return { n: all.length, type: all[0].images.cutout.type, edited: all[0].user_edited_fields, colors: all[0].colors }
  })
  expect(item).toMatchObject({ n: 1, type: 'image/webp', edited: [] })
  expect(item.colors[0].name).toBe('navy')
})

test('a phone that lost its data restores the backup stored on the PC', async ({ page }) => {
  if (!proc) await startProcessor()
  page.on('dialog', (d) => d.accept())
  await page.goto('/')
  const idb = (op: 'seed' | 'wipe' | 'count') => page.evaluate(async (op) => {
    const db: IDBDatabase = await new Promise((r) => { const q = indexedDB.open('armario'); q.onsuccess = () => r(q.result) })
    const store = db.transaction('items', op === 'count' ? 'readonly' : 'readwrite').objectStore('items')
    const img = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })
    const q: IDBRequest = op === 'count' ? store.count() : op === 'wipe' ? store.clear() : store.put({
      id: '00000000-0000-4000-8000-0000000000b1', images: { cutout: img, thumbnail: img }, category: 'top', subcategory: 'shirt',
      colors: [], pattern: 'solid', formality: 3, seasons: [], warmth: 2, style_scores: {}, confidences: {},
      user_edited_fields: [], notes: '', times_worn: 0, last_worn: null, created_at: new Date().toISOString(),
    })
    return new Promise<number>((r) => { q.onsuccess = () => r(op === 'count' ? q.result : 0) })
  }, op)
  await idb('seed')

  // Connecting pushes the first automatic backup.
  await page.goto('/#/settings')
  await page.reload()
  await page.getByPlaceholder(/ts\.net/).fill(PROCESSOR_URL)
  await page.locator('input[type=password]').fill(TOKEN)
  await page.getByRole('button', { name: 'Guardar y comprobar' }).click()
  await expect(page.getByText(/Última: /)).toBeVisible({ timeout: 30_000 })

  await idb('wipe')
  await page.reload()
  await page.getByRole('button', { name: 'Restaurar desde el PC' }).click()
  await expect(page.getByText('1 prendas · 0 outfits · 0 días')).toBeVisible()
  await page.getByRole('button', { name: 'Restaurar', exact: true }).click()
  await expect(page.getByText('Restauradas 1 prendas, 0 outfits y 0 días.')).toBeVisible()
  expect(await idb('count')).toBe(1)
})

test('the same garment photographed twice is recognized and merged', async ({ page }) => {
  if (!proc) await startProcessor()
  await page.goto('/#/settings')
  await page.getByPlaceholder(/ts\.net/).fill(PROCESSOR_URL)
  await page.locator('input[type=password]').fill(TOKEN)
  await page.getByRole('button', { name: 'Guardar y comprobar' }).click()
  await expect(page.getByText(/^Conectado como/)).toBeVisible({ timeout: 30_000 })
  const jpeg = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900
    const g = c.getContext('2d')!; g.fillStyle = '#e1e1dc'; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#8b1e2d'; g.fillRect(350, 150, 500, 600)
    return c.toDataURL('image/jpeg', 0.92).split(',')[1]
  }), 'base64')

  for (const n of [1, 2]) {
    await page.goto('/#/add')
    await page.locator('input[type=file][multiple]').setInputFiles({ name: `p${n}.jpg`, mimeType: 'image/jpeg', buffer: jpeg })
    await page.getByRole('button', { name: /Revisar 1 prenda/ }).click({ timeout: 60_000 })
    if (n === 1) await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  }
  await expect(page.getByText('¿Ya la tienes?')).toBeVisible()
  await page.getByRole('button', { name: 'Es la misma: usar esta foto' }).click()
  await expect.poll(() => page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => { const q = indexedDB.open('armario'); q.onsuccess = () => res(q.result) })
    return new Promise<number>((r) => { const q = db.transaction('items').objectStore('items').count(); q.onsuccess = () => r(q.result) })
  })).toBe(1)
})

test('"¿Me lo compro?" judges a shop photo without storing anything', async ({ page }) => {
  if (!proc) await startProcessor()
  await page.goto('/')
  const { BASIC, seedItems } = await import('./seed')
  await seedItems(page, [...BASIC, ...BASIC.map((b) => ({ ...b, id: `b${b.id.slice(1)}` }))])
  await page.goto('/#/settings')
  await page.reload()
  await page.getByPlaceholder(/ts\.net/).fill(PROCESSOR_URL)
  await page.locator('input[type=password]').fill(TOKEN)
  await page.getByRole('button', { name: 'Guardar y comprobar' }).click()
  await expect(page.getByText(/^Conectado como/)).toBeVisible({ timeout: 30_000 })
  const before = (await (await fetch(`${PROCESSOR_URL}/health`, { headers: { 'X-Armario-Token': TOKEN } })).json()).stored_embeddings
  const jpeg = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 900
    const g = c.getContext('2d')!; g.fillStyle = '#e1e1dc'; g.fillRect(0, 0, 1200, 900); g.fillStyle = '#2a2a2a'; g.fillRect(350, 150, 500, 600)
    return c.toDataURL('image/jpeg', 0.92).split(',')[1]
  }), 'base64')

  await page.getByRole('button', { name: /^Añadir: foto/ }).click()
  await page.getByRole('button', { name: /¿Me lo compro\?/ }).click()
  await page.locator('main input[type=file]').setInputFiles({ name: 'shop.jpg', mimeType: 'image/jpeg', buffer: jpeg })
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/Buena compra|Piénsatelo|No combina|Ya tienes/, { timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'La compré' })).toBeVisible()
  const after = (await (await fetch(`${PROCESSOR_URL}/health`, { headers: { 'X-Armario-Token': TOKEN } })).json()).stored_embeddings
  expect(after).toBe(before)
})

test('a photo with several garments is cut into one item each', async ({ page }) => {
  if (!proc) await startProcessor()
  await page.goto('/#/settings')
  await page.getByPlaceholder(/ts\.net/).fill(PROCESSOR_URL)
  await page.locator('input[type=password]').fill(TOKEN)
  await page.getByRole('button', { name: 'Guardar y comprobar' }).click()
  await expect(page.getByText(/^Conectado como/)).toBeVisible({ timeout: 30_000 })
  const jpeg = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1200
    const g = c.getContext('2d')!; g.fillStyle = '#e1e1dc'; g.fillRect(0, 0, 1600, 1200)
    g.fillStyle = '#1e2a46'; g.fillRect(100, 120, 420, 520)
    g.fillStyle = '#8b1e2d'; g.fillRect(950, 120, 450, 480)
    g.fillStyle = '#2e6b3a'; g.fillRect(500, 760, 600, 380)
    return c.toDataURL('image/jpeg', 0.92).split(',')[1]
  }), 'base64')
  await page.goto('/#/add')
  await page.getByLabel(/Varias prendas en cada foto/).check()
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'flatlay.jpg', mimeType: 'image/jpeg', buffer: jpeg })
  await expect(page.getByRole('button', { name: 'Revisar 3 prendas' })).toBeVisible({ timeout: 60_000 })
})
