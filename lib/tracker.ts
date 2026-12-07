// Pure helpers for the Trackers feature (Save.type === 'tracker').
//
// A Tracker logs records over time and, from an optional interval/deadline rule,
// derives what comes next plus a coarse status. TrackerData is persisted as JSON
// in Save.content (no schema migration); this module is the read/write bridge and
// the calculation engine. Keep it pure (no expo / native imports) so it runs under
// `tsx --test`.

import type {
  Save,
  TrackerData,
  TrackerMetric,
  TrackerRecord,
  TrackerRenewalExtras,
  TrackerRule,
  TrackerTimeUnit,
  TrackerType,
} from './types'
import { nextReminderOccurrence } from './reminderRepeat'

export type TrackerStatus = 'on_track' | 'due_soon' | 'overdue' | 'active' | 'expired'

export interface TrackerNextDue {
  dueAt?: string
  dueMetric?: number
  combine: 'first' | 'all'
}

export interface TrackerSummary {
  status: TrackerStatus | null
  statusLabel: string | null
  /** Card/detail "next" line, e.g. "in ~6 months · 5,000 km" or "Expires Jan 23, 2028 · 1y 5m left". */
  nextLabel: string | null
  /** Cadence line, e.g. "Every 5,000 km / 6 months". */
  cadenceLabel: string | null
  /** Current record summary, e.g. "51,113 km · Aug 22, 2026". */
  lastRecordLabel: string | null
}

export const TRACKER_DUE_SOON_DAYS = 7
const DAY_MS = 86_400_000

const TIME_UNITS: TrackerTimeUnit[] = ['day', 'week', 'month', 'year']
const TRACKER_TYPES: TrackerType[] = [
  'usage',
  'warranty',
  'renewal',
  'expiration',
  'maintenance',
  'routine',
  'custom',
]

// ── JSON bridge ────────────────────────────────────────────────────────────────

export function emptyTrackerData(type?: TrackerType): TrackerData {
  return type ? { type, records: [] } : { records: [] }
}

/**
 * Automatically creates recurring renewal records when rule.autoLog is true
 * and interval due dates have elapsed up to `now`.
 */
export function catchupAutoLogRecords(
  data: TrackerData,
  now: Date = new Date(),
): { data: TrackerData; addedCount: number } {
  const rule = data.rule
  if (!rule || rule.kind !== 'interval' || !rule.autoLog || !rule.time) {
    return { data, addedCount: 0 }
  }

  let current = data
  let addedCount = 0
  const maxIterations = 36 // Guard against runaway loops

  while (addedCount < maxIterations) {
    const nextDue = computeNextDue(current, now)
    if (!nextDue?.dueAt) break
    const dueTime = Date.parse(nextDue.dueAt)
    if (!Number.isFinite(dueTime) || dueTime > now.getTime()) break

    const last = currentRecord(current)
    const newRecord: TrackerRecord = {
      id: `tr-auto-${dueTime}-${Math.random().toString(36).slice(2, 8)}`,
      at: nextDue.dueAt,
      ...(typeof last?.metricValue === 'number' ? { metricValue: last.metricValue } : {}),
      ...(last?.label ? { label: last.label } : { label: 'Auto-renewed' }),
      ...(last?.note ? { note: last.note } : {}),
    }

    current = upsertRecord(current, newRecord)
    addedCount++
  }

  return { data: current, addedCount }
}

/**
 * Creates a new record for "now" using the exact values (metricValue, label, note)
 * of the most recent record, updating only the timestamp.
 */
export function createQuickRecord(data: TrackerData, now: Date = new Date()): TrackerRecord {
  const last = currentRecord(data)
  const id = `tr-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`
  const at = now.toISOString()
  if (!last) {
    return { id, at, label: 'Logged' }
  }
  return {
    id,
    at,
    ...(typeof last.metricValue === 'number' ? { metricValue: last.metricValue } : {}),
    ...(last.label ? { label: last.label } : {}),
    ...(last.note ? { note: last.note } : {}),
  }
}

