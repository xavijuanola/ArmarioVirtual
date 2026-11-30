import { describe, expect, it } from 'vitest'
import { itemAllowed, outfitViolations, seasonForTemperature } from './rules'
import { DEFAULT_STYLES, styleByName, type StyleDef } from './styles'
import { item, W } from './test-fixtures'

const S = (name: string) => styleByName(DEFAULT_STYLES, name) as StyleDef
const rules = (v: { rule: string }[]) => v.map((x) => x.rule)

describe('style rules per item', () => {
  // For every default style: the obviously wrong items are rejected, the right ones allowed.
  const cases: Record<string, { wrong: (keyof typeof W)[]; right: (keyof typeof W)[] }> = {
    casual: { wrong: ['tie', 'dressPants', 'dressShoes'], right: ['greyTee', 'jeans', 'sneakers', 'hoodie', 'checkShirt'] },
    arreglado: { wrong: ['runningShoes', 'sweatpants', 'graphicTee', 'hoodie', 'sportsTop'], right: ['whiteShirt', 'chinos', 'loafers', 'blazer'] },
    formal: { wrong: ['sneakers', 'runningShoes', 'jeans', 'graphicTee', 'parka'], right: ['whiteShirt', 'dressPants', 'dressShoes', 'loafers', 'blazer', 'tie'] },
    deportivo: { wrong: ['dressShoes', 'whiteShirt', 'loafers', 'blazer', 'dressPants'], right: ['sportsTop', 'athleticShorts', 'runningShoes', 'hoodie', 'sweatpants'] },
    streetwear: { wrong: ['dressShoes', 'tie', 'blazer', 'dressPants'], right: ['graphicTee', 'jeans', 'sneakers', 'hoodie', 'cap'] },
    minimalista: { wrong: ['graphicTee', 'checkShirt'], right: ['greyTee', 'whiteShirt', 'chinos', 'sneakers', 'sweater'] },
  }
  it('covers every default style', () => expect(Object.keys(cases).sort()).toEqual(DEFAULT_STYLES.map((s) => s.name).sort()))
  for (const [style, { wrong, right }] of Object.entries(cases)) {
    it(`${style}: rejects ${wrong.join(', ')}`, () => {
      for (const k of wrong) expect(itemAllowed(W[k], S(style)), k).toBe(false)
    })
    it(`${style}: allows ${right.join(', ')}`, () => {
      for (const k of right) expect(itemAllowed(W[k], S(style)), k).toBe(true)
    })
  }

  it('gives one reason per item', () => {
    const v = outfitViolations([W.runningShoes], { style: S('arreglado') })
    expect(v.map((x) => x.rule)).toEqual(['excluded'])
  })

  it('formal requires dress shoes or loafers', () => {
    const boots = item('boots', 'shoes', 'boots', ['black'], { formality: 4 })
    expect(rules(outfitViolations([W.whiteShirt, W.dressPants, boots], { style: S('formal') }))).toContain('slot_subcategory')
  })
})

describe('outfit rules', () => {
  it('a classic outfit has no violations', () => {
    expect(outfitViolations([W.whiteShirt, W.chinos, W.loafers], { style: S('arreglado'), complete: true })).toEqual([])
  })

  it('requires top, bottom and shoes when complete', () => {
    const v = outfitViolations([W.whiteShirt, W.chinos], { complete: true })
    expect(v.map((x) => x.message)).toEqual(['Falta calzado.'])
    expect(outfitViolations([W.whiteShirt, W.chinos])).toEqual([]) // partial check
  })

  it('requires a layer below the configured temperature', () => {
    expect(rules(outfitViolations([W.greyTee, W.jeans, W.sneakers], { temperature: 10, complete: true }))).toContain('missing_slot')
    expect(rules(outfitViolations([W.greyTee, W.jeans, W.sneakers, W.sweater], { temperature: 10, complete: true }))).not.toContain('missing_slot')
  })

  it('formality spread within the outfit is at most 1', () => {
    expect(rules(outfitViolations([W.greyTee, W.dressPants]))).toContain('formality_spread')
    expect(rules(outfitViolations([W.navyPolo, W.chinos, W.loafers]))).not.toContain('formality_spread')
  })

  it('allows at most one bold pattern', () => {
    const striped = item('striped', 'bottom', 'chinos', ['navy'], { pattern: 'striped' })
    expect(rules(outfitViolations([W.checkShirt, striped]))).toContain('bold_patterns')
    expect(rules(outfitViolations([W.checkShirt, W.chinos]))).not.toContain('bold_patterns')
  })

  it('limits accent colors to the style maximum', () => {
    const red = item('red-tee', 'top', 't-shirt', ['red'], { formality: 2 })
    const green = item('green-chinos', 'bottom', 'chinos', ['green'], { formality: 2 })
    expect(rules(outfitViolations([red, green, W.sneakers], { style: S('minimalista') }))).toContain('accent_colors')
    expect(rules(outfitViolations([red, W.jeans, W.sneakers], { style: S('minimalista') }))).not.toContain('accent_colors')
  })

  it('checks warmth and season against temperature', () => {
    expect(rules(outfitViolations([W.greyTee, W.jeans, W.sneakers, W.coat], { temperature: 28 }))).toEqual(expect.arrayContaining(['too_warm', 'season']))
    expect(rules(outfitViolations([W.greyTee, W.jeans, W.sneakers, W.blazer], { temperature: 4 }))).toContain('too_cold')
    expect(rules(outfitViolations([W.greyTee, W.jeans, W.sneakers, W.parka], { temperature: 4 }))).toEqual([])
    expect(seasonForTemperature(30)).toEqual(['summer'])
    expect(seasonForTemperature(16)).toEqual(['spring', 'autumn'])
    expect(seasonForTemperature(5)).toEqual(['winter'])
  })

  it('flags two items in the same slot', () => {
    expect(rules(outfitViolations([W.greyTee, W.whiteShirt]))).toContain('duplicate_slot')
  })
})
