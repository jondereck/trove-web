// Streak / agenda helpers for Daily Tasks. Pure (no browser/React imports).
//
// Streak = consecutive days with >= 1 completion (Daily Task or Reminder on Today).
// - Today with 0 completions: grace (doesn't break yet).
// - Frozen day (Streak Freeze / Rest Day): bridge (doesn't break, doesn't add +1).
// - Past day with 0 completions and no obligation (no tasks that day): skip.
// - Past day with obligation, 0 completions, and not frozen: break.
// - >= 1 completion: counts (+1). One done is enough.

import {
  addDays,
  completedOnDay,
  dateKey,
  MAX_FREEZE_BANK,
  MAX_HISTORY_DAYS,
  overdueTasks,
  startOfDay,
  tasksDueOnDay,
  tasksScheduledOn,
  todayKey,
  type DailyTasksState,
} from './dailyTasks'

export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100, 365] as const

export type MilestoneBadgeIcon = 'flash' | 'flame' | 'ribbon' | 'trophy' | 'star' | 'diamond' | 'medal'

export type MilestoneBadgeMeta = {
  days: number
  label: string
  title: string
  celebrationTitle: string
  subtitle: string
  icon: MilestoneBadgeIcon
}

export const STREAK_MILESTONE_META: Record<number, MilestoneBadgeMeta> = {
  3: {
    days: 3,
    label: '3d',
    title: '3-Day Spark',
    celebrationTitle: '3-Day Spark!',
    subtitle: 'Momentum is building. Keep the rhythm going.',
    icon: 'flash',
  },
  7: {
    days: 7,
    label: '7d',
    title: '7-Day Blaze',
    celebrationTitle: '7-Day Blaze!',
    subtitle: 'One full week locked in. Serious consistency.',
    icon: 'flame',
  },
  14: {
    days: 14,
    label: '14d',
    title: '14-Day Streak',
    celebrationTitle: '14-Day Streak!',
    subtitle: 'Two straight weeks of showing up every day.',
    icon: 'ribbon',
  },
  30: {
    days: 30,
    label: '30d',
    title: '30-Day Wildfire',
    celebrationTitle: '30-Day Wildfire!',
    subtitle: 'A full month strong. This is a real habit now.',
    icon: 'trophy',
  },
  60: {
    days: 60,
    label: '60d',
    title: '60-Day Streak',
    celebrationTitle: '60-Day Streak!',
    subtitle: 'Two months of unstoppable daily follow-through.',
    icon: 'star',
  },
  100: {
    days: 100,
    label: '100d',
    title: '100-Day Legend',
    celebrationTitle: '100-Day Legend!',
    subtitle: 'Triple digits. Elite level discipline.',
    icon: 'diamond',
  },
  365: {
    days: 365,
    label: '365d',
    title: '365-Day Mastery',
    celebrationTitle: '365-Day Mastery!',
    subtitle: 'One entire year without breaking the chain.',
    icon: 'medal',
  },
}

export function milestoneBadgeMeta(days: number): MilestoneBadgeMeta {
  return STREAK_MILESTONE_META[days] ?? {
    days,
    label: `${days}d`,
    title: `${days}-Day Streak`,
    celebrationTitle: `${days}-Day Streak!`,
    subtitle: 'Awesome consistency. Keep the fire burning.',
    icon: 'flame',
  }
}

export type StreakStatusToday = 'lit' | 'frozen' | 'rest' | 'at_risk' | 'idle'

export type StreakFlameTier = {
  level: 0 | 1 | 2 | 3 | 4 | 5
  name: string
  minDays: number
}

export const FLAME_TIERS: readonly StreakFlameTier[] = [
  { level: 0, name: 'Unlit', minDays: 0 },
  { level: 1, name: 'Spark', minDays: 1 },
  { level: 2, name: 'Ember', minDays: 3 },
  { level: 3, name: 'Blaze', minDays: 7 },
  { level: 4, name: 'Wildfire', minDays: 30 },
  { level: 5, name: 'Legend', minDays: 100 },
] as const

