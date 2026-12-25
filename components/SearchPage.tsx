'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import AppShell from '@/components/AppShell'
import AskTroveCard from '@/components/AskTroveCard'
import CollectionCard from '@/components/CollectionCard'
import DemoBanner from '@/components/DemoBanner'
import TroveLoader from '@/components/TroveLoader'
import SaveList from '@/components/SaveList'
import { askTroveWeb } from '@/lib/aiSuggest'
import {
  extractAskSearchTerms,
  hasStrongAskLocalMatches,
  looksLikeQuestion,
  questionMentionsTrackerIntent,
  rankAskCandidates,
  type AskTroveResult,
} from '@/lib/askTroveCore'
import { attachSaveCounts } from '@/lib/collections'
import { fetchCloudLibrarySavesPage } from '@/lib/library'
import { createClient } from '@/lib/supabase/client'
import {
  searchCloudCollections,
  searchCloudSaves,
  searchLocalCollections,
  searchLocalSaves,
} from '@/lib/search'
import { classifyLinkSource } from '@/lib/linkSource'
import { useLibrarySaves } from '@/lib/useLibrarySaves'
import {
  getPinnedSearches,
  isPinnedSearch,
  pinSearch,
  unpinSearch,
  type PinnedSearch,
} from '@/lib/pinnedSearches'
import type { SaveType } from '@/lib/types'
import styles from './SearchPage.module.css'

type SearchFilter = 'all' | 'reminders' | SaveType | 'github' | 'docs'

const SEARCH_FILTERS: { id: SearchFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'reminders', label: 'Reminders' },
  { id: 'tracker', label: 'Trackers' },
  { id: 'link', label: 'Links' },
  { id: 'github', label: 'GitHub' },
  { id: 'docs', label: 'Docs' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
  { id: 'note', label: 'Notes' },
]

function matchesSearchFilter(save: { type: string; url?: string; tags?: string[] }, filter: SearchFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'github' || filter === 'docs') return classifyLinkSource(save.url) === filter
  if (filter === 'reminders') return !!save.tags?.includes('reminder') || save.type === 'tracker'
  return save.type === filter
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [value, delayMs])
  return debounced
}

