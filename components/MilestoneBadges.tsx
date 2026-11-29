'use client'

import { useMemo } from 'react'
import { ChevronRight, Flame } from 'lucide-react'
import MilestoneIcon from '@/components/MilestoneBadgeIcon'
import type { DailyTasksState } from '@/lib/dailyTasks'
import {
  milestoneBadgeMeta,
  overallStreak,
  STREAK_MILESTONES,
  unlockedMilestones,
} from '@/lib/dailyTasksStats'
import styles from './MilestoneBadges.module.css'

type Props = {
  state: DailyTasksState | null
  onOpenStreak?: () => void
}

export default function MilestoneBadges({ state, onOpenStreak }: Props) {
  const summary = useMemo(() => {
    if (!state) return null
    const now = new Date()
    const current = overallStreak(state, now)
    const unlocked = unlockedMilestones(state, now)
    const nextTarget = STREAK_MILESTONES.find(m => !unlocked.includes(m)) ?? null
    return { current, unlocked, nextTarget }
  }, [state])

  if (!summary) return null

  const { current, unlocked, nextTarget } = summary
  const firstMilestone = STREAK_MILESTONES[0]

  if (unlocked.length === 0) {
    return (
      <div className={styles.row}>
        <button
          type="button"
          className={styles.emptyPill}
          onClick={onOpenStreak}
          disabled={!onOpenStreak}
          title={milestoneBadgeMeta(firstMilestone).title}
        >
          <Flame size={12} strokeWidth={1.9} aria-hidden />
          <span>Next badge: {firstMilestone}d</span>
          {onOpenStreak ? <ChevronRight size={12} strokeWidth={2} aria-hidden /> : null}
        </button>
      </div>
    )
  }

  const nextSummaryText =
    nextTarget != null
      ? current > 0
        ? `${current}d · Next ${nextTarget}d`
        : `Next ${nextTarget}d`
      : current > 0
        ? `${current}d streak`
        : null

  return (
    <div className={styles.row}>
      {unlocked.map(days => {
        const meta = milestoneBadgeMeta(days)
        return (
          <button
            key={days}
            type="button"
            className={styles.badgePill}
            onClick={onOpenStreak}
            disabled={!onOpenStreak}
            title={`${meta.title} · Earned`}
          >
            <span className={styles.iconCircle}>
              <MilestoneIcon icon={meta.icon} size={10} />
            </span>
            <span className={styles.badgeLabel}>{meta.label}</span>
          </button>
        )
      })}
      {nextSummaryText ? (
        <button
          type="button"
          className={styles.nextPill}
          onClick={onOpenStreak}
          disabled={!onOpenStreak}
        >
          <Flame
            size={11}
            strokeWidth={2}
            className={current > 0 ? styles.nextFlameLit : styles.nextFlameIdle}
            aria-hidden
          />
          <span>{nextSummaryText}</span>
          {onOpenStreak ? <ChevronRight size={12} strokeWidth={2} aria-hidden /> : null}
        </button>
      ) : null}
    </div>
  )
}
