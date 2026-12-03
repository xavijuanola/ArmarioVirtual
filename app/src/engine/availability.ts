// Which items are available today (not in the wash) and which have been forgotten for a while.
import type { Item } from '../db'
import { ENGINE } from './config'
import { daysBetween } from './score'

type Dated = Pick<Item, 'laundry_since' | 'last_worn' | 'created_at'>

/** In the wash: marked "para lavar" fewer than `days` days ago (it comes back by itself after that). */
export function inLaundry(item: Dated, today: string, days = ENGINE.laundry.days): boolean {
  return !!item.laundry_since && daysBetween(item.laundry_since, today) < days
}

/** Days since the item was last worn, or since it was added if it was never worn. */
export const idleDays = (item: Dated, today: string) => daysBetween((item.last_worn ?? item.created_at).slice(0, 10), today)

/** Items not worn for `days` or more (and not in the wash), the longest-forgotten first. */
export function forgotten<T extends Dated>(items: T[], today: string, days = ENGINE.forgotten.days, laundryDays = ENGINE.laundry.days): T[] {
  return items
    .filter((i) => !inLaundry(i, today, laundryDays) && idleDays(i, today) >= days)
    .sort((a, b) => idleDays(b, today) - idleDays(a, today))
}

/**
 * Order for "Repasar armario": the longest unworn first, skipping items answered recently
 * (answers: item id -> kind of answer + date; skipDays: how long each kind of answer keeps the item out).
 */
export function reviewOrder<T extends Dated & { id: string }, A extends string>(
  items: T[], answers: Record<string, { a: A; d: string }>, today: string, skipDays: Record<A, number>,
): T[] {
  return items
    .filter((i) => { const r = answers[i.id]; return !r || daysBetween(r.d, today) >= (skipDays[r.a] ?? 0) })
    .sort((a, b) => idleDays(b, today) - idleDays(a, today))
}
