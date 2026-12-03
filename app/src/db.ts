import Dexie, { type EntityTable } from 'dexie'
import type { DislikeReason } from './engine/feedback'
import type { Category, Pattern, Season } from './taxonomy'

export interface ItemColor {
  name: string
  hex: string
  neutral: boolean
}

export interface ItemImages {
  cutout: Blob // WebP max 1024 px once processed; the original photo for manual items
  thumbnail: Blob // 256 px
}

export interface Item {
  id: string // UUID generated on the client
  images: ItemImages
  category: Category
  subcategory: string
  colors: ItemColor[]
  pattern: Pattern
  formality: number // 1..5
  seasons: Season[]
  warmth: number // 1..5
  style_scores: Record<string, number>
  confidences: Record<string, number>
  user_edited_fields: string[]
  notes: string
  times_worn: number
  last_worn: string | null // ISO date
  created_at: string // ISO datetime
  laundry_since?: string | null // YYYY-MM-DD the item went to the wash; null/absent = available
  price?: number | null // what it cost (€), for cost per wear
  status?: ItemStatus | null // null/absent = in the wardrobe
}

/** An item out of the wardrobe: for sale (Vinted), sold, or given away / thrown out. Restorable. */
export interface ItemStatus {
  state: 'selling' | 'sold' | 'gone'
  since: string // YYYY-MM-DD it left the wardrobe (put on sale, or given away)
  asking?: number | null // € asked on Vinted
  sold_price?: number | null // € it sold for
  sold_on?: string // YYYY-MM-DD
}

/** In the wardrobe: shown, suggested, matched in mirror photos. */
export const isActive = (i: Pick<Item, 'status'>) => !i.status

export interface Outfit {
  id: string
  item_ids: string[]
  name: string
  style: string
  occasion: string
  source: 'manual' | 'generated'
  favorite: boolean
  rating: -1 | 0 | 1
  explanation: string
  created_at: string
  reason?: DislikeReason // why it was disliked ("¿por qué no?"), optional
  reason_item?: string // reason 'item': the garment the user did not want
}

export interface WearLog {
  id?: number
  item_ids: string[]
  date: string // YYYY-MM-DD
  photo?: Blob // mirror photo of that day (WebP, max 1024 px), when the outfit was logged from a photo
}

/** What the processor predicted for a photo, ready to review before it becomes an Item. */
export interface ProcessedItem {
  images: ItemImages
  attributes: ItemAttributes
  style_scores: Record<string, number>
  confidences: Record<string, number>
  similar?: { item_id: string; similarity: number }[] // the phone's items that look like this one
}

/** Which wardrobe items the PC recognized in a mirror photo, per body region. */
export interface IdentifiedOutfit {
  photo: Blob // WebP, max 1024 px; kept with the wear log
  regions: {
    region: string
    crop: Blob
    candidates: { item_id: string; similarity: number }[]
    // Matches nothing well: the region processed as a new item (its id is already the item's id on the PC).
    proposal?: { id: string; item: ProcessedItem }
  }[]
}

/**
 * A photo waiting to be processed by the PC (or reviewed).
 * kind 'item' (default): a new garment; its id becomes the Item id.
 * kind 'wear': a mirror photo; the PC identifies the worn items and it becomes a WearLog.
 * kind 'split': several garments in one photo; the PC cuts it into one 'item' entry per garment.
 */
export interface QueueEntry {
  id: string
  kind?: 'item' | 'wear' | 'split'
  photo: Blob // downscaled to 2048 px on the phone
  status: 'pending' | 'processing' | 'review' | 'error'
  error?: string
  result?: ProcessedItem
  wear?: IdentifiedOutfit
  date?: string // kind 'wear': the day the photo was taken (YYYY-MM-DD)
  created_at: string
}

export const isWear = (e: QueueEntry) => e.kind === 'wear'

/** The user's full-body photo for the virtual try-on. Lives on the phone (and in backups); sent only to try on. */
export interface BodyPhoto {
  id: 'me'
  photo: Blob // JPEG/WebP, max 1536 px
  updated_at: string
}

export const db = new Dexie('armario') as Dexie & {
  items: EntityTable<Item, 'id'>
  outfits: EntityTable<Outfit, 'id'>
  wearlogs: EntityTable<WearLog, 'id'>
  queue: EntityTable<QueueEntry, 'id'>
  profile: EntityTable<BodyPhoto, 'id'>
}

db.version(1).stores({
  items: 'id, category, created_at',
  outfits: 'id, created_at, favorite',
  wearlogs: '++id, date',
})
db.version(2).stores({
  queue: 'id, status, created_at',
})
db.version(3).stores({
  profile: 'id',
})

// Attributes the user can edit; edited ones are recorded in user_edited_fields.
export const EDITABLE_FIELDS = [
  'category',
  'subcategory',
  'colors',
  'pattern',
  'formality',
  'seasons',
  'warmth',
  'notes',
] as const
export type EditableField = (typeof EDITABLE_FIELDS)[number]
export type ItemAttributes = Pick<Item, EditableField>

/** Ask the browser not to evict our data. Called once on first run; result shown in settings. */
export async function requestPersistence(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null
  if (await navigator.storage.persisted()) return true
  const key = 'armario.persistRequested'
  if (localStorage.getItem(key)) return false
  localStorage.setItem(key, '1')
  return navigator.storage.persist()
}

