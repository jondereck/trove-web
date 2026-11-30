import type { Save } from './types'

const DAY_MS = 86_400_000
const DEFAULT_MIN_AGE_DAYS = 14
const FALLBACK_MIN_AGE_DAYS = 7

export function localDaySeed(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function rediscoverCandidates(
  saves: readonly Save[],
  opts?: {
    now?: Date
    minAgeDays?: number
    dismissedIds?: ReadonlySet<string>
  },
): Save[] {
  const now = opts?.now ?? new Date()
  const nowMs = now.getTime()
  const minAgeDays = opts?.minAgeDays ?? DEFAULT_MIN_AGE_DAYS
  const dismissedIds = opts?.dismissedIds

  const eligible = saves.filter(s => {
    if (s.is_vault || s.is_inbox !== false) return false
    if (s.type === 'tracker') return false
    if (s.is_viewed !== false) return false
    if (dismissedIds?.has(s.id)) return false
    const createdMs = Date.parse(s.created_at)
    return Number.isFinite(createdMs)
  })

  const filterByAge = (days: number) => {
    const cutoff = nowMs - days * DAY_MS
    return eligible
      .filter(s => Date.parse(s.created_at) <= cutoff)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  }

  const primary = filterByAge(minAgeDays)
  if (primary.length > 0 || opts?.minAgeDays !== undefined) return primary
  return filterByAge(FALLBACK_MIN_AGE_DAYS)
}

export function pickRediscoverSave(
  saves: readonly Save[],
  opts?: {
    now?: Date
    minAgeDays?: number
    dismissedIds?: ReadonlySet<string>
    daySeed?: string
    offset?: number
  },
): { save: Save; totalCandidates: number } | null {
  const now = opts?.now ?? new Date()
  const candidates = rediscoverCandidates(saves, {
    now,
    minAgeDays: opts?.minAgeDays,
    dismissedIds: opts?.dismissedIds,
  })
  if (candidates.length === 0) return null
  const seed = opts?.daySeed ?? localDaySeed(now)
  const offset = Math.max(0, Math.floor(opts?.offset ?? 0))
  const idx = (hashSeed(seed) + offset) % candidates.length
  return {
    save: candidates[idx]!,
    totalCandidates: candidates.length,
  }
}

export function ageLabelForRediscover(createdAt: string, now = new Date()): string {
  const createdMs = Date.parse(createdAt)
  if (!Number.isFinite(createdMs)) return 'Saved earlier'
  const days = Math.max(1, Math.floor((now.getTime() - createdMs) / DAY_MS))
  if (days >= 365) {
    const years = Math.floor(days / 365)
    return years === 1 ? 'Saved 1 year ago' : `Saved ${years} years ago`
  }
  if (days >= 30) {
    const months = Math.floor(days / 30)
    return months === 1 ? 'Saved 1 month ago' : `Saved ${months} months ago`
  }
  if (days >= 14) {
    const weeks = Math.floor(days / 7)
    return weeks === 1 ? 'Saved 1 week ago' : `Saved ${weeks} weeks ago`
  }
  return days === 1 ? 'Saved 1 day ago' : `Saved ${days} days ago`
}
