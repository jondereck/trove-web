import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Save } from './types'
import {
  buildAskPrompt,
  filterAskEligibleSaves,
  looksLikeQuestion,
  parseAskResponse,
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
    assert.equal(looksLikeQuestion('what did i save about expo'), true)
    assert.equal(looksLikeQuestion('expo'), false)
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
})
