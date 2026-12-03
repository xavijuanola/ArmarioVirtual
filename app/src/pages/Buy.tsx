import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import OutfitCanvas from '../components/OutfitCanvas'
import { canTryOn, TryOnSheet } from '../components/TryOn'
import { BlobImage, btnPrimary, btnSecondary, PageTitle } from '../components/ui'
import { activeItems, itemFromPhoto, newId, type Item } from '../db'
import { judgePurchase, MIN_WARDROBE, type BuyVerdict } from '../engine/buy'
import { countLabel } from '../engine/gaps'
import { generate } from '../engine/generate'
import { resizeImage } from '../images'
import { getPrefs, styleTexts, usePrefs } from '../prefs'
import { likelyDuplicates, processPhoto } from '../processor'
import { enqueue, UPLOAD_PX, useProcessorStatus } from '../queue'
import { PALETTE_BY_NAME, subcategoryLabel } from '../taxonomy'

const VERDICT: Record<BuyVerdict, [string, string]> = {
  'few-items': ['Añade más ropa primero', `Con menos de ${MIN_WARDROBE} prendas en el armario no puedo decirte mucho.`],
  duplicate: ['Ya tienes algo muy parecido', 'Mira abajo: ¿de verdad necesitas otra?'],
  good: ['Buena compra', ''],
  maybe: ['Piénsatelo', 'Combina con poco de lo que tienes.'],
  no: ['No combina con tu armario', 'Con lo que tienes no sale ningún conjunto completo que cumpla las reglas de tus estilos.'],
}

/** Photo of a garment in a shop: does it fit the wardrobe? Nothing is saved unless "La compré". */
export default function Buy() {
  const navigate = useNavigate()
  const pc = useProcessorStatus()
  const { styles } = usePrefs()
  const items = useLiveQuery(() => activeItems(), [])
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File>()
  const [cand, setCand] = useState<Item>()
  const [similar, setSimilar] = useState<{ item_id: string; similarity: number }[]>([])
  const [state, setState] = useState<'' | 'busy' | string>('')
  const [trying, setTrying] = useState(false)
  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])

  const look = async (f?: File) => {
    if (!f || !items) return
    setFile(f)
    setCand(undefined)
    setState('busy')
    try {
      const id = newId()
      const p = await processPhoto(id, await resizeImage(f, UPLOAD_PX, 0.9), styleTexts(getPrefs().styles), items.map((i) => ({ id: i.id, category: i.category })), false)
      setCand(itemFromPhoto(id, p))
      setSimilar(p.similar ?? [])
      setState('')
    } catch (e) {
      setState(`No se pudo analizar: ${(e as Error).message}`)
    }
  }

  const result = useMemo(() => {
    if (!cand || !items) return undefined
    const dups = likelyDuplicates(similar, byId).map((s) => byId.get(s.item_id)!).filter(Boolean)
    const report = judgePurchase(items, cand, styles, dups.length)
    const all = [...items, cand]
    const examples = generate(all, { styles, locked: [cand.id], count: 3 }).outfits
    return { dups, report, examples, all: new Map(all.map((i) => [i.id, i])) }
  }, [cand, items, similar, byId, styles])

  const bought = async () => {
    if (!file) return
    await enqueue([file])
    navigate('/review')
  }

  if (!items) return null
  const label = (name: string) => styles.find((s) => s.name === name)?.label ?? name

  return (
    <div className="space-y-4">
      <button className="text-sm text-stone-500" onClick={() => navigate(-1)}>← Volver</button>
      <PageTitle>¿Me lo compro?</PageTitle>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { look(e.target.files?.[0]); e.target.value = '' }} />
      {!cand && (
        <div className="space-y-3 text-sm text-stone-600">
          <p>Haz una foto a la prenda en la tienda (mejor sola, colgada o sobre una superficie lisa). Te digo si ya tienes algo parecido y cuántos conjuntos nuevos te daría. No se guarda nada.</p>
          {pc.reachable === false && <p className="text-amber-700">Necesito el PC para analizar la foto y ahora no está disponible ({pc.message}).</p>}
          <button className={`${btnPrimary} w-full`} disabled={state === 'busy'} onClick={() => input.current?.click()}>
            {state === 'busy' ? 'Analizando…' : 'Hacer foto'}
          </button>
          {state && state !== 'busy' && <p className="text-red-700">{state}</p>}
        </div>
      )}

      {cand && result && (
        <>
          <div className="flex items-center gap-4 rounded-2xl bg-white p-3">
            <BlobImage blob={cand.images.thumbnail} className="h-24 w-24 shrink-0 rounded-xl bg-stone-50 object-contain" />
            <div className="min-w-0">
              <div className="font-display text-2xl">{subcategoryLabel(cand.category, cand.subcategory)}</div>
              <div className="text-sm text-stone-500">{cand.colors.map((c) => PALETTE_BY_NAME[c.name]?.label ?? c.name).join(', ')}</div>
            </div>
          </div>

          <section className={`space-y-1 rounded-2xl p-4 ${result.report.verdict === 'good' ? 'bg-emerald-50 text-emerald-800' : result.report.verdict === 'few-items' ? 'bg-white' : 'bg-amber-50 text-amber-900'}`}>
            <h2 className="font-display text-3xl">{VERDICT[result.report.verdict][0]}</h2>
            {VERDICT[result.report.verdict][1] && <p className="text-sm">{VERDICT[result.report.verdict][1]}</p>}
            {result.report.total > 0 && (
              <p className="text-sm">
                Te daría {countLabel(result.report.total)} conjuntos nuevos
                {result.report.fills.length > 0 && ` y abre un estilo en el que casi no tienes nada: ${result.report.fills.map(label).join(', ').toLowerCase()}`}.
              </p>
            )}
          </section>

          {result.dups.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Lo que ya tienes</h3>
              <div className="flex gap-2">
                {result.dups.map((d) => <BlobImage key={d.id} blob={d.images.thumbnail} className="h-20 w-20 rounded-xl bg-white object-contain" />)}
              </div>
            </div>
          )}

          {result.report.total > 0 && (
            <p className="text-xs text-stone-500">
              {result.report.perStyle.filter((p) => p.outfits > 0).map((p) => `${label(p.style)}: ${countLabel(p.outfits)}`).join(' · ')}
            </p>
          )}

          {result.examples.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Así lo llevarías</h3>
              <div className="grid grid-cols-3 gap-2">
                {result.examples.map((o) => (
                  <OutfitCanvas key={o.signature} items={o.item_ids.map((id) => result.all.get(id)).filter((i): i is Item => !!i)} thumbs />
                ))}
              </div>
            </div>
          )}

          {canTryOn(cand) && <button className={`${btnSecondary} w-full`} onClick={() => setTrying(true)}>Pruébatela</button>}
          <TryOnSheet open={trying} onClose={() => setTrying(false)} items={[cand]} />
          <div className="grid grid-cols-2 gap-3">
            <button className={btnSecondary} onClick={() => { setCand(undefined); input.current?.click() }}>Otra prenda</button>
            <button className={btnPrimary} onClick={bought}>La compré</button>
          </div>
          <p className="text-xs text-stone-400">«La compré» la manda al PC como prenda nueva y la revisas antes de guardarla. Mejor con una foto en casa, sobre fondo liso.</p>
        </>
      )}
    </div>
  )
}
