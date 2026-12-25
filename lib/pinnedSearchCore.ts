export type PinnedSearch = {
  query: string
  filter: string
}

export const PINNED_SEARCH_CAP = 8

export function pinnedSearchKey(pin: PinnedSearch): string {
  return `${pin.query.trim().toLowerCase()}::${pin.filter}`
}

export function normalizePinnedSearch(raw: unknown): PinnedSearch | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as { query?: unknown; filter?: unknown }
  if (typeof row.query !== 'string') return null
  const query = row.query.trim()
  if (!query) return null
  const filter = typeof row.filter === 'string' && row.filter.trim() ? row.filter.trim() : 'all'
  return { query, filter }
}

export function mergePinnedSearch(current: readonly PinnedSearch[], next: PinnedSearch): PinnedSearch[] {
  const pin = normalizePinnedSearch(next)
  if (!pin) return [...current]
  const key = pinnedSearchKey(pin)
  return [pin, ...current.filter(row => pinnedSearchKey(row) !== key)].slice(0, PINNED_SEARCH_CAP)
}

export function removePinnedSearch(current: readonly PinnedSearch[], target: PinnedSearch): PinnedSearch[] {
  const key = pinnedSearchKey(target)
  return current.filter(row => pinnedSearchKey(row) !== key)
}

export function isPinnedSearch(current: readonly PinnedSearch[], target: PinnedSearch): boolean {
  const pin = normalizePinnedSearch(target)
  if (!pin) return false
  const key = pinnedSearchKey(pin)
  return current.some(row => pinnedSearchKey(row) === key)
}
