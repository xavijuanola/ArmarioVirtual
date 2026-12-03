import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import OutfitCanvas from '../components/OutfitCanvas'
import SwipeCard, { type SwipeDir, type SwipeHandle } from '../components/SwipeCard'
import { BlobImage, Chip, Sheet, SettingsLink, btnPrimary } from '../components/ui'
import Welcome from '../components/Welcome'
import { canTryOn, TryOnSheet } from '../components/TryOn'
import { activeItems, db, logWear, newId, todayISO, type Item } from '../db'
import { forgotten, idleDays, inLaundry } from '../engine/availability'
import { generate, signature, type GenerateOptions, type GeneratedOutfit } from '../engine/generate'
import { learnTweaks, REASONS, type DislikeReason } from '../engine/feedback'
import { trainPreference, type Feedback } from '../engine/preference'
import { styleByName } from '../engine/styles'
import { usePrefs } from '../prefs'
import { explainRemote, type ExplainOutfit } from '../processor'
import { useProcessorStatus } from '../queue'
import { outfitTemperature, useForecast } from '../weather'
import { PALETTE, PALETTE_BY_NAME, PATTERNS, subcategoryLabel } from '../taxonomy'

const BATCH = 5
// The look fills the screen but leaves the buttons visible above the tab bar.
const CANVAS_H = 'aspect-auto h-[clamp(17rem,calc(100dvh-29.5rem),34rem)]'

const verdict = (score: number) =>
  score >= 85 ? 'Combina muy bien' : score >= 70 ? 'Combina bien' : score >= 55 ? 'Puede funcionar' : 'Arriesgado'

// llm: explanation came from the PC's LLM; forgottenId: built around an item not worn for a long time
type Card = GeneratedOutfit & { llm?: boolean; forgottenId?: string }

