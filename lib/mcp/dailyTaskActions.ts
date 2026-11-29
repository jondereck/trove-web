import { isNeonDataBackend } from '@/lib/dataBackend'
import { createServiceClient } from '@/lib/mcp/serviceClient'
import {
  completeReminderTask,
  completeTask,
  emptyDailyTasksState,
  normalizeDailyTasksState,
  type DailyTasksState,
} from '@/lib/dailyTasks'
import { dailyTasksStateFromCloudRow, dailyTasksStateToCloudPayload } from '@/lib/dailyTasksCloudSync'
import { awardEarnedFreezes } from '@/lib/dailyTasksStats'
import { reminderFromCloudRow, reminderToCloudRow, type CloudReminderRow } from '@/lib/reminderCloudSync'
import {
  hydrateSaveReminderStore,
  markReminderDoneForTodayInStore,
  reminderDisplayTitle,
  type SaveReminderStore,
  type StoredSaveReminder,
} from '@/lib/saveRemindersCore'
import {
  computeNextDue,
  createQuickRecord,
  readTracker,
  serializeTrackerContent,
  upsertRecord,
} from '@/lib/tracker'

export type CompleteTaskTarget = {
  task_id?: string
  reminder_id?: string
  title?: string
}

export type CompleteTaskMemoryResult =
  | {
      kind: 'task'
      taskId: string
      title: string
      nextState: DailyTasksState
    }
  | {
      kind: 'reminder'
      reminderId: string
      saveId: string
      title: string
      eventAt: string
      nextStore: SaveReminderStore
      nextState: DailyTasksState
      updatedUpcoming: StoredSaveReminder | null
      removedUpcoming: StoredSaveReminder | null
    }

function findByTitle<T extends { title: string }>(
  items: readonly T[],
  rawQuery: string,
): { match: T | null; ambiguous: boolean } {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return { match: null, ambiguous: false }
  const exact = items.filter(item => item.title.trim().toLowerCase() === q)
  if (exact.length === 1) return { match: exact[0]!, ambiguous: false }
  if (exact.length > 1) return { match: null, ambiguous: true }
  const partial = items.filter(item => item.title.trim().toLowerCase().includes(q))
  if (partial.length === 1) return { match: partial[0]!, ambiguous: false }
  if (partial.length > 1) return { match: null, ambiguous: true }
  return { match: null, ambiguous: false }
}

/**
 * Pure state machine for MCP `complete_task`: checks either a reminder (advancing
 * recurring or archiving one-shot cleanly) or a Daily Task, syncing Daily Tasks history & freezes.
 */
export function completeTaskOrReminderInMemory(input: {
  state: DailyTasksState
  store: SaveReminderStore
  target: CompleteTaskTarget
  now?: Date
}): CompleteTaskMemoryResult {
  const now = input.now ?? new Date()
  const nowMs = now.getTime()
  const hydratedStore = hydrateSaveReminderStore(input.store, nowMs)
  const upcomingList = Object.values(hydratedStore.upcoming)

  const completeOneReminder = (rem: StoredSaveReminder): CompleteTaskMemoryResult => {
    const nextStore = markReminderDoneForTodayInStore(hydratedStore, rem.id, nowMs)
    const completed = completeReminderTask(
      input.state,
      {
        reminderId: rem.id,
        saveId: rem.saveId,
        title: reminderDisplayTitle(rem),
        fireAt: rem.fireAt,
        eventAt: rem.eventAt,
        repeat: rem.repeat ?? null,
      },
      now,
    )
    const nextState = awardEarnedFreezes(completed, now).state
    const updatedUpcoming = nextStore.upcoming[rem.id] ?? null
    return {
      kind: 'reminder',
      reminderId: rem.id,
      saveId: rem.saveId,
      title: reminderDisplayTitle(rem),
      eventAt: rem.eventAt,
      nextStore,
      nextState,
      updatedUpcoming,
      removedUpcoming: updatedUpcoming ? null : rem,
    }
  }

  const completeOneTask = (taskId: string, title: string): CompleteTaskMemoryResult => {
    const completed = completeTask(input.state, taskId, now)
    const nextState = awardEarnedFreezes(completed, now).state
    return {
      kind: 'task',
      taskId,
      title,
      nextState,
    }
  }

  const reminderId = input.target.reminder_id?.trim()
  if (reminderId) {
    const rem = hydratedStore.upcoming[reminderId]
    if (!rem) throw new Error(`Reminder "${reminderId}" not found or already completed.`)
    return completeOneReminder(rem)
  }

  const taskId = input.target.task_id?.trim()
  if (taskId) {
    const task = input.state.tasks.find(t => t.id === taskId)
    if (!task) throw new Error(`Task "${taskId}" not found.`)
    return completeOneTask(task.id, task.title)
  }

  const query = input.target.title?.trim() ?? ''
  if (!query) throw new Error('Provide task_id, reminder_id, or title.')

  const taskLookup = findByTitle(input.state.tasks, query)
  if (taskLookup.ambiguous) throw new Error(`Multiple open tasks match "${query}". Pass task_id.`)
  if (taskLookup.match) return completeOneTask(taskLookup.match.id, taskLookup.match.title)

  const remCandidates = upcomingList.map(r => ({ row: r, title: reminderDisplayTitle(r) }))
  const remLookup = findByTitle(remCandidates, query)
  if (remLookup.ambiguous) throw new Error(`Multiple reminders match "${query}". Pass reminder_id.`)
  if (remLookup.match) return completeOneReminder(remLookup.match.row)

  throw new Error(`No open Daily Task or Reminder matched "${query}".`)
}

