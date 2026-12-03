// Outfit generation: beam search over slots, hard rules prune, score ranks, diversity picks.
import { ENGINE } from './config'
import { explain } from './explain'
import { tweakPenalty, type Tweaks } from './feedback'
import { itemAllowed, outfitViolations, seasonForTemperature, slotOf, type EngineItem } from './rules'
import { lastWornMap, normalizedStyleScores, scoreOutfit, type OutfitScore, type WearEntry } from './score'
import type { Slot, StyleDef } from './styles'

export interface GenerateOptions {
  /** One style, or several to mix ("cualquiera"). */
  styles: StyleDef[]
  temperature?: number
  /** Item ids every outfit must contain ("build around this coat"). */
  locked?: string[]
  /** Palette color names; every outfit must contain at least one of them. */
  colors?: string[]
  wearLog?: WearEntry[]
  today?: string
  recencyDays?: number
  /** Learned preference 0..1, or undefined while there is not enough feedback. */
  preference?: (items: EngineItem[], style: string) => number | undefined
  /** Outfit signatures not to propose again (already liked/disliked or already shown). */
  exclude?: Set<string>
  count?: number
  /** Nudges from "¿por qué no?" reasons: lower the ranking of matching outfits (not their score). */
  tweaks?: Tweaks
}

export interface GeneratedOutfit {
  item_ids: string[]
  style: string
  result: OutfitScore
  rank: number // score minus tweak penalties: what outfits are sorted by
  explanation: string
  signature: string
}

export interface GenerateResult {
  outfits: GeneratedOutfit[]
  /** Spanish notes when constraints make outfits impossible (e.g. locked item not allowed by the style). */
  notes: string[]
}

export const signature = (ids: string[]) => [...ids].sort().join('|')

const SLOT_ORDER: Slot[] = ['top', 'bottom', 'shoes', 'layer', 'socks', 'accessory']
const NOT_ALLOWED = '\u0000not-allowed:' // internal marker, merged into one Spanish note
const COLOR_BONUS = 1000 // keeps states that already satisfy the color filter ahead in the beam

/** Per-item weather checks, applied before the search so the beam only sees wearable items. */
function wearable(item: EngineItem, temperature?: number): boolean {
  if (temperature === undefined) return true
  const t = ENGINE.temperature
  const body = ['top', 'bottom', 'shoes', 'layer'].includes(slotOf(item))
  if (!body) return true
  if (temperature > t.hotAbove && item.warmth >= t.hotMaxWarmth) return false
  const seasons = seasonForTemperature(temperature)
  return item.seasons.some((s) => seasons.includes(s))
}

interface State { items: EngineItem[]; key: number; result: OutfitScore }

/** Best states, but no item (except locked ones) in more than maxPerItem of them, so the final pool stays varied. */
function diverseBeam(sorted: State[], locked: Set<string>, beamWidth: number): State[] {
  const { maxPerItem } = ENGINE.generator
  const uses = new Map<string, number>()
  const seen = new Set<string>()
  const out: State[] = []
  for (const st of sorted) {
    if (out.length >= beamWidth) break
    const sig = signature(st.items.map((i) => i.id))
    if (seen.has(sig) || st.items.some((i) => !locked.has(i.id) && (uses.get(i.id) ?? 0) >= maxPerItem)) continue
    seen.add(sig)
    st.items.forEach((i) => uses.set(i.id, (uses.get(i.id) ?? 0) + 1))
    out.push(st)
  }
  return out
}

