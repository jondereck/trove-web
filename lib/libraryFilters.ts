import { isRecentlyAutoFiled } from './autoFiledFilter'
import { classifyLinkSource } from './linkSource'
import { filterSavesByReminderIds, listSaveIdsWithUpcomingReminders } from './libraryReminderFilter'
import type { LibraryFilter, Save } from './types'

export type { LibraryFilter } from './types'

export function byPinnedThenCreated(a: Save, b: Save): number {
  const pinDiff = Number(!!b.is_pinned) - Number(!!a.is_pinned)
  return pinDiff !== 0 ? pinDiff : b.created_at.localeCompare(a.created_at)
}

export function sortByPinnedThenCreated(saves: Save[]): Save[] {
  return [...saves].sort(byPinnedThenCreated)
}

export function partitionPinnedSaves(saves: Save[]): { pinned: Save[]; rest: Save[] } {
  const sorted = sortByPinnedThenCreated(saves)
  const pinned = sorted.filter(s => s.is_pinned)
  const rest = sorted.filter(s => !s.is_pinned)
  return { pinned, rest }
}

/** ALL SAVES keeps pinned rows. Pinning only adds the highlight strip. */
export function allSavesNewestFirst(saves: readonly Save[]): Save[] {
  return [...saves].sort((a, b) => {
    const byDate = b.created_at.localeCompare(a.created_at)
    if (byDate !== 0) return byDate
    return a.id.localeCompare(b.id)
  })
}

export function filterSavesByChip(saves: Save[], filter: LibraryFilter): Save[] {
  const library = saves.filter(s => !s.is_inbox && !s.is_vault)

  if (filter === 'all') return [...library].sort(byPinnedThenCreated)
  if (filter === 'unread') {
    return library.filter(s => s.is_viewed === false).sort(byPinnedThenCreated)
  }
  if (filter === 'fav') return library.filter(s => s.is_favorite).sort(byPinnedThenCreated)
  if (filter === 'reminders') {
    return filterSavesByReminderIds(library, listSaveIdsWithUpcomingReminders()).sort(byPinnedThenCreated)
  }
  if (filter === 'autofiled') {
    return library
      .filter(s => isRecentlyAutoFiled(s))
      .sort((a, b) => {
        const ta = Date.parse(a.auto_filed_at ?? '') || 0
        const tb = Date.parse(b.auto_filed_at ?? '') || 0
        return tb - ta
      })
  }
  if (filter === 'github' || filter === 'docs') {
    return library.filter(s => classifyLinkSource(s.url) === filter).sort(byPinnedThenCreated)
  }
  return library.filter(s => s.type === filter).sort(byPinnedThenCreated)
}