export default function SearchPage() {
  const { loading: sessionLoading, error: sessionError, saves, collections, mode, importFileName, firstName } =
    useLibrarySaves()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<SearchFilter>('all')
  const [userId, setUserId] = useState<string | null>(null)
  const [pinned, setPinned] = useState<PinnedSearch[]>([])
  const debouncedQuery = useDebouncedValue(query, 250)

  useEffect(() => {
    if (mode !== 'cloud') {
      setUserId(null)
      setPinned(getPinnedSearches(null))
      return
    }
    void createClient().auth.getUser().then(({ data }) => {
      const id = data.user?.id ?? null
      setUserId(id)
      setPinned(getPinnedSearches(id))
    })
  }, [mode])

  useEffect(() => {
    const paramQ = new URLSearchParams(window.location.search).get('q')?.trim()
    if (paramQ) setQuery(paramQ)
  }, [])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [results, setResults] = useState<{ saves: typeof saves; collections: typeof collections }>({
    saves: [],
    collections: [],
  })
  const [askLoading, setAskLoading] = useState(false)
  const [askResult, setAskResult] = useState<AskTroveResult | null>(null)
  const [askError, setAskError] = useState('')
  const askRequestRef = useRef(0)

  useEffect(() => {
    askRequestRef.current += 1
    setAskLoading(false)
    setAskResult(null)
    setAskError('')
  }, [query])

  useEffect(() => {
    const q = debouncedQuery.trim()
    if (!q) {
      setResults({ saves: [], collections: [] })
      setSearchError('')
      setSearchLoading(false)
      return
    }

    if (sessionLoading) return

    let cancelled = false

    async function runSearch() {
      setSearchLoading(true)
      setSearchError('')

      try {
        if (mode === 'cloud') {
          const supabase = createClient()
          const [saveResults, collectionResults] = await Promise.all([
            searchCloudSaves(supabase, q, 'global'),
            searchCloudCollections(supabase, q),
          ])
          if (!cancelled) {
            setResults({
              saves: saveResults,
              collections: attachSaveCounts(collectionResults, saveResults),
            })
          }
        } else {
          if (!cancelled) {
            setResults({
              saves: searchLocalSaves(saves, q, 'global'),
              collections: attachSaveCounts(
                searchLocalCollections(collections, q),
                saves,
              ),
            })
          }
        }
      } catch (e) {
        if (!cancelled) {
          setSearchError(e instanceof Error ? e.message : 'Search failed.')
          setResults({ saves: [], collections: [] })
        }
      } finally {
        if (!cancelled) setSearchLoading(false)
      }
    }

    runSearch()
    return () => {
      cancelled = true
    }
  }, [debouncedQuery, sessionLoading, mode, saves, collections])

  const hasQuery = query.trim().length > 0
  const visibleSaves = results.saves.filter(save => matchesSearchFilter(save, filter))
  const showEmpty = hasQuery && !searchLoading && !searchError
    && visibleSaves.length === 0 && results.collections.length === 0
  const currentPin: PinnedSearch = { query: query.trim(), filter }
  const currentPinned = isPinnedSearch(pinned, currentPin)

  const applyPinned = (pin: PinnedSearch) => {
    setQuery(pin.query)
    setFilter((SEARCH_FILTERS.some(item => item.id === pin.filter) ? pin.filter : 'all') as SearchFilter)
  }

  const togglePin = () => {
    if (!query.trim()) return
    setPinned(currentPinned ? unpinSearch(userId, currentPin) : pinSearch(userId, currentPin))
  }

  const dismissAsk = () => {
    askRequestRef.current += 1
    setAskLoading(false)
    setAskResult(null)
    setAskError('')
  }

  const handleAsk = async () => {
    const q = query.trim()
    if (!q) return
    const reqId = ++askRequestRef.current
    setAskLoading(true)
    setAskError('')
    setAskResult(null)
    try {
      const terms = extractAskSearchTerms(q)
      const wantsTracker = questionMentionsTrackerIntent(q)

      let userId: string | null = null
      let candidates: typeof saves = []
      const localSeed = [...results.saves, ...saves]

      if (mode === 'cloud') {
        const supabase = createClient()
        if (hasStrongAskLocalMatches(localSeed, q)) {
          const { data: { user } } = await supabase.auth.getUser()
          userId = user?.id ?? null
          candidates = rankAskCandidates(localSeed, q, 8)
        } else {
          const primaryTerm =
            [...terms].sort((a, b) => b.length - a.length)[0] ?? q
          const needTrackerPage =
            wantsTracker && !localSeed.some(s => s.type === 'tracker')
          const [{ data: { user } }, termHits, trackerPage] = await Promise.all([
            supabase.auth.getUser(),
            searchCloudSaves(supabase, primaryTerm, 'global').catch(() => []),
            needTrackerPage
              ? fetchCloudLibrarySavesPage(supabase, 0, 60, 'tracker').catch(() => null)
              : Promise.resolve(null),
          ])
          userId = user?.id ?? null
          const seen = new Set<string>()
          const merged = [
            ...localSeed,
            ...termHits,
            ...(trackerPage?.saves ?? []),
          ].filter(s => {
            if (!s?.id || seen.has(s.id)) return false
            seen.add(s.id)
            return true
          })
          candidates = rankAskCandidates(merged, q, 8)
        }
      } else {
        candidates = rankAskCandidates(localSeed, q, 8)
      }

      const res = await askTroveWeb(q, candidates, userId)
      if (reqId !== askRequestRef.current) return
      setAskResult(res)
    } catch (e) {
      if (reqId !== askRequestRef.current) return
      setAskError(e instanceof Error ? e.message : 'Could not ask Trove right now.')
    } finally {
      if (reqId === askRequestRef.current) setAskLoading(false)
    }
  }

  const hint = useMemo(() => {
    if (mode === 'demo') return 'Search within the demo library'
    if (mode === 'import') return 'Search within your imported file'
    return 'Search your Trove Cloud library'
  }, [mode])

  return (
    <AppShell mode={mode} importFileName={importFileName}>
      {mode === 'demo' ? <DemoBanner /> : null}

      <h1 className={`serif ${styles.title}`}>Search</h1>
      <p className={styles.subtitle}>{hint}</p>

      <label className={styles.searchBox}>
        <span className={styles.searchIcon} aria-hidden>⌕</span>
        <input
          type="search"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search saves, tags, collections…"
          autoFocus
        />
        <span className={styles.shortcut}>Ctrl+K</span>
      </label>

      <div className={styles.chipRow}>
        {SEARCH_FILTERS.map(item => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? styles.chipOn : styles.chip}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {hasQuery ? (
        <button type="button" className={styles.pinBtn} onClick={togglePin}>
          {currentPinned ? 'Unpin search' : 'Pin search'}
        </button>
      ) : null}

      {!hasQuery && pinned.length > 0 ? (
        <div className={styles.pinList}>
          <p className={styles.pinLabel}>Pinned</p>
          <div className={styles.chipRow}>
            {pinned.map(pin => (
              <span key={`${pin.query}-${pin.filter}`} className={styles.pinChip}>
                <button type="button" className={styles.chip} onClick={() => applyPinned(pin)}>
                  {pin.filter === 'all' ? pin.query : `${pin.query} · ${pin.filter}`}
                </button>
                <button
                  type="button"
                  className={styles.unpin}
                  aria-label={`Unpin ${pin.query}`}
                  onClick={() => setPinned(unpinSearch(userId, pin))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {sessionError ? <p className={styles.error}>{sessionError}</p> : null}
      {searchError ? <p className={styles.error}>{searchError}</p> : null}

      {hasQuery ? (
        <AskTroveCard
          query={query.trim()}
          emphasized={looksLikeQuestion(query)}
          loading={askLoading}
          result={askResult}
          error={askError}
          onAsk={() => void handleAsk()}
          onDismiss={dismissAsk}
        />
      ) : null}

      {searchLoading ? <TroveLoader compact label="Searching…" /> : null}

      {showEmpty ? (
        <div className={styles.empty}>
          <p>No matches for &ldquo;{query.trim()}&rdquo;</p>
          <span>Try a tag, title keyword, or collection name.</span>
        </div>
      ) : null}

      {!searchLoading && results.collections.length > 0 ? (
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <h2>Collections</h2>
            <span>{results.collections.length}</span>
          </div>
          <div className={styles.card}>
            {results.collections.map(collection => (
              <CollectionCard key={collection.id} collection={collection} />
            ))}
          </div>
        </section>
      ) : null}

      {!searchLoading && visibleSaves.length > 0 ? (
        <section className={styles.section}>
          <SaveList saves={visibleSaves} />
        </section>
      ) : null}

      {!hasQuery && pinned.length === 0 ? (
        <p className={styles.prompt}>Type to search titles, tags, notes, and collection names.</p>
      ) : null}
    </AppShell>
  )
}
