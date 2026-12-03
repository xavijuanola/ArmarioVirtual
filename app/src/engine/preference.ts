// On-device preference model: L2-regularized logistic regression over outfit features.
// Trained only once there are at least ENGINE.preference.minFeedback likes/dislikes.
import { colorHarmony } from './color'
import { ENGINE } from './config'
import { slotOf, type EngineItem } from './rules'

export interface Feedback { items: EngineItem[]; style: string; liked: boolean; weight?: number } // weight: e.g. 2 when the user said why
export interface PreferenceModel { predict: (items: EngineItem[], style: string) => number; n: number }

const BUCKETS = 32

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0) % BUCKETS
}

/** Pairwise item attributes + style, as a fixed-length vector. */
export function features(items: EngineItem[], style: string, styleNames: string[]): number[] {
  const f: number[] = styleNames.map((s) => (s === style ? 1 : 0))
  const colorPairs = new Array(BUCKETS).fill(0)
  const subPairs = new Array(BUCKETS).fill(0)
  let nn = 0, na = 0, aa = 0, pairs = 0
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const [a, b] = [items[i].colors[0], items[j].colors[0]]
      if (!a || !b) continue
      pairs++
      if (a.neutral && b.neutral) nn++
      else if (a.neutral || b.neutral) na++
      else aa++
      colorPairs[hash([a.name, b.name].sort().join('+'))]++
      subPairs[hash([items[i].subcategory, items[j].subcategory].sort().join('+'))]++
    }
  }
  const p = Math.max(1, pairs)
  const h = colorHarmony(items.map((i) => i.colors))
  const form = items.map((i) => i.formality)
  const rel = (k: string) => h.relations.filter((r) => r.kind === k).length
  f.push(
    nn / p, na / p, aa / p,
    rel('analogous'), rel('complementary'), rel('clash'), h.accents.length,
    form.reduce((x, y) => x + y, 0) / Math.max(1, form.length) / 5,
    form.length ? (Math.max(...form) - Math.min(...form)) / 4 : 0,
    items.filter((i) => i.pattern !== 'solid').length,
    items.reduce((x, i) => x + i.warmth, 0) / Math.max(1, items.length) / 5,
    items.some((i) => slotOf(i) === 'layer') ? 1 : 0,
    items.some((i) => slotOf(i) === 'accessory') ? 1 : 0,
    ...colorPairs.map((v) => v / p),
    ...subPairs.map((v) => v / p),
  )
  return f
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

/** Train on the user's feedback; undefined until there is enough of it (and both likes and dislikes). */
export function trainPreference(feedback: Feedback[], styleNames: string[]): PreferenceModel | undefined {
  const { minFeedback, l2, epochs, learningRate } = ENGINE.preference
  if (feedback.length < minFeedback || feedback.every((f) => f.liked) || feedback.every((f) => !f.liked)) return undefined
  const X = feedback.map((f) => features(f.items, f.style, styleNames))
  const y = feedback.map((f) => (f.liked ? 1 : 0))
  const sw = feedback.map((f) => f.weight ?? 1)
  const swSum = sw.reduce((a, b) => a + b, 0)
  const d = X[0].length
  const mean = Array.from({ length: d }, (_, k) => X.reduce((s, x) => s + x[k], 0) / X.length)
  const std = Array.from({ length: d }, (_, k) => Math.sqrt(X.reduce((s, x) => s + (x[k] - mean[k]) ** 2, 0) / X.length) || 1)
  const Z = X.map((x) => x.map((v, k) => (v - mean[k]) / std[k]))
  const w = new Array(d).fill(0)
  let b = 0
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(d).fill(0)
    let gb = 0
    for (let i = 0; i < Z.length; i++) {
      const err = sw[i] * (sigmoid(Z[i].reduce((s, v, k) => s + v * w[k], b)) - y[i])
      for (let k = 0; k < d; k++) gw[k] += err * Z[i][k]
      gb += err
    }
    for (let k = 0; k < d; k++) w[k] -= learningRate * (gw[k] / swSum + l2 * w[k])
    b -= learningRate * (gb / swSum)
  }
  return {
    n: feedback.length,
    predict: (items, style) => {
      const x = features(items, style, styleNames)
      return sigmoid(x.reduce((s, v, k) => s + ((v - mean[k]) / std[k]) * w[k], b))
    },
  }
}
