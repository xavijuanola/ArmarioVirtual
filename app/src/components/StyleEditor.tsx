import { useEffect, useState } from 'react'
import { DEFAULT_STYLES, type Slot, type StyleDef } from '../engine/styles'
import { setPrefs, usePrefs } from '../prefs'
import { runQueue } from '../queue'
import { pendingStyles } from '../sync'
import { CATEGORIES, PATTERNS, SUBCATEGORIES, type Category, type Pattern } from '../taxonomy'
import { Chip, Field, btnPrimary, btnSecondary } from './ui'

const OPTIONAL: { slot: Slot; label: string }[] = [
  { slot: 'layer', label: 'Abrigo / punto' },
  { slot: 'socks', label: 'Calcetines' },
  { slot: 'accessory', label: 'Accesorio' },
]
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/** Style list editor. Saving triggers /rescore when the PC is reachable; until then new styles are "pendiente". */
export default function StyleEditor() {
  const { styles } = usePrefs()
  const [editing, setEditing] = useState<StyleDef | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [base, setBase] = useState(styles[0]?.name ?? 'casual')
  const [pending, setPending] = useState<Set<string>>(new Set())
  useEffect(() => { pendingStyles().then(setPending) }, [styles])

  const save = (s: StyleDef) => {
    const next = isNew ? [...styles, s] : styles.map((x) => (x.name === s.name ? s : x))
    setPrefs({ styles: next })
    setEditing(null)
    void runQueue() // rescore on the PC if reachable
  }

  if (editing) return <StyleForm value={editing} isNew={isNew} taken={styles.map((s) => s.name)} onCancel={() => setEditing(null)} onSave={save} />

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-stone-100">
        {styles.map((s) => (
          <li key={s.name} className="flex items-center gap-2 py-2 text-sm">
            <span className="flex-1">
              {s.label}
              {pending.has(s.name) && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-900">pendiente</span>}
            </span>
            <button className="underline" onClick={() => { setIsNew(false); setEditing(structuredClone(s)) }}>Editar</button>
            {!DEFAULT_STYLES.some((d) => d.name === s.name) && (
              <button className="text-stone-400 underline" onClick={() => confirm(`¿Eliminar el estilo ${s.label}?`) && setPrefs({ styles: styles.filter((x) => x.name !== s.name) })}>Eliminar</button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 text-sm">
        <span className="text-stone-500">Nuevo, basado en</span>
        <select className="rounded-lg border border-stone-300 p-1.5" value={base} onChange={(e) => setBase(e.target.value)}>
          {styles.map((s) => <option key={s.name} value={s.name}>{s.label}</option>)}
        </select>
        <button
          className={btnSecondary}
          onClick={() => {
            const from = styles.find((s) => s.name === base)!
            setIsNew(true)
            setEditing({ ...structuredClone(from), name: '', label: '', description: '' })
          }}
        >
          Crear
        </button>
      </div>
      <button className="text-xs text-stone-500 underline" onClick={() => confirm('¿Volver a los estilos por defecto?') && setPrefs({ styles: structuredClone(DEFAULT_STYLES) })}>
        Restaurar estilos por defecto
      </button>
    </div>
  )
}

function StyleForm({ value, isNew, taken, onSave, onCancel }: { value: StyleDef; isNew: boolean; taken: string[]; onSave: (s: StyleDef) => void; onCancel: () => void }) {
  const [s, setS] = useState(value)
  const set = <K extends keyof StyleDef>(k: K, v: StyleDef[K]) => setS((x) => ({ ...x, [k]: v }))
  const name = isNew ? slug(s.label) : s.name
  const nameTaken = isNew && taken.includes(name)
  const valid = s.label.trim() && s.description.trim() && name && !nameTaken && s.formality_range[0] <= s.formality_range[1] && s.preferred_patterns.length > 0
  const shoes = s.slot_subcategories?.shoes ?? []

  return (
    <div className="space-y-4 text-sm">
      <Field label="Nombre">
        <input className="w-full rounded-xl border border-stone-300 p-2.5" value={s.label} onChange={(e) => set('label', e.target.value)} placeholder="Ej.: Oficina" />
        {nameTaken && <p className="text-xs text-red-700">Ya existe un estilo con ese nombre.</p>}
      </Field>
      <Field label="Descripción para el PC (en inglés)">
        <input className="w-full rounded-xl border border-stone-300 p-2.5" value={s.description} onChange={(e) => set('description', e.target.value)} placeholder="e.g. a business casual office outfit" />
      </Field>
      <Field label="Formalidad permitida">
        <div className="flex items-center gap-2">
          {[0, 1].map((k) => (
            <select key={k} className="rounded-lg border border-stone-300 p-1.5" value={s.formality_range[k]}
              onChange={(e) => { const r = [...s.formality_range] as [number, number]; r[k] = Number(e.target.value); set('formality_range', r) }}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          ))}
          <span className="text-xs text-stone-500">de 1 (informal) a 5 (formal)</span>
        </div>
      </Field>
      <Field label="Huecos obligatorios además de arriba, abajo y calzado">
        <div className="flex flex-wrap gap-2">
          {OPTIONAL.map(({ slot, label }) => (
            <Chip key={slot} active={s.required_slots.includes(slot)} onClick={() => {
              const req = toggle(s.required_slots, slot)
              setS((x) => ({ ...x, required_slots: req, optional_slots: OPTIONAL.map((o) => o.slot).filter((o) => !req.includes(o)) }))
            }}>{label}</Chip>
          ))}
        </div>
      </Field>
      <Field label="Estampados permitidos">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(PATTERNS) as Pattern[]).map((p) => (
            <Chip key={p} active={s.preferred_patterns.includes(p)} onClick={() => set('preferred_patterns', toggle(s.preferred_patterns, p))}>{PATTERNS[p]}</Chip>
          ))}
        </div>
      </Field>
      <Field label="Máximo de colores llamativos">
        <div className="flex gap-2">
          {[0, 1, 2, 3].map((n) => <Chip key={n} active={s.max_accent_colors === n} onClick={() => set('max_accent_colors', n)}>{String(n)}</Chip>)}
        </div>
      </Field>
      <Field label="Calzado obligatorio (vacío = cualquiera)">
        <div className="flex flex-wrap gap-2">
          {Object.entries(SUBCATEGORIES.shoes).map(([k, label]) => (
            <Chip key={k} active={shoes.includes(k)} onClick={() => {
              const next = toggle(shoes, k)
              set('slot_subcategories', next.length ? { ...s.slot_subcategories, shoes: next } : undefined)
            }}>{label}</Chip>
          ))}
        </div>
      </Field>
      <Field label="Prendas excluidas">
        <div className="space-y-2">
          {(Object.keys(SUBCATEGORIES) as Category[]).map((c) => (
            <div key={c}>
              <div className="text-xs text-stone-400">{CATEGORIES[c]}</div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(SUBCATEGORIES[c]).map(([k, label]) => (
                  <Chip key={k} active={s.excluded_subcategories.includes(k)} onClick={() => set('excluded_subcategories', toggle(s.excluded_subcategories, k))}>{label}</Chip>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Field>
      <Field label={`Peso de la puntuación del PC: ${Math.round(s.style_score_weight * 100)} %`}>
        <input type="range" min={0} max={1} step={0.1} value={s.style_score_weight} onChange={(e) => set('style_score_weight', Number(e.target.value))} className="w-full" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <button className={btnSecondary} onClick={onCancel}>Cancelar</button>
        <button className={btnPrimary} disabled={!valid} onClick={() => onSave({ ...s, name, label: s.label.trim(), description: s.description.trim() })}>Guardar</button>
      </div>
    </div>
  )
}
