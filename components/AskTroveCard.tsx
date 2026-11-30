'use client'

import Link from 'next/link'
import { ArrowRight, Bookmark, ChevronRight, FileText, Sparkles, Timer, X } from 'lucide-react'
import TroveLoader from '@/components/TroveLoader'
import type { AskTroveResult } from '@/lib/askTroveCore'
import { saveDetailHref } from '@/lib/saveDetailCore'
import type { Save } from '@/lib/types'
import styles from './AskTroveCard.module.css'

type Props = {
  query: string
  emphasized: boolean
  loading: boolean
  result: AskTroveResult | null
  error: string
  onAsk: () => void
  onDismiss: () => void
}

function CitationIcon({ type }: { type: Save['type'] }) {
  const props = { size: 14, strokeWidth: 2, 'aria-hidden': true as const }
  if (type === 'tracker') return <Timer {...props} />
  if (type === 'note') return <FileText {...props} />
  return <Bookmark {...props} />
}

export default function AskTroveCard({
  query,
  emphasized,
  loading,
  result,
  error,
  onAsk,
  onDismiss,
}: Props) {
  if (!loading && !result && !error) {
    return (
      <button
        type="button"
        className={`${styles.promptBtn} ${emphasized ? styles.promptBtnEmphasized : ''}`}
        onClick={onAsk}
        aria-label={`Ask Trove about ${query}`}
      >
        <span className={styles.promptIcon} aria-hidden>
          <Sparkles size={15} strokeWidth={2} />
        </span>
        <span className={styles.promptCopy}>
          <span className={styles.promptTitle}>Ask Trove</span>
          {emphasized ? (
            <span className={styles.promptSub}>Get an answer grounded in your saves</span>
          ) : null}
        </span>
        <ArrowRight size={15} className={styles.arrow} aria-hidden />
      </button>
    )
  }

  if (loading) {
    return (
      <section className={styles.card} aria-live="polite">
        <div className={styles.loadingWrap}>
          <TroveLoader compact label="Asking Trove…" />
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className={styles.card}>
        <div className={styles.head}>
          <span className={styles.kicker}>
            <Sparkles size={13} strokeWidth={2} aria-hidden />
            ASK TROVE
          </span>
          <button type="button" className={styles.closeBtn} onClick={onDismiss} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
        <p className={styles.errorText}>{error}</p>
        <button type="button" className={styles.retryBtn} onClick={onAsk}>
          Try again
        </button>
      </section>
    )
  }

  if (!result) return null

  return (
    <section className={styles.card}>
      <div className={styles.head}>
        <span className={styles.kicker}>
          <Sparkles size={13} strokeWidth={2} aria-hidden />
          ASK TROVE
        </span>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onDismiss}
          aria-label="Dismiss answer"
        >
          <X size={15} />
        </button>
      </div>

      <p className={styles.answer}>{result.answer}</p>

      {result.citations.length > 0 ? (
        <div className={styles.citations}>
          <p className={styles.citationsLabel}>Sources</p>
          <div className={styles.citationList}>
            {result.citations.map(save => (
              <Link
                key={save.id}
                href={saveDetailHref(save)}
                className={styles.citationRow}
              >
                <span className={styles.citationIcon}>
                  <CitationIcon type={save.type} />
                </span>
                <span className={styles.citationTitle}>{save.title || 'Untitled save'}</span>
                <ChevronRight size={14} className={styles.chevron} aria-hidden />
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  )
}
