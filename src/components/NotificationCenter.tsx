import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { useTheme } from '../hooks/useTheme'
import { formatRelative } from '../lib/format'
import { categoryOf, isRelevantForUser, NOTIFICATION_CATEGORY_LABEL, NOTIFICATION_CATEGORY_ORDER } from '../lib/notifications'
import { Button } from './ui'

const TRIGGER_STYLE = {
  start: 'bg-brand',
  abschluss: 'bg-emerald-400',
  ueberfaellig: 'bg-red-400',
  blockiert: 'bg-amber-400',
  erwaehnung: 'bg-purple-400',
  automatisierung: 'bg-teal-400',
} as const

/** Benachrichtigungszentrale (Konzept "Benachrichtigungszentrale"): nach Dringlichkeit gruppiert statt einer flachen Liste. */
export function NotificationCenter({ onOpenInstance }: { onOpenInstance: (id: string) => void }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<'meine' | 'unternehmen'>('meine')
  const currentUser = store.data.users.find((u) => u.id === store.data.currentUserId)
  const canSeeCompanyWide = can.fremdeAufgabenSehen || can.auswertungenSehen

  const visible = useMemo(() => {
    const base = scope === 'unternehmen' && canSeeCompanyWide ? store.data.notifications : store.data.notifications.filter((n) => isRelevantForUser(n, currentUser) && (!n.userId || n.userId === currentUser?.id))
    return base
  }, [store.data.notifications, scope, canSeeCompanyWide, currentUser])

  const grouped = useMemo(() => {
    const map = new Map<string, typeof visible>()
    visible.forEach((n) => {
      const cat = categoryOf(n)
      map.set(cat, [...(map.get(cat) ?? []), n])
    })
    return NOTIFICATION_CATEGORY_ORDER.filter((c) => (map.get(c)?.length ?? 0) > 0).map((c) => [c, map.get(c)!] as const)
  }, [visible])

  const unread = visible.filter((n) => !n.read).length

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-lg px-2.5 py-2 text-ink-soft transition hover:bg-surface-3 hover:text-ink"
        title="Benachrichtigungen"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-brand text-[9px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-40 mt-2 w-[360px] overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
            <header className="border-b border-line px-4 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Meine Benachrichtigungen</span>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={() => store.markAllNotificationsRead()}
                    className="text-[11px] text-ink-faint transition hover:text-ink"
                  >
                    Alle gelesen
                  </button>
                )}
              </div>
              {canSeeCompanyWide && (
                <div className="mt-2 flex rounded-lg bg-surface-2 p-0.5">
                  {(['meine', 'unternehmen'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setScope(s)}
                      className={clsx(
                        'flex-1 rounded-md px-2 py-1 text-[11px] font-medium transition',
                        scope === s ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
                      )}
                    >
                      {s === 'meine' ? 'Meine' : 'Unternehmen anzeigen'}
                    </button>
                  ))}
                </div>
              )}
            </header>

            <div className="max-h-[400px] overflow-y-auto">
              {visible.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-ink-faint">Noch keine Meldungen.</p>
              ) : (
                grouped.map(([category, entries]) => (
                  <div key={category}>
                    <p className="border-b border-line-soft bg-surface-2 px-4 py-1 text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                      {NOTIFICATION_CATEGORY_LABEL[category]}
                    </p>
                    <ul>
                      {entries.slice(0, 20).map((entry) => (
                        <li key={entry.id}>
                          <button
                            type="button"
                            onClick={() => {
                              store.markNotificationRead(entry.id)
                              if (entry.instanceId) onOpenInstance(entry.instanceId)
                              setOpen(false)
                            }}
                            className={clsx(
                              'flex w-full gap-2.5 border-b border-line-soft px-4 py-2.5 text-left transition hover:bg-surface-2',
                              !entry.read && 'bg-brand/5',
                            )}
                          >
                            <span className={clsx('mt-1.5 size-1.5 shrink-0 rounded-full', TRIGGER_STYLE[entry.trigger])} />
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs leading-relaxed text-ink-soft">{entry.text}</span>
                              <span className="mt-0.5 block text-[10px] text-ink-faint">
                                {formatRelative(entry.createdAt)}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </div>

            <footer className="border-t border-line px-4 py-2">
              <p className="text-[10px] leading-relaxed text-ink-faint">
                Im MVP bleiben Meldungen in der Anwendung. E-Mail und weitere Kanäle folgen später.
              </p>
            </footer>
          </div>
        </>
      )}
    </div>
  )
}

/** Umschalter Hell/Dunkel - Auswahl bleibt über `useTheme` dauerhaft gespeichert. */
export function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const isDark = theme === 'dark'

  return (
    <button
      type="button"
      onClick={toggle}
      title={isDark ? 'Zu Hell wechseln' : 'Zu Dunkel wechseln'}
      className="flex w-full items-center justify-between gap-2 rounded-lg bg-surface-3 px-3 py-2 text-xs font-medium text-ink transition hover:bg-line"
    >
      <span className="flex items-center gap-2">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {isDark ? (
            <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" />
          ) : (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </>
          )}
        </svg>
        {isDark ? 'Dark Mode' : 'Light Mode'}
      </span>
      <span
        className={clsx(
          'relative h-4 w-7 shrink-0 rounded-full transition-colors',
          isDark ? 'bg-brand' : 'bg-line',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 size-3 rounded-full bg-white transition-transform',
            isDark ? 'translate-x-3.5' : 'translate-x-0.5',
          )}
        />
      </span>
    </button>
  )
}

export function ResetButton() {
  const store = useAppStore()
  const [confirming, setConfirming] = useState(false)

  if (!confirming) {
    return (
      <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => setConfirming(true)}>
        Demo zurücksetzen
      </Button>
    )
  }
  return (
    <div className="flex items-center gap-1.5">
      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
        Abbrechen
      </Button>
      <Button
        variant="danger"
        className="px-2 py-1 text-xs"
        onClick={() => {
          store.resetDemo()
          setConfirming(false)
        }}
      >
        Wirklich zurücksetzen
      </Button>
    </div>
  )
}
