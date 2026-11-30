import type { Item } from '../db'
import { slotOf } from '../engine/rules'
import type { Slot } from '../engine/styles'
import { BlobImage } from './ui'

// Where each slot sits on the 3:4 canvas (percentages: left, top, width, height).
const LAYOUT: Record<Slot, [number, number, number, number]> = {
  layer: [2, 3, 50, 44],
  top: [30, 4, 46, 40],
  bottom: [24, 38, 46, 42],
  shoes: [30, 78, 40, 20],
  socks: [4, 72, 22, 20],
  accessory: [74, 4, 24, 24],
}
const WITHOUT_LAYER_TOP: [number, number, number, number] = [22, 4, 54, 40]

/** All items of an outfit composed on one canvas. */
export default function OutfitCanvas({ items, thumbs = false, className = '' }: { items: Item[]; thumbs?: boolean; className?: string }) {
  const hasLayer = items.some((i) => slotOf(i) === 'layer')
  const order: Slot[] = ['layer', 'top', 'bottom', 'socks', 'shoes', 'accessory']
  const sorted = [...items].sort((a, b) => order.indexOf(slotOf(a)) - order.indexOf(slotOf(b)))
  return (
    <div className={`relative aspect-[3/4] w-full overflow-hidden rounded-2xl bg-stone-100 ${className}`}>
      {sorted.map((it) => {
        const slot = slotOf(it)
        const [l, t, w, h] = slot === 'top' && !hasLayer ? WITHOUT_LAYER_TOP : LAYOUT[slot]
        return (
          <BlobImage
            key={it.id}
            blob={thumbs ? it.images.thumbnail : it.images.cutout}
            className="absolute object-contain drop-shadow-sm"
            style={{ left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${h}%` }}
          />
        )
      })}
    </div>
  )
}
