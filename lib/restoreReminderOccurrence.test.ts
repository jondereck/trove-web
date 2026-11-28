import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  restoreReminderOccurrenceInStore,
  type SaveReminderStore,
} from './saveRemindersCore'

function storeWith(partial: Partial<SaveReminderStore>): SaveReminderStore {
  return {
    upcoming: {},
    history: [],
    historyClearedAt: null,
    ...partial,
  }
}

describe('restoreReminderOccurrenceInStore', () => {
  it('returns an unchecked same-day one-shot back to upcoming (not history)', () => {
    const fireAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    const restored = restoreReminderOccurrenceInStore(storeWith({ upcoming: {}, history: [] }), {
      reminderId: 'rem-1',
      saveId: 'save-1',
      title: 'Call dentist',
      eventAt: fireAt,
      fireAt,
      repeat: null,
    })
    assert.equal(restored.upcoming['rem-1']?.fireAt, fireAt)
    assert.equal(restored.upcoming['rem-1']?.title, 'Call dentist')
    assert.equal(restored.history.some(row => row.id === 'rem-1'), false)
  })

  it('rolls a repeating series back to the restored Today fire on uncheck', () => {
    const today = new Date()
    today.setHours(9, 0, 0, 0)
    const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000)
    const restored = restoreReminderOccurrenceInStore(storeWith({
      upcoming: {
        water: {
          id: 'water',
          saveId: 'save-1',
          title: 'Water plants',
          eventAt: nextWeek.toISOString(),
          fireAt: nextWeek.toISOString(),
          leadMinutes: 0,
          repeat: { frequency: 'weekly', interval: 1, weekdays: [today.getDay()] },
          updatedAt: nextWeek.toISOString(),
        },
      },
      history: [],
    }), {
      reminderId: 'water',
      saveId: 'save-1',
      title: 'Water plants',
      eventAt: today.toISOString(),
      fireAt: today.toISOString(),
      repeat: { frequency: 'weekly', interval: 1, weekdays: [today.getDay()] },
    })
    assert.equal(restored.upcoming.water?.fireAt, today.toISOString())
    assert.equal(restored.upcoming.water?.repeat?.frequency, 'weekly')
    assert.equal(restored.history.some(row => row.id === 'water'), false)
  })
})