/** Parse + validate the tracker JSON stored in Save.content. Tolerant of garbage. */
export function readTracker(save: Pick<Save, 'type' | 'content' | 'tracker'>): TrackerData | null {
  if (save.type !== 'tracker') return null
  let normalized: TrackerData
  if (save.tracker && Array.isArray(save.tracker.records)) {
    normalized = normalizeTrackerData(save.tracker)
  } else {
    const raw = save.content
    if (!raw || typeof raw !== 'string') return emptyTrackerData()
    try {
      normalized = normalizeTrackerData(JSON.parse(raw))
    } catch {
      return emptyTrackerData()
    }
  }
  if (normalized.rule?.kind === 'interval' && normalized.rule.autoLog) {
    return catchupAutoLogRecords(normalized).data
  }
  return normalized
}

export function serializeTrackerContent(data: TrackerData): string {
  return JSON.stringify(normalizeTrackerData(data))
}

export function normalizeTrackerType(value: unknown): TrackerType | undefined {
  if (typeof value === 'string' && TRACKER_TYPES.includes(value as TrackerType)) {
    return value as TrackerType
  }
  return undefined
}

export function trackerTypeLabel(type: TrackerType | undefined): string {
  const id = type ?? 'maintenance'
  if (id === 'renewal') return 'SUBSCRIPTION'
  return id.toUpperCase()
}

export function renewalAmountFromMetricLabel(metric?: TrackerMetric): number | undefined {
  if (!metric || !isCurrencyUnit(metric.unit)) return undefined
  const parsed = Number(metric.label.replace(/,/g, '').trim())
  if (!Number.isFinite(parsed)) return undefined
  return parsed
}

function normalizeRenewalExtras(value: unknown): TrackerRenewalExtras | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const amount = toFiniteNumber(row.amount)
  const currency = typeof row.currency === 'string' ? row.currency.trim() : ''
  const autoRenew = row.autoRenew === true ? true : row.autoRenew === false ? false : undefined
  if (amount == null && !currency && autoRenew == null) return undefined
  return {
    ...(amount != null ? { amount } : {}),
    ...(currency ? { currency } : {}),
    ...(autoRenew != null ? { autoRenew } : {}),
  }
}

export function normalizeTrackerData(value: unknown): TrackerData {
  const row = (value && typeof value === 'object' ? value : {}) as Partial<TrackerData>
  const records = Array.isArray(row.records)
    ? row.records
        .map(normalizeRecord)
        .filter((r): r is TrackerRecord => r !== null)
    : []
  const type = normalizeTrackerType(row.type)
  let metric = normalizeMetric(row.metric)
  let renewal = normalizeRenewalExtras(row.renewal)
  if (type === 'renewal') {
    const typedAmount = renewalAmountFromMetricLabel(metric)
    if (typedAmount != null && metric) {
      renewal = {
        ...(renewal ?? {}),
        amount: typedAmount,
        currency: renewal?.currency || getCurrencySymbol(metric.unit) || '₱',
      }
      metric = { ...metric, label: 'Amount' }
    }
  }
  return {
    ...(type ? { type } : {}),
    metric,
    rule: normalizeRule(row.rule),
    ...(row.calendarView === true ? { calendarView: true } : {}),
    ...(row.reminderEnabled === false ? { reminderEnabled: false } : {}),
    ...(typeof row.addToCalendar === 'boolean' ? { addToCalendar: row.addToCalendar } : {}),
    ...(typeof row.reminderHour === 'number' ? { reminderHour: row.reminderHour } : {}),
    ...(typeof row.reminderMinute === 'number' ? { reminderMinute: row.reminderMinute } : {}),
    records: sortRecords(records),
    ...(renewal ? { renewal } : {}),
  }
}

function normalizeMetric(value: unknown): TrackerMetric | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Partial<TrackerMetric>
  const label = typeof row.label === 'string' ? row.label.trim() : ''
  const unit = typeof row.unit === 'string' ? row.unit.trim() : ''
  if (!label && !unit) return undefined
  return { label: label || unit, unit }
}

