// Work done whenever the PC is reachable: rescore styles that changed, push a backup now and then.
import { readSnapshot, snapshotToZip } from './backup'
import { db } from './db'
import { getPrefs, setPrefs, styleTexts, stylesHash } from './prefs'
import { pushBackup, rescore } from './processor'

const BACKUP_EVERY_MS = 6 * 3600_000

export async function syncWithPc(): Promise<void> {
  const { styles, rescoredHash, lastBackupAt } = getPrefs()
  const hash = stylesHash(styles)
  if (hash !== rescoredHash) {
    const ids = (await db.items.toCollection().primaryKeys()) as string[]
    if (ids.length) {
      const scores = await rescore(styleTexts(styles), ids)
      await db.transaction('rw', db.items, async () => {
        for (const [id, s] of Object.entries(scores)) await db.items.update(id, { style_scores: s })
      })
    }
    setPrefs({ rescoredHash: hash })
  }
  if (!lastBackupAt || Date.now() - Date.parse(lastBackupAt) > BACKUP_EVERY_MS) {
    if ((await db.items.count()) > 0) {
      await pushBackup(await snapshotToZip(await readSnapshot()))
      setPrefs({ lastBackupAt: new Date().toISOString() })
    }
  }
}

/** Styles with no embedding score on any item yet: they use rules only until /rescore runs. */
export async function pendingStyles(): Promise<Set<string>> {
  const items = await db.items.toArray()
  return new Set(getPrefs().styles.filter((s) => !items.some((i) => typeof i.style_scores?.[s.name] === 'number')).map((s) => s.name))
}
