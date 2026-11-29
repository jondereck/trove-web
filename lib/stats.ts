import type { Collection, Save, SaveType } from './types'
import { filterLibrarySaves } from './libraryCore'
import { computeRoutineStats, readTracker } from './tracker'

export type TypeCount = {
  type: SaveType
  label: string
  count: number
}

export type MonthActivity = {
  key: string
  label: string
  count: number
}

export type TagCount = {
  tag: string
  count: number
}

export type LibraryOverview = {
  total: number
  unread: number
  favorites: number
  thisMonth: number
}

export type CollectionStat = {
  id: string
  name: string
  count: number
}

export type TrackerHabitsSummary = {
  trackerCount: number
  routineCount: number
  routineAverageOnTimePct: number | null
  totalRecords: number
}

const TYPE_LABELS: Record<SaveType, string> = {
  link: 'Links',
  note: 'Notes',
  image: 'Images',
  video: 'Videos',
  tracker: 'Trackers',
}

const TYPE_ORDER: SaveType[] = ['link', 'note', 'image', 'video', 'tracker']

export function savesByType(saves: Save[]): TypeCount[] {
  const lib = filterLibrarySaves(saves)
  const counts = new Map<SaveType, number>()
  for (const type of TYPE_ORDER) counts.set(type, 0)
  for (const save of lib) {
    counts.set(save.type, (counts.get(save.type) ?? 0) + 1)
  }
  return TYPE_ORDER.map(type => ({
    type,
    label: TYPE_LABELS[type],
    count: counts.get(type) ?? 0,
  })).filter(row => row.count > 0)
}

export function activityByMonth(saves: Save[], months = 6, now = new Date()): MonthActivity[] {
  const lib = filterLibrarySaves(saves)
  const buckets: MonthActivity[] = []

  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    const label = date.toLocaleDateString(undefined, { month: 'short' })
    buckets.push({ key, label, count: 0 })
  }

  for (const save of lib) {
    const created = new Date(save.created_at)
    if (Number.isNaN(created.getTime())) continue
    const key = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`
    const bucket = buckets.find(row => row.key === key)
    if (bucket) bucket.count += 1
  }

  return buckets
}

export function topTags(saves: Save[], limit = 8): TagCount[] {
  const lib = filterLibrarySaves(saves)
  const counts = new Map<string, number>()
  for (const save of lib) {
    for (const tag of save.tags ?? []) {
      const normalized = tag.trim().toLowerCase()
      if (!normalized) continue
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, limit)
}

export function libraryOverview(saves: Save[], now = new Date()): LibraryOverview {
  const lib = filterLibrarySaves(saves)
  const targetYear = now.getFullYear()
  const targetMonth = now.getMonth()
  let unread = 0
  let favorites = 0
  let thisMonth = 0

  for (const save of lib) {
    if (save.is_viewed === false) unread += 1
    if (save.is_favorite) favorites += 1
    const created = new Date(save.created_at)
    if (
      !Number.isNaN(created.getTime()) &&
      created.getFullYear() === targetYear &&
      created.getMonth() === targetMonth
    ) {
      thisMonth += 1
    }
  }

  return {
    total: lib.length,
    unread,
    favorites,
    thisMonth,
  }
}

export function topCollections(
  saves: Save[],
  collections: readonly Collection[],
  limit = 5,
): CollectionStat[] {
  const lib = filterLibrarySaves(saves)
  const counts = new Map<string, number>()
  for (const save of lib) {
    if (!save.collection_id) continue
    counts.set(save.collection_id, (counts.get(save.collection_id) ?? 0) + 1)
  }

  return collections
    .filter(c => !c.is_vault)
    .map(c => ({
      id: c.id,
      name: c.name,
      count: counts.get(c.id) ?? 0,
    }))
    .filter(c => c.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
}

export function trackerHabitsSummary(saves: Save[], now = new Date()): TrackerHabitsSummary {
  const lib = filterLibrarySaves(saves)
  let trackerCount = 0
  let routineCount = 0
  let totalRecords = 0
  let rateSum = 0
  let rateCount = 0

  for (const save of lib) {
    if (save.type !== 'tracker') continue
    trackerCount += 1
    const data = readTracker(save)
    if (!data) continue
    totalRecords += data.records.length
    if (data.type === 'routine') {
      routineCount += 1
      const stats = computeRoutineStats(data, now)
      if (stats.onTimeRate != null) {
        rateSum += stats.onTimeRate
        rateCount += 1
      }
    }
  }

  return {
    trackerCount,
    routineCount,
    routineAverageOnTimePct: rateCount > 0 ? Math.round(rateSum / rateCount) : null,
    totalRecords,
  }
}

export function hasEnoughStats(saves: Save[]): boolean {
  return filterLibrarySaves(saves).length >= 5
}
