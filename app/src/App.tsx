import { useLiveQuery } from 'dexie-react-hooks'
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { db } from './db'
import Wardrobe from './pages/Wardrobe'
import ItemDetail from './pages/ItemDetail'
import AddItems from './pages/AddItems'
import Settings from './pages/Settings'
import Review from './pages/Review'
import Outfits from './pages/Outfits'
import History from './pages/History'

const TABS = [
  { to: '/', label: 'Armario', icon: 'M4 5h16v14H4zM12 5v14' },
  { to: '/outfits', label: 'Outfits', icon: 'M8 4l4 2 4-2 4 3-2 3h-2v10H8V10H6L4 7z' },
  { to: '/history', label: 'Historial', icon: 'M12 7v5l3 2M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z' },
  { to: '/add', label: 'Añadir', icon: 'M12 5v14M5 12h14' },
  { to: '/settings', label: 'Ajustes', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2M18 12h2M12 4v2M12 18v2' },
]

export default function App() {
  const toReview = useLiveQuery(() => db.queue.where('status').equals('review').count(), [], 0)
  return (
    <HashRouter>
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
        <main className="flex-1 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-24">
          <Routes>
            <Route path="/" element={<Wardrobe />} />
            <Route path="/item/:id" element={<ItemDetail />} />
            <Route path="/add" element={<AddItems />} />
            <Route path="/review" element={<Review />} />
            <Route path="/outfits/*" element={<Outfits />} />
            <Route path="/history" element={<History />} />
            <Route path="/review/:id" element={<Review />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </main>
        <nav className="fixed inset-x-0 bottom-0 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto flex max-w-xl">
            {TABS.map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.to === '/'}
                className={({ isActive }) =>
                  `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${isActive ? 'text-stone-900' : 'text-stone-400'}`
                }
              >
                <span className="relative">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d={t.icon} />
                  </svg>
                  {t.to === '/add' && toReview > 0 && (
                    <span className="absolute -top-1 -right-2 grid h-4 min-w-4 place-items-center rounded-full bg-emerald-600 px-1 text-[10px] text-white">
                      {toReview}
                    </span>
                  )}
                </span>
                {t.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </HashRouter>
  )
}