function normalizeRule(value: unknown): TrackerRule | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  if (row.kind === 'deadline') {
    const dueAt = typeof row.dueAt === 'string' ? row.dueAt : ''
    if (!dueAt || Number.isNaN(Date.parse(dueAt))) return undefined
    const leadDays = toPositiveInt(row.leadDays)
    return leadDays != null ? { kind: 'deadline', dueAt, leadDays } : { kind: 'deadline', dueAt }
  }
  if (row.kind === 'interval') {
    const time = normalizeIntervalTime(row.time)
    const metric = normalizeIntervalMetric(row.metric)
    if (!time && !metric) return undefined
    const combine = row.combine === 'all' ? 'all' : 'first'
    const leadDays = toNonNegativeInt(row.leadDays)
    const leadMinutes = toNonNegativeInt(row.leadMinutes)
    const autoLog = Boolean(row.autoLog)
    const endsAfter = toPositiveInt(row.endsAfter)
    return {
      kind: 'interval',
      ...(time ? { time } : {}),
      ...(metric ? { metric } : {}),
      combine,
      ...(leadDays != null && leadDays > 0 ? { leadDays } : {}),
      ...(leadMinutes != null && leadMinutes > 0 ? { leadMinutes } : {}),
      ...(autoLog ? { autoLog: true } : {}),
      ...(endsAfter != null ? { endsAfter } : {}),
    }
  }
  return undefined
}

export type TrackerIntervalTime = {
  every: number
  unit: TrackerTimeUnit
  weekday?: number
  monthDay?: number
  anchorAt?: string
  scheduleMode?: 'from_done' | 'fixed'
  nextDueAt?: string
}

function normalizeIntervalTime(value: unknown): TrackerIntervalTime | undefined {
  if (!value || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  const every = toPositiveInt(row.every)
  const unit = TIME_UNITS.includes(row.unit as TrackerTimeUnit) ? (row.unit as TrackerTimeUnit) : undefined
  if (!every || !unit) return undefined
  const weekdayRaw = row.weekday
  const weekday =
    typeof weekdayRaw === 'number' && Number.isInteger(weekdayRaw) && weekdayRaw >= 0 && weekdayRaw <= 6
      ? weekdayRaw
      : undefined
  const monthDayRaw = toPositiveInt(row.monthDay)
  const monthDay =
    monthDayRaw != null && monthDayRaw >= 1 && monthDayRaw <= 31
      ? monthDayRaw
      : undefined
  const anchorRaw = row.anchorAt
  const anchorAt =
    typeof anchorRaw === 'string' && anchorRaw && !Number.isNaN(Date.parse(anchorRaw))
      ? new Date(anchorRaw).toISOString()
      : undefined
  const scheduleMode = row.scheduleMode === 'fixed'
    ? 'fixed'
    : row.scheduleMode === 'from_done'
      ? 'from_done'
      : undefined
  const nextDueRaw = row.nextDueAt
  const nextDueAt =
    typeof nextDueRaw === 'string' && nextDueRaw && !Number.isNaN(Date.parse(nextDueRaw))
      ? new Date(nextDueRaw).toISOString()
      : undefined
  const time: TrackerIntervalTime = weekday != null && unit === 'week'
    ? { every, unit, weekday }
    : { every, unit }
  if (monthDay != null && unit === 'month') time.monthDay = monthDay
  if (anchorAt) time.anchorAt = anchorAt
  if (scheduleMode) time.scheduleMode = scheduleMode
  if (nextDueAt) time.nextDueAt = nextDueAt
  return time
}

/** Next date-based due from the last record (or anchor), honoring weekday/monthDay + interval. */
export function nextDueFromIntervalTime(anchor: Date, time: TrackerIntervalTime): Date {
  if (time.unit === 'week' && typeof time.weekday === 'number') {
    return nextReminderOccurrence(anchor, {
      frequency: 'weekly',
      interval: time.every,
      weekdays: [time.weekday],
    })
  }
  if (time.unit === 'month' && typeof time.monthDay === 'number') {
    const targetDay = Math.max(1, Math.min(31, Math.floor(time.monthDay)))
    const next = new Date(anchor.getTime())
    const n = Math.max(1, Math.floor(time.every))
    next.setDate(1)
    next.setMonth(next.getMonth() + n)
    next.setDate(Math.min(targetDay, daysInMonth(next.getFullYear(), next.getMonth())))
    return next
  }
  return addTimeInterval(anchor, time.every, time.unit)
}

function normalizeIntervalMetric(value: unknown): { every: number } | undefined {
  if (!value || typeof value !== 'object') return undefined
  const every = toPositiveNumber((value as Record<string, unknown>).every)
  if (every == null) return undefined
  return { every }
}

function normalizeRecord(value: unknown): TrackerRecord | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const at = typeof row.at === 'string' ? row.at : ''
  if (!at || Number.isNaN(Date.parse(at))) return null
  const id = typeof row.id === 'string' && row.id ? row.id : `tr-${Date.parse(at)}-${Math.random().toString(36).slice(2, 8)}`
  const record: TrackerRecord = { id, at }
  const metricValue = toFiniteNumber(row.metricValue)
  if (metricValue != null) record.metricValue = metricValue
  if (typeof row.label === 'string' && row.label.trim()) record.label = row.label.trim()
  if (typeof row.note === 'string' && row.note.trim()) record.note = row.note.trim()
  return record
}

