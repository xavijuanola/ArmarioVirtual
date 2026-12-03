import { useState } from 'react'
import { Link } from 'react-router-dom'
import { parseConnectionCode, setConfig } from '../processor'
import { runQueue, useProcessorStatus } from '../queue'
import { btnPrimary, btnSecondary } from './ui'

/** First run (empty wardrobe): connect to the PC, photograph clothes, then swipe proposals. */
export default function Welcome() {
  const pc = useProcessorStatus()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [tried, setTried] = useState(false)
  const connected = pc.reachable && pc.message === 'Conectado'

  const connect = () => {
    const c = parseConnectionCode(code)
    if (!c) return setError('Ese código no es válido. Cópialo entero, empieza por «armario:».')
    setError('')
    setTried(true)
    setConfig(c)
    setCode('')
    void runQueue()
  }

  return (
    <div className="animate-settle space-y-8 pt-4">
      <div className="space-y-3">
        <h1 className="font-display text-[2.2rem] leading-tight">Qué me pongo, resuelto en un momento.</h1>
        <p className="max-w-sm text-stone-600">
          Haz una foto a cada prenda y Armario te propone conjuntos que combinan. Tú solo dices si te gustan.
        </p>
      </div>

      <ol className="space-y-6">
        <li className="flex gap-4">
          <span className="w-5 text-2xl leading-none font-light text-stone-400 tabular-nums">1</span>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="font-medium">Conecta con el PC</div>
            {connected ? (
              <p className="text-sm text-emerald-700">
                Conectado{pc.health?.user && pc.health.user !== 'default' ? ` como ${pc.health.user}` : ''}.{' '}
                <Link to="/settings" className="text-stone-500 underline">¿Ya tenías prendas? Restáuralas</Link>
              </p>
            ) : (
              <>
                <p className="text-sm text-stone-500">
                  Pega el código que te han pasado (empieza por «armario:»). Tailscale tiene que estar activado.
                </p>
                <div className="flex gap-2">
                  <input
                    className="min-w-0 flex-1 rounded-full border border-stone-300 bg-stone-100 px-4 py-2.5 text-sm"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="armario:…"
                    autoCapitalize="off"
                    autoCorrect="off"
                    aria-label="Código de conexión"
                  />
                  <button className={btnSecondary} disabled={!code.trim()} onClick={connect}>Conectar</button>
                </div>
                {error && <p className="text-sm text-red-700">{error}</p>}
                {tried && !pc.busy && pc.reachable === false && <p className="text-sm text-amber-700">{pc.message}</p>}
              </>
            )}
          </div>
        </li>
        <li className="flex gap-4">
          <span className="w-5 text-2xl leading-none font-light text-stone-400 tabular-nums">2</span>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="font-medium">Fotografía tu ropa</div>
            <p className="text-sm text-stone-500">Una prenda por foto, extendida sobre la cama o colgada en una pared lisa. Puedes elegir muchas a la vez de la galería.</p>
            <Link to="/add" className={`${btnPrimary} inline-block`}>Añadir prendas</Link>
          </div>
        </li>
        <li className="flex gap-4">
          <span className="w-5 text-2xl leading-none font-light text-stone-400 tabular-nums">3</span>
          <div className="flex-1 space-y-1">
            <div className="font-medium">Elige tu look cada día</div>
            <p className="text-sm text-stone-500">Desliza a la derecha lo que te gusta y a la izquierda lo que no. Cuantos más valores, mejor acierta.</p>
          </div>
        </li>
      </ol>
    </div>
  )
}
