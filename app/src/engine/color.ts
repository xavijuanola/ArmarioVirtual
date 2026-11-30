// Color harmony in LCh. Neutrals pair with anything; accents are judged by hue relations.
import type { ItemColor } from '../db'
import { ENGINE } from './config'

export interface Lch { L: number; C: number; h: number }

const lchCache = new Map<string, Lch>()

export function hexToLch(hex: string): Lch {
  let v = lchCache.get(hex)
  if (!v) lchCache.set(hex, (v = computeLch(hex)))
  return v
}

function computeLch(hex: string): Lch {
  const n = parseInt(hex.replace('#', ''), 16)
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)]
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29)
  const [fx, fy, fz] = [f(x), f(y), f(z)]
  const a = 500 * (fx - fy)
  const bb = 200 * (fy - fz)
  return { L: 116 * fy - 16, C: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 }
}

export const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

export interface Accent {
  names: string[] // palette names in this hue group
  hue: number
  chroma: number
  weight: number // 1 if it is some item's main color, else secondaryColorWeight
}

export type ColorRelation = { kind: 'analogous' | 'complementary' | 'clash'; a: string; b: string }

export interface ColorHarmony {
  score: number // 0..1
  accents: Accent[]
  relations: ColorRelation[]
}

const isAccent = (c: ItemColor, lch: Lch) => !c.neutral && lch.C >= ENGINE.color.neutralChroma

/** Group the outfit's accent colors by hue. */
export function accentGroups(itemColors: ItemColor[][]): Accent[] {
  const cfg = ENGINE.color
  const groups: Accent[] = []
  for (const colors of itemColors) {
    colors.forEach((c, i) => {
      const lch = hexToLch(c.hex)
      if (!isAccent(c, lch)) return
      const weight = i === 0 ? 1 : cfg.secondaryColorWeight
      const g = groups.find((g) => hueDistance(g.hue, lch.h) < cfg.hueGroupDeg)
      if (g) {
        if (!g.names.includes(c.name)) g.names.push(c.name)
        g.chroma = Math.max(g.chroma, lch.C)
        g.weight = Math.max(g.weight, weight)
      } else {
        groups.push({ names: [c.name], hue: lch.h, chroma: lch.C, weight })
      }
    })
  }
  return groups
}

export function colorHarmony(itemColors: ItemColor[][]): ColorHarmony {
  const cfg = ENGINE.color
  const accents = accentGroups(itemColors)
  let score = accents.length === 0 ? cfg.base.allNeutral : accents.length === 1 ? cfg.base.oneAccent : cfg.base.multiAccent
  const relations: ColorRelation[] = []
  for (let i = 0; i < accents.length; i++) {
    for (let j = i + 1; j < accents.length; j++) {
      const [a, b] = [accents[i], accents[j]]
      const d = hueDistance(a.hue, b.hue)
      const w = a.weight * b.weight
      const pair = { a: a.names[0], b: b.names[0] }
      if (d <= cfg.analogousDeg) {
        score += cfg.analogousBonus * w
        relations.push({ kind: 'analogous', ...pair })
      } else if (d >= cfg.complementaryDeg[0] && d <= cfg.complementaryDeg[1]) {
        score += cfg.complementaryBonus * w
        relations.push({ kind: 'complementary', ...pair })
      } else if (d >= cfg.clashDeg[0] && d <= cfg.clashDeg[1] && Math.min(a.chroma, b.chroma) >= cfg.highChroma) {
        score -= cfg.clashPenalty * w * Math.min(1.5, Math.min(a.chroma, b.chroma) / cfg.highChroma)
        relations.push({ kind: 'clash', ...pair })
      }
    }
  }
  return { score: Math.max(0, Math.min(1, score)), accents, relations }
}