// ── Records ──────────────────────────────────────────────────────────────────

/** Newest first (records[0] is current). Stable for equal timestamps. */
export function sortRecords(records: TrackerRecord[]): TrackerRecord[] {
  return [...records].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

export function currentRecord(data: TrackerData): TrackerRecord | null {
  return sortRecords(data.records)[0] ?? null
}

export function previousRecord(data: TrackerData): TrackerRecord | null {
  return sortRecords(data.records)[1] ?? null
}

export function upsertRecord(data: TrackerData, record: TrackerRecord): TrackerData {
  const rest = data.records.filter(r => r.id !== record.id)
  const records = sortRecords([record, ...rest])
  let rule = data.rule
  if (rule?.kind === 'interval' && rule.time?.nextDueAt) {
    const due = Date.parse(rule.time.nextDueAt)
    const newest = Date.parse(records[0]?.at ?? '')
    if (Number.isFinite(due) && Number.isFinite(newest) && newest >= due - 12 * 3_600_000) {
      const { nextDueAt: _cleared, ...time } = rule.time
      rule = { ...rule, time }
    }
  }
  return { ...data, records, ...(rule ? { rule } : {}) }
}

export function removeRecord(data: TrackerData, id: string): TrackerData {
  return { ...data, records: sortRecords(data.records.filter(r => r.id !== id)) }
}

// ── Calculations ───────────────────────────────────────────────────────────────

/** Add a time interval to a date with month-end clamping (Jan 31 + 1mo → Feb 28). */
export function addTimeInterval(from: Date, every: number, unit: TrackerTimeUnit): Date {
  const next = new Date(from.getTime())
  const n = Math.max(1, Math.floor(every))
  if (unit === 'day') next.setDate(next.getDate() + n)
  else if (unit === 'week') next.setDate(next.getDate() + n * 7)
  else if (unit === 'year') {
    const targetDay = from.getDate()
    next.setDate(1)
    next.setFullYear(next.getFullYear() + n)
    next.setDate(Math.min(targetDay, daysInMonth(next.getFullYear(), next.getMonth())))
  } else {
    const targetDay = from.getDate()
    next.setDate(1)
    next.setMonth(next.getMonth() + n)
    next.setDate(Math.min(targetDay, daysInMonth(next.getFullYear(), next.getMonth())))
  }
  return next
}

function endOfLocalDayMs(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime()
}

export function computeNextDue(data: TrackerData, _now: Date = new Date()): TrackerNextDue | null {
  const rule = data.rule
  if (!rule) return null
  if (rule.kind === 'deadline') {
    return { dueAt: rule.dueAt, combine: 'first' }
  }
  const anchor = currentRecord(data)
  if (!anchor) {
    if (rule.time?.anchorAt && Number.isFinite(Date.parse(rule.time.anchorAt))) {
      return { dueAt: rule.time.anchorAt, combine: rule.combine ?? 'first' }
    }
    return null
  }
  const result: TrackerNextDue = { combine: rule.combine ?? 'first' }
  if (rule.time) {
    const anchorMs = Date.parse(anchor.at)
    const doneDayEndMs = Number.isFinite(anchorMs)
      ? Math.max(anchorMs, endOfLocalDayMs(new Date(anchorMs)))
      : anchorMs
    const chosen = rule.time.nextDueAt ? Date.parse(rule.time.nextDueAt) : NaN
    if (Number.isFinite(chosen) && (!Number.isFinite(doneDayEndMs) || chosen > doneDayEndMs)) {
      result.dueAt = new Date(chosen).toISOString()
    } else if (
      rule.time.scheduleMode === 'fixed'
      && rule.time.anchorAt
      && Number.isFinite(Date.parse(rule.time.anchorAt))
    ) {
      let cursor = new Date(rule.time.anchorAt)
      for (let i = 0; i < 500 && cursor.getTime() <= doneDayEndMs; i += 1) {
        cursor = nextDueFromIntervalTime(cursor, rule.time)
      }
      result.dueAt = cursor.toISOString()
    } else {
      result.dueAt = nextDueFromIntervalTime(new Date(anchor.at), rule.time).toISOString()
    }
  }
  if (rule.metric && data.metric && typeof anchor.metricValue === 'number') {
    result.dueMetric = anchor.metricValue + rule.metric.every
  }
  if (result.dueAt == null && result.dueMetric == null) return null
  return result
}

export interface RoutineStats {
  streak: number
  onTimeRate: number | null
  completedCount: number
  lastDoneAt: string | null
}

/**
 * Computes consecutive on-time cycle streak & on-time rate for interval trackers (e.g. routines).
 * Allows a 1-day calendar grace window for month-end clamping & flexible timing.
 */
export function computeRoutineStats(data: TrackerData, now: Date = new Date()): RoutineStats {
  const asc = [...data.records].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  if (asc.length === 0) {
    return { streak: 0, onTimeRate: null, completedCount: 0, lastDoneAt: null }
  }
  const lastDoneAt = asc[asc.length - 1]!.at
  const time = data.rule?.kind === 'interval' ? data.rule.time : undefined
  if (!time) {
    return { streak: asc.length, onTimeRate: null, completedCount: asc.length, lastDoneAt }
  }

  const graceMs = DAY_MS
  const checks: boolean[] = []
  if (time.anchorAt && Number.isFinite(Date.parse(time.anchorAt))) {
    const firstMs = Date.parse(asc[0]!.at)
    const firstDueMs = Date.parse(time.anchorAt)
    checks.push(firstMs <= firstDueMs + graceMs)
  }
  for (let i = 1; i < asc.length; i += 1) {
    const prevDate = new Date(asc[i - 1]!.at)
    const currMs = Date.parse(asc[i]!.at)
    const expected = nextDueFromIntervalTime(prevDate, time).getTime()
    checks.push(currMs <= expected + graceMs)
  }

  let streak = 0
  if (checks.length === 0) {
    streak = asc.length
  } else {
    for (let i = checks.length - 1; i >= 0; i -= 1) {
      if (!checks[i]) break
      streak += 1
    }
    if (!time.anchorAt && checks[0]) streak += 1
  }

  const next = computeNextDue(data, now)
  if (next?.dueAt) {
    const nextMs = Date.parse(next.dueAt)
    if (Number.isFinite(nextMs) && now.getTime() > nextMs + graceMs) {
      streak = 0
    }
  }

  const onTimeRate =
    checks.length > 0
      ? Math.round((checks.filter(Boolean).length / checks.length) * 100)
      : null

  return {
    streak,
    onTimeRate,
    completedCount: asc.length,
    lastDoneAt,
  }
}

export function computeStatus(data: TrackerData, now: Date = new Date()): TrackerStatus | null {
  const rule = data.rule
  if (!rule) return null
  const next = computeNextDue(data, now)
  if (!next) return null

  if (rule.kind === 'deadline') {
    const due = Date.parse(next.dueAt!)
    if (!Number.isFinite(due)) return null
    if (now.getTime() >= due) return 'expired'
    const leadMs = (rule.leadDays ?? TRACKER_DUE_SOON_DAYS) * DAY_MS
    return due - now.getTime() <= leadMs ? 'due_soon' : 'active'
  }

  // Interval: status is driven by the date component (device can't sense metrics).
  if (next.dueAt == null) return 'on_track'
  const due = Date.parse(next.dueAt)
  if (!Number.isFinite(due)) return 'on_track'
  if (now.getTime() >= due) return 'overdue'
  return due - now.getTime() <= TRACKER_DUE_SOON_DAYS * DAY_MS ? 'due_soon' : 'on_track'
}

export function trackerHasDateDue(data: TrackerData, now: Date = new Date()): boolean {
  const next = computeNextDue(data, now)
  return !!next?.dueAt
}

// ── Formatting ─────────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<TrackerStatus, string> = {
  on_track: 'On track',
  due_soon: 'Due soon',
  overdue: 'Overdue',
  active: 'Active',
  expired: 'Expired',
}

