import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { fetchBackup } from './processor'
import { db, type Item, type Outfit, type WearLog } from './db'
import { getPrefs, setPrefs, type Prefs } from './prefs'

export interface Snapshot {
  items: Item[]
  outfits: Outfit[]
  wearlogs: WearLog[]
  body?: Blob // full-body photo for the try-on (absent in older backups or if not set)
  prefs?: Pick<Prefs, 'styles' | 'recencyDays'> & Partial<Pick<Prefs, 'laundryDays' | 'forgottenDays'>> // style list + settings (absent in older backups)
}

const FORMAT = 'armario-backup'
const VERSION = 1

const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }
const MIME: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]))

type ItemRecord = Omit<Item, 'images'> & { images: { cutout: string; thumbnail: string } }
type WearRecord = Omit<WearLog, 'photo'> & { photo?: string } // path inside the zip

/** Serialize a snapshot to a zip: data.json + images/<id>-<kind>.<ext>. */
export async function snapshotToZip(snap: Snapshot): Promise<Uint8Array> {
  const files: Zippable = {}
  const items: ItemRecord[] = []
  for (const item of snap.items) {
    const paths = { cutout: '', thumbnail: '' }
    for (const kind of ['cutout', 'thumbnail'] as const) {
      const blob = item.images[kind]
      const path = `images/${item.id}-${kind}.${EXT[blob.type] ?? 'bin'}`
      files[path] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
      paths[kind] = path
    }
    items.push({ ...item, images: paths })
  }
  const wearlogs: WearRecord[] = []
  for (const [n, w] of snap.wearlogs.entries()) {
    const { photo, ...rest } = w
    if (!photo) {
      wearlogs.push(rest)
      continue
    }
    const path = `images/wear-${w.id ?? n}.${EXT[photo.type] ?? 'bin'}`
    files[path] = [new Uint8Array(await photo.arrayBuffer()), { level: 0 }]
    wearlogs.push({ ...rest, photo: path })
  }
  let body: string | undefined
  if (snap.body) {
    body = `images/body.${EXT[snap.body.type] ?? 'bin'}`
    files[body] = [new Uint8Array(await snap.body.arrayBuffer()), { level: 0 }]
  }
  const data = {
    format: FORMAT,
    version: VERSION,
    exported_at: new Date().toISOString(),
    items,
    outfits: snap.outfits,
    wearlogs,
    body,
    prefs: snap.prefs,
  }
  files['data.json'] = strToU8(JSON.stringify(data))
  return zipSync(files)
}

export function zipToSnapshot(bytes: Uint8Array): Snapshot {
  const files = unzipSync(bytes)
  if (!files['data.json']) throw new Error('El archivo no contiene data.json')
  const data = JSON.parse(strFromU8(files['data.json']))
  if (data.format !== FORMAT) throw new Error('No es una copia de Armario')
  if (data.version > VERSION) throw new Error('Copia creada con una versión más nueva')
  const blobFor = (path: string) => {
    const bytes = files[path]
    if (!bytes) throw new Error(`Falta la imagen ${path}`)
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME[path.split('.').pop()!] ?? '' })
  }
  const items: Item[] = (data.items as ItemRecord[]).map((r) => ({
    ...r,
    images: { cutout: blobFor(r.images.cutout), thumbnail: blobFor(r.images.thumbnail) },
  }))
  const wearlogs: WearLog[] = ((data.wearlogs ?? []) as WearRecord[]).map(({ photo, ...w }) => (photo ? { ...w, photo: blobFor(photo) } : w))
  return { items, outfits: data.outfits ?? [], wearlogs, prefs: data.prefs, ...(data.body && { body: blobFor(data.body) }) }
}

export async function readSnapshot(): Promise<Snapshot> {
  return db.transaction('r', db.items, db.outfits, db.wearlogs, db.profile, async () => ({
    body: (await db.profile.get('me'))?.photo,
    items: await db.items.toArray(),
    outfits: await db.outfits.toArray(),
    wearlogs: await db.wearlogs.toArray(),
    prefs: (({ styles, recencyDays, laundryDays, forgottenDays }) => ({ styles, recencyDays, laundryDays, forgottenDays }))(getPrefs()),
  }))
}

/** Replace all local data with the snapshot. */
export async function restoreSnapshot(snap: Snapshot): Promise<void> {
  await db.transaction('rw', db.items, db.outfits, db.wearlogs, db.profile, async () => {
    await Promise.all([db.items.clear(), db.outfits.clear(), db.wearlogs.clear()])
    // A backup without a body photo (older ones) keeps the one already on the phone.
    if (snap.body) await db.profile.put({ id: 'me', photo: snap.body, updated_at: new Date().toISOString() })
    await db.items.bulkAdd(snap.items)
    await db.outfits.bulkAdd(snap.outfits)
    await db.wearlogs.bulkAdd(snap.wearlogs)
  })
  if (snap.prefs) {
    const { styles, recencyDays, laundryDays, forgottenDays } = snap.prefs
    setPrefs({ styles, recencyDays, ...(laundryDays != null && { laundryDays }), ...(forgottenDays != null && { forgottenDays }), rescoredHash: undefined })
  }
}

export async function exportZip(): Promise<void> {
  const bytes = await snapshotToZip(await readSnapshot())
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `armario-${new Date().toISOString().slice(0, 10)}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function importZip(file: File): Promise<Snapshot> {
  const snap = zipToSnapshot(new Uint8Array(await file.arrayBuffer()))
  await restoreSnapshot(snap)
  return snap
}

/** Replace all local data with one of this person's backups stored on the PC. */
export async function restoreFromPc(name: string): Promise<Snapshot> {
  const snap = zipToSnapshot(await fetchBackup(name))
  await restoreSnapshot(snap)
  return snap
}
