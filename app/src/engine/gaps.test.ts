import { describe, expect, it } from 'vitest'
import { countOutfits, wardrobeGaps } from './gaps'
import { DEFAULT_STYLES, styleByName } from './styles'
import { item, W, WARDROBE } from './test-fixtures'

const formal = styleByName(DEFAULT_STYLES, 'formal')!
const casual = styleByName(DEFAULT_STYLES, 'casual')!

describe('countOutfits', () => {
  it('counts rule-valid top + bottom + shoes combinations of a style', () => {
    const n = countOutfits(WARDROBE, casual)
    expect(n).toBeGreaterThan(0)
    // Adding a second pair of casual shoes can only add outfits.
    expect(countOutfits([...WARDROBE, item('s2', 'shoes', 'sneakers', ['black'], { formality: 2 })], casual)).toBeGreaterThan(n)
  })

  it('is zero when a required slot has nothing the style allows', () => {
    expect(countOutfits([W.whiteShirt, W.dressPants], formal)).toBe(0)
  })

  it('counts only outfits containing a fixed item', () => {
    const shoes = item('new', 'shoes', 'dress shoes', ['black'], { formality: 5 })
    expect(countOutfits([W.whiteShirt, W.dressPants], formal, shoes)).toBeGreaterThan(0)
    expect(countOutfits([W.whiteShirt, W.dressPants], formal, W.runningShoes)).toBe(0)
  })
})

describe('wardrobeGaps', () => {
  it('suggests the missing slot when a style has no shoes', () => {
    const g = wardrobeGaps([W.whiteShirt, W.lightBlueShirt, W.dressPants], [formal])[0]
    expect(g.count).toBe(0)
    expect(g.perSlot.shoes).toBe(0)
    expect(g.suggestion).toMatchObject({ slot: 'shoes', category: 'shoes' })
    expect(['dress shoes', 'loafers']).toContain(g.suggestion!.subcategory)
    expect(g.suggestion!.gain).toBeGreaterThan(0)
  })

  it('runs over the whole fixture wardrobe and every default style quickly', () => {
    const t = performance.now()
    const all = wardrobeGaps(WARDROBE, DEFAULT_STYLES)
    expect(all).toHaveLength(DEFAULT_STYLES.length)
    expect(performance.now() - t).toBeLessThan(1500)
  })
})
