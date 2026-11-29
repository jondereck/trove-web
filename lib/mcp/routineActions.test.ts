import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { emptyTrackerData, serializeTrackerContent } from '@/lib/tracker'
import type { Save, SaveType } from '@/lib/types'
import { applyRoutineDoneToSave, extractRoutineSummary } from './routineActions'

type TestRoutineSave = Pick<
  Save,
  'id' | 'title' | 'description' | 'type' | 'content' | 'is_vault'
> & {
  deleted_at?: string | null
}

function makeRoutineSave(overrides: Partial<TestRoutineSave> = {}): TestRoutineSave {
  const base = emptyTrackerData('routine')
  base.reminderHour = 9
  base.reminderMinute = 0
  base.rule = {
    kind: 'interval',
    time: {
      every: 7,
      unit: 'day',
      scheduleMode: 'from_done',
    },
  }
  return {
    id: 'routine-1',
    title: 'Desk cleanup',
    description: 'Clear cables and wipe surface',
    type: 'tracker' as SaveType,
    content: serializeTrackerContent(base),
    is_vault: false,
    deleted_at: null,
    ...overrides,
  }
}

describe('routineActions MCP helpers', () => {
  const now = new Date('2026-11-29T09:00:00.000Z')

  it('extractRoutineSummary returns non-vault routine trackers and filters others', () => {
    const save = makeRoutineSave()
    const summary = extractRoutineSummary(save, now)
    assert.ok(summary)
    assert.equal(summary.id, 'routine-1')
    assert.equal(summary.title, 'Desk cleanup')
    assert.equal(summary.schedule_mode, 'from_done')
    assert.equal(summary.reminder_enabled, true)

    assert.equal(extractRoutineSummary(makeRoutineSave({ is_vault: true }), now), null)
    assert.equal(
      extractRoutineSummary(makeRoutineSave({ deleted_at: '2026-11-28T00:00:00.000Z' }), now),
      null,
    )
    assert.equal(extractRoutineSummary(makeRoutineSave({ type: 'note' }), now), null)

    const maintenanceContent = serializeTrackerContent(emptyTrackerData('maintenance'))
    assert.equal(extractRoutineSummary(makeRoutineSave({ content: maintenanceContent }), now), null)
  })

  it('applyRoutineDoneToSave stamps Done record with note and advances stats', () => {
    const save = makeRoutineSave()
    const applied = applyRoutineDoneToSave(
      save,
      { at: '2026-11-28T10:00:00.000Z', note: 'Replaced desk mat' },
      now,
    )
    assert.equal(applied.record.label, 'Done')
    assert.equal(applied.record.note, 'Replaced desk mat')
    assert.equal(applied.summary.completed_count, 1)
    assert.equal(applied.summary.streak, 1)
    assert.ok(applied.summary.next_due_at)
    assert.equal(applied.summary.next_due_at?.slice(0, 10), '2026-12-05')
  })

  it('applyRoutineDoneToSave rejects vault items, non-routines, and invalid timestamps', () => {
    assert.throws(
      () => applyRoutineDoneToSave(makeRoutineSave({ is_vault: true }), {}, now),
      /Vault items/,
    )
    assert.throws(
      () => applyRoutineDoneToSave(makeRoutineSave({ type: 'link' }), {}, now),
      /not a tracker/,
    )
    const maintenanceContent = serializeTrackerContent(emptyTrackerData('maintenance'))
    assert.throws(
      () => applyRoutineDoneToSave(makeRoutineSave({ content: maintenanceContent }), {}, now),
      /not a routine/,
    )
    assert.throws(
      () => applyRoutineDoneToSave(makeRoutineSave(), { at: 'not-a-date' }, now),
      /Invalid done timestamp/,
    )
  })
})