const CURRENCY_SYMBOLS = new Set(['₱', '$', '€', '£', '¥', '₩'])

export function isCurrencyUnit(unit?: string): boolean {
  if (!unit) return false
  const trimmed = unit.trim()
  const lower = trimmed.toLowerCase()
  return (
    CURRENCY_SYMBOLS.has(trimmed) ||
    lower === 'php' ||
    lower === 'peso' ||
    lower === 'pesos' ||
    lower === 'usd' ||
    lower === 'dollar' ||
    lower === 'dollars' ||
    lower === 'eur' ||
    lower === 'euro' ||
    lower === 'euros' ||
    lower === 'gbp' ||
    lower === 'pound' ||
    lower === 'pounds' ||
    lower === 'jpy' ||
    lower === 'yen' ||
    lower === 'krw' ||
    lower === 'won'
  )
}

export function getCurrencySymbol(unit?: string): string {
  if (!unit) return ''
  const trimmed = unit.trim()
  const lower = trimmed.toLowerCase()
  if (trimmed === '₱' || lower === 'php' || lower === 'peso' || lower === 'pesos') return '₱'
  if (trimmed === '$' || lower === 'usd' || lower === 'dollar' || lower === 'dollars') return '$'
  if (trimmed === '€' || lower === 'eur' || lower === 'euro' || lower === 'euros') return '€'
  if (trimmed === '£' || lower === 'gbp' || lower === 'pound' || lower === 'pounds') return '£'
  if (trimmed === '¥' || lower === 'jpy' || lower === 'yen') return '¥'
  if (trimmed === '₩' || lower === 'krw' || lower === 'won') return '₩'
  if (CURRENCY_SYMBOLS.has(trimmed)) return trimmed
  return trimmed
}

