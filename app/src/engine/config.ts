// Every tunable number of the engine lives here.
export const ENGINE = {
  /** Weights of the score components (renormalized over the components that apply). */
  weights: { color: 0.45, style: 0.35, formality: 0.2, recency: 0.15, preference: 0.25 },
  /** A score with any hard-rule violation is capped at this value (0..100), minus a step per extra violation. */
  violationCap: 40,
  violationStep: 8,

  color: {
    neutralChroma: 18, // LCh chroma below this counts as neutral even if the palette says accent
    hueGroupDeg: 30, // accents closer than this are the same hue
    analogousDeg: 40,
    complementaryDeg: [150, 210] as [number, number],
    clashDeg: [60, 140] as [number, number],
    highChroma: 40,
    base: { allNeutral: 0.85, oneAccent: 0.9, multiAccent: 0.65 },
    analogousBonus: 0.15,
    complementaryBonus: 0.15,
    clashPenalty: 0.45,
    secondaryColorWeight: 0.5, // second/third color of an item vs. its main color
  },

  /** Temperature rules (°C). */
  temperature: {
    layerRequiredBelow: 16,
    hotAbove: 24, // items with warmth >= hotMaxWarmth are too warm
    hotMaxWarmth: 4,
    coldBelow: 10, // the warmest layer must reach coldMinWarmth
    coldMinWarmth: 4,
    summerFrom: 22,
    winterBelow: 12,
  },

  formalityMaxSpread: 1,
  maxBoldPatterns: 1,

  recency: { days: 7 },
  laundry: { days: 4 }, // an item marked "para lavar" comes back by itself after this many days
  forgotten: { days: 45 }, // not worn (or, if never worn, not added) for this long
  /** "Qué me falta": count outfits up to countCap; candidate pieces are tried in these neutral colors. */
  gaps: { countCap: 200, colors: ['black', 'white', 'navy', 'grey', 'beige', 'brown'] },
  generator: { beamWidth: 80, mixedBeamWidth: 24, maxPerItem: 12, count: 5, maxShared: 2 },
  preference: { minFeedback: 20, l2: 0.05, epochs: 300, learningRate: 0.3 },
}

export type EngineConfig = typeof ENGINE
