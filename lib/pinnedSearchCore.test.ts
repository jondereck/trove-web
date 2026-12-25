import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isPinnedSearch, mergePinnedSearch, removePinnedSearch } from './pinnedSearchCore'

describe('pinnedSearchCore', () => {
  it('pins query plus filter and unpins independently', () => {
    let pins = mergePinnedSearch([], { query: 'Japan', filter: 'link' })
    pins = mergePinnedSearch(pins, { query: 'Japan', filter: 'all' })
    assert.equal(isPinnedSearch(pins, { query: 'japan', filter: 'link' }), true)
    assert.deepEqual(removePinnedSearch(pins, { query: 'Japan', filter: 'link' }), [
      { query: 'Japan', filter: 'all' },
    ])
  })
})