export function streakFlameTier(streak: number): StreakFlameTier {
  const days = Math.max(0, Math.floor(streak))
  for (let i = FLAME_TIERS.length - 1; i >= 0; i -= 1) {
    if (days >= FLAME_TIERS[i]!.minDays) return FLAME_TIERS[i]!
  }
  return FLAME_TIERS[0]!
}

/**
 * Consecutive days ending today where the user completed >= 1 task or reminder.
 * Frozen days and empty no-task days are skipped; missed obligation days break.
 */
export function overallStreak(state: DailyTasksState, now: Date = new Date()): number {
  let streak = 0
  const today = startOfDay(now)
  const frozen = state.frozenDays ?? {}
  for (let i = 0; i < MAX_HISTORY_DAYS; i += 1) {
    const day = addDays(today, -i)
    const key = dateKey(day)
    const count = (state.history[key] ?? []).length
    if (count > 0) {
      streak += 1
      continue
    }
    if (i === 0) continue // today grace
    if (frozen[key]) continue // Streak Freeze bridge
    if (!state.obligationDays[key]) continue // no tasks that day — skip
    break // had open work, completed none
  }
  return streak
}

/** Longest streak across the recorded 366-day history window. */
export function bestStreak(state: DailyTasksState, now: Date = new Date()): number {
  const today = startOfDay(now)
  const frozen = state.frozenDays ?? {}
  let best = 0
  let run = 0
  for (let i = MAX_HISTORY_DAYS - 1; i >= 0; i -= 1) {
    const key = dateKey(addDays(today, -i))
    const count = (state.history[key] ?? []).length
    if (count > 0) {
      run += 1
      if (run > best) best = run
      continue
    }
    if (i === 0) continue // today grace
    if (frozen[key]) continue // freeze bridge
    if (!state.obligationDays[key]) continue // rest/no-task day
    run = 0
  }
  return Math.max(best, overallStreak(state, now))
}

/** Total distinct days with >= 1 completed task or reminder. */
export function totalActiveDays(state: DailyTasksState): number {
  let total = 0
  for (const ids of Object.values(state.history)) {
    if (ids && ids.length > 0) total += 1
  }
  return total
}

/** Today's live streak status for the Today header chip & Streak modal hero. */
export function streakStatusToday(
  state: DailyTasksState,
  now: Date = new Date(),
  openReminderCount = 0,
): StreakStatusToday {
  const key = todayKey(now)
  if ((state.history[key] ?? []).length > 0) return 'lit'
  if (state.frozenDays?.[key]) return 'frozen'
  if (overallStreak(state, now) > 0) {
    const hasWorkToday =
      tasksDueOnDay(state, now).length
      + overdueTasks(state, now).length
      + Math.max(0, openReminderCount) > 0
    return hasWorkToday ? 'at_risk' : 'rest'
  }
  return 'idle'
}

export type MilestoneProgress = {
  current: number | null
  next: number | null
  progressPct: number
  unlocked: number[]
}

export function milestoneProgress(streak: number): MilestoneProgress {
  const days = Math.max(0, Math.floor(streak))
  const unlocked = STREAK_MILESTONES.filter(m => days >= m)
  const current = unlocked.length > 0 ? unlocked[unlocked.length - 1]! : null
  const next = STREAK_MILESTONES.find(m => days < m) ?? null
  if (next == null) {
    return { current, next: null, progressPct: 100, unlocked }
  }
  const floor = current ?? 0
  const span = Math.max(1, next - floor)
  const pct = Math.max(0, Math.min(100, Math.round(((days - floor) / span) * 100)))
  return { current, next, progressPct: pct, unlocked }
}

/**
 * All milestone days unlocked on this profile (earned currently, at peak streak,
 * or recorded earlier in `celebratedMilestones`).
 */
export function unlockedMilestones(
  state: DailyTasksState,
  now: Date = new Date(),
): number[] {
  const peak = Math.max(overallStreak(state, now), bestStreak(state, now))
  const celebrated = new Set(state.celebratedMilestones ?? [])
  return STREAK_MILESTONES.filter(m => celebrated.has(m) || peak >= m)
}

