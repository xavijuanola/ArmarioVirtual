import type { Item } from '../db'
import { slotOf } from '../engine/rules'
import type { Slot } from '../engine/styles'
import { subcategoryLabel } from '../taxonomy'
import { BlobImage } from './ui'

// The outfit as a head-to-toe column: each garment on its own row, its name on alternating sides.
// Row heights are relative (trousers are taller than shoes).
const ORDER: Slot[] = ['accessory', 'layer', 'top', 'bottom', 'socks', 'shoes']
const WEIGHT: Record<Slot, number> = { accessory: 0.55, layer: 1.15, top: 1.05, bottom: 1.35, socks: 0.45, shoes: 0.6 }

/** All items of an outfit stacked head to toe. `thumbs`: small version (no labels, thumbnails). */
export default function OutfitCanvas({ items, thumbs = false, className = '' }: { items: Item[]; thumbs?: boolean; className?: string }) {
  const sorted = [...items].sort((a, b) => ORDER.indexOf(slotOf(a)) - ORDER.indexOf(slotOf(b)))
  const rows = sorted.map((it) => `${WEIGHT[slotOf(it)]}fr`).join(' ')
  return (
    <div
      className={`grid w-full overflow-hidden rounded-3xl bg-white ${thumbs ? 'gap-0.5 p-2' : 'gap-1 px-4 py-5'} ${className.includes('aspect-') ? '' : 'aspect-[3/4]'} ${className}`}
      style={{ gridTemplateRows: rows }}
    >
      {sorted.map((it, k) => {
        const label = (
          <span className={`text-[11px] font-medium tracking-[0.12em] text-stone-500 uppercase ${k % 2 ? 'text-left' : 'text-right'}`}>
            {subcategoryLabel(it.category, it.subcategory)}
          </span>
        )
        return (
          <div key={it.id} className="grid min-h-0 grid-cols-[1fr_minmax(0,1.5fr)_1fr] items-center gap-3">
            {!thumbs && k % 2 === 0 ? label : <span />}
            <BlobImage
              blob={thumbs ? it.images.thumbnail : it.images.cutout}
              className="h-full min-h-0 w-full object-contain [filter:drop-shadow(0_8px_10px_rgb(0_0_0/0.12))]"
              alt={subcategoryLabel(it.category, it.subcategory)}
            />
            {!thumbs && k % 2 === 1 ? label : <span />}
          </div>
        )
      })}
    </div>
  )
}
