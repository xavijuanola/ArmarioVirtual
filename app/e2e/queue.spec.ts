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