/**
 * Days remaining until the user earns their next Streak Freeze:
 * - Starter freeze at 3-day streak
 * - Then +1 every 7-day multiple (7, 14, 21, ...)
 */
export function daysToNextFreeze(streak: number): number {
  const days = Math.max(0, Math.floor(streak))
  if (days < 3) return 3 - days
  const rem = days % 7
  return rem === 0 ? 7 : 7 - rem
}

/**
 * Award starter freeze at 3-day streak and +1 freeze at every 7-day multiple
 * (7, 14, 21, ...), capped at MAX_FREEZE_BANK. Deduped per (day, threshold).
 */
export function awardEarnedFreezes(
  state: DailyTasksState,
  now: Date = new Date(),
): { state: DailyTasksState; earned: number } {
  const key = todayKey(now)
  if ((state.history[key] ?? []).length === 0) return { state, earned: 0 }
  const streak = overallStreak(state, now)
  const isStarter = streak === 3
  const isWeekly = streak >= 7 && streak % 7 === 0
  if (!isStarter && !isWeekly) return { state, earned: 0 }

  const awardKey = `${key}:${streak}`
  const awarded = state.freezeAwardedAt ?? {}
  if (awarded[awardKey]) return { state, earned: 0 }

  const bank = Math.max(0, Math.min(MAX_FREEZE_BANK, state.freezeBank ?? 0))
  const nextBank = Math.min(MAX_FREEZE_BANK, bank + 1)
  const earned = nextBank - bank

  return {
    earned,
    state: {
      ...state,
      freezeBank: nextBank,
      freezeAwardedAt: { ...awarded, [awardKey]: true },
    },
  }
}

/**
 * If yesterday had open work, 0 completions, isn't frozen yet, the user has
 * >= 1 banked freeze, and there was an active streak before yesterday,
 * automatically consume 1 freeze to protect yesterday.
 */
export function autoApplyFreezeIfNeeded(
  state: DailyTasksState,
  now: Date = new Date(),
): { state: DailyTasksState; savedStreakDays: number } {
  const bank = Math.max(0, Math.min(MAX_FREEZE_BANK, state.freezeBank ?? 0))
  if (bank <= 0) return { state, savedStreakDays: 0 }

  const today = startOfDay(now)
  const yesterday = addDays(today, -1)
  const yKey = dateKey(yesterday)
  const frozen = state.frozenDays ?? {}

  if ((state.history[yKey] ?? []).length > 0) return { state, savedStreakDays: 0 }
  if (frozen[yKey]) return { state, savedStreakDays: 0 }
  if (!state.obligationDays[yKey]) return { state, savedStreakDays: 0 }

  const priorStreak = overallStreak(state, addDays(today, -2))
  if (priorStreak <= 0) return { state, savedStreakDays: 0 }

  const nextState: DailyTasksState = {
    ...state,
    freezeBank: bank - 1,
    frozenDays: { ...frozen, [yKey]: true },
  }
  return { state: nextState, savedStreakDays: overallStreak(nextState, now) }
}

/** Manually protect today with 1 banked Streak Freeze (no-op if already done or no freezes). */
export function activateFreezeToday(
  state: DailyTasksState,
  now: Date = new Date(),
): DailyTasksState {
  const key = todayKey(now)
  if ((state.history[key] ?? []).length > 0) return state
  const frozen = state.frozenDays ?? {}
  if (frozen[key]) return state
  const bank = Math.max(0, Math.min(MAX_FREEZE_BANK, state.freezeBank ?? 0))
  if (bank <= 0) return state
  return {
    ...state,
    freezeBank: bank - 1,
    frozenDays: { ...frozen, [key]: true },
  }
}

/** Cancel a manual freeze for today and refund the freeze back to the bank. */
export function cancelFreezeToday(
  state: DailyTasksState,
  now: Date = new Date(),
): DailyTasksState {
  const key = todayKey(now)
  const frozen = state.frozenDays ?? {}
  if (!frozen[key]) return state
  const nextFrozen = { ...frozen }
  delete nextFrozen[key]
  const bank = Math.max(0, Math.min(MAX_FREEZE_BANK, state.freezeBank ?? 0))
  return {
    ...state,
    freezeBank: Math.min(MAX_FREEZE_BANK, bank + 1),
    frozenDays: nextFrozen,
  }
}

