// Upload queue: photos wait in IndexedDB until the PC processor is reachable.
// Health check on app open (and when it comes back to the foreground) and every 60 s while photos are pending.
import { useSyncExternalStore } from 'react'
import { activeItems, db, newId } from './db'
import { getPrefs, styleTexts } from './prefs'
import { syncWithPc } from './sync'
import { resizeImage } from './images'
import { health, HttpError, NetworkError, identifyPhoto, processPhoto, splitPhoto, type Health } from './processor'

const POLL_MS = 60_000
export const UPLOAD_PX = 2048

export interface ProcessorStatus {
  reachable: boolean | null // null = not checked yet
  health?: Health
  message: string
  busy: boolean
  lastCheck?: Date
}

let status: ProcessorStatus = { reachable: null, message: 'Sin comprobar', busy: false }
const listeners = new Set<() => void>()
const setStatus = (s: Partial<ProcessorStatus>) => {
  status = { ...status, ...s }
  listeners.forEach((l) => l())
}

export function useProcessorStatus(): ProcessorStatus {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => status)
}

/** Mirror photo of today's outfit: the PC recognizes the items, then the user confirms. */
export async function enqueueWear(file: File, date: string) {
  await db.queue.add({
    id: newId(),
    kind: 'wear',
    photo: await resizeImage(file, UPLOAD_PX, 0.9),
    status: 'pending',
    date,
    created_at: new Date().toISOString(),
  })
  void runQueue()
}

/** New garments: one per photo, or (several) laid out together in each photo, cut apart by the PC. */
export async function enqueue(files: File[], several = false) {
  for (const f of files) {
    await db.queue.add({
      id: newId(),
      ...(several && { kind: 'split' as const }),
      photo: await resizeImage(f, UPLOAD_PX, 0.9),
      status: 'pending',
      created_at: new Date().toISOString(),
    })
  }
  void runQueue()
}

let running: Promise<void> | null = null

/** Check the processor and process every pending photo. Safe to call often; runs one at a time. */
export function runQueue(): Promise<void> {
  running ??= (async () => {
    try {
      await drain()
    } finally {
      running = null
    }
  })()
  return running
}

async function drain() {
  setStatus({ busy: true })
  try {
    const h = await health()
    setStatus({ reachable: true, health: h, lastCheck: new Date() })
    if (h.token_required && !h.token_ok) return setStatus({ message: 'Token incorrecto' })
    setStatus({ message: 'Conectado' })
  } catch (e) {
    return setStatus({ reachable: false, health: undefined, lastCheck: new Date(), message: (e as Error).message })
  } finally {
    setStatus({ busy: false })
  }

  for (;;) {
    const entry = await db.queue.where('status').equals('pending').first()
    if (!entry) break
    await db.queue.update(entry.id, { status: 'processing', error: undefined })
    setStatus({ busy: true, message: 'Procesando…' })
    try {
      if (entry.kind === 'split') {
        const crops = await splitPhoto(entry.photo)
        if (crops.length <= 1) {
          await db.queue.update(entry.id, { kind: 'item', status: 'pending' }) // just one garment: process it as is
        } else {
          await db.transaction('rw', db.queue, async () => {
            // created_at keeps the crops in reading order, right where the original photo was in the list.
            await db.queue.bulkAdd(crops.map((photo, k) => ({ id: newId(), photo, status: 'pending' as const, created_at: new Date(Date.parse(entry.created_at) + k).toISOString() })))
            await db.queue.delete(entry.id)
          })
        }
      } else if (entry.kind === 'wear') {
        const items = (await activeItems()).map((i) => ({ id: i.id, category: i.category }))
        await db.queue.update(entry.id, { status: 'review', wear: await identifyPhoto(entry.photo, items, styleTexts(getPrefs().styles)) })
      } else {
        const styles = styleTexts(getPrefs().styles)
        const items = (await activeItems()).map((i) => ({ id: i.id, category: i.category }))
        const result = await processPhoto(entry.id, entry.photo, styles, items)
        await db.queue.update(entry.id, { status: 'review', result })
      }
      setStatus({ message: 'Conectado' })
    } catch (e) {
      if (e instanceof NetworkError || (e instanceof HttpError && e.status === 401)) {
        // PC went away or token changed: keep the photo pending for the next check.
        await db.queue.update(entry.id, { status: 'pending' })
        return setStatus({ reachable: e instanceof HttpError, message: e.message })
      }
      await db.queue.update(entry.id, { status: 'error', error: (e as Error).message })
    } finally {
      setStatus({ busy: false })
    }
  }
  try {
    await syncWithPc()
  } catch (e) {
    console.warn('sync with PC failed', e) // retried on the next check
  }
}

export async function retry(id: string) {
  await db.queue.update(id, { status: 'pending', error: undefined })
  void runQueue()
}

/** Start the background checks. Called once from main.tsx. */
export async function startQueue() {
  // A request interrupted by closing the app leaves entries stuck in 'processing'.
  await db.queue.where('status').equals('processing').modify({ status: 'pending' })
  void runQueue()
  setInterval(async () => {
    if ((await db.queue.where('status').equals('pending').count()) > 0) void runQueue()
  }, POLL_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void runQueue()
  })
}
