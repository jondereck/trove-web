'use client'

import { useMemo } from 'react'
import MilestoneIcon from '@/components/MilestoneBadgeIcon'
import type { DailyTasksState } from '@/lib/dailyTasks'
import { milestoneBadgeMeta, unlockedMilestones } from '@/lib/dailyTasksStats'
import styles from './MilestoneBadges.module.css'

type Props = {
  state: DailyTasksState | null
  onOpenStreak?: () => void
}

export default function MilestoneBadges({ state, onOpenStreak }: Props) {
  const unlocked = useMemo(() => {
    if (!state) return []
    return unlockedMilestones(state, new Date())
  }, [state])

  if (!state || unlocked.length === 0) return null

  return (
    <div className={styles.row}>
      {unlocked.map(days => {
        const meta = milestoneBadgeMeta(days)
        return (
          <button
            key={days}
            type="button"
            className={styles.iconBadge}
            onClick={onOpenStreak}
            disabled={!onOpenStreak}
            title={`${meta.title} · Earned`}
            aria-label={`${meta.title} badge unlocked`}
          >
            <MilestoneIcon icon={meta.icon} size={14} />
          </button>
        )
      })}
    </div>
  )
}
