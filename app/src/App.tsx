import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import { HashRouter, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { Sheet } from './components/ui'
import { db, todayISO } from './db'
import Wardrobe from './pages/Wardrobe'
import ForYou from './pages/ForYou'
import ItemDetail from './pages/ItemDetail'
import AddItems from './pages/AddItems'
import Settings from './pages/Settings'
import Review from './pages/Review'
import Outfits from './pages/Outfits'
import History from './pages/History'
import WearReview from './pages/WearReview'
import WardrobeReview from './pages/WardrobeReview'
import Gaps from './pages/Gaps'
import Stats from './pages/Stats'
import Buy from './pages/Buy'
import { enqueueWear } from './queue'

const ICON = {
  today: 'M12 5.5a1.6 1.6 0 1 0-1.6-1.6M12 5.5v1.8L3.5 13a1.2 1.2 0 0 0 .7 2.2h15.6a1.2 1.2 0 0 0 .7-2.2L12 7.3',
  wardrobe: 'M5 3.5h14v17H5zM12 3.5v17M9.5 11v2M14.5 11v2',
  outfits: 'M7 4h10l-1 16H8zM4 7l3-3M20 7l-3-3',
  history: 'M4.5 6.5h15v13h-15zM4.5 10.5h15M9 4v4M15 4v4',
}
const TABS = [
  { to: '/', label: 'Hoy', icon: ICON.today },
  { to: '/wardrobe', label: 'Armario', icon: ICON.wardrobe },
  null, // camera button
  { to: '/outfits', label: 'Outfits', icon: ICON.outfits },
  { to: '/history', label: 'Historial', icon: ICON.history },
]

function Shell() {
  const navigate = useNavigate()
  const [sheet, setSheet] = useState(false)
  const mirror = useRef<HTMLInputElement>(null)
  const toReview = useLiveQuery(() => db.queue.where('status').equals('review').filter((e) => e.kind !== 'wear').count(), [], 0)
  const wearToReview = useLiveQuery(() => db.queue.where('status').equals('review').filter((e) => e.kind === 'wear').count(), [], 0)
  const badge: Record<string, number> = { '/wardrobe': toReview, '/history': wearToReview }

  const onMirror = async (f?: File) => {
    if (!f) return
    setSheet(false)
    await enqueueWear(f, todayISO())
    navigate('/history')
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <main className="flex-1 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-28">
        <Routes>
          <Route path="/" element={<ForYou />} />
          <Route path="/wardrobe" element={<Wardrobe />} />
          <Route path="/item/:id" element={<ItemDetail />} />
          <Route path="/add" element={<AddItems />} />
          <Route path="/review" element={<Review />} />
          <Route path="/outfits/*" element={<Outfits />} />
          <Route path="/history" element={<History />} />
          <Route path="/wear/:id" element={<WearReview />} />
          <Route path="/review/:id" element={<Review />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/repaso" element={<WardrobeReview />} />
          <Route path="/huecos" element={<Gaps />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/comprar" element={<Buy />} />
        </Routes>
      </main>

      <input ref={mirror} type="file" accept="image/*" hidden onChange={(e) => { onMirror(e.target.files?.[0]); e.target.value = '' }} />
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Añadir">
        <div className="grid gap-3">
          <button className="flex items-center gap-4 rounded-2xl border border-stone-200 p-4 text-left" onClick={() => mirror.current?.click()}>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-stone-900 text-white">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><ellipse cx="12" cy="10" rx="5" ry="6.5" /><path d="M9 20.5h6M12 16.5v4" /></svg>
            </span>
            <span>
              <span className="block font-medium">Foto del espejo</span>
              <span className="block text-sm text-stone-500">Lo que llevas hoy. Reconozco las prendas y las apunto.</span>
            </span>
          </button>
          <button className="flex items-center gap-4 rounded-2xl border border-stone-200 p-4 text-left" onClick={() => { setSheet(false); navigate('/add') }}>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-stone-300">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            </span>
            <span>
              <span className="block font-medium">Prendas nuevas</span>
              <span className="block text-sm text-stone-500">Una prenda por foto, sobre un fondo liso.</span>
            </span>
          </button>
          <button className="flex items-center gap-4 rounded-2xl border border-stone-200 p-4 text-left" onClick={() => { setSheet(false); navigate('/comprar') }}>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-stone-300">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8h12l-1 12H7zM9 8V6.5a3 3 0 0 1 6 0V8" /></svg>
            </span>
            <span>
              <span className="block font-medium">¿Me lo compro?</span>
              <span className="block text-sm text-stone-500">Foto en la tienda: te digo si ya tienes algo parecido y qué te aporta. No se guarda.</span>
            </span>
          </button>
        </div>
      </Sheet>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-stone-100/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-end">
          {TABS.map((t) =>
            t ? (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.to === '/'}
                className={({ isActive }) => `flex flex-1 flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] ${isActive ? 'text-stone-900' : 'text-stone-400'}`}
              >
                {({ isActive }) => (
                  <>
                    <span className="relative">
                      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={isActive ? 1.9 : 1.5} strokeLinecap="round" strokeLinejoin="round">
                        <path d={t.icon} />
                      </svg>
                      {badge[t.to] > 0 && (
                        <span className="absolute -top-1 -right-2 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-600 px-1 text-[10px] text-white">{badge[t.to]}</span>
                      )}
                    </span>
                    {t.label}
                  </>
                )}
              </NavLink>
            ) : (
              <div key="add" className="flex flex-1 justify-center">
                <button
                  aria-label="Añadir: foto del espejo o prendas nuevas"
                  onClick={() => setSheet(true)}
                  className="-mt-5 mb-2 grid h-14 w-14 place-items-center rounded-full bg-stone-900 text-white shadow-lg shadow-stone-900/20 transition-transform active:scale-95"
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z" />
                    <circle cx="12" cy="13.2" r="3.2" />
                  </svg>
                </button>
              </div>
            ),
          )}
        </div>
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  )
}