async function applyTrackerRecordUpdateNeon(
  saveId: string,
  userId: string,
  eventAtIso: string,
): Promise<void> {
  const { neonPool } = await import('@/lib/neon/pool')
  const pool = neonPool()
  const res = await pool.query(
    'select id, type, title, content, is_vault, deleted_at from public.saves where id = $1 and user_id = $2 and is_vault = false and deleted_at is null limit 1',
    [saveId, userId],
  )
  const save = res.rows[0] as
    | { id: string; type: string; title: string; content: string | null }
    | undefined
  if (!save || save.type !== 'tracker') return
  const data = readTracker({ type: 'tracker', content: save.content ?? undefined })
  if (!data) return
  const scheduled = new Date(eventAtIso)
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const when =
    !Number.isNaN(scheduled.getTime()) && scheduled.getTime() >= startToday
      ? scheduled
      : now
  const quick = createQuickRecord(data, when)
  if (data.type === 'routine') quick.label = 'Done'
  const nextData = upsertRecord(data, quick)
  const nextContent = serializeTrackerContent(nextData)
  await pool.query(
    'update public.saves set content = $1, updated_at = $2 where id = $3 and user_id = $4',
    [nextContent, now.toISOString(), save.id, userId],
  )
  const nextDue = computeNextDue(nextData, now)
  if (nextDue?.dueAt && nextData.reminderEnabled !== false) {
    const dueMs = Date.parse(nextDue.dueAt)
    if (Number.isFinite(dueMs)) {
      await pool.query(
        'update public.save_reminders set event_at = $1, fire_at = $1, updated_at = $2 where id = $3 and user_id = $4 and deleted_at is null',
        [new Date(dueMs).toISOString(), now.toISOString(), `tracker-${save.id}`, userId],
      )
    }
  }
}

