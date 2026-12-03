// "Qué me falta": how many complete outfits each style can make, and which new piece would add the most.
import { SUBCATEGORIES, PALETTE_BY_NAME, type Category } from '../taxonomy'
import { ENGINE } from './config'
import { itemAllowed, outfitViolations, slotOf, type EngineItem } from './rules'
import { CATEGORY_SLOT, type Slot, type StyleDef } from './styles'

/** Counting stops here: past it the style is well covered and the exact number does not matter. */
export const COUNT_CAP = ENGINE.gaps.countCap

export const countLabel = (n: number) => (n >= COUNT_CAP ? `${COUNT_CAP}+` : String(n))

const requiredSlots = (style: StyleDef): Slot[] => [...new Set<Slot>(['top', 'bottom', 'shoes', ...style.required_slots])]

/**
 * Number of rule-valid outfits of a style using one item per required slot (top, bottom, shoes and the style's
 * own required slots), up to `cap`. `fixed` forces an item into its slot (e.g. a garment one is thinking of buying).
 */
export function countOutfits(wardrobe: EngineItem[], style: StyleDef, fixed?: EngineItem, cap = COUNT_CAP): number {
  const slots = requiredSlots(style)
  const pools = slots.map((s) => (fixed && slotOf(fixed) === s ? [fixed] : wardrobe.filter((i) => slotOf(i) === s && itemAllowed(i, style))))
  if (fixed && !itemAllowed(fixed, style)) return 0
  if (pools.some((p) => !p.length)) return 0
  // Hard rules only get stricter as items are added, so invalid partial outfits are pruned early.
  let n = 0
  const walk = (k: number, picked: EngineItem[]) => {
    if (n >= cap) return
    if (k === pools.length) return void n++
    for (const it of pools[k]) {
      const next = [...picked, it]
      if (!outfitViolations(next, { style }).length) walk(k + 1, next)
      if (n >= cap) return
    }
  }
  walk(0, [])
  return n
}

export interface Suggestion {
  slot: Slot
  category: Category
  subcategory: string
  color: string // palette name
  gain: number // new outfits it would allow
}

export interface StyleGaps {
  style: string
  count: number // capped at COUNT_CAP
  perSlot: Partial<Record<Slot, number>> // items the style allows in each required slot
  suggestion?: Suggestion
}

/** A plain, solid, all-season garment of the middle formality the style allows: what one would buy to fill a gap. */
function hypothetical(category: Category, subcategory: string, color: string, style: StyleDef): EngineItem {
  const p = PALETTE_BY_NAME[color]
  const [lo, hi] = style.formality_range
  return {
    id: `new:${subcategory}:${color}`,
    category, subcategory,
    colors: [{ name: color, hex: p.hex, neutral: p.neutral }],
    pattern: 'solid',
    formality: Math.round((lo + hi) / 2),
    warmth: 3,
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    style_scores: {},
  }
}

/** Per style: outfits available now and the single plain piece (subcategory + neutral color) that adds the most. */
export function wardrobeGaps(wardrobe: EngineItem[], styles: StyleDef[]): StyleGaps[] {
  return styles.map((style) => {
    const count = countOutfits(wardrobe, style)
    const slots = requiredSlots(style)
    const perSlot = Object.fromEntries(slots.map((s) => [s, wardrobe.filter((i) => slotOf(i) === s && itemAllowed(i, style)).length]))
    let suggestion: Suggestion | undefined
    if (count < COUNT_CAP) {
      for (const slot of slots) {
        const cats = (Object.keys(CATEGORY_SLOT) as Category[]).filter((c) => CATEGORY_SLOT[c] === slot)
        for (const category of cats) {
          for (const sub of Object.keys(SUBCATEGORIES[category])) {
            for (const color of ENGINE.gaps.colors) {
              const cand = hypothetical(category, sub, color, style)
              if (!itemAllowed(cand, style)) break // same subcategory: no other color will be allowed either
              const gain = countOutfits(wardrobe, style, cand)
              if (gain > (suggestion?.gain ?? 0)) suggestion = { slot, category, subcategory: sub, color, gain }
            }
          }
        }
      }
    }
    return { style: style.name, count, perSlot, suggestion }
  })
}
