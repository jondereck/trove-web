const CHECKLIST = /^(\s*)([-*]|\d+\.)\s+\[([ xX])\]\s*(.*)$/

export type NoteCardChecklistPreview = {
  visible: { text: string; checked: boolean }[]
  hiddenOpenCount: number
  tickedCount: number
  totalCount: number
  progressPct: number
  tickedLabel: string | null
}

export function buildNoteCardChecklistPreview(
  body: string,
  limit = 4,
): NoteCardChecklistPreview | null {
  const lines = body.split('\n')
  const checks = lines
    .map(line => line.match(CHECKLIST))
    .filter(Boolean) as RegExpMatchArray[]

  if (!checks.length) return null

  const open = checks.filter(m => m[3]?.toLowerCase() !== 'x')
  const tickedCount = checks.length - open.length
  const totalCount = checks.length
  const progressPct = Math.round((tickedCount / totalCount) * 100)
  const visible = open.slice(0, limit).map(m => ({ text: m[4]!.trim(), checked: false }))
  const hiddenOpenCount = Math.max(0, open.length - limit)
  const tickedLabel =
    tickedCount <= 0
      ? null
      : tickedCount === 1
        ? '+ 1 ticked item'
        : `+ ${tickedCount} ticked items`

  return {
    visible,
    hiddenOpenCount,
    tickedCount,
    totalCount,
    progressPct,
    tickedLabel,
  }
}
