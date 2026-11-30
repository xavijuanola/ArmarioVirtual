import { NavLink, Route, Routes } from 'react-router-dom'
import Builder from './Builder'
import Match from './Match'
import SavedOutfits from './SavedOutfits'

const tab = ({ isActive }: { isActive: boolean }) =>
  `flex-1 rounded-lg py-2 text-center text-sm font-medium ${isActive ? 'bg-white shadow-sm' : 'text-stone-500'}`

export default function Outfits() {
  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-xl bg-stone-200 p-1">
        <NavLink to="/outfits" end className={tab}>Guardados</NavLink>
        <NavLink to="/outfits/new" className={tab}>Crear</NavLink>
        <NavLink to="/outfits/match" className={tab}>¿Combina?</NavLink>
      </div>
      <Routes>
        <Route index element={<SavedOutfits />} />
        <Route path="new" element={<Builder />} />
        <Route path="match" element={<Match />} />
      </Routes>
    </div>
  )
}
