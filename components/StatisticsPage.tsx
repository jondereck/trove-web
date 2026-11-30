'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, CreditCard, Flame, Folder } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import AppShell from '@/components/AppShell'
import StreakModal from '@/components/dailyTasks/StreakModal'
import DemoBanner from '@/components/DemoBanner'
import TroveLoader from '@/components/TroveLoader'
import { useDailyTasks } from '@/hooks/useDailyTasks'
import { bestStreak, overallStreak, streakFlameTier, totalActiveDays } from '@/lib/dailyTasksStats'
import { getDemoLibrary } from '@/lib/demo'
import { readImport } from '@/lib/importStore'
import { fetchCloudSavesForStats } from '@/lib/library'
import { filterLibrarySaves } from '@/lib/libraryCore'
import { createClient } from '@/lib/supabase/client'
import { getImportSession, getSessionMode } from '@/lib/sessionMode'
import {
  activityByMonth,
  hasEnoughStats,
  libraryOverview,
  renewalSpendSummary,
  savesByType,
  topCollections,
  topTags,
  trackerHabitsSummary,
} from '@/lib/stats'
import { formatDate, formatMetricValue } from '@/lib/tracker'
import { useLibrarySaves } from '@/lib/useLibrarySaves'
import type { Save } from '@/lib/types'
import styles from './StatisticsPage.module.css'

const CHART_COLORS = ['#c0613c', '#d48463', '#e8a88f', '#f0c4b4', '#8b5cf6', '#3b82f6']

