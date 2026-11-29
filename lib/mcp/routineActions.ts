import { isNeonDataBackend } from '@/lib/dataBackend'
import { createServiceClient } from '@/lib/mcp/serviceClient'
import {
  computeNextDue,
  computeRoutineStats,
  computeStatus,
  formatCadenceLabel,
  readTracker,
  serializeTrackerContent,
  upsertRecord,
  type TrackerStatus,
} from '@/lib/tracker'
import type { Save, TrackerData, TrackerRecord } from '@/lib/types'

export type RoutineSummaryRow = {
  id: string
  title: string
  cadence: string | null
  schedule_mode: 'from_done' | 'fixed'
  next_due_at: string | null
  status: TrackerStatus | null
  streak: number
  on_time_rate: number | null
  completed_count: number
  last_done_at: string | null
  reminder_enabled: boolean
  notes: string | null
}

type TrackerSaveRow = Pick<Save, 'id' | 'title' | 'type' | 'content' | 'is_vault'> & {
  description?: string | null
  deleted_at?: string | null
}

export function extractRoutineSummary(
  save: TrackerSaveRow,
  now: Date = new Date(),
): RoutineSummaryRow | null {
  if (save.type !== 'tracker' || save.is_vault || save.deleted_at) return null
  const data = readTracker(save)
  if (!data || data.type !== 'routine') return null
  const next = computeNextDue(data, now)
  const stats = computeRoutineStats(data, now)
  const status = computeStatus(data, now)
  const scheduleMode =
    data.rule?.kind === 'interval' && data.rule.time?.scheduleMode === 'fixed'
      ? 'fixed'
      : 'from_done'
  return {
    id: save.id,
    title: save.title,
    cadence: formatCadenceLabel(data.rule, data.metric),
    schedule_mode: scheduleMode,
    next_due_at: next?.dueAt ?? null,
    status,
    streak: stats.streak,
    on_time_rate: stats.onTimeRate,
    completed_count: stats.completedCount,
    last_done_at: stats.lastDoneAt,
    reminder_enabled: data.reminderEnabled !== false,
    notes: save.description?.trim() || null,
  }
}

export function applyRoutineDoneToSave(
  save: Pick<Save, 'id' | 'title' | 'type' | 'content' | 'is_vault'> & {
    description?: string | null
  },
  input: { at?: string; note?: string } = {},
  now: Date = new Date(),
): {
  data: TrackerData
  content: string
  record: TrackerRecord
  summary: RoutineSummaryRow
} {
  if (save.is_vault) throw new Error('Vault items cannot be modified via MCP.')
  if (save.type !== 'tracker') throw new Error('Save is not a tracker.')
  const data = readTracker(save)
  if (!data || data.type !== 'routine') {
    throw new Error('Tracker is not a routine.')
  }

  let doneAt = now
  if (input.at) {
    const parsed = Date.parse(input.at)
    if (!Number.isFinite(parsed)) throw new Error('Invalid done timestamp.')
    doneAt = new Date(parsed)
  }

  const record: TrackerRecord = {
    id: `tr-${doneAt.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    at: doneAt.toISOString(),
    label: 'Done',
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  }

  const nextData = upsertRecord(data, record)
  const content = serializeTrackerContent(nextData)
  const summary = extractRoutineSummary(
    { ...save, content, deleted_at: null },
    now,
  )!

  return { data: nextData, content, record, summary }
}

export async function listRoutinesMcp(userId: string): Promise<RoutineSummaryRow[]> {
  const now = new Date()
  if (isNeonDataBackend()) {
    const { neonPool } = await import('@/lib/neon/pool')
    const res = await neonPool().query(
      `select id, title, description, type, content, is_vault, deleted_at
       from public.saves
       where user_id = $1 and type = 'tracker' and is_vault = false and deleted_at is null
       order by updated_at desc nulls last, created_at desc`,
      [userId],
    )
    return (res.rows as TrackerSaveRow[])
      .map(row => extractRoutineSummary(row, now))
      .filter((item): item is RoutineSummaryRow => item !== null)
  }

  const supabase = createServiceClient()
  if (!supabase) throw new Error('Database connection unavailable')
  const { data, error } = await supabase
    .from('saves')
    .select('id, title, description, type, content, is_vault, deleted_at')
    .eq('user_id', userId)
    .eq('type', 'tracker')
    .eq('is_vault', false)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
  if (error) throw new Error(error.message)
  return ((data ?? []) as TrackerSaveRow[])
    .map(row => extractRoutineSummary(row, now))
    .filter((item): item is RoutineSummaryRow => item !== null)
}

export async function markRoutineDoneMcp(
  userId: string,
  input: { save_id: string; at?: string; note?: string },
) {
  const now = new Date()
  const nowIso = now.toISOString()

  if (isNeonDataBackend()) {
    const { neonPool } = await import('@/lib/neon/pool')
    const pool = neonPool()
    const res = await pool.query(
      `select id, title, description, type, content, is_vault, deleted_at
       from public.saves
       where id = $1 and user_id = $2 and deleted_at is null
       limit 1`,
      [input.save_id, userId],
    )
    const row = res.rows[0] as TrackerSaveRow | undefined
    if (!row) throw new Error('Routine not found.')
    const applied = applyRoutineDoneToSave(row, { at: input.at, note: input.note }, now)
    await pool.query(
      'update public.saves set content = $1, updated_at = $2 where id = $3 and user_id = $4',
      [applied.content, nowIso, row.id, userId],
    )
    if (applied.data.reminderEnabled === false) {
      await pool.query(
        'update public.save_reminders set deleted_at = $1, updated_at = $1 where id = $2 and user_id = $3 and deleted_at is null',
        [nowIso, `tracker-${row.id}`, userId],
      )
    } else if (applied.summary.next_due_at) {
      await pool.query(
        'update public.save_reminders set event_at = $1, fire_at = $1, updated_at = $2 where id = $3 and user_id = $4 and deleted_at is null',
        [applied.summary.next_due_at, nowIso, `tracker-${row.id}`, userId],
      )
    }
    return {
      marked_done: true,
      record_id: applied.record.id,
      done_at: applied.record.at,
      routine: applied.summary,
    }
  }

  const supabase = createServiceClient()
  if (!supabase) throw new Error('Database connection unavailable')
  const { data: row, error } = await supabase
    .from('saves')
    .select('id, title, description, type, content, is_vault, deleted_at')
    .eq('id', input.save_id)
    .eq('user_id', userId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!row) throw new Error('Routine not found.')

  const applied = applyRoutineDoneToSave(row as TrackerSaveRow, { at: input.at, note: input.note }, now)
  const { error: updError } = await supabase
    .from('saves')
    .update({ content: applied.content, updated_at: nowIso })
    .eq('id', input.save_id)
    .eq('user_id', userId)
  if (updError) throw new Error(updError.message)

  if (applied.data.reminderEnabled === false) {
    await supabase
      .from('save_reminders')
      .update({ deleted_at: nowIso, updated_at: nowIso })
      .eq('id', `tracker-${input.save_id}`)
      .eq('user_id', userId)
      .is('deleted_at', null)
  } else if (applied.summary.next_due_at) {
    await supabase
      .from('save_reminders')
      .update({
        event_at: applied.summary.next_due_at,
        fire_at: applied.summary.next_due_at,
        updated_at: nowIso,
      })
      .eq('id', `tracker-${input.save_id}`)
      .eq('user_id', userId)
      .is('deleted_at', null)
  }

  return {
    marked_done: true,
    record_id: applied.record.id,
    done_at: applied.record.at,
    routine: applied.summary,
  }
}
