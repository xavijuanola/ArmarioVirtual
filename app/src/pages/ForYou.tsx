import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import OutfitCanvas from '../components/OutfitCanvas'
import SwipeCard, { type SwipeDir, type SwipeHandle } from '../components/SwipeCard'
import { BlobImage, Chip, btnPrimary } from '../components/ui'
import { db, logWear, newId, todayISO, type Item } from '../db'
import { forgotten, idleDays, inLaundry } from '../engine/availability'
import { generate, signature, type GenerateOptions, type GeneratedOutfit } from '../engine/generate'
import { trainPreference, type Feedback } from '../engine/preference'
import { styleByName } from '../engine/styles'
import { usePrefs } from '../prefs'
import { explainRemote, type ExplainOutfit } from '../processor'
import { useProcessorStatus } from '../queue'
import { PALETTE, PALETTE_BY_NAME, PATTERNS, subcategoryLabel } from '../taxonomy'

const BATCH = 5

// llm: explanation came from the PC's LLM; forgottenId: built around an item not worn for a long time
type Card = GeneratedOutfit & { llm?: boolean; forgottenId?: string }

/** Main screen: endless deck of generated outfits. Swipe right = like (saved), left = dislike. */
export default function ForYou() {
  const items = useLiveQuery(() => db.items.toArray(), [])
  const rated = useLiveQuery(() => db.outfits.toArray(), [])
  const wearlogs = useLiveQuery(() => db.wearlogs.toArray(), [])
  const { styles, recencyDays, laundryDays, forgottenDays } = usePrefs()
  const pc = useProcessorStatus()
  const [params, setParams] = useSearchParams()

  const [styleName, setStyleName] = useState('')
  const [colors, setColors] = useState<string[]>([])
  const locked = useMemo(() => params.getAll('lock'), [params])
  const [temperature, setTemperature] = useState<number | null>(null)
  const [occasion, setOccasion] = useState('')
  const [panel, setPanel] = useState<'' | 'colors' | 'items' | 'more'>('')

  const [deck, setDeck] = useState<Card[]>([])
  const [notes, setNotes] = useState<string[]>([])
  const [exhausted, setExhausted] = useState(false)
  const shown = useRef(new Set<string>())
  const forgottenShown = useRef(new Set<string>())
  const card = useRef<SwipeHandle>(null)

  const byId = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items])
  const ready = !!items && !!rated && !!wearlogs

  // Preference model from likes/dislikes (skipped below the threshold inside trainPreference).
  const model = useMemo(() => {
    if (!rated) return undefined
    const fb: Feedback[] = rated
      .filter((o) => o.rating !== 0)
      .map((o) => ({ items: o.item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i), style: o.style, liked: o.rating === 1 }))
      .filter((f) => f.items.length >= 2)
    return trainPreference(fb, styles.map((s) => s.name))
  }, [rated, byId, styles])

  const chosenStyles = useMemo(() => {
    const s = styleByName(styles, styleName)
    return s ? [s] : styles
  }, [styles, styleName])

  const refill = useCallback(() => {
    if (!items || !rated || !wearlogs) return
    const today = todayISO()
    const exclude = new Set([...shown.current, ...rated.map((o) => signature(o.item_ids))])
    // Items in the wash are left out unless the user locked them on purpose.
    const available = items.filter((i) => locked.includes(i.id) || !inLaundry(i, today, laundryDays))
    const opts: GenerateOptions = {
      styles: chosenStyles,
      temperature: temperature ?? undefined,
      locked,
      colors,
      wearLog: wearlogs,
      today: todayISO(),
      recencyDays,
      preference: model ? (its, st) => model.predict(its, st) : undefined,
      exclude,
      count: BATCH,
    }
    const r = generate(available, opts)
    const batch: Card[] = [...r.outfits]
    // Now and then (one card per batch) an outfit around a forgotten item, if one fits the filters.
    for (const f of forgotten(available, today, forgottenDays, laundryDays)) {
      if (forgottenShown.current.has(f.id) || locked.includes(f.id)) continue
      forgottenShown.current.add(f.id)
      const k = batch.findIndex((o) => !o.forgottenId && o.item_ids.includes(f.id))
      if (k >= 0) { // already in this batch: just say so on that card
        batch[k] = { ...batch[k], forgottenId: f.id }
        break
      }
      const extra = generate(available, { ...opts, locked: [...locked, f.id], exclude: new Set([...exclude, ...batch.map((o) => o.signature)]), count: 1 }).outfits[0]
      if (extra) {
        batch.splice(Math.min(2, batch.length), 0, { ...extra, forgottenId: f.id })
        break
      }
    }
    batch.forEach((o) => shown.current.add(o.signature))
    setNotes(r.notes)
    if (!batch.length) setExhausted(true)
    setDeck((d) => [...d, ...batch])
  }, [items, rated, wearlogs, chosenStyles, temperature, locked, colors, recencyDays, model, laundryDays, forgottenDays])

  // Better explanations from the PC's LLM for the next cards, as soon as the PC is reachable.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    if (!pc.reachable) return
    const batch = deck.filter((o) => !o.llm && !asked.current.has(o.signature)).slice(0, BATCH)
    if (!batch.length) return
    batch.forEach((o) => asked.current.add(o.signature))
    const payload: ExplainOutfit[] = batch.map((o, n) => ({
      id: `o${n}`,
      style: styleByName(styles, o.style)?.label ?? o.style,
      occasion,
      items: o.item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i).map((i) => ({
        id: i.id,
        category: i.category,
        subcategory: subcategoryLabel(i.category, i.subcategory),
        colors: i.colors.map((c) => PALETTE_BY_NAME[c.name]?.label.toLowerCase() ?? c.name),
        pattern: PATTERNS[i.pattern].toLowerCase(),
        formality: i.formality,
      })),
    }))
    explainRemote(payload)
      .then((got) => {
        const bySig = new Map(batch.map((o, n) => [o.signature, got[`o${n}`]]))
        setDeck((d) => d.map((o) => (bySig.get(o.signature) ? { ...o, explanation: bySig.get(o.signature)!, llm: true } : o)))
      })
      .catch(() => { /* keep template explanations */ })
  }, [deck, pc.reachable, styles, occasion, byId])

  // New filters: start a fresh deck.
  useEffect(() => {
    if (!ready) return
    shown.current = new Set()
    forgottenShown.current = new Set()
    setDeck([])
    setExhausted(false)
  }, [ready, styleName, colors, locked.join(), temperature])

  useEffect(() => {
    if (ready && deck.length < 2 && !exhausted) refill()
  }, [ready, deck.length, exhausted, refill])

  if (!ready) return null

  const top = deck[0]
  const decide = async (o: GeneratedOutfit, dir: SwipeDir, wear = false) => {
    setDeck((d) => d.filter((x) => x.signature !== o.signature))
    const style = styleByName(styles, o.style)
    await db.outfits.add({
      id: newId(),
      item_ids: o.item_ids,
      name: `${style?.label ?? o.style} · ${new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`,
      style: o.style,
      occasion: occasion.trim(),
      source: 'generated',
      favorite: false,
      rating: dir,
      explanation: o.explanation,
      created_at: new Date().toISOString(),
    })
    if (wear) await logWear(o.item_ids)
  }
  const toggleLock = (id: string) => {
    const next = locked.includes(id) ? locked.filter((x) => x !== id) : [...locked, id]
    setParams(next.map((l): [string, string] => ['lock', l]))
  }
  const feedbackCount = rated.filter((o) => o.rating !== 0).length

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Para ti</h1>
        <span className="text-xs text-stone-500">
          {model ? `Aprendiendo de ${model.n} valoraciones` : `${feedbackCount}/20 valoraciones para aprender tus gustos`}
        </span>
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Chip active={!styleName} onClick={() => setStyleName('')}>Cualquier estilo</Chip>
        {styles.map((s) => <Chip key={s.name} active={styleName === s.name} onClick={() => setStyleName(s.name)}>{s.label}</Chip>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip active={panel === 'colors' || colors.length > 0} onClick={() => setPanel(panel === 'colors' ? '' : 'colors')}>
          Colores{colors.length ? ` (${colors.length})` : ''}
        </Chip>
        <Chip active={panel === 'items' || locked.length > 0} onClick={() => setPanel(panel === 'items' ? '' : 'items')}>
          Con prenda{locked.length ? ` (${locked.length})` : ''}
        </Chip>
        <Chip active={panel === 'more' || temperature !== null || !!occasion} onClick={() => setPanel(panel === 'more' ? '' : 'more')}>
          {temperature !== null ? `${temperature} °C` : 'Temperatura'}{occasion ? ` · ${occasion}` : ''}
        </Chip>
      </div>

      {panel === 'colors' && (
        <div className="space-y-2 rounded-2xl bg-white p-3">
          <div className="text-xs text-stone-500">Outfits que lleven alguno de estos colores</div>
          <div className="grid grid-cols-10 gap-1.5">
            {PALETTE.map((p) => (
              <button
                key={p.name}
                aria-label={p.label}
                title={p.label}
                onClick={() => setColors((c) => (c.includes(p.name) ? c.filter((x) => x !== p.name) : [...c, p.name]))}
                className={`aspect-square rounded-full border ${colors.includes(p.name) ? 'ring-2 ring-stone-900 ring-offset-1' : 'border-stone-300'}`}
                style={{ background: p.hex }}
              />
            ))}
          </div>
          {colors.length > 0 && <button className="text-xs underline" onClick={() => setColors([])}>Quitar colores</button>}
        </div>
      )}
      {panel === 'items' && (
        <div className="space-y-2 rounded-2xl bg-white p-3">
          <div className="text-xs text-stone-500">Todos los outfits incluirán las prendas marcadas</div>
          <div className="grid max-h-64 grid-cols-5 gap-1.5 overflow-y-auto">
            {items.map((i) => (
              <button key={i.id} onClick={() => toggleLock(i.id)} className={`rounded-lg bg-stone-50 ${locked.includes(i.id) ? 'ring-2 ring-stone-900' : ''}`}>
                <BlobImage blob={i.images.thumbnail} className="aspect-square w-full object-contain" />
              </button>
            ))}
          </div>
        </div>
      )}
      {panel === 'more' && (
        <div className="space-y-3 rounded-2xl bg-white p-3 text-sm">
          <div className="flex items-center gap-2">
            <span className="w-24 text-stone-500">Temperatura</span>
            {temperature === null ? (
              <button className="underline" onClick={() => setTemperature(18)}>Indicar</button>
            ) : (
              <>
                <button className="h-8 w-8 rounded-lg border" onClick={() => setTemperature((t) => (t ?? 18) - 2)}>−</button>
                <span className="w-14 text-center font-medium">{temperature} °C</span>
                <button className="h-8 w-8 rounded-lg border" onClick={() => setTemperature((t) => (t ?? 18) + 2)}>+</button>
                <button className="ml-auto text-xs underline" onClick={() => setTemperature(null)}>Quitar</button>
              </>
            )}
          </div>
          <label className="flex items-center gap-2">
            <span className="w-24 text-stone-500">Ocasión</span>
            <input className="flex-1 rounded-lg border border-stone-300 p-2" value={occasion} onChange={(e) => setOccasion(e.target.value)} placeholder="Ej.: cena, oficina" />
          </label>
        </div>
      )}

      {locked.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-stone-600">
          Con:
          {locked.map((id) => byId.get(id)).filter(Boolean).map((i) => (
            <button key={i!.id} onClick={() => toggleLock(i!.id)} className="flex items-center gap-1 rounded-full bg-white py-0.5 pr-2 pl-0.5">
              <BlobImage blob={i!.images.thumbnail} className="h-6 w-6 rounded-full object-contain" /> ✕
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 p-8 text-center text-sm text-stone-500">
          Añade prendas para recibir propuestas. <Link to="/add" className="font-medium text-stone-900 underline">Añadir</Link>
        </div>
      ) : top ? (
        <div className="relative">
          {deck[1] && (
            <div className="pointer-events-none absolute inset-x-0 top-0 scale-95 opacity-60">
              <OutfitCanvas items={deck[1].item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)} />
            </div>
          )}
          <SwipeCard key={top.signature} ref={card} onSwipe={(dir) => decide(top, dir)}>
            <div className="space-y-3 rounded-3xl bg-white p-3 shadow-md">
              <div className="relative">
                <OutfitCanvas items={top.item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)} />
                <span className="absolute top-2 left-2 rounded-full bg-white/90 px-2.5 py-1 text-xs font-medium">
                  {styleByName(styles, top.style)?.label ?? top.style}
                </span>
                <span className="absolute top-2 right-2 rounded-full bg-stone-900 px-2.5 py-1 text-xs font-semibold text-white">{top.result.score}</span>
              </div>
              {top.forgottenId && byId.get(top.forgottenId) && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  💤 Hace {idleDays(byId.get(top.forgottenId)!, todayISO())} días que no te pones {subcategoryLabel(byId.get(top.forgottenId)!.category, byId.get(top.forgottenId)!.subcategory).toLowerCase()}. ¿Y si hoy sí?
                </p>
              )}
              <p className="px-1 text-sm text-stone-700">
                {top.explanation}
                {top.llm && <span className="ml-1 text-xs text-stone-400">✨</span>}
              </p>
            </div>
          </SwipeCard>
          <div className="mt-4 grid grid-cols-3 items-center gap-3">
            <button aria-label="No me gusta" className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-stone-300 bg-white text-2xl text-red-600 shadow-sm" onClick={() => card.current?.swipe(-1)}>✕</button>
            <button className={`${btnPrimary} text-xs`} onClick={() => decide(top, 1, true)}>Me lo pongo hoy</button>
            <button aria-label="Me gusta" className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-stone-300 bg-white text-2xl text-emerald-600 shadow-sm" onClick={() => card.current?.swipe(1)}>♥</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2 rounded-2xl bg-white p-6 text-center text-sm text-stone-600">
          {(notes.length ? notes : ['No quedan combinaciones nuevas con estos filtros.']).map((n) => <p key={n}>{n}</p>)}
          <p className="text-xs text-stone-400">Prueba otro estilo, quita filtros o añade más prendas.</p>
        </div>
      )}
    </div>
  )
}
