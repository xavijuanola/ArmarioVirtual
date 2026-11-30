// HTTP client for the PC processor. The app works without it; it is only needed to process new photos.
import { EDITABLE_FIELDS, type EditableField, type ItemAttributes, type ProcessedItem } from './db'
import type { Category, Pattern, Season } from './taxonomy'

const CONFIG_KEY = 'armario.processor'
const HEALTH_TIMEOUT_MS = 5_000
const PROCESS_TIMEOUT_MS = 120_000 // first request loads the models

export interface ProcessorConfig {
  url: string
  token: string
}

export function getConfig(): ProcessorConfig {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? '')
    return { url: String(c.url ?? ''), token: String(c.token ?? '') }
  } catch {
    // Default only makes sense when the app itself runs on the PC.
    const local = ['localhost', '127.0.0.1'].includes(location.hostname)
    return { url: local ? 'http://localhost:8000' : '', token: '' }
  }
}

export function setConfig(c: ProcessorConfig) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ url: c.url.trim().replace(/\/+$/, ''), token: c.token.trim() }))
}

export interface Health {
  status: string
  token_required: boolean
  token_ok: boolean
  models_loaded: { rembg: boolean; clip: boolean }
  rembg_model: string
  stored_embeddings: number
}

export class NetworkError extends Error {}
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

async function call(path: string, init: RequestInit, timeoutMs: number, cfg = getConfig()): Promise<Response> {
  if (!cfg.url) throw new NetworkError('Falta la dirección del PC')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(cfg.url + path, {
      ...init,
      headers: cfg.token ? { 'X-Armario-Token': cfg.token } : {},
      signal: ctrl.signal,
    })
  } catch (e) {
    throw new NetworkError((e as Error).name === 'AbortError' ? 'Tiempo de espera agotado' : 'PC no disponible')
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    const detail = await res.json().then((j) => j.detail, () => res.statusText)
    throw new HttpError(res.status, res.status === 401 ? 'Token incorrecto' : `Error ${res.status}: ${detail}`)
  }
  return res
}

export async function health(cfg = getConfig()): Promise<Health> {
  return (await call('/health', { method: 'GET' }, HEALTH_TIMEOUT_MS, cfg)).json()
}

export async function processPhoto(id: string, photo: Blob, styles: { name: string; description: string }[] = []) {
  const form = new FormData()
  form.append('item_id', id)
  form.append('styles', JSON.stringify(styles))
  form.append('photo', photo, 'photo')
  const res = await call('/process', { method: 'POST', body: form }, PROCESS_TIMEOUT_MS)
  return toProcessedItem(await res.json())
}

function b64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

export interface ProcessResponse {
  item_id: string
  cutout_webp: string
  thumbnail_webp: string
  category: Category
  subcategory: string
  colors: { name: string; hex: string; neutral: boolean }[]
  pattern: Pattern
  formality: number
  seasons: Season[]
  warmth: number
  style_scores: Record<string, number>
  confidences: Record<string, number>
}

export function toProcessedItem(r: ProcessResponse): ProcessedItem {
  return {
    images: { cutout: b64ToBlob(r.cutout_webp, 'image/webp'), thumbnail: b64ToBlob(r.thumbnail_webp, 'image/webp') },
    attributes: {
      category: r.category,
      subcategory: r.subcategory,
      colors: r.colors.map(({ name, hex, neutral }) => ({ name, hex, neutral })),
      pattern: r.pattern,
      formality: r.formality,
      seasons: r.seasons,
      warmth: r.warmth,
      notes: '',
    },
    style_scores: r.style_scores,
    confidences: r.confidences,
  }
}

/** Fields whose reviewed value differs from the prediction; these are never overwritten later. */
export function editedFields(predicted: ItemAttributes, reviewed: ItemAttributes): EditableField[] {
  const key = (f: EditableField, a: ItemAttributes) =>
    f === 'colors' ? a.colors.map((c) => c.name).join() : f === 'seasons' ? [...a.seasons].sort().join() : String(a[f])
  return EDITABLE_FIELDS.filter((f) => key(f, predicted) !== key(f, reviewed))
}
