// HTTP client for the PC processor. The app works without it; it is only needed to process new photos.
import { EDITABLE_FIELDS, FROM_PHOTO_NOTE, newId, type EditableField, type IdentifiedOutfit, type ItemAttributes, type ProcessedItem } from './db'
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

/** "armario:<base64url JSON {u, t, n}>" from `python -m armario_processor.users add NAME`. */
export function parseConnectionCode(code: string): (ProcessorConfig & { name: string }) | null {
  const m = code.trim().match(/^armario:([A-Za-z0-9_-]+)$/)
  if (!m) return null
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/')
    const d = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))
    return typeof d.u === 'string' && typeof d.t === 'string' ? { url: d.u, token: d.t, name: String(d.n ?? '') } : null
  } catch {
    return null
  }
}

export interface Health {
  status: string
  token_required: boolean
  token_ok: boolean
  user: string | null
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
      headers: { ...(init.headers as Record<string, string>), ...(cfg.token ? { 'X-Armario-Token': cfg.token } : {}) },
      signal: ctrl.signal,
    })
  } catch (e) {
    const err = e as Error
    // Keep the browser's reason (e.g. "Load failed", "A server with the specified hostname could not be found"):
    // it tells DNS/VPN problems apart from the PC being off.
    throw new NetworkError(err.name === 'AbortError' ? 'Tiempo de espera agotado' : `PC no disponible (${err.message || err.name})`)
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

export async function processPhoto(
  id: string, photo: Blob, styles: { name: string; description: string }[] = [], items: { id: string; category: string }[] = [],
  keep = true, // false: just look at it ("¿Me lo compro?"); the PC stores nothing
) {
  const form = new FormData()
  form.append('item_id', id)
  if (!keep) form.append('keep', 'false')
  form.append('styles', JSON.stringify(styles))
  form.append('items', JSON.stringify(items)) // the phone's items, to spot duplicates
  form.append('photo', photo, 'photo')
  const res = await call('/process', { method: 'POST', body: form }, PROCESS_TIMEOUT_MS)
  return toProcessedItem(await res.json())
}

/** Several garments laid out in one photo: one crop (JPEG, background kept) per garment, in reading order. */
export async function splitPhoto(photo: Blob): Promise<Blob[]> {
  const form = new FormData()
  form.append('photo', photo, 'photo')
  const res = await call('/split', { method: 'POST', body: form }, PROCESS_TIMEOUT_MS)
  const { items } = (await res.json()) as { items: { photo_jpeg: string }[] }
  return items.map((i) => b64ToBlob(i.photo_jpeg, 'image/jpeg'))
}

/** The user's full-body photo wearing 1-3 garments (cutouts); nothing is stored on the PC. ~5 s per garment. */
export async function tryOnPhoto(person: Blob, garments: { image: Blob; category: string }[]): Promise<Blob> {
  const form = new FormData()
  form.append('person', person, 'person')
  for (const g of garments) form.append('garments', g.image, 'garment')
  form.append('categories', JSON.stringify(garments.map((g) => g.category)))
  const res = await call('/tryon', { method: 'POST', body: form }, PROCESS_TIMEOUT_MS)
  return b64ToBlob((await res.json()).image_jpeg, 'image/jpeg')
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
  similar?: { item_id: string; similarity: number }[]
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
    ...(r.similar?.length && { similar: r.similar }),
  }
}

/**
 * Items that may be the same garment as a newly processed one. Mirror-photo items are compared with a lower bar:
 * a crop of a worn garment is less similar to a product photo of it than two product photos are.
 */
export const DUPLICATE = { minSimilarity: 0.8, minFromPhoto: 0.68 }
export function likelyDuplicates(similar: { item_id: string; similarity: number }[] | undefined, byId: Map<string, { notes: string }>) {
  return (similar ?? []).filter((s) => {
    const it = byId.get(s.item_id)
    return !!it && s.similarity >= (it.notes === FROM_PHOTO_NOTE ? DUPLICATE.minFromPhoto : DUPLICATE.minSimilarity)
  })
}