export function formatMetricValue(value: number, unit?: string): string {
  const formattedNum = formatNumber(value)
  if (!unit || !unit.trim()) return formattedNum
  const trimmed = unit.trim()
  if (isCurrencyUnit(trimmed)) {
    return `${getCurrencySymbol(trimmed)}${formattedNum}`
  }
  return `${formattedNum} ${trimmed}`
}

export function statusLabel(status: TrackerStatus | null): string | null {
  return status ? STATUS_LABELS[status] : null
}

export function formatTrackerSummary(data: TrackerData, now: Date = new Date()): TrackerSummary {
  const status = computeStatus(data, now)
  return {
    status,
    statusLabel: statusLabel(status),
    nextLabel: formatNextLabel(data, now),
    cadenceLabel: formatCadenceLabel(data.rule, data.metric),
    lastRecordLabel: formatRecordLabel(currentRecord(data), data.metric),
  }
}

export function formatNextLabel(data: TrackerData, now: Date = new Date()): string | null {
  const rule = data.rule
  const next = computeNextDue(data, now)
  if (!rule || !next) return null

  if (rule.kind === 'deadline' && next.dueAt) {
    const left = formatDurationBreakdown(Date.parse(next.dueAt) - now.getTime())
    return left ? `Expires ${formatDate(next.dueAt)} · ${left}` : `Expires ${formatDate(next.dueAt)}`
  }

  const parts: string[] = []
  if (next.dueAt) parts.push(formatRelativeDue(Date.parse(next.dueAt) - now.getTime()))
  if (next.dueMetric != null && data.metric) {
    const anchor = currentRecord(data)
    const remaining = typeof anchor?.metricValue === 'number' ? next.dueMetric - anchor.metricValue : next.dueMetric
    parts.push(formatMetricValue(remaining, data.metric.unit))
  }
  return parts.length ? parts.join(' · ') : null
}

