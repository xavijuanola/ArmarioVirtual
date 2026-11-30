import { describe, expect, it } from 'vitest'
import { features, trainPreference, type Feedback } from './preference'
import { DEFAULT_STYLES } from './styles'
import { item } from './test-fixtures'

const names = DEFAULT_STYLES.map((s) => s.name)
const outfit = (n: number, top: string, bottom: string, shoes: string) => [
  item(`t${n}`, 'top', n % 2 ? 'shirt' : 't-shirt', [top]),
  item(`b${n}`, 'bottom', n % 3 ? 'chinos' : 'jeans', [bottom]),
  item(`s${n}`, 'shoes', 'sneakers', [shoes]),
]

describe('preference model', () => {
  // The user likes navy + white and dislikes black + brown, across varied items.
  const feedback: Feedback[] = []
  for (let n = 0; n < 12; n++) {
    feedback.push({ items: outfit(n, 'white', 'navy', n % 2 ? 'white' : 'brown'), style: 'casual', liked: true })
    feedback.push({ items: outfit(100 + n, 'black', 'brown', n % 2 ? 'black' : 'brown'), style: 'casual', liked: false })
  }

  it('is skipped below the feedback threshold', () => {
    expect(trainPreference(feedback.slice(0, 19), names)).toBeUndefined()
  })

  it('needs both likes and dislikes', () => {
    expect(trainPreference(feedback.filter((f) => f.liked).concat(feedback.filter((f) => f.liked)), names)).toBeUndefined()
  })

  it('learns the user taste and generalizes to new items', () => {
    const m = trainPreference(feedback, names)!
    expect(m.n).toBe(24)
    const liked = m.predict(outfit(500, 'white', 'navy', 'grey'), 'casual')
    const disliked = m.predict(outfit(501, 'black', 'brown', 'grey'), 'casual')
    expect(liked).toBeGreaterThan(0.7)
    expect(disliked).toBeLessThan(0.3)
  })

  it('is deterministic', () => {
    const a = trainPreference(feedback, names)!.predict(outfit(9, 'white', 'navy', 'black'), 'casual')
    const b = trainPreference(feedback, names)!.predict(outfit(9, 'white', 'navy', 'black'), 'casual')
    expect(a).toBe(b)
  })

  it('features have a fixed length and one-hot the style', () => {
    const f1 = features(outfit(1, 'white', 'navy', 'brown'), 'formal', names)
    const f2 = features(outfit(2, 'black', 'black', 'black').slice(0, 2), 'casual', names)
    expect(f1.length).toBe(f2.length)
    expect(f1.slice(0, names.length)).toEqual(names.map((n) => (n === 'formal' ? 1 : 0)))
  })
})
