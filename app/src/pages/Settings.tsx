import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { btnPrimary, btnSecondary } from '../components/ui'
import { exportZip, importZip } from '../backup'
import { db } from '../db'

const mb = (n?: number) => (n == null ? '?' : `${(n / 1024 / 1024).toFixed(1)} MB`)

export default function Settings() {
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [estimate, setEstimate] = useState<StorageEstimate>()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const counts = useLiveQuery(async () => ({
    items: await db.items.count(),
    outfits: await db.outfits.count(),
    wearlogs: await db.wearlogs.count(),
  }))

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

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Ajustes</h1>

      <section className="space-y-2 rounded-2xl bg-white p-4">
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

      <section className="space-y-3 rounded-2xl bg-white p-4">
        <h2 className="font-medium">Copia de seguridad</h2>
        <div className="grid grid-cols-2 gap-3">
          <button className={btnPrimary} disabled={busy} onClick={() => run(async () => { await exportZip(); return 'Copia exportada.' })}>
            Exportar .zip
          </button>
          <button className={btnSecondary} disabled={busy} onClick={() => fileInput.current?.click()}>
            Importar .zip
          </button>
        </div>
        <input ref={fileInput} type="file" accept=".zip,application/zip" hidden onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = '' }} />
        {msg && <div className="text-sm text-stone-600">{msg}</div>}
      </section>
    </div>
  )
}
