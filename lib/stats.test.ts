import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Collection, Save } from './types'
import {
  activityByMonth,
  hasEnoughStats,
  libraryOverview,
  renewalSpendSummary,
  savesByType,
  topCollections,
  topTags,
  trackerHabitsSummary,
} from './stats'

function save(partial: Partial<Save> & Pick<Save, 'id' | 'type'>): Save {
  return {
    user_id: 'u1',
    title: 'Test',
    tags: [],
    is_inbox: false,
    created_at: '2026-08-15T12:00:00.000Z',
    ...partial,
  }
}

describe('stats', () => {
  it('counts saves by type excluding inbox and vault', () => {
    const rows = savesByType([
      save({ id: '1', type: 'link' }),
      save({ id: '2', type: 'note' }),
      save({ id: '3', type: 'note' }),
      save({ id: '4', type: 'link', is_inbox: true }),
      save({ id: '5', type: 'image', is_vault: true }),
    ])
    assert.deepEqual(rows, [
      { type: 'link', label: 'Links', count: 1 },
      { type: 'note', label: 'Notes', count: 2 },
    ])
  })

  it('groups activity into recent months', () => {
    const rows = activityByMonth(
      [
        save({ id: '1', type: 'link', created_at: '2026-08-10T00:00:00.000Z' }),
        save({ id: '2', type: 'note', created_at: '2026-08-20T00:00:00.000Z' }),
        save({ id: '3', type: 'link', created_at: '2026-07-05T00:00:00.000Z' }),
      ],
      3,
      new Date('2026-08-31T00:00:00.000Z'),
    )
    assert.equal(rows.length, 3)
    assert.equal(rows[2].count, 2)
    assert.equal(rows[1].count, 1)
    assert.equal(rows[0].count, 0)
  })

  it('ranks top tags', () => {
    const rows = topTags([
      save({ id: '1', type: 'link', tags: ['react', 'docs'] }),
      save({ id: '2', type: 'note', tags: ['react'] }),
      save({ id: '3', type: 'note', tags: ['React'] }),
    ])
    assert.deepEqual(rows, [
      { tag: 'react', count: 3 },
      { tag: 'docs', count: 1 },
    ])
  })

  it('requires at least five library saves for charts', () => {
    assert.equal(hasEnoughStats([save({ id: '1', type: 'link' })]), false)
    assert.equal(
      hasEnoughStats(
        Array.from({ length: 5 }, (_, index) => save({ id: String(index), type: 'link' })),
      ),
      true,
    )
  })

  it('computes overview KPIs accurately', () => {
    const overview = libraryOverview(
      [
        save({ id: '1', type: 'link', is_viewed: false, is_favorite: true, created_at: '2026-08-10T10:00:00.000Z' }),
        save({ id: '2', type: 'note', is_viewed: true, is_favorite: false, created_at: '2026-08-12T10:00:00.000Z' }),
        save({ id: '3', type: 'image', is_favorite: true, created_at: '2026-07-12T10:00:00.000Z' }),
        save({ id: '4', type: 'link', is_inbox: true, is_viewed: false, created_at: '2026-08-15T10:00:00.000Z' }),
        save({ id: '5', type: 'note', is_vault: true, is_favorite: true, created_at: '2026-08-15T10:00:00.000Z' }),
      ],
      new Date('2026-08-25T12:00:00.000Z'),
    )
    assert.deepEqual(overview, {
      total: 3,
      unread: 1,
      favorites: 2,
      thisMonth: 2,
    })
  })

  it('ranks top collections excluding vault and empty folders', () => {
    const collections: Collection[] = [
      { id: 'c1', user_id: 'u1', name: 'Design', created_at: '2026-08-01T00:00:00.000Z' },
      { id: 'c2', user_id: 'u1', name: 'Cooking', created_at: '2026-08-01T00:00:00.000Z' },
      { id: 'c3', user_id: 'u1', name: 'Empty', created_at: '2026-08-01T00:00:00.000Z' },
      { id: 'c4', user_id: 'u1', name: 'Secret', is_vault: true, created_at: '2026-08-01T00:00:00.000Z' },
    ]
    const saves = [
      save({ id: '1', type: 'link', collection_id: 'c1' }),
      save({ id: '2', type: 'link', collection_id: 'c2' }),
      save({ id: '3', type: 'note', collection_id: 'c1' }),
      save({ id: '4', type: 'note', collection_id: 'c4' }),
    ]
    assert.deepEqual(topCollections(saves, collections, 5), [
      { id: 'c1', name: 'Design', count: 2 },
      { id: 'c2', name: 'Cooking', count: 1 },
    ])
  })

  it('summarizes trackers and routines', () => {
    const routineContent = JSON.stringify({
      type: 'routine',
      rule: { kind: 'interval', time: { every: 1, unit: 'day', scheduleMode: 'from_done' } },
      records: [
        { id: 'r1', at: '2026-08-10T09:00:00.000Z' },
        { id: 'r2', at: '2026-08-11T09:00:00.000Z' },
      ],
    })
    const customContent = JSON.stringify({
      type: 'custom',
      records: [{ id: 'r3', at: '2026-08-12T09:00:00.000Z' }],
    })
    assert.deepEqual(
      trackerHabitsSummary(
        [
          save({ id: 't1', type: 'tracker', content: routineContent }),
          save({ id: 't2', type: 'tracker', content: customContent }),
        ],
        new Date('2026-08-12T08:00:00.000Z'),
      ),
      {
        trackerCount: 2,
        routineCount: 1,
        routineAverageOnTimePct: 100,
        totalRecords: 3,
      },
    )
  })

  it('aggregates renewal spend by currency and sorts upcoming renewals', () => {
    const netflix = JSON.stringify({
      type: 'renewal',
      renewal: { amount: 549, currency: '₱', autoRenew: true },
      rule: { kind: 'interval', time: { every: 1, unit: 'month' } },
      records: [{ id: 'r1', at: '2026-08-05T09:00:00.000Z' }],
    })
    const domain = JSON.stringify({
      type: 'renewal',
      renewal: { amount: 12, currency: '$' },
      rule: { kind: 'interval', time: { every: 1, unit: 'year' } },
      records: [{ id: 'r2', at: '2026-01-01T09:00:00.000Z' }],
    })
    const res = renewalSpendSummary(
      [
        save({ id: 'n1', type: 'tracker', title: 'Netflix', content: netflix }),
        save({ id: 'n2', type: 'tracker', title: 'Domain', content: domain }),
        save({ id: 'n3', type: 'tracker', title: 'Vault Sub', content: netflix, is_vault: true }),
      ],
      new Date('2026-08-15T00:00:00.000Z'),
    )
    assert.equal(res.activeCount, 2)
    assert.deepEqual(res.totalsByCurrency, [
      { currency: '₱', monthly: 549, yearly: 6588, count: 1 },
      { currency: '$', monthly: 1, yearly: 12, count: 1 },
    ])
    assert.equal(res.items[0]?.id, 'n1')
    assert.equal(res.items[0]?.cadenceLabel, 'Monthly')
    assert.equal(res.items[1]?.id, 'n2')
    assert.equal(res.items[1]?.cadenceLabel, 'Yearly')
  })
})
