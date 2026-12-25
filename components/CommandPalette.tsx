'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  BarChart3,
  Bookmark,
  CalendarCheck2,
  FileText,
  FolderOpen,
  Inbox,
  LayoutGrid,
  Plus,
  Search,
  Settings,
  Timer,
  X,
} from 'lucide-react'
import { fetchCloudCollections } from '@/lib/collections'
import { getDemoLibrary } from '@/lib/demo'
import { readImport } from '@/lib/importStore'
import { peekLibrarySessionCache } from '@/lib/libraryCache'
import { saveDetailHref } from '@/lib/saveDetailCore'
import { searchCloudSaves, searchLocalSaves } from '@/lib/search'
import { getImportSession, type SessionMode } from '@/lib/sessionMode'
import { createClient } from '@/lib/supabase/client'
import type { Collection, Save } from '@/lib/types'
import styles from './CommandPalette.module.css'

type PaletteItem = {
  id: string
  group: 'Actions' | 'Collections' | 'Saves'
  title: string
  subtitle?: string
  icon: 'quick-save' | 'tracker' | 'library' | 'collections' | 'today' | 'stats' | 'unsorted' | 'search' | 'settings' | 'folder' | 'note' | 'save'
  run: () => void
}

function renderIcon(kind: PaletteItem['icon']) {
  const props = { size: 16, strokeWidth: 1.85, 'aria-hidden': true as const }
  if (kind === 'quick-save') return <Plus {...props} />
  if (kind === 'tracker') return <Timer {...props} />
  if (kind === 'library') return <LayoutGrid {...props} />
  if (kind === 'collections') return <FolderOpen {...props} />
  if (kind === 'today') return <CalendarCheck2 {...props} />
  if (kind === 'stats') return <BarChart3 {...props} />
  if (kind === 'unsorted') return <Inbox {...props} />
  if (kind === 'search') return <Search {...props} />
  if (kind === 'settings') return <Settings {...props} />
  if (kind === 'folder') return <FolderOpen {...props} />
  if (kind === 'note') return <FileText {...props} />
  return <Bookmark {...props} />
}

