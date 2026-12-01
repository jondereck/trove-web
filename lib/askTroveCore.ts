import type { Save } from './types'
import { plainTextFromMarkdown } from './saveCardLayout'
import { formatDate, formatMetricValue, formatTrackerSummary, readTracker } from './tracker'

function trackerSearchHaystack(save: Save): string {
  if (save.type !== 'tracker') return ''
  const parts: string[] = []
  const data = readTracker(save)
  if (!data) return save.content?.trim() ?? ''
  if (data.metric?.label) parts.push(data.metric.label)
  if (data.metric?.unit) parts.push(data.metric.unit)
  for (const rec of data.records ?? []) {
    if (rec.label) parts.push(rec.label)
    if (rec.note) parts.push(rec.note)
    if (rec.metricValue != null) parts.push(String(rec.metricValue))
  }
  return parts.join('\n')
}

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
  /^(what|when|where|which|who|whom|whose|how|why|find|show|list|compare|summarize|do\s+i|did\s+i|have\s+i|can\s+i|is\s+there|are\s+there|ano|anong|saan|san|nasan|nasaan|kailan|kelan|sino|paano|pano|ilan|ilang|alin|meron|may|magkano)\b/i

const ASK_STOPWORDS = new Set([
  'magkano', 'yung', 'ung', 'ang', 'ng', 'mga', 'sa', 'ko', 'mo', 'niya', 'namin',
  'natin', 'nila', 'akin', 'aking', 'sakin', 'ba', 'po', 'na', 'pa', 'lang', 'din',
  'rin', 'kailan', 'kelan', 'saan', 'san', 'ano', 'anong', 'sino', 'paano', 'pano',
  'bakit', 'ilan', 'ilang', 'alin', 'meron', 'may', 'mayroon', 'kaya', 'dito',
  'diyan', 'doon', 'para', 'tungkol', 'nasa', 'nasaan', 'nasan', 'what', 'when',
  'where', 'which', 'who', 'whom', 'whose', 'how', 'why', 'much', 'many', 'does',
  'did', 'do', 'have', 'has', 'had', 'was', 'were', 'are', 'is', 'am', 'be',
  'the', 'this', 'that', 'these', 'those', 'my', 'our', 'your', 'his', 'her',
  'their', 'for', 'with', 'from', 'about', 'into', 'onto', 'last', 'next',
  'find', 'show', 'list', 'tell', 'give', 'get', 'please', 'pls', 'saved',
  'save', 'saves', 'item', 'items', 'trove', 'library', 'can', 'could',
  'would', 'should', 'there', 'of', 'to', 'in', 'on', 'at', 'by', 'or',
  'and', 'a', 'an', 'it', 'i', 'me',
])

const TRACKER_INTENT_RE =
  /\b(magkano|price|cost|spend|bill|bills|bayad|bayarin|kailan|kelan|due|renew|renewal|subscription|subscriptions|plan|maintenance|routine|warranty|expire|expiration|usage|tracker|trackers|internet|electric|electricity|water|rent|oil)\b/i

const ASK_TERM_SYNONYMS: Record<string, readonly string[]> = {
  internet: ['wifi', 'fiber', 'pldt', 'converge', 'globe', 'broadband', 'isp', 'modem'],
  wifi: ['internet', 'fiber', 'pldt', 'converge', 'globe', 'modem'],
  electric: ['meralco', 'electricity', 'power', 'kuryente'],
  electricity: ['meralco', 'electric', 'power', 'kuryente'],
  kuryente: ['meralco', 'electric', 'electricity', 'power'],
  water: ['maynilad', 'manila water', 'primewater', 'tubig'],
  tubig: ['maynilad', 'manila water', 'primewater', 'water'],
  bill: ['due', 'payment', 'invoice', 'statement', 'renewal', 'monthly', 'bills'],
  bills: ['due', 'payment', 'invoice', 'statement', 'renewal', 'monthly', 'bill'],
  bayad: ['due', 'payment', 'invoice', 'renewal', 'bill', 'monthly'],
  bayarin: ['due', 'payment', 'invoice', 'renewal', 'bill', 'monthly'],
  subscription: ['renewal', 'plan', 'monthly', 'yearly', 'netflix', 'spotify', 'youtube', 'icloud'],
  subscriptions: ['renewal', 'plan', 'monthly', 'yearly', 'netflix', 'spotify', 'youtube', 'icloud'],
  rent: ['lease', 'condo', 'apartment', 'monthly', 'upa'],
  upa: ['lease', 'condo', 'apartment', 'rent', 'monthly'],
  car: ['oil', 'pms', 'tire', 'gas', 'fuel', 'lto', 'registration', 'maintenance'],
  kotse: ['oil', 'pms', 'tire', 'gas', 'fuel', 'lto', 'registration', 'maintenance'],
  phone: ['smart', 'globe', 'dito', 'postpaid', 'prepaid', 'sim', 'load'],
  load: ['smart', 'globe', 'dito', 'postpaid', 'prepaid', 'sim', 'phone'],
  mobile: ['smart', 'globe', 'dito', 'postpaid', 'prepaid', 'sim', 'phone'],
}

export function looksLikeQuestion(query: string): boolean {
  const trimmed = query.trim()
  if (!trimmed) return false
  if (trimmed.includes('?')) return true
  if (QUESTION_START_RE.test(trimmed)) return true
  return trimmed.split(/\s+/).filter(Boolean).length >= 3
}