/** e.g. "180 days", "~1.5 years", "today", "3 days overdue" — for overview hero. */
export function formatCountdownAmount(deltaMs: number): string {
  const days = Math.round(deltaMs / DAY_MS)
  if (days < 0) {
    const d = Math.abs(days)
    return `${d} ${d === 1 ? 'day' : 'days'} overdue`
  }
  if (days === 0) return 'today'
  if (days < 365) return `${days} ${days === 1 ? 'day' : 'days'}`
  const years = Math.round((days / 365) * 10) / 10
  return `~${years % 1 === 0 ? years : years.toFixed(1)} ${years === 1 ? 'year' : 'years'}`
}

/** Cadence without the leading "Every", e.g. "6 months / 5,000 km" or "1 month / ₱999". */
export function formatCadenceValue(
  rule: TrackerRule | undefined,
  metric?: TrackerMetric,
): string | null {
  if (!rule) return null
  if (rule.kind === 'deadline') return formatDate(rule.dueAt)
  const parts: string[] = []
  if (rule.time) parts.push(formatIntervalTimeLabel(rule.time))
  if (rule.metric) {
    parts.push(formatMetricValue(rule.metric.every, metric?.unit))
  }
  return parts.length ? parts.join(' / ') : null
}

/** Footnote under cadence when both time + metric apply. */
export function formatCombineNote(rule: TrackerRule | undefined): string | null {
  if (!rule || rule.kind !== 'interval') return null
  if (!rule.time || !rule.metric) return null
  return (rule.combine ?? 'first') === 'all' ? 'both must pass' : 'whichever comes first'
}

