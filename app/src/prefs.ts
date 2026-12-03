// User preferences kept in localStorage: editable style list, recency window, sync bookkeeping.
import { useSyncExternalStore } from 'react'
import { ENGINE } from './engine/config'
import { DEFAULT_STYLES, type StyleDef } from './engine/styles'

const KEY = 'armario.prefs'

export interface Place { name: string; lat: number; lon: number } // lat/lon rounded to 0.1°

export interface Prefs {
  styles: StyleDef[]
  recencyDays: number
  laundryDays: number
  forgottenDays: number
  place?: Place | null // for today's weather; unset = no weather
  lastBackupAt?: string // ISO
  rescoredHash?: string // style list last sent to /rescore
}

const defaults = (): Prefs => ({ styles: structuredClone(DEFAULT_STYLES), recencyDays: ENGINE.recency.days, laundryDays: ENGINE.laundry.days, forgottenDays: ENGINE.forgotten.days })

let prefs: Prefs = load()
const listeners = new Set<() => void>()

function load(): Prefs {
  try {
    return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return defaults()
  }
}

export const getPrefs = () => prefs

export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch }
  localStorage.setItem(KEY, JSON.stringify(prefs))
  listeners.forEach((l) => l())
}

export function usePrefs(): Prefs {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => prefs)
}

/** What the processor embeds: name + description of each style. */
export const styleTexts = (styles: StyleDef[]) => styles.map(({ name, description }) => ({ name, description }))
export const stylesHash = (styles: StyleDef[]) => JSON.stringify(styleTexts(styles))
