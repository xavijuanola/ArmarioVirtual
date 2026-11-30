import { describe, expect, it } from 'vitest'
import type { ItemColor } from '../db'
import { PALETTE_BY_NAME } from '../taxonomy'
import { accentGroups, colorHarmony, hexToLch, hueDistance } from './color'

const c = (...names: string[]): ItemColor[] =>
  names.map((n) => ({ name: n, hex: PALETTE_BY_NAME[n].hex, neutral: PALETTE_BY_NAME[n].neutral }))
// High-chroma colors outside the palette, as the processor may never produce them but users can.
const vivid = (name: string, hex: string): ItemColor[] => [{ name, hex, neutral: false }]

describe('hexToLch', () => {
  it('matches reference values', () => {
    expect(hexToLch('#ffffff').L).toBeCloseTo(100, 1)
    expect(hexToLch('#000000').L).toBeCloseTo(0, 1)
    const red = hexToLch('#ff0000')
    expect(red.L).toBeCloseTo(53.24, 1)
    expect(red.C).toBeCloseTo(104.55, 1)
    expect(red.h).toBeCloseTo(40, 0)
  })
  it('hue distance wraps around', () => {
    expect(hueDistance(350, 10)).toBe(20)
    expect(hueDistance(0, 180)).toBe(180)
  })
})

describe('colorHarmony', () => {
  it('navy + white + brown shoes beats red + green + orange at high chroma', () => {
    const classic = colorHarmony([c('navy'), c('white'), c('brown')])
    const loud = colorHarmony([vivid('red', '#e01010'), vivid('green', '#10c020'), vivid('orange', '#ff8000')])
    expect(classic.score).toBeGreaterThan(loud.score + 0.4)
    expect(loud.relations.some((r) => r.kind === 'clash')).toBe(true)
  })

  it('neutrals pair with anything: one accent on neutrals scores high', () => {
    expect(colorHarmony([c('red'), c('navy'), c('white')]).score).toBeGreaterThanOrEqual(0.85)
  })

  it('rewards analogous and complementary accents over clashing ones', () => {
    const analogous = colorHarmony([c('blue'), c('teal'), c('white')])
    const complementary = colorHarmony([c('blue'), c('yellow'), c('white')]) // opposite in LCh (not on the painter's wheel)
    const clash = colorHarmony([vivid('green', '#10c020'), vivid('magenta', '#d0108a'), c('white')])
    expect(analogous.relations[0]?.kind ?? 'same-group').not.toBe('clash')
    expect(complementary.relations).toEqual([{ kind: 'complementary', a: 'blue', b: 'yellow' }])
    expect(complementary.score).toBeGreaterThan(clash.score)
  })

  it('low-chroma clashing hues are not penalized', () => {
    const muted = colorHarmony([vivid('sage', '#8a9a80'), vivid('dusty rose', '#a08a90')])
    expect(muted.relations.filter((r) => r.kind === 'clash')).toEqual([])
  })

  it('groups same-hue accents and counts them once', () => {
    expect(accentGroups([c('red'), c('burgundy'), c('navy')]).length).toBeLessThanOrEqual(2)
    expect(accentGroups([c('red'), c('red')]).length).toBe(1)
    expect(accentGroups([c('black', 'white')])).toEqual([])
  })
})
