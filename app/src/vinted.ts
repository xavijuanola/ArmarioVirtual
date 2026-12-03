// Help publishing an item on Vinted by hand: Vinted has no public API, so the app prepares the text and the photo
// and the user posts them from the Vinted app.
import type { Item } from './db'
import { PALETTE_BY_NAME, PATTERNS, SEASONS, subcategoryLabel } from './taxonomy'

const colorLabel = (name: string) => (PALETTE_BY_NAME[name]?.label ?? name).toLowerCase()

/** Title and description for the listing, in Spanish. The size is left for the user to fill in. */
export function listingText(item: Pick<Item, 'category' | 'subcategory' | 'colors' | 'pattern' | 'seasons' | 'times_worn'>): { title: string; description: string } {
  const what = subcategoryLabel(item.category, item.subcategory)
  const colors = item.colors.slice(0, 2).map((c) => colorLabel(c.name))
  const title = [what, colors.join(' y ')].filter(Boolean).join(' ')
  const lines = [
    `${what}${colors.length ? ` en ${colors.join(' y ')}` : ''}${item.pattern !== 'solid' ? `, ${PATTERNS[item.pattern].toLowerCase()}` : ''}.`,
    item.seasons.length ? `Para ${item.seasons.map((s) => SEASONS[s].toLowerCase()).join(', ')}.` : '',
    item.times_worn <= 3 ? 'Muy poco uso, en muy buen estado.' : 'En buen estado.',
    'Talla: ',
  ]
  return { title, description: lines.filter(Boolean).join('\n') }
}

/** The cutout on a white background as JPEG (Vinted does not take transparent WebP). */
async function photoForListing(item: Item): Promise<File> {
  const bitmap = await createImageBitmap(item.images.cutout)
  const pad = Math.round(Math.max(bitmap.width, bitmap.height) * 0.08)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width + 2 * pad
  canvas.height = bitmap.height + 2 * pad
  const g = canvas.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(bitmap, pad, pad)
  bitmap.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9))
  if (!blob) throw new Error('No se pudo preparar la foto')
  return new File([blob], 'prenda.jpg', { type: 'image/jpeg' })
}

/**
 * Copy the listing text and open the share sheet with the photo (to save it or send it to Vinted).
 * Returns what happened, in Spanish, to show the user.
 */
export async function shareListing(item: Item): Promise<string> {
  const { title, description } = listingText(item)
  const text = `${title}\n\n${description}`
  let copied = false
  try {
    await navigator.clipboard.writeText(text)
    copied = true
  } catch { /* clipboard not allowed: the share sheet still carries the text */ }
  try {
    const file = await photoForListing(item)
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title, text })
      return copied ? 'Texto copiado. Pega la descripción en Vinted.' : 'Listo.'
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return copied ? 'Texto copiado.' : ''
  }
  return copied ? 'Texto copiado. Este navegador no deja compartir la foto: haz una captura o usa la original.' : 'No se pudo copiar el texto.'
}

export const VINTED_URL = 'https://www.vinted.es/items/new'
