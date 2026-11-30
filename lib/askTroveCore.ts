import type { Save } from './types'
import { plainTextFromMarkdown } from './saveCardLayout'
import { formatDate, formatMetricValue, formatTrackerSummary, readTracker } from './tracker'

export type AskTroveResult = {
  answer: string
  citations: Save[]
}

export const ASK_TROVE_SYSTEM_PROMPT = `You are Trove's grounded library assistant.
Answer the user's question concisely using ONLY the retrieved non-vault Trove saves provided below.

RULES:
- Reply in the same language as the question (English or Taglish/Filipino).
- Cite ONLY exact save IDs from the provided context. Never invent IDs, facts, dates, prices, or URLs.
- If the provided saves do not contain enough information to answer, clearly say you could not find that in the retrieved saves and return citationIds: [].
- Return strict JSON only (no markdown code fences):
{"answer":"...","citationIds":["id1","id2"]}`

const QUESTION_START_RE =
  /^(what|when|where|which|who|whom|whose|how|why|find|show|list|compare|summarize|do\s+i|did\s+i|have\s+i|can\s+i|is\s+there|are\s+there|ano|saan|kailan|sino|paano|ilan|alin|meron|may)\b/i

export function looksLikeQuestion(query: string): boolean {
  const trimmed = query.trim()
  if (!trimmed) return false
  if (trimmed.includes('?')) return true
  if (QUESTION_START_RE.test(trimmed)) return true
  return trimmed.split(/\s+/).filter(Boolean).length >= 3
}

export function isAskEligibleSave(save: Save | null | undefined): save is Save {
  if (!save || !save.id) return false
  if (save.is_vault || save.vault_ciphertext) return false
  return true
}

export function filterAskEligibleSaves(saves: readonly Save[], max = 10): Save[] {
  const out: Save[] = []
  const seen = new Set<string>()
  for (const save of saves) {
    if (!isAskEligibleSave(save) || seen.has(save.id)) continue
    seen.add(save.id)
    out.push(save)
    if (out.length >= max) break
  }
  return out
}

function summarizeNoteForAsk(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const hasChecklist = /^(\s*)([-*]|\d+\.)\s+\[[ xX]\]/m.test(trimmed)
  if (hasChecklist) {
    return trimmed
      .split('\n')
      .map(line =>
        line
          .replace(/^(\s*)([-*]|\d+\.)\s+\[[xX]\]\s*/, '☑ ')
          .replace(/^(\s*)([-*]|\d+\.)\s+\[\s\]\s*/, '☐ '),
      )
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 400)
  }
  return (plainTextFromMarkdown(trimmed) || trimmed).slice(0, 400)
}

function summarizeSaveForAsk(save: Save, now: Date): string {
  const savedDate = Number.isFinite(Date.parse(save.created_at))
    ? save.created_at.slice(0, 10)
    : 'unknown'
  const lines = [`[id=${save.id}] type=${save.type} saved=${savedDate} title="${save.title || 'Untitled'}"`]
  if (save.url) lines.push(`url=${save.url}`)
  if (save.tags?.length) lines.push(`tags=${save.tags.join(', ')}`)

  if (save.type === 'tracker') {
    const data = readTracker(save)
    if (data) {
      const summary = formatTrackerSummary(data, now)
      const parts: string[] = [`trackerType=${data.type ?? 'tracker'}`]
      if (summary.statusLabel) parts.push(`status=${summary.statusLabel}`)
      if (summary.nextLabel) parts.push(`next=${summary.nextLabel}`)
      if (summary.cadenceLabel) parts.push(`cadence=${summary.cadenceLabel}`)
      if (summary.lastRecordLabel) parts.push(`last=${summary.lastRecordLabel}`)
      if (data.renewal?.amount != null && data.renewal.amount > 0) {
        parts.push(`price=${formatMetricValue(data.renewal.amount, data.renewal.currency || '₱')}`)
      }
      if (data.records[0]?.at) {
        const d = formatDate(data.records[0].at)
        if (d) parts.push(`lastDate=${d}`)
      }
      lines.push(`summary=${parts.join('; ')}`)
    }
    if (save.description && !save.description.trim().startsWith('{')) {
      lines.push(`note=${save.description.trim().slice(0, 200)}`)
    }
    return lines.join(' | ')
  }

  if (save.type === 'note') {
    const body = summarizeNoteForAsk(save.content || save.description || '')
    if (body) lines.push(`body=${body}`)
    return lines.join(' | ')
  }

  const desc = (save.description || '').replace(/\s+/g, ' ').trim().slice(0, 300)
  if (desc) lines.push(`description=${desc}`)
  return lines.join(' | ')
}

export function buildAskPrompt(
  question: string,
  saves: readonly Save[],
  now = new Date(),
): string {
  const eligible = filterAskEligibleSaves(saves, 10)
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const context = eligible
    .map((save, idx) => `${idx + 1}. ${summarizeSaveForAsk(save, now)}`)
    .join('\n')

  return `Today: ${y}-${m}-${d}
Question: ${question.trim()}

Retrieved non-vault Trove saves:
${context || '(none)'}`
}

export function parseAskResponse(
  raw: string,
  candidateSaves: readonly Save[],
): AskTroveResult {
  const eligible = filterAskEligibleSaves(candidateSaves, 50)
  const byId = new Map(eligible.map(s => [s.id, s]))

  const trimmed = raw.trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1)) as {
        answer?: unknown
        citationIds?: unknown
      }
      const answer =
        typeof parsed.answer === 'string' && parsed.answer.trim()
          ? parsed.answer.trim()
          : trimmed
      const citations: Save[] = []
      const seen = new Set<string>()
      if (Array.isArray(parsed.citationIds)) {
        for (const rawId of parsed.citationIds) {
          if (typeof rawId !== 'string') continue
          const hit = byId.get(rawId)
          if (!hit || seen.has(hit.id)) continue
          seen.add(hit.id)
          citations.push(hit)
          if (citations.length >= 5) break
        }
      }
      return { answer, citations }
    } catch {
      // fall through to plain text fallback
    }
  }

  return {
    answer: trimmed || 'Could not generate an answer from the retrieved saves.',
    citations: [],
  }
}
