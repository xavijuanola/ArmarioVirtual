// Hand-built wardrobe shared by engine tests.
import type { ItemColor } from '../db'
import { PALETTE_BY_NAME, type Category, type Pattern, type Season } from '../taxonomy'
import type { EngineItem } from './rules'

const ALL: Season[] = ['spring', 'summer', 'autumn', 'winter']

export function item(
  id: string, category: Category, subcategory: string, colors: string[],
  o: { pattern?: Pattern; formality?: number; warmth?: number; seasons?: Season[]; style_scores?: Record<string, number> } = {},
): EngineItem {
  return {
    id,
    category,
    subcategory,
    colors: colors.map((n): ItemColor => ({ name: n, hex: PALETTE_BY_NAME[n].hex, neutral: PALETTE_BY_NAME[n].neutral })),
    pattern: o.pattern ?? 'solid',
    formality: o.formality ?? 3,
    warmth: o.warmth ?? 2,
    seasons: o.seasons ?? ALL,
    style_scores: o.style_scores ?? {},
  }
}

export const W = {
  whiteShirt: item('white-shirt', 'top', 'shirt', ['white'], { formality: 4 }),
  lightBlueShirt: item('lb-shirt', 'top', 'shirt', ['light blue'], { formality: 4 }),
  navyPolo: item('navy-polo', 'top', 'polo', ['navy'], { formality: 3, warmth: 1 }),
  greyTee: item('grey-tee', 'top', 't-shirt', ['grey'], { formality: 2, warmth: 1 }),
  graphicTee: item('graphic-tee', 'top', 'graphic tee', ['black', 'red'], { pattern: 'graphic', formality: 1, warmth: 1 }),
  sportsTop: item('sports-top', 'top', 'sports top', ['black'], { formality: 1, warmth: 1 }),
  checkShirt: item('check-shirt', 'top', 'shirt', ['red', 'navy'], { pattern: 'checked', formality: 3 }),

  dressPants: item('dress-pants', 'bottom', 'dress pants', ['charcoal'], { formality: 5 }),
  chinos: item('chinos', 'bottom', 'chinos', ['beige'], { formality: 3 }),
  jeans: item('jeans', 'bottom', 'jeans', ['denim'], { formality: 2, warmth: 3 }),
  sweatpants: item('sweatpants', 'bottom', 'sweatpants', ['grey'], { formality: 1 }),
  athleticShorts: item('ath-shorts', 'bottom', 'athletic shorts', ['black'], { formality: 1, warmth: 1, seasons: ['spring', 'summer'] }),

  dressShoes: item('dress-shoes', 'shoes', 'dress shoes', ['brown'], { formality: 5 }),
  loafers: item('loafers', 'shoes', 'loafers', ['dark brown'], { formality: 4 }),
  sneakers: item('sneakers', 'shoes', 'sneakers', ['white'], { formality: 2 }),
  runningShoes: item('running-shoes', 'shoes', 'running shoes', ['grey', 'orange'], { formality: 1 }),

  blazer: item('blazer', 'outerwear', 'blazer', ['navy'], { formality: 4, warmth: 3 }),
  coat: item('coat', 'outerwear', 'coat', ['camel'], { formality: 4, warmth: 5, seasons: ['autumn', 'winter'] }),
  hoodie: item('hoodie', 'knitwear', 'hoodie', ['grey'], { formality: 1, warmth: 3 }),
  sweater: item('sweater', 'knitwear', 'sweater', ['navy'], { formality: 3, warmth: 4, seasons: ['autumn', 'winter', 'spring'] }),
  parka: item('parka', 'outerwear', 'parka', ['olive'], { formality: 2, warmth: 5, seasons: ['autumn', 'winter'] }),

  tie: item('tie', 'accessory', 'tie', ['burgundy'], { formality: 5, warmth: 1 }),
  cap: item('cap', 'accessory', 'cap', ['black'], { formality: 1, warmth: 1 }),
}

export const WARDROBE: EngineItem[] = Object.values(W)
