// "¿Me lo compro?": what a garment seen in a shop would add to the wardrobe.
import { countOutfits, COUNT_CAP } from './gaps'
import type { EngineItem } from './rules'
import type { StyleDef } from './styles'

export type BuyVerdict = 'few-items' | 'duplicate' | 'good' | 'maybe' | 'no'

export interface BuyReport {
  verdict: BuyVerdict
  perStyle: { style: string; outfits: number; before: number }[] // outfits containing the new piece, per style
  total: number
  fills: string[] // styles with almost no outfits today that it would open up
}

/** Fewer active items than this and any verdict would be noise. */
export const MIN_WARDROBE = 8
const FEW = 3 // a style with fewer outfits than this has a gap

export function judgePurchase(wardrobe: EngineItem[], candidate: EngineItem, styles: StyleDef[], duplicates: number): BuyReport {
  const perStyle = styles.map((s) => ({ style: s.name, outfits: countOutfits(wardrobe, s, candidate), before: countOutfits(wardrobe, s, undefined, FEW) }))
  const total = Math.min(COUNT_CAP, perStyle.reduce((a, p) => a + p.outfits, 0))
  const fills = perStyle.filter((p) => p.before < FEW && p.outfits > 0).map((p) => p.style)
  const verdict: BuyVerdict = wardrobe.length < MIN_WARDROBE ? 'few-items'
    : duplicates > 0 ? 'duplicate'
    : fills.length || total >= 10 ? 'good'
    : total > 0 ? 'maybe' : 'no'
  return { verdict, perStyle, total, fills }
}
