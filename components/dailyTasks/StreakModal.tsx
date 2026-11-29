'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, Clock, Flame, Minus, Snowflake, X } from 'lucide-react'
import MilestoneIcon from '@/components/MilestoneBadgeIcon'
import { MAX_FREEZE_BANK, parseDateKey, todayKey, type DailyTasksState } from '@/lib/dailyTasks'
import {
  bestStreak,
  buildHeatmapGrid,
  buildWeekStrip,
  daysToNextFreeze,
  milestoneBadgeMeta,
  milestoneProgress,
  overallStreak,
  STREAK_MILESTONES,
  streakFlameTier,
  streakStatusToday,
  totalActiveDays,
  unlockedMilestones,
  type HeatmapCell,
} from '@/lib/dailyTasksStats'
import styles from './StreakModal.module.css'

type Props = {
  open: boolean
  state: DailyTasksState
  openReminderCount?: number
  onClose: () => void
  onActivateFreezeToday: () => void
  onCancelFreezeToday: () => void
}

function formatCellDate(key: string): string {
  const d = parseDateKey(key)
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export default function StreakModal({
  open,
  state,
  openReminderCount = 0,
  onClose,
  onActivateFreezeToday,
  onCancelFreezeToday,
}: Props) {
  const [pickedCell, setPickedCell] = useState<HeatmapCell | null>(null)

  useEffect(() => {
    if (!open) return
    setPickedCell(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const now = useMemo(() => new Date(), [open, state])
  const streak = useMemo(() => overallStreak(state, now), [state, now])
  const best = useMemo(() => bestStreak(state, now), [state, now])
  const activeDays = useMemo(() => totalActiveDays(state), [state])
  const status = useMemo(
    () => streakStatusToday(state, now, openReminderCount),
    [state, now, openReminderCount],
  )
  const tier = useMemo(() => streakFlameTier(streak), [streak])
  const unlockedSet = useMemo(() => new Set(unlockedMilestones(state, now)), [state, now])
  const liveMilestone = useMemo(() => milestoneProgress(streak), [streak])
  const weekStrip = useMemo(() => buildWeekStrip(state, now), [state, now])
  const heatmap = useMemo(() => buildHeatmapGrid(state, now, 12), [state, now])

  if (!open) return null

  const todayStr = todayKey(now)
  const frozenToday = !!state.frozenDays?.[todayStr]
  const doneToday = (state.history[todayStr] ?? []).length
  const freezeBank = Math.max(0, Math.min(MAX_FREEZE_BANK, state.freezeBank ?? 0))
  const nextFreezeIn = daysToNextFreeze(streak)

  const statusCopy =
    status === 'lit'
      ? 'Secured for today'
      : status === 'frozen'
        ? 'Protected by Streak Freeze today'
        : status === 'rest'
          ? 'No tasks due today — your streak is safe'
          : status === 'at_risk'
            ? 'Complete 1 task or reminder to lock today in'
            : 'Complete 1 task or reminder to start your streak'

  return (
    <div className={styles.backdrop} role="presentation" onClick={onClose}>
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="streak-modal-title"
        onClick={e => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 id="streak-modal-title" className="serif">
            Streak
          </h2>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="Close streak details"
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div className={styles.scrollBody}>
          {/* Hero Card */}
          <section className={styles.heroCard}>
            <div className={styles.heroFlameStage}>
              {status !== 'idle' ? <span className={styles.heroHalo} aria-hidden /> : null}
              <div
                className={`${styles.heroCircle} ${
                  status === 'frozen'
                    ? styles.heroCircleFrozen
                    : status === 'idle'
                      ? styles.heroCircleMuted
                      : ''
                }`}
              >
                {status === 'frozen' ? (
                  <Snowflake size={30} strokeWidth={1.9} />
                ) : (
                  <Flame size={30} strokeWidth={1.9} />
                )}
              </div>
            </div>

            <div className={styles.heroCountRow}>
              <span className={`serif ${styles.heroNum}`}>{streak}</span>
              <span className={styles.heroUnit}>{streak === 1 ? 'DAY' : 'DAYS'}</span>
            </div>

            <span className={styles.tierPill}>
              {tier.name.toUpperCase()} · TIER {tier.level}
            </span>

            <p className={styles.statusCopy}>{statusCopy}</p>

            <div className={styles.statRow}>
              <div className={styles.statCell}>
                <span className={styles.statNum}>{streak}</span>
                <span className={styles.statLabel}>CURRENT</span>
              </div>
              <div className={styles.statDivider} />
              <div className={styles.statCell}>
                <span className={styles.statNum}>{best}</span>
                <span className={styles.statLabel}>BEST</span>
              </div>
              <div className={styles.statDivider} />
              <div className={styles.statCell}>
                <span className={styles.statNum}>{activeDays}</span>
                <span className={styles.statLabel}>ACTIVE DAYS</span>
              </div>
            </div>
          </section>

          {/* This Week Strip */}
          <section className={styles.card}>
            <div className={styles.cardHeaderRow}>
              <span className={styles.kicker}>THIS WEEK</span>
            </div>
            <div className={styles.weekRow}>
              {weekStrip.map(day => (
                <div key={day.key} className={styles.weekCol}>
                  <span className={`${styles.weekLabel} ${day.isToday ? styles.weekLabelToday : ''}`}>
                    {day.label}
                  </span>
                  <div
                    className={`${styles.weekBubble} ${
                      day.status === 'done'
                        ? styles.weekDone
                        : day.status === 'frozen'
                          ? styles.weekFrozen
                          : day.status === 'today_pending'
                            ? styles.weekToday
                            : day.status === 'missed'
                              ? styles.weekMissed
                              : ''
                    }`}
                    title={`${formatCellDate(day.key)}: ${day.count} completed`}
                  >
                    {day.status === 'done' ? (
                      <Check size={13} strokeWidth={2.4} />
                    ) : day.status === 'frozen' ? (
                      <Snowflake size={12} strokeWidth={2} />
                    ) : day.status === 'today_pending' ? (
                      <Clock size={12} strokeWidth={2} />
                    ) : day.status === 'missed' ? (
                      <Minus size={12} strokeWidth={2} />
                    ) : (
                      <span
                        className={`${styles.weekNum} ${
                          day.isToday
                            ? styles.weekNumToday
                            : day.status === 'future'
                              ? styles.weekNumFuture
                              : ''
                        }`}
                      >
                        {day.dayNum}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 12-Week Activity Heatmap */}
          <section className={styles.card}>
            <div className={styles.cardHeaderRow}>
              <span className={styles.kicker}>LAST 12 WEEKS</span>
              {pickedCell ? (
                <span className={styles.heatmapTip}>
                  {formatCellDate(pickedCell.key)} ·{' '}
                  {pickedCell.frozen
                    ? 'Streak Freeze'
                    : `${pickedCell.count} completed`}
                </span>
              ) : (
                <span className={styles.heatmapHint}>Click a square for details</span>
              )}
            </div>

            <div className={styles.heatmapGrid}>
              {heatmap.map((col, colIdx) => (
                <div key={colIdx} className={styles.heatmapCol}>
                  {col.map(cell => {
                    const picked = pickedCell?.key === cell.key
                    return (
                      <button
                        key={cell.key}
                        type="button"
                        disabled={cell.isFuture}
                        onClick={() => setPickedCell(cell)}
                        className={`${styles.heatmapCell} ${
                          cell.isFuture
                            ? styles.heatmapFuture
                            : cell.frozen
                              ? styles.heatmapFrozen
                              : styles[`heatmapLv${cell.level}`]
                        } ${cell.isToday ? styles.heatmapToday : ''} ${
                          picked ? styles.heatmapPicked : ''
                        }`}
                        aria-label={`${formatCellDate(cell.key)}: ${
                          cell.frozen ? 'Streak Freeze' : `${cell.count} completed`
                        }`}
                      />
                    )
                  })}
                </div>
              ))}
            </div>

            <div className={styles.legendRow}>
              <span className={styles.legendLabel}>Less</span>
              <span className={`${styles.legendBox} ${styles.heatmapLv0}`} />
              <span className={`${styles.legendBox} ${styles.heatmapLv1}`} />
              <span className={`${styles.legendBox} ${styles.heatmapLv2}`} />
              <span className={`${styles.legendBox} ${styles.heatmapLv4}`} />
              <span className={styles.legendLabel}>More</span>
            </div>
          </section>

          {/* Streak Freeze */}
          <section className={styles.card}>
            <div className={styles.cardHeaderRow}>
              <div className={styles.freezeTitleRow}>
                <Snowflake size={16} strokeWidth={2} className={styles.freezeIcon} />
                <span className={styles.cardTitle}>Streak Freezes</span>
              </div>
              <div className={styles.freezeSlots} aria-label={`${freezeBank} of ${MAX_FREEZE_BANK} freezes banked`}>
                {Array.from({ length: MAX_FREEZE_BANK }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`${styles.freezeSlot} ${idx < freezeBank ? styles.freezeSlotFilled : ''}`}
                  >
                    <Snowflake size={12} strokeWidth={2} />
                  </span>
                ))}
              </div>
            </div>

            <p className={styles.cardSub}>
              {freezeBank} / {MAX_FREEZE_BANK} banked · Auto-saves yesterday if you miss an open day.
              {freezeBank < MAX_FREEZE_BANK
                ? ` Earn your next in ${nextFreezeIn}d.`
                : ' Bank full.'}
            </p>

            {doneToday === 0 ? (
              frozenToday ? (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={onCancelFreezeToday}
                >
                  <Snowflake size={15} strokeWidth={2} />
                  Freeze active today · Cancel & refund
                </button>
              ) : freezeBank > 0 ? (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={onActivateFreezeToday}
                >
                  <Snowflake size={15} strokeWidth={2} />
                  Protect today (use 1 freeze)
                </button>
              ) : null
            ) : (
              <p className={styles.ruleHint}>Already completed today — no freeze needed.</p>
            )}
          </section>

          {/* Milestones */}
          <section className={styles.card}>
            <div className={styles.cardHeaderRow}>
              <span className={styles.kicker}>MILESTONES</span>
              {liveMilestone.next ? (
                <span className={styles.heatmapHint}>
                  {liveMilestone.next - streak}d to {liveMilestone.next}-day badge
                </span>
              ) : (
                <span className={styles.heatmapTip}>All milestones unlocked!</span>
              )}
            </div>

            <div className={styles.progressTrack} aria-hidden>
              <div
                className={styles.progressFill}
                style={{ width: `${liveMilestone.progressPct}%` }}
              />
            </div>

            <div className={styles.milestonesGrid}>
              {STREAK_MILESTONES.map(days => {
                const unlocked = unlockedSet.has(days)
                const meta = milestoneBadgeMeta(days)
                return (
                  <div
                    key={days}
                    className={`${styles.milestoneItem} ${unlocked ? styles.milestoneUnlocked : ''}`}
                    title={meta.title}
                  >
                    <div
                      className={`${styles.milestoneIconWrap} ${
                        unlocked ? styles.milestoneIconUnlocked : ''
                      }`}
                    >
                      <MilestoneIcon icon={meta.icon} size={16} />
                    </div>
                    <span
                      className={`${styles.milestoneDays} ${
                        unlocked ? '' : styles.milestoneDaysLocked
                      }`}
                    >
                      {meta.label}
                    </span>
                  </div>
                )
              })}
            </div>
          </section>

          <p className={styles.footerNote}>
            Complete 1 Daily Task or Reminder to build your streak. Free days with no tasks keep it intact.
          </p>
        </div>
      </div>
    </div>
  )
}
