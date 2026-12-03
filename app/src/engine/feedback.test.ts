import { describe, expect, it } from 'vitest'
import { learnTweaks, tweakPenalty, type ReasonedOutfit } from './feedback'
import { generate } from './generate'
import { DEFAULT_STYLES, styleByName } from './styles'
import { W, WARDROBE } from './test-fixtures'

const casual = styleByName(DEFAULT_STYLES, 'casual')!
const no = (reason: ReasonedOutfit['reason'], extra: Partial<ReasonedOutfit> = {}): ReasonedOutfit =>
  ({ style: 'casual', rating: -1, reason, created_at: '2026-11-20T10:00:00Z', ...extra })

describe('learnTweaks', () => {
  it('turns recent reasons into nudges and forgets old ones', () => {
    const t = learnTweaks([
      no('item', { reason_item: 'jeans' }), no('item', { reason_item: 'jeans' }), no('item', { reason_item: 'jeans' }),
      no('too_casual'), no('too_casual'), no('cold'),
      no('hot', { created_at: '2026-06-01T10:00:00Z' }), // too old
      { ...no('too_formal'), rating: 1 }, // likes carry no reason
    ], '2026-12-01')
    expect(t.avoid.get('jeans')).toBe(1)
    expect(t.formality).toEqual({ casual: 2 })
    expect(t.warmth).toBe(1)
  })
})

describe('tweakPenalty', () => {
  it('penalizes avoided items and outfits on the wrong side of the formality wish', () => {
    const t = learnTweaks([no('too_casual'), no('too_casual')], '2026-12-01')
    const sloppy = tweakPenalty([W.greyTee, W.sweatpants, W.sneakers], casual, t)
    const neat = tweakPenalty([W.navyPolo, W.chinos, W.sneakers], casual, t)
    expect(sloppy).toBeGreaterThan(neat)
    expect(tweakPenalty([W.jeans], casual, { avoid: new Map([['jeans', 1]]), formality: {}, warmth: 0 })).toBe(15)
  })

  it('makes the generator stop proposing an item the user said they dislike', () => {
    const base = generate(WARDROBE, { styles: [casual], count: 5 })
    const firstShoe = base.outfits[0].item_ids.find((id) => ['sneakers', 'loafers', 'dress-shoes', 'running-shoes'].includes(id))!
    const t = learnTweaks([no('item', { reason_item: firstShoe }), no('item', { reason_item: firstShoe })], '2026-12-01')
    const after = generate(WARDROBE, { styles: [casual], count: 5, tweaks: t })
    expect(after.outfits[0].item_ids).not.toContain(firstShoe)
    expect(after.outfits[0].rank).toBeLessThanOrEqual(after.outfits[0].result.score)
  })
})
