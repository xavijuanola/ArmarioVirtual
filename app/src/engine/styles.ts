// Style definitions. Outfits are generated and judged BY STYLE; these rules are hard filters.
import type { Category, Pattern } from '../taxonomy'

export type Slot = 'top' | 'bottom' | 'shoes' | 'layer' | 'socks' | 'accessory'

export interface StyleDef {
  name: string // stable key, also sent to the processor
  label: string // Spanish UI label
  description: string // English text embedded by the processor for style_scores
  formality_range: [number, number]
  required_slots: Slot[]
  optional_slots: Slot[]
  /** Per-slot subcategory whitelist, e.g. formal shoes must be dress shoes or loafers. */
  slot_subcategories?: Partial<Record<Slot, string[]>>
  excluded_subcategories: string[]
  preferred_patterns: Pattern[] // items with other patterns are not allowed
  max_accent_colors: number
  style_score_weight: number // 0..1, how much embedding style_scores count
}

export const CATEGORY_SLOT: Record<Category, Slot> = {
  top: 'top',
  bottom: 'bottom',
  shoes: 'shoes',
  outerwear: 'layer',
  knitwear: 'layer',
  socks: 'socks',
  accessory: 'accessory',
}

const ALL_PATTERNS: Pattern[] = ['solid', 'striped', 'checked', 'print', 'graphic']
const CORE: Slot[] = ['top', 'bottom', 'shoes']
const OPTIONAL: Slot[] = ['layer', 'socks', 'accessory']
const SPORTY = ['sweatpants', 'athletic shorts', 'running shoes', 'sports top', 'sport socks']
const DRESSY = ['dress shoes', 'loafers', 'dress pants', 'blazer', 'tie', 'dress socks']

export const DEFAULT_STYLES: StyleDef[] = [
  {
    name: 'casual',
    label: 'Casual',
    description: 'a casual everyday outfit',
    formality_range: [1, 3],
    required_slots: CORE,
    optional_slots: OPTIONAL,
    excluded_subcategories: ['tie', 'dress socks'],
    preferred_patterns: ALL_PATTERNS,
    max_accent_colors: 2,
    style_score_weight: 0.5,
  },
  {
    name: 'arreglado',
    label: 'Arreglado',
    description: 'a smart casual outfit',
    formality_range: [3, 4],
    required_slots: CORE,
    optional_slots: OPTIONAL,
    excluded_subcategories: [...SPORTY, 'graphic tee', 'tank top', 'hoodie', 'sweatshirt', 'shorts', 'cap', 'sandals'],
    preferred_patterns: ['solid', 'striped', 'checked'],
    max_accent_colors: 2,
    style_score_weight: 0.5,
  },
  {
    name: 'formal',
    label: 'Formal',
    description: 'a formal elegant outfit with a suit',
    formality_range: [4, 5],
    required_slots: CORE,
    optional_slots: OPTIONAL,
    slot_subcategories: { shoes: ['dress shoes', 'loafers'] },
    excluded_subcategories: [...SPORTY, 'graphic tee', 'tank top', 'hoodie', 'sweatshirt', 'shorts', 'cap', 'sandals',
      'jeans', 'sneakers', 'denim jacket', 'bomber jacket', 'windbreaker', 'parka', 'casual socks'],
    preferred_patterns: ['solid', 'striped', 'checked'],
    max_accent_colors: 1,
    style_score_weight: 0.4,
  },
  {
    name: 'deportivo',
    label: 'Deportivo',
    description: 'a sporty athletic outfit',
    formality_range: [1, 2],
    required_slots: CORE,
    optional_slots: OPTIONAL,
    excluded_subcategories: [...DRESSY, 'shirt', 'coat', 'leather jacket', 'boots'],
    preferred_patterns: ALL_PATTERNS,
    max_accent_colors: 3,
    style_score_weight: 0.5,
  },
  {
    name: 'streetwear',
    label: 'Streetwear',
    description: 'a streetwear urban outfit',
    formality_range: [1, 3],
    required_slots: CORE,
    optional_slots: OPTIONAL,
    excluded_subcategories: [...DRESSY],
    preferred_patterns: ALL_PATTERNS,
    max_accent_colors: 2,
    style_score_weight: 0.6,
  },
  {
    name: 'minimalista',
    label: 'Minimalista',
    description: 'a minimalist outfit in plain neutral colors',
    formality_range: [1, 4],
    required_slots: CORE,
    optional_slots: OPTIONAL,
    excluded_subcategories: ['graphic tee'],
    preferred_patterns: ['solid'],
    max_accent_colors: 1,
    style_score_weight: 0.5,
  },
]

export const styleByName = (styles: StyleDef[], name?: string) => styles.find((s) => s.name === name)
