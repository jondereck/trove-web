export const AUTO_FILED_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

export function isRecentlyAutoFiled(
  save: { auto_filed_at?: string | null },
  now = Date.now(),
): boolean {
  if (!save.auto_filed_at) return false
  const t = Date.parse(save.auto_filed_at)
  if (!Number.isFinite(t)) return false
  return now - t <= AUTO_FILED_WINDOW_MS && now - t >= 0
}

export function autoFiledSinceIso(now = Date.now()): string {
  return new Date(now - AUTO_FILED_WINDOW_MS).toISOString()
}