export function extractAskSearchTerms(question: string): string[] {
  const cleaned = question
    .replace(/[?!.,;:'"()[\]{}…/\\]+/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .map(w => w.trim())
    .filter(w => w.length >= 2 && !ASK_STOPWORDS.has(w))
  return [...new Set(cleaned)]
}

export function questionMentionsTrackerIntent(question: string): boolean {
  return TRACKER_INTENT_RE.test(question)
}

export function isAskEligibleSave(save: Save | null | undefined): save is Save {
  if (!save || !save.id) return false
  if (save.is_vault || save.vault_ciphertext) return false
  return true
}

export function filterAskEligibleSaves(saves: readonly Save[], max = 8): Save[] {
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

export function rankAskCandidates(
  saves: readonly Save[],
  question: string,
  max = 8,
): Save[] {
  const eligible = filterAskEligibleSaves(saves, 500)
  if (eligible.length === 0) return []
  const terms = extractAskSearchTerms(question)
  const wantsTracker = questionMentionsTrackerIntent(question)
  if (terms.length === 0) return eligible.slice(0, max)

  const scored: Array<{ save: Save; score: number }> = []
  const matchedIds = new Set<string>()
  for (const save of eligible) {
    const title = (save.title ?? '').toLowerCase()
    const tags = (save.tags ?? []).map(t => t.trim().toLowerCase())
    const desc = (save.description ?? '').toLowerCase()
    const content = (save.content ?? '').toLowerCase()
    const url = (save.url ?? '').toLowerCase()
    const trackerText = save.type === 'tracker' ? trackerSearchHaystack(save).toLowerCase() : ''

    let termScore = 0
    let matchedTerms = 0
    let synonymHits = 0
    for (const term of terms) {
      let hit = 0
      if (title.includes(term)) hit += 5
      if (tags.some(t => t.includes(term))) hit += 4
      if (trackerText && trackerText.includes(term)) hit += 4
      if (content.includes(term) || desc.includes(term)) hit += 3
      if (url.includes(term)) hit += 2
      if (hit > 0) {
        matchedTerms += 1
        termScore += hit
        continue
      }
      const synonyms = ASK_TERM_SYNONYMS[term]
      if (synonyms) {
        const synMatched = synonyms.some(
          syn =>
            title.includes(syn) ||
            tags.some(t => t.includes(syn)) ||
            (trackerText && trackerText.includes(syn)) ||
            content.includes(syn) ||
            desc.includes(syn),
        )
        if (synMatched) {
          synonymHits += 1
          termScore += 2
        }
      }
    }
    if (matchedTerms === 0 && synonymHits === 0) continue
    const total =
      termScore +
      matchedTerms * 4 +
      synonymHits * 1.5 +
      (wantsTracker && save.type === 'tracker' ? 1 : 0)
    scored.push({ save, score: total })
    matchedIds.add(save.id)
  }

  const ranked = scored
    .sort((a, b) => b.score - a.score || b.save.created_at.localeCompare(a.save.created_at))
    .slice(0, max)
    .map(entry => entry.save)

  if (wantsTracker && ranked.length < 4) {
    const extraTrackers = eligible
      .filter(s => s.type === 'tracker' && !matchedIds.has(s.id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
    for (const tracker of extraTrackers) {
      if (ranked.length >= max) break
      ranked.push(tracker)
    }
  }

  return ranked
}

/** True when loaded saves already contain strong Ask Trove matches so we can skip extra fetches. */
export function hasStrongAskLocalMatches(
  saves: readonly Save[],
  question: string,
): boolean {
  const candidates = rankAskCandidates(saves, question, 8)
  if (candidates.length < 2) return false
  if (questionMentionsTrackerIntent(question)) {
    return (
      candidates.some(s => s.type === 'tracker') ||
      saves.some(s => isAskEligibleSave(s) && s.type === 'tracker')
    )
  }
  return true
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
      .slice(0, 300)
  }
  return (plainTextFromMarkdown(trimmed) || trimmed).slice(0, 300)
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
      if (data.metric?.label) {
        parts.push(`metric=${data.metric.label}${data.metric.unit ? ` (${data.metric.unit})` : ''}`)
      }
      if (data.renewal?.amount != null && data.renewal.amount > 0) {
        parts.push(`price=${formatMetricValue(data.renewal.amount, data.renewal.currency || '₱')}`)
      }
      if (data.records[0]?.at) {
        const d = formatDate(data.records[0].at)
        if (d) parts.push(`lastDate=${d}`)
      }
      const recentRecords = (data.records ?? [])
        .slice(0, 3)
        .map(rec => {
          const bits: string[] = []
          const when = formatDate(rec.at)
          if (when) bits.push(when)
          if (rec.label) bits.push(rec.label)
          if (rec.metricValue != null) {
            bits.push(formatMetricValue(rec.metricValue, data.metric?.unit || ''))
          }
          if (rec.note) bits.push(rec.note.replace(/\s+/g, ' ').trim().slice(0, 80))
          return bits.join(' ')
        })
        .filter(Boolean)
      if (recentRecords.length > 0) {
        parts.push(`recentRecords=[${recentRecords.join(' | ')}]`)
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

  const desc = (save.description || '').replace(/\s+/g, ' ').trim().slice(0, 220)
  if (desc) lines.push(`description=${desc}`)
  return lines.join(' | ')
}

export function buildAskPrompt(
  question: string,
  saves: readonly Save[],
  now = new Date(),
): string {
  const eligible = filterAskEligibleSaves(saves, 8)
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
