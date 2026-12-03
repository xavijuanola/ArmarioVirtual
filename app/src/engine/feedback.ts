// "¿Por qué no?": reasons given when discarding an outfit, turned into small nudges for the generator.
import { daysBetween } from './score'
import type { EngineItem } from './rules'
import type { StyleDef } from './styles'

export type DislikeReason = 'colors' | 'too_formal' | 'too_casual' | 'item' | 'cold' | 'hot'

export const REASONS: [DislikeReason, string][] = [
  ['colors', 'Los colores'],
  ['too_formal', 'Muy formal'],
  ['too_casual', 'Muy informal'],
  ['cold', 'Pasaría frío'],
  ['hot', 'Pasaría calor'],
  ['item', 'Una prenda'],
]

export interface ReasonedOutfit {
  style: string
  rating: number
  reason?: DislikeReason
  reason_item?: string
  created_at: string
}

export interface Tweaks {
  avoid: Map<string, number> // item id -> 0..1, how strongly to avoid it
  formality: Record<string, number> // style -> -3..3, positive = wants it more formal
  warmth: number // -3..3, positive = wants warmer outfits
}

const WINDOW_DAYS = 60 // older reasons are forgotten: tastes and seasons change
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export function learnTweaks(outfits: ReasonedOutfit[], today: string): Tweaks {
  const t: Tweaks = { avoid: new Map(), formality: {}, warmth: 0 }
  for (const o of outfits) {
    if (o.rating !== -1 || !o.reason || daysBetween(o.created_at.slice(0, 10), today) > WINDOW_DAYS) continue
    if (o.reason === 'item' && o.reason_item) t.avoid.set(o.reason_item, Math.min(1, (t.avoid.get(o.reason_item) ?? 0) + 0.5))
    if (o.reason === 'too_formal' || o.reason === 'too_casual') {
      t.formality[o.style] = clamp((t.formality[o.style] ?? 0) + (o.reason === 'too_casual' ? 1 : -1), -3, 3)
    }
    if (o.reason === 'cold') t.warmth = clamp(t.warmth + 1, -3, 3)
    if (o.reason === 'hot') t.warmth = clamp(t.warmth - 1, -3, 3)
  }
  return t
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)

/** Points (0..~40) taken off an outfit's ranking; the score shown to the user is not changed. */
export function tweakPenalty(items: EngineItem[], style: StyleDef, t: Tweaks): number {
  let p = 0
  for (const i of items) p += 15 * (t.avoid.get(i.id) ?? 0)
  const bias = t.formality[style.name] ?? 0
  if (bias) {
    const mid = (style.formality_range[0] + style.formality_range[1]) / 2
    // Wants it more formal (bias > 0): outfits below the style's middle lose points, and the other way round.
    p += 4 * Math.abs(bias) * Math.max(0, Math.sign(bias) * (mid - mean(items.map((i) => i.formality))))
  }
  if (t.warmth) p += 4 * Math.abs(t.warmth) * Math.max(0, Math.sign(t.warmth) * (3 - mean(items.map((i) => i.warmth))))
  return p
}

export const noTweaks = (t: Tweaks) => !t.avoid.size && !Object.values(t.formality).some(Boolean) && !t.warmth
