// Spanish template explanations (1-3 sentences) built from the components that weighed most.
import { PALETTE_BY_NAME } from '../taxonomy'
import type { OutfitScore } from './score'
import type { StyleDef } from './styles'

const color = (name: string) => (PALETTE_BY_NAME[name]?.label ?? name).toLowerCase()

export function explain(result: OutfitScore, style?: StyleDef): string {
  const out: string[] = result.violations.slice(0, 2).map((v) => v.message)
  const candidates: { text: string; salience: number }[] = []
  const { color: c, style: s, formality: f, recency: r, preference: p } = result.components
  const h = result.harmony

  if (c) {
    const clash = h.relations.find((x) => x.kind === 'clash')
    const comp = h.relations.find((x) => x.kind === 'complementary')
    const anal = h.relations.find((x) => x.kind === 'analogous')
    const text = clash
      ? `El ${color(clash.a)} y el ${color(clash.b)} chocan: los dos son muy intensos.`
      : comp
        ? `El ${color(comp.a)} y el ${color(comp.b)} se complementan.`
        : anal
          ? `El ${color(anal.a)} y el ${color(anal.b)} son tonos vecinos y combinan bien.`
          : h.accents.length === 0
            ? 'Colores neutros: combinan con todo.'
            : h.accents.length === 1
              ? `El ${color(h.accents[0].names[0])} da el toque de color sobre una base neutra.`
              : 'Varios colores llamativos compiten entre sí.'
    candidates.push({ text, salience: Math.abs(c.value - 0.5) * c.weight + 0.01 })
  }
  if (s && style) {
    const label = style.label.toLowerCase()
    if (s.value >= 0.6) candidates.push({ text: `Encaja muy bien con el estilo ${label}.`, salience: (s.value - 0.5) * s.weight })
    else if (s.value <= 0.4) candidates.push({ text: `No es lo más típico del estilo ${label}.`, salience: (0.5 - s.value) * s.weight })
  }
  if (f) {
    if (f.value === 1) candidates.push({ text: 'Todas las prendas tienen el mismo nivel de formalidad.', salience: 0.5 * f.weight })
    else if (f.value >= 0.75) candidates.push({ text: 'La formalidad de las prendas es coherente.', salience: 0.25 * f.weight })
  }
  if (r && r.value < 0.7) candidates.push({ text: 'Incluye prendas que te has puesto hace poco.', salience: (1 - r.value) * r.weight })
  if (p) {
    if (p.value >= 0.65) candidates.push({ text: 'Se parece a combinaciones que te han gustado.', salience: (p.value - 0.5) * p.weight })
    else if (p.value <= 0.35) candidates.push({ text: 'Se parece a combinaciones que no te gustaron.', salience: (0.5 - p.value) * p.weight })
  }

  candidates.sort((a, b) => b.salience - a.salience)
  for (const cand of candidates) {
    if (out.length >= 3) break
    out.push(cand.text)
  }
  return out.join(' ')
}
