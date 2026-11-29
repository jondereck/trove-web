import { Award, Flame, Gem, Medal, Star, Trophy, Zap } from 'lucide-react'
import type { MilestoneBadgeIcon } from '@/lib/dailyTasksStats'

type Props = {
  icon: MilestoneBadgeIcon
  size?: number
  className?: string
}

export default function MilestoneIcon({ icon, size = 16, className }: Props) {
  switch (icon) {
    case 'flash':
      return <Zap size={size} strokeWidth={2} className={className} aria-hidden />
    case 'flame':
      return <Flame size={size} strokeWidth={2} className={className} aria-hidden />
    case 'ribbon':
      return <Award size={size} strokeWidth={2} className={className} aria-hidden />
    case 'trophy':
      return <Trophy size={size} strokeWidth={2} className={className} aria-hidden />
    case 'star':
      return <Star size={size} strokeWidth={2} className={className} aria-hidden />
    case 'diamond':
      return <Gem size={size} strokeWidth={2} className={className} aria-hidden />
    case 'medal':
      return <Medal size={size} strokeWidth={2} className={className} aria-hidden />
  }
}
