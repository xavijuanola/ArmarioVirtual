import { DEFAULT_STYLES } from '../engine/styles'
import { Chip } from './ui'

/** Pick one style; `optional` adds a "Sin estilo" choice (value ''). */
export default function StyleChips({ value, onChange, optional = false }: { value: string; onChange: (s: string) => void; optional?: boolean }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {optional && <Chip active={!value} onClick={() => onChange('')}>Sin estilo</Chip>}
      {DEFAULT_STYLES.map((s) => (
        <Chip key={s.name} active={value === s.name} onClick={() => onChange(s.name)}>{s.label}</Chip>
      ))}
    </div>
  )
}
