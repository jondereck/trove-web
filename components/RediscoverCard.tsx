'use client'

import Link from 'next/link'
import { Bookmark, ChevronRight, Clock, FileText, Shuffle, X } from 'lucide-react'
import { ageLabelForRediscover } from '@/lib/rediscover'
import { saveDetailHref } from '@/lib/saveDetailCore'
import type { Save } from '@/lib/types'
import styles from './RediscoverCard.module.css'

type Props = {
  save: Save
  totalCandidates: number
  onNext: () => void
  onDismiss: () => void
}

function saveHostname(url?: string): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export default function RediscoverCard({
  save,
  totalCandidates,
  onNext,
  onDismiss,
}: Props) {
  const ageLabel = ageLabelForRediscover(save.created_at)
  const domain = saveHostname(save.url)
  const fallbackSub = save.is_viewed === false ? 'Unread in your library' : 'From your library'
  const sub = domain || save.description?.trim() || fallbackSub

  return (
    <section className={styles.card} aria-label="Rediscover save">
      <div className={styles.topRow}>
        <div className={styles.kickerRow}>
          <Clock size={14} strokeWidth={2} aria-hidden />
          <span>REDISCOVER · {ageLabel.toUpperCase()}</span>
        </div>
        <div className={styles.actions}>
          {totalCandidates > 1 ? (
            <button
              type="button"
              className={styles.iconBtn}
              onClick={onNext}
              aria-label="Show another save to rediscover"
              title="Show another"
            >
              <Shuffle size={14} strokeWidth={2} />
            </button>
          ) : null}
          <button
            type="button"
            className={styles.iconBtn}
            onClick={onDismiss}
            aria-label="Dismiss rediscover for today"
            title="Dismiss for today"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      </div>

      <Link href={saveDetailHref(save)} className={styles.body}>
        {save.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={save.image_url} alt="" className={styles.thumb} />
        ) : (
          <span className={styles.thumbFallback} aria-hidden>
            {save.type === 'note' ? <FileText size={18} /> : <Bookmark size={18} />}
          </span>
        )}
        <div className={styles.textCol}>
          <p className={styles.title}>{save.title || 'Untitled save'}</p>
          <p className={styles.sub}>{sub}</p>
        </div>
        <ChevronRight size={16} className={styles.chevron} aria-hidden />
      </Link>
    </section>
  )
}
