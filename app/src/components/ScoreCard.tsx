import { explain } from '../engine/explain'
import type { OutfitScore } from '../engine/score'
import type { StyleDef } from '../engine/styles'

const tone = (s: number) => (s >= 75 ? 'text-emerald-700 border-emerald-600' : s >= 50 ? 'text-amber-700 border-amber-500' : 'text-red-700 border-red-500')

/** Score 0..100 + template explanation + rule violations. */
export default function ScoreCard({ result, style }: { result: OutfitScore; style?: StyleDef }) {
  return (
    <div className="flex gap-4 rounded-2xl bg-white p-4">
      <div className={`grid h-16 w-16 shrink-0 place-items-center rounded-full border-4 text-xl font-semibold ${tone(result.score)}`}>
        {result.score}
      </div>
      <div className="min-w-0 space-y-1 text-sm">
        <p>{explain(result, style)}</p>
        {result.violations.length > 2 && (
          <ul className="list-disc pl-4 text-xs text-red-700">
            {result.violations.slice(2).map((v, i) => <li key={i}>{v.message}</li>)}
          </ul>
        )}
        {style && result.stylePending && (
          <p className="text-xs text-stone-500">Estilo «{style.label}» pendiente para alguna prenda: se valora solo con las reglas.</p>
        )}
      </div>
    </div>
  )
}