export default function CommandPalette({ mode }: { mode: SessionMode }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [collections, setCollections] = useState<Collection[]>([])
  const [localPool, setLocalPool] = useState<Save[]>([])
  const [saveHits, setSaveHits] = useState<Save[]>([])
  const [searching, setSearching] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setSaveHits([])
    setActiveIndex(0)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen(prev => {
          if (prev) {
            setQuery('')
            setSaveHits([])
            setActiveIndex(0)
          }
          return !prev
        })
      }
    }
    const onOpenEvent = () => {
      setActiveIndex(0)
      setOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('trove:open-command-palette', onOpenEvent)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('trove:open-command-palette', onOpenEvent)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20)
    return () => window.clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const warmed = peekLibrarySessionCache()
    if (warmed?.collections.length) setCollections(warmed.collections)

    void (async () => {
      try {
        if (mode === 'demo') {
          const demo = getDemoLibrary()
          if (!cancelled) {
            setCollections(demo.collections)
            setLocalPool(demo.saves)
          }
          return
        }
        if (mode === 'import') {
          const session = getImportSession()
          if (session) {
            const rec = await readImport(session.id)
            if (rec && !cancelled) {
              setCollections(rec.collections)
              setLocalPool(rec.saves)
            }
          }
          return
        }
        const cols = await fetchCloudCollections(createClient())
        if (!cancelled) setCollections(cols)
      } catch {
        // non-fatal
      }
    })()

    return () => {
      cancelled = true
    }
  }, [open, mode])

  useEffect(() => {
    if (!open) return
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      setSaveHits([])
      setSearching(false)
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const hits =
            mode === 'cloud'
              ? await searchCloudSaves(createClient(), trimmed, 'global')
              : searchLocalSaves(localPool, trimmed, 'global')
          if (!cancelled) {
            setSaveHits(hits.filter(s => !s.is_vault).slice(0, 6))
          }
        } catch {
          if (!cancelled) setSaveHits([])
        } finally {
          if (!cancelled) setSearching(false)
        }
      })()
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [open, query, mode, localPool])

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase()
    const actions: PaletteItem[] = [
      ...(mode === 'cloud'
        ? [
            {
              id: 'act-save',
              group: 'Actions' as const,
              title: 'Quick Save link or note',
              subtitle: 'Save to Library or Unsorted',
              icon: 'quick-save' as const,
              run: () => {
                close()
                window.dispatchEvent(new Event('trove:open-quick-save'))
              },
            },
            {
              id: 'act-tracker',
              group: 'Actions' as const,
              title: 'New Tracker or Routine',
              subtitle: 'Schedule habit, subscription, or expiry',
              icon: 'tracker' as const,
              run: () => {
                close()
                window.dispatchEvent(new Event('trove:open-quick-tracker'))
              },
            },
          ]
        : []),
      {
        id: 'nav-library',
        group: 'Actions',
        title: 'Go to Library',
        icon: 'library',
        run: () => {
          close()
          router.push('/library')
        },
      },
      {
        id: 'nav-collections',
        group: 'Actions',
        title: 'Go to Collections',
        icon: 'collections',
        run: () => {
          close()
          router.push('/collections')
        },
      },
      {
        id: 'nav-today',
        group: 'Actions',
        title: 'Go to Today',
        subtitle: 'Daily tasks, streaks & routines',
        icon: 'today',
        run: () => {
          close()
          router.push('/today')
        },
      },
      {
        id: 'nav-stats',
        group: 'Actions',
        title: 'Go to Statistics',
        icon: 'stats',
        run: () => {
          close()
          router.push('/statistics')
        },
      },
      {
        id: 'nav-unsorted',
        group: 'Actions',
        title: 'Go to Unsorted',
        icon: 'unsorted',
        run: () => {
          close()
          router.push('/unsorted')
        },
      },
      {
        id: 'nav-search',
        group: 'Actions',
        title: 'Go to Search',
        icon: 'search',
        run: () => {
          close()
          router.push(query.trim() ? `/search?q=${encodeURIComponent(query.trim())}` : '/search')
        },
      },
      ...(mode === 'cloud'
        ? [
            {
              id: 'nav-settings',
              group: 'Actions' as const,
              title: 'Go to Settings',
              icon: 'settings' as const,
              run: () => {
                close()
                router.push('/settings')
              },
            },
          ]
        : []),
    ]

    const filteredActions = q
      ? actions.filter(
          a =>
            a.title.toLowerCase().includes(q) ||
            (a.subtitle?.toLowerCase().includes(q) ?? false),
        )
      : actions

    const matchedCols: PaletteItem[] = collections
      .filter(c => !c.is_vault && (!q || c.name.toLowerCase().includes(q)))
      .slice(0, 5)
      .map(c => ({
        id: `col-${c.id}`,
        group: 'Collections',
        title: c.name,
        subtitle: 'Collection',
        icon: 'folder',
        run: () => {
          close()
          router.push(`/collections/${c.id}`)
        },
      }))

    const matchedSaves: PaletteItem[] = saveHits.map(s => ({
      id: `save-${s.id}`,
      group: 'Saves',
      title: s.title || 'Untitled save',
      subtitle: s.is_inbox
        ? 'Unsorted'
        : s.type === 'tracker' ? 'Tracker' : s.url || s.description || s.type,
      icon: s.type === 'tracker' ? 'tracker' : s.type === 'note' ? 'note' : 'save',
      run: () => {
        close()
        router.push(saveDetailHref(s))
      },
    }))

    return [...filteredActions, ...matchedCols, ...matchedSaves]
  }, [query, mode, collections, saveHits, close, router])

  useEffect(() => {
    setActiveIndex(0)
  }, [items.length])

  if (!open) return null

  const grouped: { group: PaletteItem['group']; rows: { item: PaletteItem; index: number }[] }[] = []
  items.forEach((item, index) => {
    const existing = grouped.find(g => g.group === item.group)
    if (existing) existing.rows.push({ item, index })
    else grouped.push({ group: item.group, rows: [{ item, index }] })
  })

  return (
    <div className={styles.backdrop} onClick={close}>
      <div
        className={styles.dialog}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Quick command palette"
      >
        <div className={styles.searchBar}>
          <Search size={17} className={styles.searchIcon} aria-hidden />
          <input
            ref={inputRef}
            type="text"
            className={styles.input}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Jump to a page, collection, or save…"
            onKeyDown={e => {
              if (e.key === 'Escape') {
                e.preventDefault()
                close()
                return
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIndex(i => (items.length ? (i + 1) % items.length : 0))
                return
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIndex(i => (items.length ? (i - 1 + items.length) % items.length : 0))
                return
              }
              if (e.key === 'Enter' && items[activeIndex]) {
                e.preventDefault()
                items[activeIndex].run()
              }
            }}
          />
          <button
            type="button"
            className={styles.closeBtn}
            onClick={close}
            aria-label="Close palette"
          >
            <X size={16} />
          </button>
        </div>

        <div className={styles.results}>
          {items.length === 0 && !searching ? (
            <p className={styles.empty}>No matches for &ldquo;{query.trim()}&rdquo;</p>
          ) : (
            grouped.map(sec => (
              <div key={sec.group} className={styles.section}>
                <p className={styles.sectionTitle}>{sec.group}</p>
                {sec.rows.map(({ item, index }) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`${styles.row} ${index === activeIndex ? styles.rowActive : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={item.run}
                  >
                    <span className={styles.rowIcon}>{renderIcon(item.icon)}</span>
                    <span className={styles.rowBody}>
                      <span className={styles.rowTitle}>{item.title}</span>
                      {item.subtitle ? (
                        <span className={styles.rowSub}>{item.subtitle}</span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
            ))
          )}
          {searching ? <p className={styles.searching}>Searching saves…</p> : null}
        </div>
      </div>
    </div>
  )
}
