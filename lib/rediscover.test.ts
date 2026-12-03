import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Save } from './types'
import { ageLabelForRediscover, pickRediscoverSave, rediscoverCandidates } from './rediscover'

function save(partial: Partial<Save> & Pick<Save, 'id' | 'created_at'>): Save {
  return {
    user_id: 'u1',
    title: 'Saved item',
    type: 'link',
    tags: [],
    is_inbox: false,
    is_viewed: false,
    ...partial,
  }
}

describe('rediscover', () => {
  const now = new Date('2026-08-30T12:00:00.000Z')

  it('filters unread first, then read saves, excluding vault/tracker with 7-day fallback', () => {
    const list = [
      save({ id: 'ten-days', created_at: '2026-08-20T00:00:00.000Z' }),
      save({ id: 'read', created_at: '2026-08-01T00:00:00.000Z', is_viewed: true }),
      save({ id: 'vault', created_at: '2026-08-01T00:00:00.000Z', is_vault: true }),
      save({ id: 'tracker', created_at: '2026-08-01T00:00:00.000Z', type: 'tracker' }),
    ]
    assert.deepEqual(rediscoverCandidates(list, { now }).map(s => s.id), ['ten-days', 'read'])
    const picked = pickRediscoverSave(list, { now, daySeed: '2026-08-30' })
    assert.equal(picked?.save.id, 'ten-days')
    assert.equal(ageLabelForRediscover('2026-08-14T12:00:00.000Z', now), 'Saved 2 weeks ago')
  })

  it('falls back to already-read saves when the unread pool is empty', () => {
    const list = [save({ id: 'read', created_at: '2026-08-01T00:00:00.000Z', is_viewed: true })]
    assert.deepEqual(rediscoverCandidates(list, { now }).map(s => s.id), ['read'])
    assert.equal(pickRediscoverSave(list, { now, daySeed: '2026-08-30' })?.save.id, 'read')
  })
})