function generateForStyle(wardrobe: EngineItem[], style: StyleDef, o: GenerateOptions, lastWorn: Map<string, string>, notes: string[]): GeneratedOutfit[] {
  const locked = wardrobe.filter((i) => o.locked?.includes(i.id))
  for (const l of locked) {
    if (!itemAllowed(l, style)) {
      notes.push(`${NOT_ALLOWED}${style.label.toLowerCase()}`)
      return []
    }
  }
  const lockedSlots = new Map<Slot, EngineItem>()
  for (const l of locked) {
    if (lockedSlots.has(slotOf(l))) {
      notes.push('Has fijado dos prendas del mismo hueco.')
      return []
    }
    lockedSlots.set(slotOf(l), l)
  }

  const usable = wardrobe.filter((i) => itemAllowed(i, style) && wearable(i, o.temperature))
  const layerRequired = o.temperature !== undefined && o.temperature < ENGINE.temperature.layerRequiredBelow
  const required = new Set<Slot>(['top', 'bottom', 'shoes', ...style.required_slots, ...(layerRequired ? ['layer' as Slot] : [])])
  const slots = SLOT_ORDER.filter((s) => required.has(s) || style.optional_slots.includes(s) || lockedSlots.has(s))

  const ctx = {
    style,
    temperature: o.temperature,
    styleNorm: normalizedStyleScores(wardrobe, style.name),
    wearLog: o.today ? lastWorn : undefined,
    today: o.today,
    recencyDays: o.recencyDays,
    preference: o.preference ? (items: EngineItem[]) => o.preference!(items, style.name) : undefined,
  }
  const wanted = new Set(o.colors ?? [])
  const hasColor = (items: EngineItem[]) => !wanted.size || items.some((i) => i.colors.some((c) => wanted.has(c.name)))

  let beam: State[] = [{ items: [], key: 0, result: scoreOutfit([], ctx) }]
  for (const slot of slots) {
    const fixed = lockedSlots.get(slot)
    const candidates: (EngineItem | null)[] = fixed ? [fixed] : usable.filter((i) => slotOf(i) === slot)
    if (!fixed && !required.has(slot)) candidates.push(null) // optional slot may stay empty
    if (!candidates.length) {
      if (required.has(slot)) notes.push(`No tienes prendas válidas para ${slot === 'layer' ? 'abrigo o punto' : slot === 'shoes' ? 'calzado' : slot === 'top' ? 'la parte de arriba' : 'la parte de abajo'} en este estilo.`)
      return []
    }
    const next: State[] = []
    for (const st of beam) {
      for (const c of candidates) {
        if (!c) {
          next.push(st)
          continue
        }
        const items = [...st.items, c]
        if (outfitViolations(items, { style, temperature: o.temperature }).length) continue
        const result = scoreOutfit(items, ctx)
        const rank = result.score - (o.tweaks ? tweakPenalty(items, style, o.tweaks) : 0)
        next.push({ items, result, key: rank + (hasColor(items) ? COLOR_BONUS : 0) })
      }
    }
    next.sort((a, b) => b.key - a.key)
    // Mixing styles runs one search per style, so each gets a narrower beam to stay fast on a phone.
    const width = o.styles.length > 1 ? ENGINE.generator.mixedBeamWidth : ENGINE.generator.beamWidth
    beam = diverseBeam(next, new Set(o.locked ?? []), width)
    if (!beam.length) return []
  }

  return beam
    .filter((st) => st.items.length && hasColor(st.items))
    .filter((st) => !outfitViolations(st.items, { style, temperature: o.temperature, complete: true }).length)
    .map((st) => {
      const ids = st.items.map((i) => i.id)
      const rank = st.result.score - (o.tweaks ? tweakPenalty(st.items, style, o.tweaks) : 0)
      return { item_ids: ids, style: style.name, result: st.result, rank, explanation: explain(st.result, style), signature: signature(ids) }
    })
}

/** Top outfits for the requested style(s), never two sharing more than maxShared items. */
export function generate(wardrobe: EngineItem[], o: GenerateOptions): GenerateResult {
  const notes: string[] = []
  const lastWorn = lastWornMap(o.wearLog ?? [])
  const all = o.styles.flatMap((s) => generateForStyle(wardrobe, s, o, lastWorn, notes))
  all.sort((a, b) => b.rank - a.rank)

  const count = o.count ?? ENGINE.generator.count
  const picked: GeneratedOutfit[] = []
  for (const cand of all) {
    if (picked.length >= count) break
    if (o.exclude?.has(cand.signature)) continue
    const ids = new Set(cand.item_ids)
    const tooSimilar = picked.some((p) => p.item_ids.filter((id) => ids.has(id)).length > ENGINE.generator.maxShared)
    if (!tooSimilar) picked.push(cand)
  }
  if (picked.length) return { outfits: picked, notes: [] }
  const styles = notes.filter((n) => n.startsWith(NOT_ALLOWED)).map((n) => n.slice(NOT_ALLOWED.length))
  const out = [...new Set(notes.filter((n) => !n.startsWith(NOT_ALLOWED)))]
  if (styles.length) out.unshift(`La prenda elegida no encaja en el estilo ${styles.join(', ')}.`)
  out.push('No hay combinaciones nuevas que cumplan las reglas con estos filtros.')
  return { outfits: [], notes: [...new Set(out)] }
}
