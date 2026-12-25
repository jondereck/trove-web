import {
  mergePinnedSearch,
  normalizePinnedSearch,
  removePinnedSearch,
  type PinnedSearch,
} from './pinnedSearchCore'

export type { PinnedSearch } from './pinnedSearchCore'
export { isPinnedSearch } from './pinnedSearchCore'

function storageKey(userId: string | null | undefined): string {
  return `trove.pinned_searches.${userId || 'guest'}`
}

export function getPinnedSearches(userId: string | null | undefined): PinnedSearch[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(storageKey(userId))
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed)
      ? parsed.map(normalizePinnedSearch).filter((row): row is PinnedSearch => !!row)
      : []
  } catch {
    return []
  }
}

function persist(userId: string | null | undefined, pins: PinnedSearch[]): PinnedSearch[] {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(storageKey(userId), JSON.stringify(pins))
  }
  return pins
}

export function pinSearch(userId: string | null | undefined, pin: PinnedSearch): PinnedSearch[] {
  return persist(userId, mergePinnedSearch(getPinnedSearches(userId), pin))
}

export function unpinSearch(userId: string | null | undefined, pin: PinnedSearch): PinnedSearch[] {
  return persist(userId, removePinnedSearch(getPinnedSearches(userId), pin))
}
