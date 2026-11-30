import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildNoteCardChecklistPreview } from './noteChecklistPreview'

describe('buildNoteCardChecklistPreview', () => {
  it('returns null for non-checklist notes', () => {
    assert.equal(buildNoteCardChecklistPreview('plain paragraph note'), null)
  })

  it('tracks open items, ticked count, totalCount, and progressPct', () => {
    const body = [
      '- [ ] Buy milk',
      '* [ ] Bread',
      '1. [x] Eggs',
      '- [X] Coffee',
    ].join('\n')
    const preview = buildNoteCardChecklistPreview(body, 3)
    assert.ok(preview)
    assert.deepEqual(
      preview.visible.map(i => i.text),
      ['Buy milk', 'Bread'],
    )
    assert.equal(preview.tickedCount, 2)
    assert.equal(preview.totalCount, 4)
    assert.equal(preview.progressPct, 50)
    assert.equal(preview.tickedLabel, '+ 2 ticked items')
  })
})
