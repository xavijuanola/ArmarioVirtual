import { describe, expect, it } from 'vitest'
import { judgePurchase } from './buy'
import { DEFAULT_STYLES } from './styles'
import { item, W, WARDROBE } from './test-fixtures'

describe('judgePurchase', () => {
  it('a versatile neutral piece is a good buy', () => {
    const r = judgePurchase(WARDROBE, item('new', 'top', 't-shirt', ['white'], { formality: 2 }), DEFAULT_STYLES, 0)
    expect(r.verdict).toBe('good')
    expect(r.total).toBeGreaterThanOrEqual(10)
  })

  it('something already owned is flagged first', () => {
    expect(judgePurchase(WARDROBE, W.greyTee, DEFAULT_STYLES, 1).verdict).toBe('duplicate')
  })

  it('a piece that combines with nothing', () => {
    // Formality 5 sweatpants: excluded from smart styles, too formal for the sporty ones.
    const r = judgePurchase(WARDROBE, item('odd', 'bottom', 'sweatpants', ['magenta'], { formality: 5, pattern: 'print' }), DEFAULT_STYLES, 0)
    expect(r.total).toBe(0)
    expect(r.verdict).toBe('no')
  })

  it('opens up a style that had no outfits', () => {
    const wardrobe = WARDROBE.filter((i) => i.category !== 'shoes' || i.subcategory === 'sneakers')
    const r = judgePurchase(wardrobe, item('ds', 'shoes', 'dress shoes', ['black'], { formality: 5 }), DEFAULT_STYLES, 0)
    expect(r.fills).toContain('formal')
    expect(r.verdict).toBe('good')
  })

  it('asks for more clothes first in a tiny wardrobe', () => {
    expect(judgePurchase([W.greyTee, W.jeans], W.sneakers, DEFAULT_STYLES, 0).verdict).toBe('few-items')
  })
})
