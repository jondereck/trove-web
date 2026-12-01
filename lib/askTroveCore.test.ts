import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Save } from './types'
import {
  buildAskPrompt,
  extractAskSearchTerms,
  filterAskEligibleSaves,
  hasStrongAskLocalMatches,
  looksLikeQuestion,
  parseAskResponse,
  questionMentionsTrackerIntent,
  rankAskCandidates,
} from './askTroveCore'

function save(partial: Partial<Save> & Pick<Save, 'id'>): Save {
  return {
    user_id: 'u1',
    title: 'Sample',
    type: 'link',
    tags: [],
    is_inbox: false,
    created_at: '2026-08-01T10:00:00.000Z',
    ...partial,
  }
}

describe('askTroveCore', () => {
  it('detects English and Taglish questions', () => {
    assert.equal(looksLikeQuestion('kailan change oil ko?'), true)
    assert.equal(looksLikeQuestion('magkano yung internet bill ko'), true)
    assert.equal(looksLikeQuestion('what did i save about expo'), true)
    assert.equal(looksLikeQuestion('expo'), false)
  })

  it('extracts Taglish keywords, detects tracker intent, and ranks OR-matched candidates', () => {
    assert.deepEqual(
      extractAskSearchTerms('magkano yung internet bill ko?'),
      ['internet', 'bill'],
    )
    assert.equal(questionMentionsTrackerIntent('magkano yung internet bill ko?'), true)

    const pldt = save({
      id: 'pldt',
      type: 'tracker',
      title: 'PLDT Fiber Internet',
      tags: ['bills'],
      content: JSON.stringify({
        type: 'renewal',
        metric: { label: 'Monthly bill', unit: '₱' },
        records: [{ id: 'r1', at: '2026-11-05T09:00:00.000Z', label: 'Nov bill', metricValue: 1699 }],
      }),
    })
    const vaultBill = save({
      id: 'v-bill',
      type: 'note',
      title: 'Internet bill PIN',
      content: 'Internet bill PIN 9999',
      is_vault: true,
    })
    const unrelated = save({ id: 'other', title: 'Ramen spots in Makati' })

    const ranked = rankAskCandidates([unrelated, vaultBill, pldt], 'magkano yung internet bill ko?')
    assert.deepEqual(ranked.map(s => s.id), ['pldt'])

    const prompt = buildAskPrompt('magkano yung internet bill ko?', ranked, new Date('2026-11-30T00:00:00Z'))
    assert.equal(prompt.includes('1,699'), true)
    assert.equal(prompt.includes('Nov bill'), true)
  })

  it('excludes vault saves from prompt and citations', () => {
    const clean = save({ id: 's1', title: 'Makati Cafe List', description: 'Yardstick' })
    const vault = save({ id: 'v1', title: 'Secret Key', is_vault: true })
    const cipher = save({ id: 'v2', title: 'Encrypted', vault_ciphertext: 'xyz' })

    assert.deepEqual(filterAskEligibleSaves([clean, vault, cipher]).map(s => s.id), ['s1'])

    const prompt = buildAskPrompt('coffee in makati', [clean, vault, cipher], new Date('2026-08-15T00:00:00Z'))
    assert.equal(prompt.includes('Secret Key'), false)
    assert.equal(prompt.includes('Encrypted'), false)
    assert.equal(prompt.includes('Makati Cafe List'), true)

    const parsed = parseAskResponse(
      JSON.stringify({ answer: 'Yardstick is saved.', citationIds: ['s1', 'v1', 'v2'] }),
      [clean, vault, cipher],
    )
    assert.equal(parsed.answer, 'Yardstick is saved.')
    assert.deepEqual(parsed.citations.map(s => s.id), ['s1'])
  })

  it('formats checklists cleanly without markdown tick syntax', () => {
    const note = save({
      id: 'n1',
      type: 'note',
      title: 'Groceries',
      content: '- [ ] Eggs\n- [x] Coffee',
    })
    const prompt = buildAskPrompt('grocery items', [note], new Date('2026-08-15T00:00:00Z'))
    assert.equal(prompt.includes('- [ ]'), false)
    assert.equal(prompt.includes('☐ Eggs'), true)
    assert.equal(prompt.includes('☑ Coffee'), true)
  })

  it('matches Taglish internet bill questions via synonyms and tracker fallback while excluding vault', () => {
    const pldt = save({
      id: 'pldt-only',
      type: 'tracker',
      title: 'PLDT Home Fiber',
      content: JSON.stringify({
        type: 'renewal',
        metric: { label: 'Fiber', unit: '₱' },
        records: [{ id: 'r1', at: '2026-11-15T09:00:00.000Z', metricValue: 1699 }],
      }),
    })
    const meralco = save({
      id: 'meralco',
      type: 'tracker',
      title: 'Meralco Utility',
      content: JSON.stringify({
        type: 'renewal',
        metric: { label: 'Power', unit: '₱' },
        records: [{ id: 'r2', at: '2026-11-10T09:00:00.000Z', metricValue: 4100 }],
      }),
    })
    const vaultFiber = save({ id: 'v-fiber', type: 'tracker', title: 'PLDT Secret Account', is_vault: true })

    const ranked = rankAskCandidates([meralco, vaultFiber, pldt], 'magkano yung internet bill ko?')
    assert.equal(ranked[0]?.id, 'pldt-only')
    assert.equal(ranked.some(s => s.id === 'v-fiber'), false)
    assert.equal(hasStrongAskLocalMatches([pldt, meralco], 'magkano yung internet bill ko?'), true)
    assert.equal(hasStrongAskLocalMatches([save({ id: 'random', title: 'Banana bread' })], 'magkano yung internet bill ko?'), false)
  })
})
