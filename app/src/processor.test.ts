import { describe, expect, it } from 'vitest'
import { acceptExplanations, editedFields, preselected, toIdentified, toProcessedItem, type ProcessResponse } from './processor'

const response: ProcessResponse = {
  item_id: '0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a10',
  cutout_webp: btoa('RIFF....WEBPcutout'),
  thumbnail_webp: btoa('RIFF....WEBPthumb'),
  category: 'top',
  subcategory: 'shirt',
  colors: [{ name: 'navy', hex: '#1f2a44', neutral: true, share: 0.8 } as ProcessResponse['colors'][number]],
  pattern: 'solid',
  formality: 4,
  seasons: ['spring', 'autumn'],
  warmth: 2,
  style_scores: { formal: 0.12 },
  confidences: { category: 0.9 },
}

describe('toProcessedItem', () => {
  it('decodes images and maps attributes', async () => {
    const p = toProcessedItem(response)
    expect(p.images.cutout.type).toBe('image/webp')
    expect(await p.images.thumbnail.text()).toBe('RIFF....WEBPthumb')
    expect(p.attributes).toEqual({
      category: 'top', subcategory: 'shirt', colors: [{ name: 'navy', hex: '#1f2a44', neutral: true }],
      pattern: 'solid', formality: 4, seasons: ['spring', 'autumn'], warmth: 2, notes: '',
    })
    expect(p.style_scores).toEqual({ formal: 0.12 })
  })
})

describe('editedFields', () => {
  const predicted = toProcessedItem(response).attributes

  it('is empty when the prediction is accepted as-is (season order ignored)', () => {
    expect(editedFields(predicted, { ...predicted, seasons: ['autumn', 'spring'] })).toEqual([])
  })

  it('lists exactly the changed fields', () => {
    const reviewed = {
      ...predicted,
      subcategory: 'polo',
      colors: [...predicted.colors, { name: 'white', hex: '#f8f8f5', neutral: true }],
      notes: 'Zara',
    }
    expect(editedFields(predicted, reviewed)).toEqual(['subcategory', 'colors', 'notes'])
  })
})

describe('acceptExplanations', () => {
  const A = '0b6f1c1e-2f7e-4d9c-9a51-3f5f0c7e9a10'
  const sent = [{ id: 'o0', style: 'Casual', occasion: '', items: [{ id: A, category: 'top', subcategory: 'Camisa', colors: ['blanco'], pattern: 'liso', formality: 3 }] }]
  it('keeps only ids that were sent', () => {
    expect(acceptExplanations({ o0: 'Bien.', o9: 'Inventado.' }, sent)).toEqual({ o0: 'Bien.' })
  })
  it('drops text mentioning unknown ids, non-strings and overlong text', () => {
    expect(acceptExplanations({ o0: 'Usa 9f9f9f9f-0000-4000-8000-000000000000.' }, sent)).toEqual({})
    expect(acceptExplanations({ o0: 42 }, sent)).toEqual({})
    expect(acceptExplanations({ o0: 'x'.repeat(500) }, sent)).toEqual({})
    expect(acceptExplanations(undefined, sent)).toEqual({})
  })
})

describe('mirror photo identification', () => {
  it('preselects only a clear winner', () => {
    expect(preselected([{ item_id: 'jeans', similarity: 0.72 }, { item_id: 'chinos', similarity: 0.63 }])).toBe('jeans')
    expect(preselected([{ item_id: 'a', similarity: 0.65 }, { item_id: 'b', similarity: 0.649 }])).toBeUndefined() // tie
    expect(preselected([{ item_id: 'a', similarity: 0.5 }])).toBeUndefined() // weak
    expect(preselected([])).toBeUndefined()
  })
  it('drops candidates the phone does not have', () => {
    const r = toIdentified({ photo_webp: btoa('RIFF'), regions: [{ region: 'upper', crop_webp: btoa('x'), candidates: [
      { item_id: 'mine', similarity: 0.7 }, { item_id: 'unknown', similarity: 0.9 }] }] }, new Set(['mine']))
    expect(r.regions[0].candidates.map((c) => c.item_id)).toEqual(['mine'])
    expect(r.photo.type).toBe('image/webp')
  })
})
