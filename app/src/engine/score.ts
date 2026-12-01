// Outfit score 0..100 from weighted components; hard-rule violations cap it.
import { colorHarmony, type ColorHarmony } from './color'
import { ENGINE } from './config'
import { outfitViolations, slotOf, type EngineItem, type OutfitContext, type Violation } from './rules'

export interface WearEntry { item_ids: string[]; date: string } // YYYY-MM-DD

export interface ScoreContext extends OutfitContext {
  /** Whole wardrobe, to min-max normalize style_scores per style. Defaults to the outfit items. */
  wardrobe?: EngineItem[]
  /** Precomputed normalizedStyleScores(wardrobe, style) — the generator passes it to avoid recomputing. */
  styleNorm?: Map<string, number>
  wearLog?: WearEntry[] | Map<string, string> // entries, or item id -> last worn date
  today?: string // YYYY-MM-DD
  recencyDays?: number
  /** Learned preference 0..1 (Phase 4); undefined = not enough feedback yet. */
  preference?: (items: EngineItem[]) => number | undefined
}

export type ComponentName = keyof typeof ENGINE.weights
export interface Component { value: number; weight: number }

export interface OutfitScore {
  score: number // 0..100
  components: Partial<Record<ComponentName, Component>>
  harmony: ColorHarmony
  violations: Violation[]
  stylePending: boolean // the style has no embedding scores for these items yet
}

/** Per-style min-max normalization of raw cosine scores across the wardrobe. */
export function normalizedStyleScores(wardrobe: EngineItem[], style: string): Map<string, number> {
  const raw = wardrobe.filter((i) => typeof i.style_scores?.[style] === 'number')
  const vals = raw.map((i) => i.style_scores[style])
  const [lo, hi] = [Math.min(...vals), Math.max(...vals)]
  return new Map(raw.map((i) => [i.id, hi > lo ? (i.style_scores[style] - lo) / (hi - lo) : 0.5]))
}

const DAY_MS = 86_400_000
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS)

export function lastWornMap(wearLog: WearEntry[]): Map<string, string> {
  const lastWorn = new Map<string, string>()
  for (const w of wearLog) for (const id of w.item_ids) if (!lastWorn.has(id) || lastWorn.get(id)! < w.date) lastWorn.set(id, w.date)
  return lastWorn
}

export function recencyValue(items: EngineItem[], wearLog: WearEntry[] | Map<string, string>, today: string, days: number): number {
  const lastWorn = wearLog instanceof Map ? wearLog : lastWornMap(wearLog)
  const penalties = items.map((i) => {
    const d = lastWorn.has(i.id) ? daysBetween(lastWorn.get(i.id)!, today) : Infinity
    return d < days ? (days - d) / days : 0
  })
  return 1 - penalties.reduce((a, b) => a + b, 0) / Math.max(1, items.length)
}

export function scoreOutfit(items: EngineItem[], ctx: ScoreContext = {}): OutfitScore {
  const W = ENGINE.weights
  const components: OutfitScore['components'] = {}
  const harmony = colorHarmony(items.map((i) => i.colors))
  components.color = { value: harmony.score, weight: W.color }

  const body = items.filter((i) => ['top', 'bottom', 'shoes', 'layer'].includes(slotOf(i)))
  if (body.length >= 2) {
    const f = body.map((i) => i.formality)
    components.formality = { value: Math.max(0, 1 - (Math.max(...f) - Math.min(...f)) * 0.25), weight: W.formality }
  }

  let stylePending = false
  if (ctx.style) {
    const norm = ctx.styleNorm ?? normalizedStyleScores(ctx.wardrobe ?? items, ctx.style.name)
    const vals = items.map((i) => norm.get(i.id)).filter((v): v is number => v !== undefined)
    if (vals.length) {
      components.style = { value: vals.reduce((a, b) => a + b, 0) / vals.length, weight: W.style * ctx.style.style_score_weight }
    }
    stylePending = vals.length < items.length
  }

  if (ctx.wearLog && ctx.today) {
    components.recency = { value: recencyValue(items, ctx.wearLog, ctx.today, ctx.recencyDays ?? ENGINE.recency.days), weight: W.recency }
  }
  const pref = ctx.preference?.(items)
  if (pref !== undefined) components.preference = { value: pref, weight: W.preference }

  const parts = Object.values(components)
  const total = (100 * parts.reduce((a, c) => a + c.value * c.weight, 0)) / parts.reduce((a, c) => a + c.weight, 0)
  const violations = outfitViolations(items, ctx)
  const cap = ENGINE.violationCap - ENGINE.violationStep * (violations.length - 1)
  const score = Math.round(violations.length ? Math.max(0, Math.min(total, cap)) : total)
  return { score, components, harmony, violations, stylePending }
}
