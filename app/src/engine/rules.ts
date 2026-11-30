// Hard filters. An outfit that breaks any of these is never generated, and "¿Combina?" flags it.
import type { Item } from '../db'
import type { Season } from '../taxonomy'
import { subcategoryLabel } from '../taxonomy'
import { accentGroups } from './color'
import { ENGINE } from './config'
import { CATEGORY_SLOT, type Slot, type StyleDef } from './styles'

export type EngineItem = Pick<
  Item, 'id' | 'category' | 'subcategory' | 'colors' | 'pattern' | 'formality' | 'seasons' | 'warmth' | 'style_scores'
>

export interface Violation {
  rule: string
  message: string // Spanish, shown to the user
  item_ids: string[]
}

export const slotOf = (i: EngineItem): Slot => CATEGORY_SLOT[i.category]
const label = (i: EngineItem) => subcategoryLabel(i.category, i.subcategory).toLowerCase()
const isBody = (i: EngineItem) => ['top', 'bottom', 'shoes', 'layer'].includes(slotOf(i))
const SLOT_LABEL: Record<Slot, string> = {
  top: 'parte de arriba', bottom: 'parte de abajo', shoes: 'calzado', layer: 'abrigo o punto', socks: 'calcetines', accessory: 'accesorio',
}

/** Rules of a style that a single item can break on its own. */
export function itemViolations(item: EngineItem, style: StyleDef): Violation[] {
  const v: Violation[] = []
  const ids = [item.id]
  if (style.excluded_subcategories.includes(item.subcategory)) {
    v.push({ rule: 'excluded', message: `${cap(label(item))} no encaja en el estilo ${style.label.toLowerCase()}.`, item_ids: ids })
  }
  const allowed = style.slot_subcategories?.[slotOf(item)]
  if (allowed && !allowed.includes(item.subcategory)) {
    v.push({ rule: 'slot_subcategory', message: `Para ${style.label.toLowerCase()} el ${SLOT_LABEL[slotOf(item)]} debe ser: ${allowed.map((s) => subcategoryLabel(item.category, s).toLowerCase()).join(' o ')}.`, item_ids: ids })
  }
  const [lo, hi] = style.formality_range
  // One reason per item is enough: an excluded item is usually also out of the formality range.
  if (!v.length && isBody(item) && (item.formality < lo || item.formality > hi)) {
    v.push({ rule: 'formality_range', message: `${cap(label(item))} es demasiado ${item.formality < lo ? 'informal' : 'formal'} para ${style.label.toLowerCase()}.`, item_ids: ids })
  }
  if (!style.preferred_patterns.includes(item.pattern)) {
    v.push({ rule: 'pattern', message: `El estilo ${style.label.toLowerCase()} no admite el estampado de ${label(item)}.`, item_ids: ids })
  }
  return v
}

export const itemAllowed = (item: EngineItem, style: StyleDef) => itemViolations(item, style).length === 0

export function seasonForTemperature(t: number): Season[] {
  const c = ENGINE.temperature
  return t >= c.summerFrom ? ['summer'] : t < c.winterBelow ? ['winter'] : ['spring', 'autumn']
}

export interface OutfitContext {
  style?: StyleDef
  temperature?: number
  /** Require top + bottom + shoes (and the style's required slots). False for partial "¿Combina?" checks. */
  complete?: boolean
}

export function outfitViolations(items: EngineItem[], ctx: OutfitContext = {}): Violation[] {
  const v: Violation[] = []
  const { style, temperature } = ctx
  if (style) items.forEach((i) => v.push(...itemViolations(i, style)))

  const bySlot = new Map<Slot, EngineItem[]>()
  items.forEach((i) => bySlot.set(slotOf(i), [...(bySlot.get(slotOf(i)) ?? []), i]))
  for (const s of ['top', 'bottom', 'shoes'] as Slot[]) {
    const list = bySlot.get(s) ?? []
    if (list.length > 1) v.push({ rule: 'duplicate_slot', message: `Hay ${list.length} prendas de ${SLOT_LABEL[s]}.`, item_ids: list.map((i) => i.id) })
  }
  if (ctx.complete) {
    const required = new Set<Slot>(['top', 'bottom', 'shoes', ...(style?.required_slots ?? [])])
    if (temperature !== undefined && temperature < ENGINE.temperature.layerRequiredBelow) required.add('layer')
    for (const s of required) {
      if (!bySlot.has(s)) {
        const why = s === 'layer' ? ` con ${temperature} °C` : ''
        v.push({ rule: 'missing_slot', message: `Falta ${SLOT_LABEL[s]}${why}.`, item_ids: [] })
      }
    }
  }

  const body = items.filter(isBody)
  if (body.length >= 2) {
    const f = body.map((i) => i.formality)
    if (Math.max(...f) - Math.min(...f) > ENGINE.formalityMaxSpread) {
      const lo = body.reduce((a, b) => (b.formality < a.formality ? b : a))
      const hi = body.reduce((a, b) => (b.formality > a.formality ? b : a))
      v.push({ rule: 'formality_spread', message: `${cap(label(hi))} es mucho más formal que ${label(lo)}.`, item_ids: [lo.id, hi.id] })
    }
  }

  const bold = items.filter((i) => i.pattern !== 'solid')
  if (bold.length > ENGINE.maxBoldPatterns) {
    v.push({ rule: 'bold_patterns', message: `Demasiados estampados juntos (${bold.map(label).join(', ')}).`, item_ids: bold.map((i) => i.id) })
  }

  if (style) {
    const accents = accentGroups(items.map((i) => i.colors))
    if (accents.length > style.max_accent_colors) {
      v.push({
        rule: 'accent_colors',
        message: `${accents.length} colores llamativos (${accents.map((a) => a.names[0]).join(', ')}); ${style.label.toLowerCase()} admite ${style.max_accent_colors}.`,
        item_ids: [],
      })
    }
  }

  if (temperature !== undefined) {
    const t = ENGINE.temperature
    if (temperature > t.hotAbove) {
      const warm = body.filter((i) => i.warmth >= t.hotMaxWarmth)
      if (warm.length) v.push({ rule: 'too_warm', message: `Demasiado abrigo para ${temperature} °C (${warm.map(label).join(', ')}).`, item_ids: warm.map((i) => i.id) })
    }
    if (temperature < t.coldBelow) {
      const layers = bySlot.get('layer') ?? []
      if (layers.length && Math.max(...layers.map((i) => i.warmth)) < t.coldMinWarmth) {
        v.push({ rule: 'too_cold', message: `Poco abrigo para ${temperature} °C.`, item_ids: layers.map((i) => i.id) })
      }
    }
    const seasons = seasonForTemperature(temperature)
    const off = body.filter((i) => !i.seasons.some((s) => seasons.includes(s)))
    if (off.length) v.push({ rule: 'season', message: `${cap(off.map(label).join(', '))}: no es de temporada con ${temperature} °C.`, item_ids: off.map((i) => i.id) })
  }
  return v
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
