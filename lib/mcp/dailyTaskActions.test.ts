import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { emptyDailyTasksState, normalizeDailyTasksState, type DailyTask } from '@/lib/dailyTasks'
import type { SaveReminderStore } from '@/lib/saveRemindersCore'
import { completeTaskOrReminderInMemory } from './dailyTaskActions'

function makeTask(id: string, title: string, nowIso: string): DailyTask {
  return {
    id,
    title,
    hour: 9,
    minute: 0,
    sortOrder: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    scheduledOn: '2026-11-29',
  }
}

describe('completeTaskOrReminderInMemory', () => {
  const now = new Date(2026, 10, 29, 8, 30, 0)
  const nowIso = now.toISOString()

  it('completes an open task by task_id and updates history', () => {
    const state = normalizeDailyTasksState({
      ...emptyDailyTasksState(),
      tasks: [makeTask('t1', 'Review PRs', nowIso)],
    })
    const res = completeTaskOrReminderInMemory({
      state,
      store: { upcoming: {}, history: [] },
      target: { task_id: 't1' },
      now,
    })
    assert.equal(res.kind, 'task')
    assert.equal(res.taskId, 't1')
    assert.equal(res.nextState.tasks.length, 0)
    assert.equal(res.nextState.completed[0]?.title, 'Review PRs')
    assert.ok((res.nextState.history['2026-11-29'] ?? []).includes('t1'))
  })

  it('completes an open task by unique title and rejects ambiguous matches', () => {
    const state = normalizeDailyTasksState({
      ...emptyDailyTasksState(),
      tasks: [
        makeTask('t1', 'Water indoor plants', nowIso),
        makeTask('t2', 'Water garden beds', nowIso),
      ],
    })
    assert.throws(
      () =>
        completeTaskOrReminderInMemory({
          state,
          store: { upcoming: {}, history: [] },
          target: { title: 'Water' },
          now,
        }),
      /Multiple open tasks match/,
    )

    const res = completeTaskOrReminderInMemory({
      state,
      store: { upcoming: {}, history: [] },
      target: { title: 'indoor plants' },
      now,
    })
    assert.equal(res.kind, 'task')
    assert.equal(res.taskId, 't1')
  })

  it('completes a recurring reminder by reminder_id and advances fireAt', () => {
    const eventIso = new Date(2026, 10, 29, 10, 0, 0).toISOString()
    const store: SaveReminderStore = {
      upcoming: {
        'rem-rec': {
          id: 'rem-rec',
          saveId: 'save-1',
          title: 'Pay electric bill',
          eventAt: eventIso,
          fireAt: eventIso,
          leadMinutes: 0,
          repeat: { frequency: 'monthly', interval: 1 },
        },
      },
      history: [],
    }
    const res = completeTaskOrReminderInMemory({
      state: normalizeDailyTasksState(emptyDailyTasksState()),
      store,
      target: { reminder_id: 'rem-rec' },
      now,
    })
    assert.equal(res.kind, 'reminder')
    assert.equal(res.reminderId, 'rem-rec')
    assert.ok(res.updatedUpcoming)
    assert.equal(res.removedUpcoming, null)
    assert.ok(Date.parse(res.updatedUpcoming.fireAt) > Date.parse(eventIso))
    assert.equal(res.nextState.completed[0]?.source, 'reminder')
    assert.equal(res.nextState.completed[0]?.reminderId, 'rem-rec')
  })

  it('completes a one-shot reminder by title and removes it from upcoming', () => {
    const eventIso = new Date(2026, 10, 29, 11, 0, 0).toISOString()
    const store: SaveReminderStore = {
      upcoming: {
        'rem-once': {
          id: 'rem-once',
          saveId: 'save-2',
          title: 'Call dentist',
          eventAt: eventIso,
          fireAt: eventIso,
          leadMinutes: 0,
          repeat: null,
        },
      },
      history: [],
    }
    const res = completeTaskOrReminderInMemory({
      state: normalizeDailyTasksState(emptyDailyTasksState()),
      store,
      target: { title: 'dentist' },
      now,
    })
    assert.equal(res.kind, 'reminder')
    assert.equal(res.updatedUpcoming, null)
    assert.equal(res.removedUpcoming?.id, 'rem-once')
    assert.equal(res.nextStore.upcoming['rem-once'], undefined)
    assert.equal(res.nextState.completed[0]?.title, 'Call dentist')
  })
})