/** Fields whose reviewed value differs from the prediction; these are never overwritten later. */
export function editedFields(predicted: ItemAttributes, reviewed: ItemAttributes): EditableField[] {
  const key = (f: EditableField, a: ItemAttributes) =>
    f === 'colors' ? a.colors.map((c) => c.name).join() : f === 'seasons' ? [...a.seasons].sort().join() : String(a[f])
  return EDITABLE_FIELDS.filter((f) => key(f, predicted) !== key(f, reviewed))
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

/** New style_scores for items already processed on the PC (no image upload). */
export async function rescore(styles: { name: string; description: string }[], itemIds: string[]) {
  const res = await call('/rescore', json({ styles, item_ids: itemIds }), 60_000)
  return (await res.json()).scores as Record<string, Record<string, number>>
}

export interface ExplainOutfit {
  id: string
  style: string
  occasion: string
  items: { id: string; category: string; subcategory: string; colors: string[]; pattern: string; formality: number }[]
}

/** LLM explanations from the PC. Only ids we sent are accepted (also validated server-side). */
export async function explainRemote(outfits: ExplainOutfit[]): Promise<Record<string, string>> {
  const res = await call('/explain', json({ outfits }), 90_000)
  const got = (await res.json()).explanations as Record<string, unknown>
  return acceptExplanations(got, outfits)
}

const UUIDISH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

export function acceptExplanations(got: Record<string, unknown> | undefined, sent: ExplainOutfit[]): Record<string, string> {
  const outfitIds = new Set(sent.map((o) => o.id))
  const known = new Set([...outfitIds, ...sent.flatMap((o) => o.items.map((i) => i.id))])
  const out: Record<string, string> = {}
  for (const [id, text] of Object.entries(got ?? {})) {
    if (!outfitIds.has(id) || typeof text !== 'string' || !text.trim() || text.length > 400) continue
    if ((text.match(UUIDISH) ?? []).some((m) => !known.has(m.toLowerCase()))) continue
    out[id] = text.trim()
  }
  return out
}

export async function pushBackup(zip: Uint8Array) {
  const form = new FormData()
  form.append('snapshot', new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), 'armario.zip')
  return (await call('/backup', { method: 'POST', body: form }, 120_000)).json()
}

export interface PcBackup {
  name: string
  bytes: number
  saved_at: string
  exported_at?: string
  items?: number
  outfits?: number
  wearlogs?: number
  unreadable?: boolean
}

/** This person's backups stored on the PC, newest first. */
export async function listBackups(): Promise<PcBackup[]> {
  return (await (await call('/backups', { method: 'GET' }, HEALTH_TIMEOUT_MS * 2)).json()).backups
}

export async function fetchBackup(name: string): Promise<Uint8Array> {
  const res = await call(`/backups/${encodeURIComponent(name)}`, { method: 'GET' }, 300_000)
  return new Uint8Array(await res.arrayBuffer())
}

export interface IdentifyResponse {
  regions: {
    region: string
    crop_webp: string
    candidates: { item_id: string; similarity: number }[]
    proposal?: ProcessResponse
  }[]
  photo_webp: string
}

const MAX_REGIONS = 7 // outer, upper, lower, shoes, hat, scarf, bag

/** Mirror photo -> candidate wardrobe items per body region (only items the phone sent can be returned). */
/** Regions that match nothing well come back as new-item proposals, using ids generated here. */
export async function identifyPhoto(
  photo: Blob, items: { id: string; category: string }[], styles: { name: string; description: string }[] = [],
): Promise<IdentifiedOutfit> {
  const newIds = Array.from({ length: MAX_REGIONS }, newId)
  const form = new FormData()
  form.append('items', JSON.stringify(items))
  form.append('new_ids', JSON.stringify(newIds))
  form.append('styles', JSON.stringify(styles))
  form.append('photo', photo, 'photo')
  const r: IdentifyResponse = await (await call('/identify', { method: 'POST', body: form }, PROCESS_TIMEOUT_MS)).json()
  return toIdentified(r, new Set(items.map((i) => i.id)), new Set(newIds))
}

export function toIdentified(r: IdentifyResponse, known: Set<string>, newIds = new Set<string>()): IdentifiedOutfit {
  return {
    photo: b64ToBlob(r.photo_webp, 'image/webp'),
    regions: r.regions.map((g) => ({
      region: g.region,
      crop: b64ToBlob(g.crop_webp, 'image/webp'),
      candidates: g.candidates.filter((c) => known.has(c.item_id)),
      // Only ids we generated for this photo: never adopt an id the PC made up or one already in use.
      ...(g.proposal && newIds.has(g.proposal.item_id) && !known.has(g.proposal.item_id)
        ? { proposal: { id: g.proposal.item_id, item: toProcessedItem(g.proposal) } }
        : {}),
    })),
  }
}

/** Preselect a region's best match only when it is clearly the best one. */
export const PRESELECT = { minSimilarity: 0.6, minMargin: 0.03 }
export function preselected(candidates: { item_id: string; similarity: number }[]): string | undefined {
  const [a, b] = candidates
  if (!a || a.similarity < PRESELECT.minSimilarity) return undefined
  return !b || a.similarity - b.similarity >= PRESELECT.minMargin ? a.item_id : undefined
}