export default function StatisticsPage() {
  const { collections, mode, importFileName, loading: sessionLoading } = useLibrarySaves()
  const daily = useDailyTasks()
  const [saves, setSaves] = useState<Save[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [streakOpen, setStreakOpen] = useState(false)

  useEffect(() => {
    if (sessionLoading) return
    let cancelled = false

    async function load() {
      setLoading(true)
      setError('')
      try {
        const sessionMode = getSessionMode()
        if (sessionMode === 'demo') {
          if (!cancelled) {
            setSaves(getDemoLibrary().saves)
            setLoading(false)
          }
          return
        }

        const imported = getImportSession()
        if (sessionMode === 'import' && imported) {
          const record = await readImport(imported.id)
          if (!record) throw new Error('Import expired. Choose the file again.')
          if (!cancelled) {
            setSaves(record.saves)
            setLoading(false)
          }
          return
        }

        const supabase = createClient()
        const rows = await fetchCloudSavesForStats(supabase)
        if (!cancelled) {
          setSaves(rows)
          setLoading(false)
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not load statistics.')
          setLoading(false)
        }
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [sessionLoading])

  const librarySaves = useMemo(() => filterLibrarySaves(saves), [saves])
  const overview = useMemo(() => libraryOverview(saves), [saves])
  const typeRows = useMemo(() => savesByType(saves), [saves])
  const monthRows = useMemo(() => activityByMonth(saves), [saves])
  const tagRows = useMemo(() => topTags(saves), [saves])
  const collectionRows = useMemo(() => topCollections(saves, collections, 5), [saves, collections])
  const trackerSummary = useMemo(() => trackerHabitsSummary(saves), [saves])
  const renewalSpend = useMemo(() => renewalSpendSummary(saves), [saves])
  const enough = hasEnoughStats(saves)
  const maxCollectionCount = useMemo(
    () => Math.max(1, ...collectionRows.map(c => c.count)),
    [collectionRows],
  )

  const streakMetrics = useMemo(() => {
    if (!daily.ready) return null
    const current = overallStreak(daily.state)
    return {
      current,
      best: bestStreak(daily.state),
      activeDays: totalActiveDays(daily.state),
      tier: streakFlameTier(current),
    }
  }, [daily.ready, daily.state])

  return (
    <AppShell mode={mode} importFileName={importFileName}>
      {mode === 'demo' ? <DemoBanner /> : null}

      <header className={styles.header}>
        <p className={styles.kicker}>INSIGHTS</p>
        <h1 className={`serif ${styles.title}`}>Statistics</h1>
        <p className={styles.subtitle}>
          {librarySaves.length} saves in your library
          {mode === 'import' ? ' · local import' : mode === 'demo' ? ' · demo data' : ' · Trove Cloud'}
        </p>
      </header>

      {loading || sessionLoading ? <TroveLoader label="Loading statistics…" /> : null}
      {error ? <p className={styles.error}>{error}</p> : null}

      {!loading && !sessionLoading && !error ? (
        <div className={styles.stack}>
          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard}>
              <span className={`serif ${styles.kpiValue}`}>{overview.total}</span>
              <span className={styles.kpiLabel}>Total saves</span>
            </div>
            <Link href="/library?filter=unread" className={`${styles.kpiCard} ${styles.kpiLink}`}>
              <div className={styles.kpiTop}>
                <span className={`serif ${styles.kpiValue}`}>{overview.unread}</span>
                <ChevronRight size={15} className={styles.kpiChevron} aria-hidden />
              </div>
              <span className={styles.kpiLabel}>Unread</span>
            </Link>
            <Link href="/library?filter=fav" className={`${styles.kpiCard} ${styles.kpiLink}`}>
              <div className={styles.kpiTop}>
                <span className={`serif ${styles.kpiValue}`}>{overview.favorites}</span>
                <ChevronRight size={15} className={styles.kpiChevron} aria-hidden />
              </div>
              <span className={styles.kpiLabel}>Favorites</span>
            </Link>
            <div className={styles.kpiCard}>
              <span className={`serif ${styles.kpiValue}`}>{overview.thisMonth}</span>
              <span className={styles.kpiLabel}>This month</span>
            </div>
          </div>

          {streakMetrics != null || trackerSummary.trackerCount > 0 ? (
            <button
              type="button"
              className={`${styles.card} ${styles.habitsCard}`}
              disabled={!daily.ready}
              onClick={() => setStreakOpen(true)}
            >
              <div className={styles.habitsHead}>
                <div className={styles.habitsTitleWrap}>
                  <span className={styles.habitsIcon} aria-hidden>
                    <Flame size={16} strokeWidth={2} />
                  </span>
                  <div>
                    <h2 className={styles.cardTitle}>Habits &amp; streak</h2>
                    {streakMetrics && streakMetrics.current > 0 ? (
                      <p className={styles.habitsSub}>
                        {streakMetrics.tier.name} · Tier {streakMetrics.tier.level}
                      </p>
                    ) : null}
                  </div>
                </div>
                {daily.ready ? <ChevronRight size={18} className={styles.kpiChevron} aria-hidden /> : null}
              </div>

              {streakMetrics ? (
                <div className={styles.streakStats}>
                  <div className={styles.streakCell}>
                    <span className={`serif ${styles.streakNum}`}>{streakMetrics.current}d</span>
                    <span className={styles.streakCap}>Current</span>
                  </div>
                  <div className={styles.streakDivider} />
                  <div className={styles.streakCell}>
                    <span className={`serif ${styles.streakNum}`}>{streakMetrics.best}d</span>
                    <span className={styles.streakCap}>Best</span>
                  </div>
                  <div className={styles.streakDivider} />
                  <div className={styles.streakCell}>
                    <span className={`serif ${styles.streakNum}`}>{streakMetrics.activeDays}d</span>
                    <span className={styles.streakCap}>Active days</span>
                  </div>
                </div>
              ) : null}

              {trackerSummary.trackerCount > 0 ? (
                <p className={`${styles.trackerFooter} ${streakMetrics ? styles.trackerFooterBorder : ''}`}>
                  {trackerSummary.trackerCount} {trackerSummary.trackerCount === 1 ? 'tracker' : 'trackers'}
                  {' · '}
                  {trackerSummary.routineCount} {trackerSummary.routineCount === 1 ? 'routine' : 'routines'}
                  {trackerSummary.routineAverageOnTimePct != null
                    ? ` · ${trackerSummary.routineAverageOnTimePct}% on time`
                    : trackerSummary.totalRecords > 0
                      ? ` · ${trackerSummary.totalRecords} ${trackerSummary.totalRecords === 1 ? 'log' : 'logs'}`
                      : ''}
                </p>
              ) : null}
            </button>
          ) : null}

          {renewalSpend.activeCount > 0 ? (
            <section className={styles.card}>
              <div className={styles.habitsHead}>
                <div className={styles.habitsTitleWrap}>
                  <span className={styles.habitsIcon} aria-hidden>
                    <CreditCard size={16} strokeWidth={2} />
                  </span>
                  <div>
                    <h2 className={styles.cardTitle}>Subscriptions &amp; renewals</h2>
                    <p className={styles.habitsSub}>
                      {renewalSpend.activeCount} priced {renewalSpend.activeCount === 1 ? 'renewal' : 'renewals'}
                    </p>
                  </div>
                </div>
              </div>

              <div className={styles.spendTotals}>
                {renewalSpend.totalsByCurrency.map(total => (
                  <div key={total.currency} className={styles.spendRow}>
                    <span className={`serif ${styles.spendMain}`}>
                      {formatMetricValue(Math.round(total.monthly), total.currency)}
                      <span className={styles.spendUnit}> /mo</span>
                    </span>
                    <span className={styles.spendAnnual}>
                      {formatMetricValue(Math.round(total.yearly), total.currency)} /yr
                    </span>
                  </div>
                ))}
              </div>

              <div className={styles.spendList}>
                {renewalSpend.items.slice(0, 4).map(item => (
                  <Link key={item.id} href={`/tracker/${item.id}`} className={styles.spendItemRow}>
                    <div className={styles.spendItemText}>
                      <span className={styles.spendItemTitle}>{item.title}</span>
                      <span className={styles.spendItemSub}>
                        {item.cadenceLabel}
                        {item.nextDueAt ? ` · Due ${formatDate(item.nextDueAt)}` : ''}
                      </span>
                    </div>
                    <span className={styles.spendItemAmount}>
                      {formatMetricValue(item.amount, item.currency)}
                      <ChevronRight size={14} aria-hidden />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {!enough ? (
            <div className={styles.empty}>
              <p>Not enough data yet</p>
              <span>Add at least five saves to your library to see charts here.</span>
            </div>
          ) : (
            <div className={styles.grid}>
              <section className={styles.card}>
                <h2 className={styles.cardTitle}>Saves by type</h2>
                <div className={styles.chartBox}>
                  <ResponsiveContainer width="100%" height={240}>
                    <PieChart>
                      <Pie
                        data={typeRows}
                        dataKey="count"
                        nameKey="label"
                        innerRadius={56}
                        outerRadius={88}
                        paddingAngle={2}
                      >
                        {typeRows.map((row, index) => (
                          <Cell key={row.type} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className={styles.legend}>
                  {typeRows.map((row, index) => (
                    <li key={row.type}>
                      <span
                        className={styles.legendDot}
                        style={{ background: CHART_COLORS[index % CHART_COLORS.length] }}
                      />
                      {row.label} · {row.count}
                    </li>
                  ))}
                </ul>
              </section>

              <section className={styles.card}>
                <h2 className={styles.cardTitle}>Activity · last 6 months</h2>
                <div className={styles.chartBox}>
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={monthRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8e6e0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#c0613c" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <section className={`${styles.card} ${styles.cardWide}`}>
                <h2 className={styles.cardTitle}>Top tags</h2>
                {tagRows.length === 0 ? (
                  <p className={styles.muted}>No tags yet.</p>
                ) : (
                  <>
                    <div className={styles.chartBox}>
                      <ResponsiveContainer width="100%" height={Math.max(180, tagRows.length * 34)}>
                        <BarChart data={tagRows} layout="vertical" margin={{ left: 8, right: 16 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e8e6e0" horizontal={false} />
                          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                          <YAxis
                            type="category"
                            dataKey="tag"
                            width={90}
                            tick={{ fontSize: 12 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip />
                          <Bar dataKey="count" fill="#c0613c" radius={[0, 6, 6, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className={styles.tagPills}>
                      {tagRows.map(row => (
                        <Link
                          key={row.tag}
                          href={`/search?q=${encodeURIComponent(row.tag)}`}
                          className={styles.tagPill}
                        >
                          <span>#{row.tag}</span>
                          <span className={styles.tagPillCount}>{row.count}</span>
                        </Link>
                      ))}
                    </div>
                  </>
                )}
              </section>

              {collectionRows.length > 0 ? (
                <section className={`${styles.card} ${styles.cardWide}`}>
                  <h2 className={styles.cardTitle}>Top collections</h2>
                  <div className={styles.colList}>
                    {collectionRows.map(col => {
                      const pct = Math.max(8, Math.round((col.count / maxCollectionCount) * 100))
                      return (
                        <Link key={col.id} href={`/collections/${col.id}`} className={styles.colRow}>
                          <span className={styles.colIcon} aria-hidden>
                            <Folder size={16} strokeWidth={1.85} />
                          </span>
                          <div className={styles.colBody}>
                            <div className={styles.colHead}>
                              <span className={styles.colName}>{col.name}</span>
                              <span className={styles.colCount}>
                                {col.count} {col.count === 1 ? 'item' : 'items'}
                                <ChevronRight size={14} aria-hidden />
                              </span>
                            </div>
                            <div className={styles.colTrack}>
                              <div className={styles.colFill} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        </Link>
                      )
                    })}
                  </div>
                </section>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {daily.ready ? (
        <StreakModal
          open={streakOpen}
          state={daily.state}
          openReminderCount={daily.dayReminders.length}
          onClose={() => setStreakOpen(false)}
          onActivateFreezeToday={() => void daily.activateFreezeToday()}
          onCancelFreezeToday={() => void daily.cancelFreezeToday()}
        />
      ) : null}
    </AppShell>
  )
}