/** RFC 4122 v4 UUID. `crypto.randomUUID` only exists in secure contexts (HTTPS/localhost),
 * so fall back to `getRandomValues`, which works over plain-HTTP LAN too. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function' && globalThis.isSecureContext !== false) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Local date as YYYY-MM-DD. */
export const todayISO = () => new Date().toLocaleDateString('sv-SE')

/** "Me lo pongo hoy": log the wear and update each item's counters. */
/** A garment first seen in a mirror photo, saved as predicted (all fields stay editable later). */
export function itemFromPhoto(id: string, p: ProcessedItem, createdAt = new Date().toISOString()): Item {
  const { notes: _, ...attrs } = p.attributes
  return {
    id, images: p.images, ...attrs, style_scores: p.style_scores, confidences: p.confidences,
    user_edited_fields: [], notes: FROM_PHOTO_NOTE, times_worn: 0, last_worn: null, created_at: createdAt,
  }
}
export const FROM_PHOTO_NOTE = 'Creada desde una foto del día.'

/** Log a day's outfit; newItems (garments first seen in the photo) are created in the same transaction. */
export async function logWear(itemIds: string[], date = todayISO(), photo?: Blob, newItems: Item[] = []) {
  await db.transaction('rw', db.wearlogs, db.items, async () => {
    if (newItems.length) await db.items.bulkAdd(newItems)
    await db.wearlogs.add(photo ? { item_ids: itemIds, date, photo } : { item_ids: itemIds, date })
    await db.items.where('id').anyOf(itemIds).modify((it) => {
      it.times_worn += 1
      if (!it.last_worn || it.last_worn < date) it.last_worn = date
    })
  })
}

/** Undo a wear log entry and recompute the items' counters. */
export async function unlogWear(logId: number) {
  await db.transaction('rw', db.wearlogs, db.items, async () => {
    const entry = await db.wearlogs.get(logId)
    if (!entry) return
    await db.wearlogs.delete(logId)
    const rest = await db.wearlogs.toArray()
    for (const id of entry.item_ids) {
      const dates = rest.filter((w) => w.item_ids.includes(id)).map((w) => w.date).sort()
      await db.items.update(id, { times_worn: dates.length, last_worn: dates.at(-1) ?? null })
    }
  })
}

/** Put an item in the wash (or take it out). */
export const setLaundry = (id: string, inWash: boolean) => db.items.update(id, { laundry_since: inWash ? todayISO() : null })

/** "Lavadora hecha": everything in the wash is available again. */
export const laundryDone = () => db.items.filter((i) => !!i.laundry_since).modify({ laundry_since: null })

/** Swap `from` for `to` in a list of item ids, without duplicates. */
export const replaceId = (ids: string[], from: string, to: string) => [...new Set(ids.map((i) => (i === from ? to : i)))]

/**
 * The surviving item after merging `other` into `survivor` (same garment twice): the survivor keeps its photo and
 * predictions; fields the user corrected on `other` win where the survivor's were not corrected; notes are joined.
 */
export function mergedItem(survivor: Item, other: Item): Item {
  const out: Item = { ...survivor }
  const take = other.user_edited_fields.filter((f) => !survivor.user_edited_fields.includes(f)) as EditableField[]
  for (const f of take) (out as unknown as Record<string, unknown>)[f] = other[f]
  out.user_edited_fields = [...new Set([...survivor.user_edited_fields, ...take])]
  const notes = [survivor.notes, other.notes].map((n) => (n === FROM_PHOTO_NOTE ? '' : n.trim())).filter(Boolean)
  out.notes = [...new Set(notes)].join(' · ')
  out.created_at = survivor.created_at < other.created_at ? survivor.created_at : other.created_at
  out.laundry_since = survivor.laundry_since ?? other.laundry_since ?? null
  return out
}

/** Merge two items that are the same garment: history and outfits move to the survivor, the other is deleted. */
export async function mergeItems(survivorId: string, otherId: string) {
  if (survivorId === otherId) return
  await db.transaction('rw', db.items, db.outfits, db.wearlogs, async () => {
    const [survivor, other] = await Promise.all([db.items.get(survivorId), db.items.get(otherId)])
    if (!survivor || !other) throw new Error('Prenda no encontrada')
    await db.wearlogs.filter((w) => w.item_ids.includes(otherId)).modify((w) => { w.item_ids = replaceId(w.item_ids, otherId, survivorId) })
    await db.outfits.filter((o) => o.item_ids.includes(otherId)).modify((o) => { o.item_ids = replaceId(o.item_ids, otherId, survivorId) })
    const dates = (await db.wearlogs.toArray()).filter((w) => w.item_ids.includes(survivorId)).map((w) => w.date).sort()
    await db.items.put({ ...mergedItem(survivor, other), times_worn: dates.length, last_worn: dates.at(-1) ?? null })
    await db.items.delete(otherId)
  })
}

/** Every item still in the wardrobe (not for sale, sold or given away). */
export const activeItems = () => db.items.filter(isActive).toArray()

/** Put an item on sale, mark it sold or given away, or (null) bring it back to the wardrobe. */
export async function setStatus(id: string, status: ItemStatus | null) {
  await db.items.update(id, { status, ...(status && { laundry_since: null }) })
}
