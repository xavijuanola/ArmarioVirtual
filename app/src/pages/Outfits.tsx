import { NavLink, Route, Routes } from 'react-router-dom'
import { PageTitle, SettingsLink } from '../components/ui'
import Builder from './Builder'
import Match from './Match'
import SavedOutfits from './SavedOutfits'

const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px border-b-2 pt-1 pb-2.5 text-sm ${isActive ? 'border-stone-900 text-stone-900' : 'border-transparent text-stone-500'}`

export default function Outfits() {
  return (
    <div className="space-y-4">
      <PageTitle aside={<SettingsLink />}>Outfits</PageTitle>
      <div className="flex gap-6 border-b border-stone-200">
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
