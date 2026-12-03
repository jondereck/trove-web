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

/** Match mobile: unread first, then already-read saves as a fallback tier. */
function splitRediscoverTiers(
  saves: readonly Save[],
  opts?: {
    now?: Date
    minAgeDays?: number
    dismissedIds?: ReadonlySet<string>
  },
): { unread: Save[]; read: Save[] } {
  const now = opts?.now ?? new Date()
  const nowMs = now.getTime()
  const minAgeDays = opts?.minAgeDays ?? DEFAULT_MIN_AGE_DAYS
  const dismissedIds = opts?.dismissedIds

  const eligibleUnread: Save[] = []
  const eligibleRead: Save[] = []
  for (const s of saves) {
    if (s.is_vault || s.is_inbox !== false) continue
    if (s.type === 'tracker') continue
    if (dismissedIds?.has(s.id)) continue
    const createdMs = Date.parse(s.created_at)
    if (!Number.isFinite(createdMs)) continue
    if (s.is_viewed === false) eligibleUnread.push(s)
    else eligibleRead.push(s)
  }

  const filterByAge = (pool: Save[], days: number) => {
    const cutoff = nowMs - days * DAY_MS
    return pool
      .filter(s => Date.parse(s.created_at) <= cutoff)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  }

  const resolveTier = (pool: Save[]) => {
    const primary = filterByAge(pool, minAgeDays)
    if (primary.length > 0 || opts?.minAgeDays !== undefined) return primary
    return filterByAge(pool, FALLBACK_MIN_AGE_DAYS)
  }

  return { unread: resolveTier(eligibleUnread), read: resolveTier(eligibleRead) }
}

export function rediscoverCandidates(
  saves: readonly Save[],
  opts?: {
    now?: Date
    minAgeDays?: number
    dismissedIds?: ReadonlySet<string>
  },
): Save[] {
  const { unread, read } = splitRediscoverTiers(saves, opts)
  return [...unread, ...read]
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
  const { unread, read } = splitRediscoverTiers(saves, {
    now,
    minAgeDays: opts?.minAgeDays,
    dismissedIds: opts?.dismissedIds,
  })
  const totalCandidates = unread.length + read.length
  if (totalCandidates === 0) return null
  const seed = opts?.daySeed ?? localDaySeed(now)
  const offset = Math.max(0, Math.floor(opts?.offset ?? 0))
  const h = hashSeed(seed)

  if (unread.length > 0) {
    const cycle = offset % totalCandidates
    if (cycle < unread.length) {
      const idx = (h + cycle) % unread.length
      return { save: unread[idx]!, totalCandidates }
    }
    const readIdx = (h + (cycle - unread.length)) % read.length
    return { save: read[readIdx]!, totalCandidates }
  }

  const idx = (h + offset) % read.length
  return { save: read[idx]!, totalCandidates }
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