/** Main screen: endless deck of generated outfits. Swipe right = like (saved), left = dislike. */
export default function ForYou() {
  const items = useLiveQuery(() => activeItems(), [])
  const rated = useLiveQuery(() => db.outfits.toArray(), [])
  const wearlogs = useLiveQuery(() => db.wearlogs.toArray(), [])
  const { styles, recencyDays, laundryDays, forgottenDays } = usePrefs()
  const pc = useProcessorStatus()
  const [params, setParams] = useSearchParams()

  const [styleName, setStyleName] = useState('')
  const [colors, setColors] = useState<string[]>([])
  const locked = useMemo(() => params.getAll('lock'), [params])
  const [temperature, setTemperature] = useState<number | null>(null) // set by hand; overrides the forecast
  const forecast = useForecast()
  const temp = temperature ?? (forecast ? outfitTemperature(forecast) : null)
  const [occasion, setOccasion] = useState('')
  const [panel, setPanel] = useState<'' | 'more'>('')
  const [expanded, setExpanded] = useState(false)
  const [trying, setTrying] = useState(false)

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
      .map((o) => ({ items: o.item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i), style: o.style, liked: o.rating === 1, weight: o.reason === 'colors' ? 2 : 1 }))
      .filter((f) => f.items.length >= 2)
    return trainPreference(fb, styles.map((s) => s.name))
  }, [rated, byId, styles])

  // "¿Por qué no?" answers: avoid a garment, more/less formal, warmer/cooler.
  const tweaks = useMemo(() => (rated ? learnTweaks(rated, todayISO()) : undefined), [rated])
  const [why, setWhy] = useState<{ id: string; items: string[]; pick?: boolean } | null>(null)
  const [noted, setNoted] = useState(false)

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
      temperature: temp ?? undefined,
      locked,
      colors,
      wearLog: wearlogs,
      today: todayISO(),
      recencyDays,
      preference: model ? (its, st) => model.predict(its, st) : undefined,
      exclude,
      count: BATCH,
      tweaks,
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
  }, [items, rated, wearlogs, chosenStyles, temp, locked, colors, recencyDays, model, tweaks, laundryDays, forgottenDays])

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
  }, [ready, styleName, colors, locked.join(), temp])

  useEffect(() => {
    if (ready && deck.length < 2 && !exhausted) refill()
  }, [ready, deck.length, exhausted, refill])

  if (!ready) return null

  const top = deck[0]
  const decide = async (o: GeneratedOutfit, dir: SwipeDir, wear = false) => {
    setDeck((d) => d.filter((x) => x.signature !== o.signature))
    const style = styleByName(styles, o.style)
    const id = newId()
    setWhy(dir === -1 && !wear ? { id, items: o.item_ids } : null)
    setNoted(false)
    await db.outfits.add({
      id,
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
  const giveReason = async (reason: DislikeReason, item?: string) => {
    if (!why) return
    if (reason === 'item' && !item) return setWhy({ ...why, pick: true })
    await db.outfits.update(why.id, { reason, ...(item && { reason_item: item }) })
    setWhy(null)
    setNoted(true)
  }
  const toggleLock = (id: string) => {
    const next = locked.includes(id) ? locked.filter((x) => x !== id) : [...locked, id]
    setParams(next.map((l): [string, string] => ['lock', l]))
  }
  const feedbackCount = rated.filter((o) => o.rating !== 0).length

  const now = new Date()
  const weekday = now.toLocaleDateString('es-ES', { weekday: 'long' })
  const hour = now.getHours()
  const hello = hour < 6 ? 'Buenas noches' : hour < 14 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches'
  const who = pc.health?.user && pc.health.user !== 'default' ? `, ${pc.health.user[0].toUpperCase()}${pc.health.user.slice(1)}` : ''
  const adjusted = colors.length + locked.length + (temperature !== null ? 1 : 0) + (occasion ? 1 : 0)

  if (items.length === 0) return <Welcome />

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between pt-2">
        <div>
          <div className="text-sm text-stone-500">{hello}{who}.</div>
          <h1 className="font-display text-[2.4rem] leading-tight capitalize">
            {weekday} {now.getDate()}
          </h1>
          {forecast && temperature === null && <div className="mt-1 text-sm text-stone-500">{forecast.min}–{forecast.max} °C</div>}
        </div>
        <SettingsLink />
      </header>

      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
        <button
          onClick={() => setPanel('more')}
          aria-label="Ajustar propuestas"
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm ${adjusted ? 'border-emerald-600 bg-emerald-50 text-emerald-700' : 'border-stone-300 text-stone-600'}`}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
          {adjusted ? adjusted : ''}
        </button>
        <Chip active={!styleName} onClick={() => setStyleName('')}>Cualquier estilo</Chip>
        {styles.map((s) => <Chip key={s.name} active={styleName === s.name} onClick={() => setStyleName(s.name)}>{s.label}</Chip>)}
      </div>
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {temperature !== null && <span className="text-sm text-stone-500">{temperature} °C</span>}
        {occasion && <span className="text-sm text-stone-500">{occasion}</span>}
        {locked.map((id) => byId.get(id)).filter(Boolean).map((i) => (
          <button key={i!.id} onClick={() => toggleLock(i!.id)} aria-label="Quitar prenda fijada"
            className="flex items-center gap-1 rounded-full border border-stone-300 bg-stone-100 py-0.5 pr-2.5 pl-0.5 text-xs text-stone-600">
            <BlobImage blob={i!.images.thumbnail} className="h-7 w-7 rounded-full object-contain" /> ✕
          </button>
        ))}
      </div>

      <Sheet open={panel !== ''} onClose={() => setPanel('')} title="Ajustar propuestas">
        <div className="space-y-6 text-sm">
          <section className="space-y-2">
            <div className="flex items-baseline justify-between">
              <h3 className="font-medium">Colores</h3>
              {colors.length > 0 && <button className="text-xs text-stone-500 underline" onClick={() => setColors([])}>Quitar</button>}
            </div>
            <p className="text-stone-500">Solo outfits que lleven alguno de estos colores.</p>
            <div className="grid grid-cols-10 gap-1.5">
              {PALETTE.map((p) => (
                <button
                  key={p.name}
                  aria-label={p.label}
                  aria-pressed={colors.includes(p.name)}
                  title={p.label}
                  onClick={() => setColors((c) => (c.includes(p.name) ? c.filter((x) => x !== p.name) : [...c, p.name]))}
                  className={`aspect-square rounded-full border ${colors.includes(p.name) ? 'ring-2 ring-stone-900 ring-offset-2 ring-offset-white' : 'border-stone-300'}`}
                  style={{ background: p.hex }}
                />
              ))}
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="font-medium">Con esta prenda</h3>
            <p className="text-stone-500">Todos los outfits incluirán las prendas marcadas.</p>
            <div className="grid max-h-56 grid-cols-5 gap-1.5 overflow-y-auto">
              {items.map((i) => (
                <button key={i.id} onClick={() => toggleLock(i.id)} aria-pressed={locked.includes(i.id)}
                  className={`rounded-xl bg-stone-50 ${locked.includes(i.id) ? 'ring-2 ring-stone-900' : ''}`}>
                  <BlobImage blob={i.images.thumbnail} className="aspect-square w-full object-contain" />
                </button>
              ))}
            </div>
          </section>
          <section className="flex items-center gap-2">
            <h3 className="w-28 font-medium">Temperatura</h3>
            {temperature === null ? (
              forecast ? (
                <span className="flex flex-1 items-center gap-2">
                  <span className="text-stone-600">{temp} °C según el tiempo de hoy</span>
                  <button className="ml-auto text-xs text-stone-500 underline" onClick={() => setTemperature(temp)}>Cambiar</button>
                </span>
              ) : (
                <button className="underline" onClick={() => setTemperature(18)}>Indicar</button>
              )
            ) : (
              <>
                <button className="h-9 w-9 rounded-full border border-stone-300" aria-label="Menos" onClick={() => setTemperature((t) => (t ?? 18) - 2)}>−</button>
                <span className="w-14 text-center font-medium">{temperature} °C</span>
                <button className="h-9 w-9 rounded-full border border-stone-300" aria-label="Más" onClick={() => setTemperature((t) => (t ?? 18) + 2)}>+</button>
                <button className="ml-auto text-xs text-stone-500 underline" onClick={() => setTemperature(null)}>{forecast ? 'Usar el tiempo' : 'Quitar'}</button>
              </>
            )}
          </section>
          <label className="flex items-center gap-2">
            <span className="w-28 font-medium">Ocasión</span>
            <input className="min-w-0 flex-1 rounded-full border border-stone-300 bg-stone-100 px-4 py-2" value={occasion} onChange={(e) => setOccasion(e.target.value)} placeholder="Cena, oficina…" />
          </label>
        </div>
      </Sheet>

      {top ? (
        <div className="relative">
          {deck[1] && (
            <div className="pointer-events-none absolute inset-x-0 top-0 translate-y-2 scale-[0.96] opacity-50">
              <OutfitCanvas items={deck[1].item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)} className={CANVAS_H} />
            </div>
          )}
          <TryOnSheet open={trying} onClose={() => setTrying(false)} items={top.item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)} />
          <SwipeCard key={top.signature} ref={card} onSwipe={(dir) => decide(top, dir)}>
            <div className="animate-settle rounded-[1.75rem] border border-stone-200 bg-stone-100 p-2 shadow-[0_20px_40px_-30px_rgb(0_0_0/0.35)]">
              <div className="relative">
                <OutfitCanvas items={top.item_ids.map((id) => byId.get(id)).filter((i): i is Item => !!i)} className={CANVAS_H} />
                <div className="flex items-baseline justify-between px-3 pt-2">
                  <span className="font-display text-lg">{styleByName(styles, top.style)?.label ?? top.style}</span>
                  <span className="flex items-baseline gap-3">
                    <span className="text-xs text-stone-500" title={`Puntuación ${top.result.score}/100`}>{verdict(top.result.score)}</span>
                    {top.item_ids.some((id) => byId.get(id) && canTryOn(byId.get(id)!)) && (
                      <button className="text-xs font-medium underline" onClick={() => setTrying(true)}>Pruébatelo</button>
                    )}
                  </span>
                </div>
              </div>
              {top.forgottenId && byId.get(top.forgottenId) && (
                <p className="mx-2 mt-2 rounded-2xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Hace {idleDays(byId.get(top.forgottenId)!, todayISO())} días que no te pones {subcategoryLabel(byId.get(top.forgottenId)!.category, byId.get(top.forgottenId)!.subcategory).toLowerCase()}. ¿Y si hoy sí?
                </p>
              )}
              <button className="block w-full px-3 pt-1 pb-9 text-left text-sm leading-relaxed text-stone-600" onClick={() => setExpanded((e) => !e)}>
                <span className={expanded ? '' : 'line-clamp-2'}>{top.explanation}</span>
              </button>
            </div>
          </SwipeCard>
          <div className="relative z-10 -mt-7 flex items-center justify-center gap-5">
            <button aria-label="No me gusta" className="grid h-14 w-14 place-items-center rounded-full border border-stone-300 bg-stone-100 text-stone-600 transition-transform active:scale-90" onClick={() => card.current?.swipe(-1)}>
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
            <button className={`${btnPrimary} px-6 py-4`} onClick={() => decide(top, 1, true)}>Me lo pongo hoy</button>
            <button aria-label="Me gusta" className="grid h-14 w-14 place-items-center rounded-full border border-emerald-600 bg-white text-emerald-600 transition-transform active:scale-90" onClick={() => card.current?.swipe(1)}>
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
            </button>
          </div>
          {why ? (
            <div className="mt-3 space-y-2 text-center">
              <div className="text-xs text-stone-500">{why.pick ? '¿Cuál no te gusta?' : '¿Por qué no? (opcional)'}</div>
              {why.pick ? (
                <div className="flex justify-center gap-2">
                  {why.items.map((id) => byId.get(id)).filter((i): i is Item => !!i).map((i) => (
                    <button key={i.id} aria-label={subcategoryLabel(i.category, i.subcategory)} onClick={() => giveReason('item', i.id)} className="h-12 w-12 rounded-xl bg-white p-1">
                      <BlobImage blob={i.images.thumbnail} className="h-full w-full object-contain" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5">
                  {REASONS.map(([r, label]) => (
                    <button key={r} onClick={() => giveReason(r)} className="shrink-0 rounded-full border border-stone-300 px-3 py-1 text-xs text-stone-600">{label}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="mt-3 text-center text-xs text-stone-400">
              {noted ? 'Apuntado. Lo tendré en cuenta en las próximas.' : model ? `Aprendiendo de ${model.n} valoraciones` : `Valora ${Math.max(0, 20 - feedbackCount)} más y aprenderé tus gustos`}
            </p>
          )}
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