export function formatDateLong(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

export function formatCadenceLabel(
  rule: TrackerRule | undefined,
  metric?: TrackerMetric,
): string | null {
  if (!rule) return null
  if (rule.kind === 'deadline') return `Due ${formatDate(rule.dueAt)}`
  const value = formatCadenceValue(rule, metric)
  return value ? `Every ${value}` : null
}

export function formatRecordLabel(
  record: TrackerRecord | null,
  metric: TrackerMetric | undefined,
): string | null {
  if (!record) return null
  const parts: string[] = []
  if (typeof record.metricValue === 'number' && metric) {
    parts.push(formatMetricValue(record.metricValue, metric.unit))
  }
  parts.push(formatDate(record.at))
  return parts.join(' · ')
}

function formatTimeEvery(every: number, unit: TrackerTimeUnit): string {
  const n = Math.max(1, Math.floor(every))
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

const WEEKDAY_NAMES_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function formatIntervalTimeLabel(time: TrackerIntervalTime): string {
  const base = formatTimeEvery(time.every, time.unit)
  if (time.unit === 'week' && typeof time.weekday === 'number') {
    return `${base} on ${WEEKDAY_NAMES_LONG[time.weekday]}`
  }
  if (time.unit === 'month' && typeof time.monthDay === 'number') {
    return `${base} on day ${time.monthDay}`
  }
  return base
}

/** e.g. "in ~6 months", "in 12 days", "due today", "overdue by 3 days". */
export function formatRelativeDue(deltaMs: number): string {
  const days = Math.round(deltaMs / DAY_MS)
  if (days < 0) {
    const d = Math.abs(days)
    return `overdue by ${d} ${d === 1 ? 'day' : 'days'}`
  }
  if (days === 0) return 'due today'
  if (days < 45) return `in ${days} ${days === 1 ? 'day' : 'days'}`
  if (days < 365) {
    const months = Math.round(days / 30)
    return `in ~${months} ${months === 1 ? 'month' : 'months'}`
  }
  const years = Math.round((days / 365) * 10) / 10
  return `in ~${years % 1 === 0 ? years : years.toFixed(1)} ${years === 1 ? 'year' : 'years'}`
}

/** e.g. "1y 5m", "3 months", "12 days". Empty when in the past. */
export function formatDurationBreakdown(deltaMs: number): string {
  if (deltaMs <= 0) return ''
  const core = formatElapsedDuration(deltaMs)
  return core ? `${core} left` : ''
}

/** Elapsed span for "since previous": days, then months, then years. */
export function formatElapsedDuration(deltaMs: number): string {
  const days = Math.round(Math.abs(deltaMs) / DAY_MS)
  if (days < 45) return `${days} ${days === 1 ? 'day' : 'days'}`
  const totalMonths = Math.round(days / 30)
  if (totalMonths < 12) return `${totalMonths} ${totalMonths === 1 ? 'month' : 'months'}`
  const years = Math.floor(totalMonths / 12)
  const months = totalMonths % 12
  if (months) return `${years}y ${months}m`
  return `${years} ${years === 1 ? 'year' : 'years'}`
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0'
  const rounded = Math.round(value * 100) / 100
  const [intPart, decPart] = Math.abs(rounded).toString().split('.')
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const sign = rounded < 0 ? '-' : ''
  return decPart ? `${sign}${grouped}.${decPart}` : `${sign}${grouped}`
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatDate(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** e.g. "Sep 2, 2026 (Tue)" */
export function formatDateWithWeekday(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  return `${formatDate(iso)} (${WEEKDAYS_SHORT[d.getDay()]})`
}

/** Relative day badge for next due: Today / Tomorrow / null */
export function relativeDayBadge(iso: string, now: Date = new Date()): string | null {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const due = new Date(ms)
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startDue = new Date(due.getFullYear(), due.getMonth(), due.getDate())
  const diffDays = Math.round((startDue.getTime() - startToday.getTime()) / DAY_MS)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Tomorrow'
  return null
}

export interface TrackerGapStats {
  totalRecords: number
  longestGapMs: number | null
  longestGapFrom: string | null
  longestGapTo: string | null
  averageGapMs: number | null
  sincePreviousMs: number | null
}

/** Gap stats between consecutive records (chronological). */
export function computeRecordGapStats(data: TrackerData): TrackerGapStats {
  const chronological = sortRecords(data.records).slice().reverse()
  const totalRecords = chronological.length
  if (totalRecords < 2) {
    return {
      totalRecords,
      longestGapMs: null,
      longestGapFrom: null,
      longestGapTo: null,
      averageGapMs: null,
      sincePreviousMs: null,
    }
  }

  let longestGapMs = 0
  let longestGapFrom: string | null = null
  let longestGapTo: string | null = null
  let sum = 0
  let count = 0

  for (let i = 1; i < chronological.length; i++) {
    const prev = chronological[i - 1]
    const curr = chronological[i]
    const a = Date.parse(prev.at)
    const b = Date.parse(curr.at)
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue
    const gap = Math.abs(b - a)
    sum += gap
    count++
    if (gap >= longestGapMs) {
      longestGapMs = gap
      longestGapFrom = prev.at
      longestGapTo = curr.at
    }
  }

  const newest = chronological[chronological.length - 1]
  const previous = chronological[chronological.length - 2]
  const sincePreviousMs =
    newest && previous
      ? Math.abs(Date.parse(newest.at) - Date.parse(previous.at))
      : null

  return {
    totalRecords,
    longestGapMs: count ? longestGapMs : null,
    longestGapFrom,
    longestGapTo,
    averageGapMs: count ? sum / count : null,
    sincePreviousMs: Number.isFinite(sincePreviousMs ?? NaN) ? sincePreviousMs : null,
  }
}

// ── Small numeric guards ─────────────────────────────────────────────────────

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

function toFiniteNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

function toPositiveNumber(value: unknown): number | null {
  const n = toFiniteNumber(value)
  return n != null && n > 0 ? n : null
}

function toPositiveInt(value: unknown): number | null {
  const n = toFiniteNumber(value)
  return n != null && n > 0 ? Math.floor(n) : null
}

function toNonNegativeInt(value: unknown): number | null {
  const n = toFiniteNumber(value)
  return n != null && n >= 0 ? Math.floor(n) : null
}