export type WeekStripStatus = 'done' | 'today_pending' | 'frozen' | 'missed' | 'rest' | 'future'

export type WeekStripDay = {
  key: string
  label: string
  dayNum: number
  isToday: boolean
  status: WeekStripStatus
  count: number
}

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const

/** Current calendar week (Sun..Sat) for the Streak modal strip. */
export function buildWeekStrip(
  state: DailyTasksState,
  now: Date = new Date(),
): WeekStripDay[] {
  const today = startOfDay(now)
  const todayStr = dateKey(today)
  const sunday = addDays(today, -today.getDay())
  const frozen = state.frozenDays ?? {}
  const days: WeekStripDay[] = []

  for (let i = 0; i < 7; i += 1) {
    const date = addDays(sunday, i)
    const key = dateKey(date)
    const count = (state.history[key] ?? []).length
    const isToday = key === todayStr
    let status: WeekStripStatus
    if (key > todayStr) {
      status = 'future'
    } else if (count > 0) {
      status = 'done'
    } else if (frozen[key]) {
      status = 'frozen'
    } else if (isToday) {
      status = 'today_pending'
    } else if (state.obligationDays[key]) {
      status = 'missed'
    } else {
      status = 'rest'
    }
    days.push({
      key,
      label: WEEKDAY_LETTERS[i]!,
      dayNum: date.getDate(),
      isToday,
      status,
      count,
    })
  }
  return days
}

export type HeatmapCell = {
  key: string
  count: number
  /** 0 = empty, 1 = 1 done, 2 = 2-3 done, 3 = 4-5 done, 4 = 6+ done */
  level: 0 | 1 | 2 | 3 | 4
  frozen: boolean
  isToday: boolean
  isFuture: boolean
}

function completionLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0
  if (count === 1) return 1
  if (count <= 3) return 2
  if (count <= 5) return 3
  return 4
}

/**
 * Returns `weeks` columns (oldest -> newest), each with 7 Sun..Sat cells,
 * ending on the current calendar week.
 */
export function buildHeatmapGrid(
  state: DailyTasksState,
  now: Date = new Date(),
  weeks = 12,
): HeatmapCell[][] {
  const today = startOfDay(now)
  const todayStr = dateKey(today)
  const thisSunday = addDays(today, -today.getDay())
  const startSunday = addDays(thisSunday, -(weeks - 1) * 7)
  const frozen = state.frozenDays ?? {}
  const cols: HeatmapCell[][] = []

  for (let w = 0; w < weeks; w += 1) {
    const col: HeatmapCell[] = []
    for (let d = 0; d < 7; d += 1) {
      const date = addDays(startSunday, w * 7 + d)
      const key = dateKey(date)
      const isFuture = key > todayStr
      const count = isFuture ? 0 : (state.history[key] ?? []).length
      col.push({
        key,
        count,
        level: completionLevel(count),
        frozen: !isFuture && !!frozen[key],
        isToday: key === todayStr,
        isFuture,
      })
    }
    cols.push(col)
  }
  return cols
}

/** Completion status for a single day (for the agenda calendar). */
export type DayCompletion = 'none' | 'partial' | 'complete'

/**
 * `complete` = finished >= 1 that day and no open tasks remain (inbox clear).
 * `partial` = finished >= 1 that day but open tasks still exist.
 * Past days with any completion -> complete.
 */
export function dayCompletion(
  state: DailyTasksState,
  date: Date,
  now: Date = new Date(),
): DayCompletion {
  const done = completedOnDay(state, date).length
  if (done === 0) return 'none'
  const isToday = dateKey(date) === dateKey(startOfDay(now))
  const stillOpen = isToday
    ? tasksDueOnDay(state, now).length + overdueTasks(state, now).length
    : tasksScheduledOn(state, date, now).length
  if (stillOpen > 0) return 'partial'
  return 'complete'
}
