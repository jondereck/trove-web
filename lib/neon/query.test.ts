import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyState, runQuery, scopedState, touchUpdatedAt, upsertOwnerGuard, whereSql } from './query'

test('touchUpdatedAt stamps saves and collections', () => {
  const stamped = touchUpdatedAt('saves', { title: 'x' })
  assert.equal(stamped.title, 'x')
  assert.equal(typeof stamped.updated_at, 'string')
  assert.deepEqual(touchUpdatedAt('profiles', { id: '1' }), { id: '1' })
})

test('a save read is limited to the signed-in user', () => {
  const state = emptyState('saves')
  state.filters.push({ kind: 'cmp', op: 'eq', column: 'is_inbox', value: false })
  const scoped = scopedState(state, '11111111-1111-4111-8111-111111111111')
  const values: unknown[] = []
  const sql = whereSql(scoped, values)
  assert.match(sql, /user_id = \$2/)
  assert.equal(values[1], '11111111-1111-4111-8111-111111111111')
})

test('keyset cursor emits a strict row comparison after the owner scope', () => {
  const state = emptyState('saves')
  state.filters.push({ kind: 'cmp', op: 'eq', column: 'is_inbox', value: false })
  state.filters.push({
    kind: 'rowLt',
    columns: ['is_pinned', 'created_at', 'id'],
    values: [false, '2026-11-19T00:00:00.000Z', 'last-id'],
  })
  const scoped = scopedState(state, '11111111-1111-4111-8111-111111111111')
  const values: unknown[] = []
  const sql = whereSql(scoped, values)
  assert.match(sql, /\(is_pinned, created_at, id\) < \(\$2, \$3, \$4\)/)
  assert.deepEqual(values.slice(1, 4), [false, '2026-11-19T00:00:00.000Z', 'last-id'])
})

test('an upsert can only overwrite the signed-in user row', () => {
  assert.equal(upsertOwnerGuard('saves', 'id'), 'saves.user_id = excluded.user_id')
  assert.equal(upsertOwnerGuard('profiles', 'id'), 'profiles.id = excluded.id')
  assert.equal(upsertOwnerGuard('saves', null), null)
  assert.equal(upsertOwnerGuard('collection_share_members', 'id'), null)
})

const TEST_USER = '11111111-1111-4111-8111-111111111111'
const TEST_ITEM = '22222222-2222-4222-8222-222222222222'

test('mcp_search_saves excludes vault rows and clamps limit', async () => {
  let seenSql = ''
  let seenParams: unknown[] | undefined
  const res = await runQuery(
    async (sql, params) => {
      seenSql = sql
      seenParams = params
      return { rows: [{ id: TEST_ITEM }], rowCount: 1 }
    },
    { ...emptyState('saves'), rpc: { fn: 'mcp_search_saves', args: { p_query: 'neon', p_limit: 999 } } },
    TEST_USER,
  )
  assert.equal(res.error, null)
  assert.match(seenSql, /coalesce\(s\.is_vault, false\) = false/)
  assert.deepEqual(seenParams, [TEST_USER, '%neon%', 20])
})

test('mcp_get_save returns single object or null and scopes to user + non-vault', async () => {
  let seenSql = ''
  const hit = await runQuery(
    async (sql) => {
      seenSql = sql
      return { rows: [{ id: TEST_ITEM, title: 'Note' }], rowCount: 1 }
    },
    { ...emptyState('saves'), rpc: { fn: 'mcp_get_save', args: { p_save_id: TEST_ITEM } } },
    TEST_USER,
  )
  assert.equal(hit.error, null)
  assert.deepEqual(hit.data, { id: TEST_ITEM, title: 'Note' })
  assert.match(seenSql, /coalesce\(s\.is_vault, false\) = false/)

  const miss = await runQuery(
    async () => ({ rows: [], rowCount: 0 }),
    { ...emptyState('saves'), rpc: { fn: 'mcp_get_save', args: { p_save_id: TEST_ITEM } } },
    TEST_USER,
  )
  assert.equal(miss.data, null)
})

test('mcp_list_collections, mcp_list_collection_saves, and mcp_list_reminders run inline SQL', async () => {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = []
  const fakeQuery = async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params })
    return { rows: [], rowCount: 0 }
  }

  await runQuery(fakeQuery, { ...emptyState('saves'), rpc: { fn: 'mcp_list_collections', args: {} } }, TEST_USER)
  await runQuery(
    fakeQuery,
    { ...emptyState('saves'), rpc: { fn: 'mcp_list_collection_saves', args: { p_collection_id: TEST_ITEM, p_limit: 500 } } },
    TEST_USER,
  )
  await runQuery(fakeQuery, { ...emptyState('saves'), rpc: { fn: 'mcp_list_reminders', args: {} } }, TEST_USER)

  assert.equal(calls.length, 3)
  assert.match(calls[0]!.sql, /from public\.collections c/)
  assert.deepEqual(calls[0]!.params, [TEST_USER])
  assert.match(calls[1]!.sql, /join public\.collections c/)
  assert.deepEqual(calls[1]!.params, [TEST_USER, TEST_ITEM, 100])
  assert.match(calls[2]!.sql, /from public\.save_reminders r/)
  assert.deepEqual(calls[2]!.params, [TEST_USER])
})

test('search_saves includes content and full description so trackers/notes never lose data', async () => {
  let seenSql = ''
  await runQuery(
    async (sql) => {
      seenSql = sql
      return { rows: [], rowCount: 0 }
    },
    { ...emptyState('saves'), rpc: { fn: 'search_saves', args: { terms: ['flap'] } } },
    TEST_USER,
  )
  assert.match(seenSql, /\bcontent\b/)
  assert.match(seenSql, /\beditor_style\b/)
  assert.doesNotMatch(seenSql, /left\(description/i)
})
