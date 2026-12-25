import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { AUTO_FILED_WINDOW_MS, isRecentlyAutoFiled } from './autoFiledFilter'

describe('isRecentlyAutoFiled', () => {
  it('includes the exact 14-day cutoff', () => {
    const now = Date.parse('2026-12-24T12:00:00.000Z')
    assert.equal(
      isRecentlyAutoFiled({ auto_filed_at: new Date(now - AUTO_FILED_WINDOW_MS).toISOString() }, now),
      true,
    )
  })

  it('rejects older or missing timestamps', () => {
    const now = Date.parse('2026-12-24T12:00:00.000Z')
    assert.equal(
      isRecentlyAutoFiled({ auto_filed_at: new Date(now - AUTO_FILED_WINDOW_MS - 1000).toISOString() }, now),
      false,
    )
    assert.equal(isRecentlyAutoFiled({ auto_filed_at: null }, now), false)
  })
})
