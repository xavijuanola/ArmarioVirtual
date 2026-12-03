import { describe, expect, it } from 'vitest'
import { isActive } from './db'
import { listingText } from './vinted'

describe('listingText', () => {
  it('describes the item in Spanish and leaves the size to fill in', () => {
    const { title, description } = listingText({
      category: 'top', subcategory: 'shirt', pattern: 'striped', seasons: ['spring', 'summer'], times_worn: 2,
      colors: [{ name: 'navy', hex: '#1f2a44', neutral: true }, { name: 'white', hex: '#fff', neutral: true }],
    })
    expect(title).toBe('Camisa azul marino y blanco')
    expect(description).toMatch(/^Camisa en azul marino y blanco, rayas\./)
    expect(description).toMatch(/Muy poco uso/)
    expect(description).toMatch(/Talla: $/)
  })
})

describe('isActive', () => {
  it('is true only for items in the wardrobe', () => {
    expect(isActive({})).toBe(true)
    expect(isActive({ status: null })).toBe(true)
    expect(isActive({ status: { state: 'selling', since: '2026-12-01' } })).toBe(false)
  })
})
