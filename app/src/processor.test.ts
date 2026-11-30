import { describe, expect, it } from 'vitest'
import { editedFields, toProcessedItem, type ProcessResponse } from './processor'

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
