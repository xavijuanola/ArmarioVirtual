import type { ItemAttributes } from '../db'
import { CATEGORIES, PALETTE, PALETTE_BY_NAME, PATTERNS, SEASONS, SUBCATEGORIES, type Category, type Season } from '../taxonomy'
import { Chip, Field, Scale } from './ui'

const MAX_COLORS = 3

export const emptyAttributes = (): ItemAttributes => ({
  category: 'top',
  subcategory: 't-shirt',
  colors: [],
  pattern: 'solid',
  formality: 2,
  seasons: ['spring', 'summer', 'autumn', 'winter'],
  warmth: 2,
  notes: '',
})

export default function ItemForm({ value, onChange }: { value: ItemAttributes; onChange: (v: ItemAttributes) => void }) {
  const set = <K extends keyof ItemAttributes>(k: K, v: ItemAttributes[K]) => onChange({ ...value, [k]: v })
  const subs = SUBCATEGORIES[value.category]

  const toggleColor = (name: string) => {
    const has = value.colors.some((c) => c.name === name)
    if (has) return set('colors', value.colors.filter((c) => c.name !== name))
    if (value.colors.length >= MAX_COLORS) return
    const p = PALETTE_BY_NAME[name]
    set('colors', [...value.colors, { name: p.name, hex: p.hex, neutral: p.neutral }])
  }
  const toggleSeason = (s: Season) =>
    set('seasons', value.seasons.includes(s) ? value.seasons.filter((x) => x !== s) : [...value.seasons, s])

  return (
    <div className="space-y-5">
      <Field label="Categoría">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(CATEGORIES) as Category[]).map((c) => (
            <Chip
              key={c}
              active={value.category === c}
              onClick={() => onChange({ ...value, category: c, subcategory: Object.keys(SUBCATEGORIES[c])[0] })}
            >
              {CATEGORIES[c]}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="Tipo">
        <div className="flex flex-wrap gap-2">
          {Object.entries(subs).map(([k, label]) => (
            <Chip key={k} active={value.subcategory === k} onClick={() => set('subcategory', k)}>
              {label}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label={`Colores (máx. ${MAX_COLORS}, el primero es el principal)`}>
        <div className="grid grid-cols-6 gap-2">
          {PALETTE.map((p) => {
            const idx = value.colors.findIndex((c) => c.name === p.name)
            return (
              <button
                key={p.name}
                type="button"
                title={p.label}
                aria-label={p.label}
                onClick={() => toggleColor(p.name)}
                className={`relative aspect-square rounded-full border ${idx >= 0 ? 'ring-2 ring-stone-900 ring-offset-2' : 'border-stone-300'}`}
                style={{ background: p.hex }}
              >
                {idx >= 0 && (
                  <span className="absolute -top-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-stone-900 text-[10px] text-white">
                    {idx + 1}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div className="text-sm text-stone-600">
          {value.colors.map((c) => PALETTE_BY_NAME[c.name]?.label ?? c.name).join(', ') || 'Ninguno'}
        </div>
      </Field>

      <Field label="Estampado">
        <div className="flex flex-wrap gap-2">
          {Object.entries(PATTERNS).map(([k, label]) => (
            <Chip key={k} active={value.pattern === k} onClick={() => set('pattern', k as ItemAttributes['pattern'])}>
              {label}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="Formalidad">
        <Scale value={value.formality} onChange={(v) => set('formality', v)} labels={['Informal', 'Formal']} />
      </Field>

      <Field label="Abrigo">
        <Scale value={value.warmth} onChange={(v) => set('warmth', v)} labels={['Fresco', 'Muy abrigado']} />
      </Field>

      <Field label="Temporadas">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(SEASONS) as Season[]).map((s) => (
            <Chip key={s} active={value.seasons.includes(s)} onClick={() => toggleSeason(s)}>
              {SEASONS[s]}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="Notas">
        <textarea
          value={value.notes}
          onChange={(e) => set('notes', e.target.value)}
          rows={2}
          className="w-full rounded-xl border border-stone-300 bg-stone-100 p-3 text-sm"
          placeholder="Marca, talla, cómo queda…"
        />
      </Field>
    </div>
  )
}
