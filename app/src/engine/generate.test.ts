import { describe, expect, it } from 'vitest'
import { PALETTE, SUBCATEGORIES, type Category } from '../taxonomy'
import { generate, signature } from './generate'
import { outfitViolations, slotOf, type EngineItem } from './rules'
import { DEFAULT_STYLES, styleByName, type StyleDef } from './styles'
import { item, W, WARDROBE } from './test-fixtures'

const IN_CI = !!(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CI
const S = (name: string) => styleByName(DEFAULT_STYLES, name) as StyleDef
const byId = new Map(WARDROBE.map((i) => [i.id, i]))
const itemsOf = (ids: string[]) => ids.map((id) => byId.get(id)!)

describe('generate', () => {
  // For each default style, the obviously wrong items are never selected.
  const wrong: Record<string, (keyof typeof W)[]> = {
    casual: ['tie', 'dressPants'],
    arreglado: ['runningShoes', 'sweatpants', 'graphicTee', 'hoodie', 'sportsTop', 'athleticShorts'],
    formal: ['sneakers', 'runningShoes', 'jeans', 'graphicTee', 'hoodie', 'parka'],
    deportivo: ['dressShoes', 'loafers', 'whiteShirt', 'lightBlueShirt', 'blazer', 'dressPants', 'tie'],
    streetwear: ['dressShoes', 'loafers', 'tie', 'blazer', 'dressPants'],
    minimalista: ['graphicTee', 'checkShirt'],
  }
  for (const style of DEFAULT_STYLES) {
    it(`${style.name}: valid, complete outfits that never use the wrong items`, () => {
      const { outfits } = generate(WARDROBE, { styles: [style], count: 5 })
      expect(outfits.length).toBeGreaterThan(0)
      const banned = new Set(wrong[style.name].map((k) => W[k].id))
      for (const o of outfits) {
        expect(o.item_ids.filter((id) => banned.has(id))).toEqual([])
        const its = itemsOf(o.item_ids)
        expect(outfitViolations(its, { style, complete: true })).toEqual([])
        expect(new Set(its.map(slotOf))).toEqual(expect.objectContaining({}))
        for (const s of ['top', 'bottom', 'shoes']) expect(its.some((i) => slotOf(i) === s)).toBe(true)
        expect(o.explanation.length).toBeGreaterThan(0)
      }
    })
  }

  it('returns top 5 where no two outfits share more than 2 items', () => {
    const { outfits } = generate(WARDROBE, { styles: [S('casual')], count: 5 })
    expect(outfits).toHaveLength(5)
    for (let i = 0; i < outfits.length; i++)
      for (let j = i + 1; j < outfits.length; j++)
        expect(outfits[i].item_ids.filter((id) => outfits[j].item_ids.includes(id)).length).toBeLessThanOrEqual(2)
    const scores = outfits.map((o) => o.result.score)
    expect([...scores].sort((a, b) => b - a)).toEqual(scores)
  })

  it('builds every outfit around a locked item', () => {
    const { outfits } = generate(WARDROBE, { styles: [S('casual')], locked: [W.parka.id], count: 3 })
    expect(outfits.length).toBe(3)
    for (const o of outfits) expect(o.item_ids).toContain(W.parka.id)
  })

  it('explains why a locked item cannot be used in the style', () => {
    const r = generate(WARDROBE, { styles: [S('formal')], locked: [W.hoodie.id] })
    expect(r.outfits).toEqual([])
    expect(r.notes[0]).toBe('La prenda elegida no encaja en el estilo formal.')
    const mixed = generate(WARDROBE, { styles: [S('formal'), S('arreglado')], locked: [W.hoodie.id] })
    expect(mixed.notes[0]).toBe('La prenda elegida no encaja en el estilo formal, arreglado.')
  })

  it('mixes styles when several are given and labels each outfit', () => {
    const { outfits } = generate(WARDROBE, { styles: DEFAULT_STYLES, count: 8 })
    expect(new Set(outfits.map((o) => o.style)).size).toBeGreaterThan(1)
  })

  it('keeps only outfits containing one of the requested colors', () => {
    const { outfits } = generate(WARDROBE, { styles: [S('casual')], colors: ['olive'], count: 3 })
    expect(outfits.length).toBeGreaterThan(0)
    for (const o of outfits) expect(itemsOf(o.item_ids).some((i) => i.colors.some((c) => c.name === 'olive'))).toBe(true)
  })

  it('adds a warm layer when cold and drops heavy items when hot', () => {
    const cold = generate(WARDROBE, { styles: [S('casual')], temperature: 5, count: 3 }).outfits
    expect(cold.length).toBeGreaterThan(0)
    for (const o of cold) expect(itemsOf(o.item_ids).some((i) => slotOf(i) === 'layer' && i.warmth >= 4)).toBe(true)
    const hot = generate(WARDROBE, { styles: [S('casual')], temperature: 30, count: 3 }).outfits
    for (const o of hot) expect(itemsOf(o.item_ids).every((i) => i.warmth < 4)).toBe(true)
  })

  it('never proposes an excluded (already rated) outfit again', () => {
    const first = generate(WARDROBE, { styles: [S('casual')], count: 5 }).outfits
    const again = generate(WARDROBE, { styles: [S('casual')], count: 5, exclude: new Set(first.map((o) => o.signature)) }).outfits
    expect(again.length).toBeGreaterThan(0)
    for (const o of again) expect(first.map((f) => f.signature)).not.toContain(o.signature)
  })

  it('penalizes items worn in the last days', () => {
    const today = '2026-11-30'
    const base = generate(WARDROBE, { styles: [S('casual')], count: 1, today, wearLog: [] }).outfits[0]
    const worn = generate(WARDROBE, { styles: [S('casual')], count: 1, today, wearLog: [{ item_ids: base.item_ids, date: today }] }).outfits[0]
    expect(worn.signature).not.toBe(base.signature)
  })

  it('signature ignores order', () => expect(signature(['b', 'a'])).toBe(signature(['a', 'b'])))

  it('runs in well under 500 ms with 300 items', () => {
    const big: EngineItem[] = []
    const cats = Object.keys(SUBCATEGORIES) as Category[]
    let seed = 1
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let n = 0; n < 300; n++) {
      const cat = cats[n % cats.length]
      const subs = Object.keys(SUBCATEGORIES[cat])
      const color = PALETTE[Math.floor(rnd() * PALETTE.length)].name
      big.push(item(`i${n}`, cat, subs[Math.floor(rnd() * subs.length)], [color], {
        formality: 1 + Math.floor(rnd() * 5), warmth: 1 + Math.floor(rnd() * 5),
        style_scores: Object.fromEntries(DEFAULT_STYLES.map((s) => [s.name, rnd() * 0.1])),
      }))
    }
    for (const styles of [[S('casual')], DEFAULT_STYLES]) {
      const t = performance.now()
      const { outfits } = generate(big, { styles, count: 5, temperature: 14 })
      const ms = performance.now() - t
      console.log(`generate: 300 items, ${styles.length} style(s) -> ${outfits.length} outfits in ${ms.toFixed(0)} ms`)
      expect(outfits.length).toBe(5)
      // Spec budget is 500 ms on a phone. Locally (fast PC) keep a tighter bound; CI runners are slower.
      expect(ms).toBeLessThan(IN_CI ? 500 : 200)
    }
  })
})
