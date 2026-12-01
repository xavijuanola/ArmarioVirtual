import type { Item } from '../db'
import { slotOf } from '../engine/rules'
import type { Slot } from '../engine/styles'
import { BlobImage } from './ui'

// Where each slot sits on the 3:4 canvas (percentages: left, top, width, height), like a flat-lay lookbook:
// the jacket/knit lies behind and to the left, the top in front of it, trousers and shoes below.
const LAYOUT: Record<Slot, [number, number, number, number]> = {
  layer: [3, 2, 58, 47],
  top: [36, 9, 50, 38],
  bottom: [25, 39, 50, 44],
  shoes: [27, 80, 46, 18],
  socks: [5, 74, 20, 18],
  accessory: [75, 3, 22, 22],
}
const WITHOUT_LAYER_TOP: [number, number, number, number] = [19, 3, 62, 41]

/** All items of an outfit composed on one canvas. */
export default function OutfitCanvas({ items, thumbs = false, className = '' }: { items: Item[]; thumbs?: boolean; className?: string }) {
  const hasLayer = items.some((i) => slotOf(i) === 'layer')
  const order: Slot[] = ['layer', 'top', 'bottom', 'socks', 'shoes', 'accessory']
  const sorted = [...items].sort((a, b) => order.indexOf(slotOf(a)) - order.indexOf(slotOf(b)))
  return (
    <div className={`relative w-full overflow-hidden rounded-[1.75rem] bg-stone-50 ${className.includes('aspect-') ? '' : 'aspect-[3/4]'} ${className}`}>
      {sorted.map((it) => {
        const slot = slotOf(it)
        const [l, t, w, h] = slot === 'top' && !hasLayer ? WITHOUT_LAYER_TOP : LAYOUT[slot]
        return (
          <BlobImage
            key={it.id}
            blob={thumbs ? it.images.thumbnail : it.images.cutout}
            className="absolute object-contain [filter:drop-shadow(0_6px_8px_rgb(40_30_20/0.16))]"
            style={{ left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${h}%` }}
          />
        )
      })}
    </div>
  )
}