export async function completeTaskOrReminderMcp(userId: string, target: CompleteTaskTarget) {
  const now = new Date()
  if (isNeonDataBackend()) {
    const { neonPool } = await import('@/lib/neon/pool')
    const pool = neonPool()

    const dtRes = await pool.query(
      'select user_id, state, updated_at from public.daily_tasks where user_id = $1 limit 1',
      [userId],
    )
    const row = dtRes.rows[0] as { user_id: string; state: unknown; updated_at: string } | undefined
    const state = row ? (dailyTasksStateFromCloudRow(row) ?? emptyDailyTasksState()) : emptyDailyTasksState()

    const remRes = await pool.query(
      `select r.*
       from public.save_reminders r
       join public.saves s on s.id = r.save_id
       where r.user_id = $1 and r.deleted_at is null and s.user_id = $1 and s.is_vault = false and s.deleted_at is null`,
      [userId],
    )
    const upcoming: Record<string, StoredSaveReminder> = {}
    for (const r of remRes.rows as CloudReminderRow[]) {
      const parsed = reminderFromCloudRow(r)
      if (parsed && !parsed.deletedAt) upcoming[parsed.id] = parsed
    }

    const result = completeTaskOrReminderInMemory({
      state,
      store: { upcoming, history: [] },
      target,
      now,
    })

    const payload = dailyTasksStateToCloudPayload(
      { ...result.nextState, updatedAt: now.toISOString() },
      userId,
    )
    await pool.query(
      `insert into public.daily_tasks (user_id, state, updated_at)
       values ($1, $2::jsonb, $3)
       on conflict (user_id) do update set state = excluded.state, updated_at = excluded.updated_at`,
      [userId, JSON.stringify(payload.state), payload.updated_at],
    )

    if (result.kind === 'reminder') {
      if (result.updatedUpcoming) {
        const cloudRow = reminderToCloudRow(result.updatedUpcoming, userId)
        await pool.query(
          `insert into public.save_reminders (id, user_id, save_id, title, source_text, event_at, event_end_at, fire_at, lead_minutes, fired_at, repeat, updated_at, deleted_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13)
           on conflict (id) do update set event_at = excluded.event_at, fire_at = excluded.fire_at, fired_at = excluded.fired_at, repeat = excluded.repeat, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
          [
            cloudRow.id,
            cloudRow.user_id,
            cloudRow.save_id,
            cloudRow.title,
            cloudRow.source_text,
            cloudRow.event_at,
            cloudRow.event_end_at,
            cloudRow.fire_at,
            cloudRow.lead_minutes,
            cloudRow.fired_at,
            cloudRow.repeat ? JSON.stringify(cloudRow.repeat) : null,
            cloudRow.updated_at,
            cloudRow.deleted_at,
          ],
        )
      } else if (result.removedUpcoming) {
        await pool.query(
          'update public.save_reminders set deleted_at = $1, updated_at = $1 where id = $2 and user_id = $3',
          [now.toISOString(), result.reminderId, userId],
        )
      }

      if (result.reminderId.startsWith('tracker-')) {
        await applyTrackerRecordUpdateNeon(result.saveId, userId, result.eventAt)
      }
    }

    return result.kind === 'reminder'
      ? {
          completed: true,
          kind: 'reminder',
          reminder_id: result.reminderId,
          save_id: result.saveId,
          title: result.title,
          next_fire_at: result.updatedUpcoming?.fireAt ?? null,
        }
      : {
          completed: true,
          kind: 'task',
          task_id: result.taskId,
          title: result.title,
        }
  }

  const supabase = createServiceClient()
  if (!supabase) throw new Error('Database connection unavailable')

  const { data: dtData } = await supabase
    .from('daily_tasks')
    .select('user_id, state, updated_at')
    .eq('user_id', userId)
    .maybeSingle()
  const state = dtData
    ? (dailyTasksStateFromCloudRow(dtData as { user_id: string; state: unknown; updated_at: string }) ?? emptyDailyTasksState())
    : normalizeDailyTasksState(emptyDailyTasksState())

  const { data: remRows } = await supabase
    .from('save_reminders')
    .select('*')
    .eq('user_id', userId)
    .is('deleted_at', null)
  const upcoming: Record<string, StoredSaveReminder> = {}
  const candidateRows = (remRows ?? []) as CloudReminderRow[]
  const saveIds = [...new Set(candidateRows.map(r => r.save_id).filter(Boolean))]
  const allowedSaveIds = new Set<string>()
  if (saveIds.length > 0) {
    const { data: saves } = await supabase
      .from('saves')
      .select('id, is_vault, deleted_at')
      .eq('user_id', userId)
      .in('id', saveIds)
    for (const s of (saves ?? []) as { id: string; is_vault?: boolean; deleted_at?: string | null }[]) {
      if (!s.is_vault && !s.deleted_at) allowedSaveIds.add(s.id)
    }
  }
  for (const r of candidateRows) {
    if (!allowedSaveIds.has(r.save_id)) continue
    const parsed = reminderFromCloudRow(r)
    if (parsed && !parsed.deletedAt) upcoming[parsed.id] = parsed
  }

  const result = completeTaskOrReminderInMemory({
    state,
    store: { upcoming, history: [] },
    target,
    now,
  })

  const payload = dailyTasksStateToCloudPayload(
    { ...result.nextState, updatedAt: now.toISOString() },
    userId,
  )
  await supabase.from('daily_tasks').upsert(payload, { onConflict: 'user_id' })

  if (result.kind === 'reminder') {
    if (result.updatedUpcoming) {
      await supabase
        .from('save_reminders')
        .upsert(reminderToCloudRow(result.updatedUpcoming, userId), { onConflict: 'id' })
    } else if (result.removedUpcoming) {
      await supabase
        .from('save_reminders')
        .update({ deleted_at: now.toISOString(), updated_at: now.toISOString() })
        .eq('id', result.reminderId)
        .eq('user_id', userId)
    }
  }

  return result.kind === 'reminder'
    ? {
        completed: true,
        kind: 'reminder',
        reminder_id: result.reminderId,
        save_id: result.saveId,
        title: result.title,
        next_fire_at: result.updatedUpcoming?.fireAt ?? null,
      }
    : {
        completed: true,
        kind: 'task',
        task_id: result.taskId,
        title: result.title,
      }
}
