import { describe, expect, it } from 'vitest'
import { ENGINE } from './config'
import { explain } from './explain'
import { normalizedStyleScores, recencyValue, scoreOutfit } from './score'
import { DEFAULT_STYLES, styleByName, type StyleDef } from './styles'
import { item, W } from './test-fixtures'

const S = (name: string) => styleByName(DEFAULT_STYLES, name) as StyleDef
const vivid = (id: string, category: 'top' | 'bottom' | 'shoes', sub: string, hex: string) => ({
  ...item(id, category, sub, ['red'], { formality: 2 }), colors: [{ name: id, hex, neutral: false }],
})

describe('scoreOutfit', () => {
  it('navy + white + brown shoes scores higher than red + green + orange at high chroma', () => {
    const classic = [item('n', 'top', 'polo', ['navy']), item('w', 'bottom', 'chinos', ['white']), item('b', 'shoes', 'loafers', ['brown'])]
    const loud = [vivid('red', 'top', 't-shirt', '#e01010'), vivid('green', 'bottom', 'chinos', '#10c020'), vivid('orange', 'shoes', 'sneakers', '#ff8000')]
    expect(scoreOutfit(classic).score).toBeGreaterThan(scoreOutfit(loud).score + 20)
  })

  it('caps the score when a hard rule is broken and explains it', () => {
    const r = scoreOutfit([W.whiteShirt, W.chinos, W.runningShoes], { style: S('arreglado'), complete: true })
    expect(r.score).toBeLessThanOrEqual(ENGINE.violationCap)
    expect(r.violations.map((v) => v.rule)).toContain('excluded')
    expect(explain(r, S('arreglado'))).toMatch(/^Zapatillas de correr no encaja en el estilo arreglado\./)
  })

  it('scores lower the more rules are broken', () => {
    const one = scoreOutfit([W.whiteShirt, W.chinos, W.runningShoes], { style: S('arreglado') })
    const many = scoreOutfit([W.graphicTee, W.athleticShorts, W.runningShoes], { style: S('arreglado') })
    expect(many.violations.length).toBeGreaterThan(one.violations.length)
    expect(many.score).toBeLessThan(one.score)
  })

  it('uses normalized style scores weighted by the style', () => {
    const fits = (v: number) => ({ arreglado: v })
    const wardrobe = [
      item('a', 'top', 'shirt', ['white'], { formality: 4, style_scores: fits(0.2) }),
      item('b', 'bottom', 'chinos', ['beige'], { formality: 4, style_scores: fits(0.18) }),
      item('c', 'shoes', 'loafers', ['brown'], { formality: 4, style_scores: fits(0.19) }),
      item('x', 'top', 't-shirt', ['grey'], { formality: 3, style_scores: fits(0.05) }),
      item('y', 'bottom', 'jeans', ['denim'], { formality: 3, style_scores: fits(0.06) }),
      item('z', 'shoes', 'sneakers', ['white'], { formality: 3, style_scores: fits(0.07) }),
    ]
    const ctx = { style: S('arreglado'), wardrobe }
    const good = scoreOutfit(wardrobe.slice(0, 3), ctx)
    const meh = scoreOutfit(wardrobe.slice(3), ctx)
    expect(good.components.style!.value).toBeGreaterThan(0.8)
    expect(meh.components.style!.value).toBeLessThan(0.2)
    expect(good.score).toBeGreaterThan(meh.score)
    expect(good.components.style!.weight).toBeCloseTo(ENGINE.weights.style * S('arreglado').style_score_weight)
  })

  it('marks the style as pending when items have no embedding scores', () => {
    const r = scoreOutfit([W.whiteShirt, W.chinos, W.loafers], { style: S('arreglado') })
    expect(r.stylePending).toBe(true)
    expect(r.components.style).toBeUndefined()
  })

  it('penalizes items worn in the last N days', () => {
    const log = [{ item_ids: [W.jeans.id], date: '2026-11-29' }]
    expect(recencyValue([W.greyTee, W.jeans], log, '2026-11-30', 7)).toBeCloseTo(1 - (6 / 7) / 2)
    expect(recencyValue([W.greyTee, W.jeans], log, '2026-12-30', 7)).toBe(1)
    const fresh = scoreOutfit([W.greyTee, W.jeans, W.sneakers], { wearLog: [], today: '2026-11-30' })
    const worn = scoreOutfit([W.greyTee, W.jeans, W.sneakers], { wearLog: log, today: '2026-11-30' })
    expect(worn.score).toBeLessThan(fresh.score)
  })

  it('skips the preference component until it is available', () => {
    expect(scoreOutfit([W.greyTee, W.jeans]).components.preference).toBeUndefined()
    expect(scoreOutfit([W.greyTee, W.jeans], { preference: () => 0.9 }).components.preference?.value).toBe(0.9)
  })

  it('normalizes to 0.5 when every item has the same raw score', () => {
    const a = item('a', 'top', 't-shirt', ['white'], { style_scores: { casual: 0.1 } })
    expect(normalizedStyleScores([a], 'casual').get('a')).toBe(0.5)
  })
})

describe('explain', () => {
  const sentences = (s: string) => s.split(/(?<=\.)\s+/).filter(Boolean)

  it('gives 1 to 3 Spanish sentences', () => {
    for (const outfit of [[W.whiteShirt, W.chinos, W.loafers], [W.graphicTee, W.checkShirt, W.dressPants, W.runningShoes]]) {
      const n = sentences(explain(scoreOutfit(outfit, { style: S('formal'), complete: true }), S('formal'))).length
      expect(n).toBeGreaterThanOrEqual(1)
      expect(n).toBeLessThanOrEqual(3)
    }
  })

  it('talks about neutrals for an all-neutral outfit', () => {
    expect(explain(scoreOutfit([W.whiteShirt, W.chinos, W.loafers]))).toContain('Colores neutros')
  })

  it('names clashing colors', () => {
    const loud = [vivid('rojo', 'top', 't-shirt', '#e01010'), vivid('verde', 'bottom', 'chinos', '#10c020')]
    expect(explain(scoreOutfit(loud))).toContain('chocan')
  })
})
