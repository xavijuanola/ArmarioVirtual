import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { btnPrimary, btnSecondary, PageTitle } from '../components/ui'
import { exportZip, importZip, restoreFromPc } from '../backup'
import { db } from '../db'
import { getConfig, listBackups, parseConnectionCode, setConfig, type PcBackup } from '../processor'
import { runQueue, useProcessorStatus } from '../queue'
import StyleEditor from '../components/StyleEditor'
import WeatherSettings from '../components/WeatherSettings'
import { BodyPhotoSettings } from '../components/TryOn'
import { setPrefs, usePrefs } from '../prefs'

const mb = (n?: number) => (n == null ? '?' : `${(n / 1024 / 1024).toFixed(1)} MB`)

export default function Settings() {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [estimate, setEstimate] = useState<StorageEstimate>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [pcBackups, setPcBackups] = useState<PcBackup[] | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const counts = useLiveQuery(async () => ({
    items: await db.items.count(),
    outfits: await db.outfits.count(),
    wearlogs: await db.wearlogs.count(),
  }))
  const queue = useLiveQuery(async () => {
    const byStatus = { pending: 0, processing: 0, review: 0, error: 0 }
    await db.queue.each((e) => { byStatus[e.status]++ })
    return byStatus
  })
  const pc = useProcessorStatus()
  const prefs = usePrefs()
  const [cfg, setCfg] = useState(getConfig)
  const saveCfg = () => { setConfig(cfg); setCfg(getConfig()); void runQueue() }
  const [code, setCode] = useState('')
  const connect = () => {
    const c = parseConnectionCode(code)
    if (!c) return setMsg('Código de conexión no válido.')
    setConfig(c)
    setCfg(getConfig())
    setCode('')
    void runQueue()
  }

  const refreshStorage = async () => {
    setPersisted(navigator.storage?.persisted ? await navigator.storage.persisted() : null)
    setEstimate(await navigator.storage?.estimate?.())
  }
  useEffect(() => { refreshStorage() }, [counts?.items])

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMsg('')
    try { setMsg(await fn()) } catch (e) { setMsg(`Error: ${(e as Error).message}`) } finally { setBusy(false) }
  }

  const onImport = (file?: File) => {
    if (!file) return
    if (!confirm('Importar reemplaza TODOS los datos actuales por los de la copia. ¿Continuar?')) return
    run(async () => {
      const snap = await importZip(file)
      return `Importadas ${snap.items.length} prendas, ${snap.outfits.length} outfits.`
    })
  }

  const showPcBackups = () => run(async () => {
    const list = await listBackups()
    setPcBackups(list)
    return list.length ? '' : 'Todavía no hay copias en el PC.'
  })
  const onRestorePc = (b: PcBackup) => {
    if (!confirm(`Restaurar la copia del ${when(b)} (${b.items ?? '?'} prendas) reemplaza TODOS los datos actuales. ¿Continuar?`)) return
    run(async () => {
      const snap = await restoreFromPc(b.name)
      setPcBackups(null)
      return `Restauradas ${snap.items.length} prendas, ${snap.outfits.length} outfits y ${snap.wearlogs.length} días.`
    })
  }

  return (
    <div className="space-y-6">
      <button className="text-sm text-stone-500" onClick={() => history.back()}>← Volver</button>
      <PageTitle>Ajustes</PageTitle>

      <section className="space-y-2 rounded-3xl bg-white p-5">
        <h2 className="font-medium">Almacenamiento</h2>
        <div className="text-sm text-stone-600">
          Persistente:{' '}
          {persisted === null ? 'no disponible' : persisted ? <b className="text-emerald-700">sí</b> : <b className="text-amber-700">no (el navegador podría borrar datos)</b>}
        </div>
        {!persisted && navigator.storage?.persist && (
          <button className="text-sm underline" onClick={async () => { await navigator.storage.persist(); refreshStorage() }}>
            Solicitar almacenamiento persistente
          </button>
        )}
        <div className="text-sm text-stone-600">Uso: {mb(estimate?.usage)} de {mb(estimate?.quota)}</div>
        {counts && (
          <div className="text-sm text-stone-600">
            {counts.items} prendas · {counts.outfits} outfits · {counts.wearlogs} registros de uso
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-3xl bg-white p-5">
        <h2 className="font-medium">PC (procesador)</h2>
        <div className="flex gap-2">
          <input
            className="min-w-0 flex-1 rounded-xl border border-stone-300 p-2.5 text-sm"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Pega aquí tu código de conexión (armario:…)"
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button className={btnSecondary} disabled={!code.trim()} onClick={connect}>Conectar</button>
        </div>
        <label className="block space-y-1 text-sm">
          <span className="text-stone-500">Dirección</span>
          <input
            className="w-full rounded-xl border border-stone-300 p-2.5"
            value={cfg.url}
            onChange={(e) => setCfg({ ...cfg, url: e.target.value })}
            placeholder="https://mi-pc.tailnet.ts.net:8443"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="text-stone-500">Token (opcional)</span>
          <input
            className="w-full rounded-xl border border-stone-300 p-2.5"
            type="password"
            value={cfg.token}
            onChange={(e) => setCfg({ ...cfg, token: e.target.value })}
            autoCapitalize="off"
            autoCorrect="off"
          />
        </label>
        <div className="flex items-center gap-3">
          <button className={btnPrimary} disabled={pc.busy} onClick={saveCfg}>Guardar y comprobar</button>
          <span className="text-sm">
            {pc.busy ? 'Comprobando…' : pc.reachable === null ? 'Sin comprobar' : pc.reachable && pc.message === 'Conectado'
              ? <b className="text-emerald-700">Conectado{pc.health?.user && pc.health.user !== 'default' ? ` como ${pc.health.user}` : ''}</b>
              : <b className="text-amber-700">{pc.message}</b>}
          </span>
        </div>
        {pc.health && (
          <div className="text-xs text-stone-500">
            Modelos en memoria: {pc.health.models_loaded.rembg || pc.health.models_loaded.clip ? 'sí' : 'no (se cargan con la primera foto)'}
            {' · '}{pc.health.stored_embeddings} prendas procesadas en el PC
          </div>
        )}
        {pc.lastCheck && <div className="text-xs text-stone-500">Última comprobación: {pc.lastCheck.toLocaleTimeString('es-ES')}</div>}
        {queue && (
          <div className="text-sm text-stone-600">
            Cola: {queue.pending + queue.processing} pendientes · {queue.review} por revisar · {queue.error} con error
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-3xl bg-white p-5">
        <h2 className="font-medium">Estilos</h2>
        <StyleEditor />
      </section>

      <section className="space-y-2 rounded-3xl bg-white p-5">
        <h2 className="font-medium">Propuestas</h2>
        <label className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-stone-600">No repetir prendas puestas en los últimos</span>
          <input type="number" min={0} max={60} className="w-16 rounded-lg border border-stone-300 p-1.5 text-center" value={prefs.recencyDays}
            onChange={(e) => setPrefs({ recencyDays: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
          <span className="text-stone-600">días</span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-stone-600">Una prenda «para lavar» vuelve sola a los</span>
          <input type="number" min={1} max={30} className="w-16 rounded-lg border border-stone-300 p-1.5 text-center" value={prefs.laundryDays}
            onChange={(e) => setPrefs({ laundryDays: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} />
          <span className="text-stone-600">días</span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-stone-600">Prenda olvidada si no te la pones en</span>
          <input type="number" min={7} max={365} className="w-16 rounded-lg border border-stone-300 p-1.5 text-center" value={prefs.forgottenDays}
            onChange={(e) => setPrefs({ forgottenDays: Math.max(7, Math.min(365, Number(e.target.value) || 7)) })} />
          <span className="text-stone-600">días</span>
        </label>
      </section>

      <BodyPhotoSettings />

      <WeatherSettings />

      <section className="space-y-3 rounded-3xl bg-white p-5">
        <h2 className="font-medium">Copia de seguridad</h2>
        <p className="text-xs text-stone-500">
          Con el PC conectado se guarda una copia automática en el PC cada 6 h (se conservan 10).
          {prefs.lastBackupAt && ` Última: ${new Date(prefs.lastBackupAt).toLocaleString('es-ES')}.`}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <button className={btnPrimary} disabled={busy} onClick={() => run(async () => { await exportZip(); return 'Copia exportada.' })}>
            Exportar .zip
          </button>
          <button className={btnSecondary} disabled={busy} onClick={() => fileInput.current?.click()}>
            Importar .zip
          </button>
        </div>
        <button className={`${btnSecondary} w-full`} disabled={busy || !pc.reachable} onClick={showPcBackups}>
          Restaurar desde el PC{!pc.reachable ? ' (PC no conectado)' : ''}
        </button>
        {pcBackups && pcBackups.length > 0 && (
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200">
            {pcBackups.map((b) => (
              <li key={b.name} className="flex items-center gap-3 p-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{when(b)}</div>
                  <div className="text-xs text-stone-500">
                    {b.unreadable ? 'Copia dañada' : `${b.items} prendas · ${b.outfits} outfits · ${b.wearlogs} días`} · {mb(b.bytes)}
                  </div>
                </div>
                {!b.unreadable && <button className="font-medium underline" disabled={busy} onClick={() => onRestorePc(b)}>Restaurar</button>}
              </li>
            ))}
          </ul>
        )}
        <input ref={fileInput} type="file" accept=".zip,application/zip" hidden onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = '' }} />
        {msg && <div className="text-sm text-stone-600">{msg}</div>}
      </section>
    </div>
  )
}

const when = (b: PcBackup) => new Date(b.exported_at ?? b.saved_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
