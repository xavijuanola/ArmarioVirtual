import Dexie, { type EntityTable } from 'dexie'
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
}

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
}

export interface WearLog {
  id?: number
  item_ids: string[]
  date: string // YYYY-MM-DD
}

export const db = new Dexie('armario') as Dexie & {
  items: EntityTable<Item, 'id'>
  outfits: EntityTable<Outfit, 'id'>
  wearlogs: EntityTable<WearLog, 'id'>
}

db.version(1).stores({
  items: 'id, category, created_at',
  outfits: 'id, created_at, favorite',
  wearlogs: '++id, date',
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
