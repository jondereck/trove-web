'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  BarChart3,
  ChevronDown,
  FolderOpen,
  Inbox,
  LayoutGrid,
  Search,
} from 'lucide-react'
import CommandPalette from '@/components/CommandPalette'
import { createClient } from '@/lib/supabase/client'
import { signOutLocal } from '@/lib/auth/oauth'
import {
  clearDemoMode,
  clearImportSession,
  type SessionMode,
} from '@/lib/sessionMode'
import { downloadCurrentBackup } from '@/lib/backup/downloadBackup'
import { fetchSidebarProfile, type SidebarProfile } from '@/lib/profile'
import { useInboxCount } from '@/lib/useInboxCount'
import QuickSaveFab from '@/components/QuickSaveFab'
import ReminderSync from '@/components/ReminderSync'
import CloudRealtimeSync from '@/components/CloudRealtimeSync'
import TroveMark from '@/components/TroveMark'
import { BRAND } from '@/lib/branding'
import UserAvatar from '@/components/UserAvatar'
import SiteFooter from '@/components/SiteFooter'
import styles from './AppShell.module.css'

type NavItem = {
  label: string
  href: string
  icon: React.ReactNode
}

const NAV: NavItem[] = [
  { label: 'Library', href: '/library', icon: <LayoutGrid size={18} strokeWidth={1.75} /> },
  { label: 'Collections', href: '/collections', icon: <FolderOpen size={18} strokeWidth={1.75} /> },
  { label: 'Statistics', href: '/statistics', icon: <BarChart3 size={18} strokeWidth={1.75} /> },
  { label: 'Unsorted', href: '/unsorted', icon: <Inbox size={18} strokeWidth={1.75} /> },
]

type Props = {
  mode: SessionMode
  importFileName?: string
  children: React.ReactNode
}

const GUEST_PROFILE: SidebarProfile = { displayName: 'Guest', initials: 'G' }

export default function AppShell({ mode, importFileName, children }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const inboxBadge = useInboxCount(mode)
  const [profile, setProfile] = useState<SidebarProfile>(GUEST_PROFILE)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [backupBusy, setBackupBusy] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (mode !== 'cloud') {
      setProfile(GUEST_PROFILE)
      return
    }

    let cancelled = false
    const supabase = createClient()
    fetchSidebarProfile(supabase).then(next => {
      if (!cancelled) setProfile(next)
    })

    return () => {
      cancelled = true
    }
  }, [mode])

  useEffect(() => {
    if (!profileMenuOpen) return

    const handlePointerDown = (event: MouseEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) {
        setProfileMenuOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [profileMenuOpen])

  useEffect(() => {
    setProfileMenuOpen(false)
  }, [pathname])

  const isActive = (href: string) => {
    if (href === '/library') {
      return pathname === '/library' || pathname.startsWith('/library/') || pathname.startsWith('/tracker/')
    }
    if (href === '/collections') {
      return pathname === '/collections' || pathname.startsWith('/collections/')
    }
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  const signOut = async () => {
    clearDemoMode()
    await clearImportSession()
    if (mode === 'cloud') {
      await signOutLocal()
    }
    router.push('/')
    router.refresh()
  }

  return (
    <>
      <ReminderSync mode={mode} />
      <CloudRealtimeSync mode={mode} />
      <div className={styles.desktopOnly}>
        <div className={styles.shell}>
          <aside className={styles.sidebar}>
            <Link href="/library" className={styles.brand}>
              <TroveMark size={32} className={styles.brandIcon} />
              <span className={`serif ${styles.wordmark}`}>{BRAND.name}</span>
              <span className={styles.beta}>{BRAND.beta}</span>
            </Link>

            <button
              type="button"
              className={styles.cmdBtn}
              onClick={() => window.dispatchEvent(new Event('trove:open-command-palette'))}
            >
              <Search size={14} strokeWidth={2} aria-hidden />
              <span>Quick jump</span>
              <kbd className={styles.cmdKbd}>Ctrl K</kbd>
            </button>

            <nav className={styles.nav}>
              {NAV.map(item => (
                <Link
                  key={item.label}
                  href={item.href}
                  className={isActive(item.href) ? styles.navActive : styles.navLink}
                >
                  <span className={styles.navIcon}>{item.icon}</span>
                  {item.label}
                  {item.href === '/unsorted' && inboxBadge ? (
                    <span className={styles.navBadge}>{inboxBadge}</span>
                  ) : null}
                </Link>
              ))}
            </nav>

            <div className={styles.sidebarFoot}>
              {mode === 'import' && importFileName ? (
                <div className={styles.importChip}>
                  <span>{importFileName}</span>
                  <button type="button" onClick={async () => {
                    clearDemoMode()
                    await clearImportSession()
                    router.push('/')
                  }}>Clear</button>
                </div>
              ) : null}
              <div className={styles.profileWrap} ref={profileMenuRef}>
                <button
                  type="button"
                  className={`${styles.profileBtn} ${profileMenuOpen ? styles.profileBtnOpen : ''}`}
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setProfileMenuOpen(open => !open)}
                >
                  <UserAvatar
                    imageUrl={profile.avatarUrl}
                    initials={profile.initials}
                  />
                  <span className={styles.profileName}>{profile.displayName}</span>
                  <ChevronDown
                    size={16}
                    className={`${styles.profileChevron} ${profileMenuOpen ? styles.profileChevronOpen : ''}`}
                  />
                </button>

                {profileMenuOpen ? (
                  <div className={styles.profileMenu} role="menu">
                    <Link
                      href="/guide"
                      className={styles.profileMenuItem}
                      role="menuitem"
                      onClick={() => setProfileMenuOpen(false)}
                    >
                      Guide
                    </Link>
                    <button
                      type="button"
                      className={styles.profileMenuItem}
                      role="menuitem"
                      disabled={backupBusy}
                      onClick={() => {
                        setBackupBusy(true)
                        void downloadCurrentBackup()
                          .catch(error => {
                            window.alert(
                              error instanceof Error
                                ? error.message
                                : 'Could not download a backup.',
                            )
                          })
                          .finally(() => {
                            setBackupBusy(false)
                            setProfileMenuOpen(false)
                          })
                      }}
                    >
                      {backupBusy ? 'Preparing backup…' : 'Download backup'}
                    </button>
                    {mode === 'cloud' ? (
                      <Link
                        href="/settings"
                        className={styles.profileMenuItem}
                        role="menuitem"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        Settings
                      </Link>
                    ) : null}
                    {mode === 'import' ? (
                      <button
                        type="button"
                        className={styles.profileMenuItem}
                        role="menuitem"
                        onClick={async () => {
                          clearDemoMode()
                          await clearImportSession()
                          setProfileMenuOpen(false)
                          router.push('/')
                        }}
                      >
                        Clear import
                      </button>
                    ) : null}
                    {mode === 'demo' ? (
                      <Link
                        href="/"
                        className={styles.profileMenuItem}
                        role="menuitem"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        Sign in
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      className={`${styles.profileMenuItem} ${styles.profileMenuDanger}`}
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false)
                        void signOut()
                      }}
                    >
                      {mode === 'cloud' ? 'Sign out' : 'Back to home'}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </aside>

          <div className={styles.mainWrap}>
            {children}
            <SiteFooter />
            <QuickSaveFab mode={mode} />
          </div>
          <CommandPalette mode={mode} />
        </div>
      </div>
    </>
  )
}
