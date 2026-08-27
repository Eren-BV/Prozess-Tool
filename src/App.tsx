import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import type { Permissions } from './types/process'
import { AppStoreProvider, useAppStore } from './hooks/useAppStore'
import { usePermissions } from './hooks/usePermissions'
import { useAuth } from './hooks/useAuth'
import { AuthGate } from './components/AuthGate'
import { computeInstanceView } from './lib/engine/runtime'
import { isAutomaticKind } from './lib/nodeKinds'
import { HomeOverview } from './components/HomeOverview'
import { ProcessList } from './components/ProcessList'
import { ProcessEditor } from './components/ProcessEditor'
import { InstanceList } from './components/InstanceList'
import { InstanceDetail } from './components/InstanceDetail'
import { ProjectDetail } from './components/ProjectDetail'
import { GlobalSearch } from './components/GlobalSearch'
import { TaskList } from './components/TaskList'
import { ChecklistLibrary } from './components/ChecklistLibrary'
import { ContactManager } from './components/ContactManager'
import { PeoplePage } from './components/PeoplePage'
import { AnalyticsPage } from './components/AnalyticsPage'
import { AssistantPage } from './components/AssistantPage'
import { NotificationCenter, ThemeToggle } from './components/NotificationCenter'
import { CreateProjectDialog } from './components/CreateProjectDialog'
import { StammdatenPage } from './components/StammdatenPage'
import type { StammdatenTab } from './components/StammdatenPage'
import { ReportProblemLauncher } from './components/ReportProblemLauncher'

/**
 * Ansichtszustand statt Router: die Demo läuft als eingebettete Anwendung auf der
 * Website, eine eigene URL-Struktur würde dort mehr Probleme schaffen als lösen.
 */
type View =
  | { kind: 'uebersicht' }
  | { kind: 'prozesse' }
  | { kind: 'editor'; templateId: string }
  | { kind: 'projekte' }
  | { kind: 'instanz'; instanceId: string }
  | { kind: 'projekt'; projectId: string }
  | { kind: 'aufgaben' }
  | { kind: 'checklisten' }
  | { kind: 'kontakte' }
  | { kind: 'rollen' }
  | { kind: 'auswertungen' }
  | { kind: 'assistent' }
  | { kind: 'stammdaten'; tab: StammdatenTab }

type NavKey =
  | 'uebersicht'
  | 'prozesse'
  | 'projekte'
  | 'aufgaben'
  | 'checklisten'
  | 'kontakte'
  | 'rollen'
  | 'auswertungen'
  | 'assistent'
  | 'stammdaten'
  | 'problem-melden'

const NAV: { key: NavKey; label: string; icon: string; can: (p: Permissions) => boolean }[] = [
  { key: 'uebersicht', label: 'Übersicht', icon: 'M4 12l8-8 8 8M6 10v9h5v-5h2v5h5v-9', can: (p) => p.modulUebersicht },
  { key: 'prozesse', label: 'Prozesse', icon: 'M4 6h16M4 12h16M4 18h10', can: (p) => p.modulProzesse },
  { key: 'projekte', label: 'Projekte', icon: 'M12 2a10 10 0 1 0 10 10M12 6v6l4 2', can: (p) => p.modulProjekte },
  {
    key: 'aufgaben',
    label: 'Aufgaben',
    icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    can: (p) => p.modulAufgaben,
  },
  {
    key: 'checklisten',
    label: 'Checklisten',
    icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    can: (p) => p.modulChecklisten,
  },
  {
    key: 'kontakte',
    label: 'Kontakte',
    icon: 'M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M17 3.13a4 4 0 0 1 0 7.75',
    can: (p) => p.kontakteSichtbarkeit !== 'keine',
  },
  {
    key: 'rollen',
    label: 'Rollen & Benutzer',
    icon: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8M23 21v-2a4 4 0 0 0-3-3.87',
    can: (p) => p.modulRollenBenutzer,
  },
  {
    key: 'stammdaten',
    label: 'Stammdaten',
    icon: 'M12 2 2 7l10 5 10-5-10-5ZM2 17l10 5 10-5M2 12l10 5 10-5',
    can: (p) => p.modulStammdaten,
  },
  {
    key: 'auswertungen',
    label: 'Auswertungen',
    icon: 'M3 3v18h18M7 15l4-5 3 3 5-7',
    can: (p) => p.auswertungenSehen,
  },
  {
    key: 'assistent',
    label: 'KI-Assistent',
    icon: 'M12 2a5 5 0 0 0-5 5v2a5 5 0 0 0 10 0V7a5 5 0 0 0-5-5ZM7 20a5 5 0 0 1 5-5 5 5 0 0 1 5 5',
    can: (p) => p.auswertungenSehen,
  },
  {
    key: 'problem-melden',
    label: 'Problem melden',
    icon: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0ZM12 9v4M12 17h.01',
    can: (p) => p.modulAufgaben,
  },
]

const STAMMDATEN_FLYOUT_ITEMS: { tab: StammdatenTab; label: string }[] = [
  { tab: 'prozessgruppen', label: 'Prozessgruppen' },
  { tab: 'projektarten', label: 'Projektarten' },
  { tab: 'projektstatus', label: 'Projektstatus-Regeln' },
  { tab: 'systeme', label: 'Systeme' },
]

export default function App() {
  return (
    <AuthGate>
      <AppStoreProvider>
        <Shell />
      </AppStoreProvider>
    </AuthGate>
  )
}

function Shell() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [view, setView] = useState<View>({ kind: 'uebersicht' })
  const [startTemplateId, setStartTemplateId] = useState<string | null>(null)
  const [stammdatenMenuOpen, setStammdatenMenuOpen] = useState(false)
  const [reportingProblem, setReportingProblem] = useState(false)

  const visibleNav = useMemo(() => NAV.filter((item) => item.can(can)), [can])

  // Wechselt der "angemeldete" Benutzer und der aktuelle Bereich wird dadurch
  // unzugänglich, zurück zur Übersicht statt eine gesperrte Seite stehen zu lassen.
  useEffect(() => {
    const activeKey =
      view.kind === 'editor' ? 'prozesse' : view.kind === 'instanz' || view.kind === 'projekt' ? 'projekte' : view.kind
    const entry = NAV.find((n) => n.key === activeKey)
    if (entry && !entry.can(can)) setView({ kind: 'uebersicht' })
  }, [can, view.kind])

  // Kennzahlen für die Navigation: offene und überfällige Aufgaben über alle Projekte.
  const counts = useMemo(() => {
    let open = 0
    let overdue = 0
    store.data.instances
      .filter((i) => i.status === 'aktiv')
      .forEach((instance) => {
        const instanceView = computeInstanceView(instance)
        instanceView.active.forEach((step) => {
          if (isAutomaticKind(step.node.kind)) return
          open++
          if (step.overdue) overdue++
        })
      })
    return {
      open,
      overdue,
      running: store.data.instances.filter((i) => i.status === 'aktiv').length,
    }
  }, [store.data.instances])

  const activeNav: NavKey =
    view.kind === 'editor' ? 'prozesse' : view.kind === 'instanz' || view.kind === 'projekt' ? 'projekte' : view.kind

  const startTemplate = store.data.templates.find((t) => t.id === startTemplateId)

  return (
    <div className="flex h-full">
      <nav className="flex w-[228px] shrink-0 flex-col border-r border-line bg-surface">
        <div className="border-b border-line px-4 py-4">
          <p className="text-sm font-semibold tracking-tight">BuildVision</p>
          <p className="mt-0.5 text-[11px] text-ink-faint">Unternehmer-Zentrale</p>
        </div>

        <ul className="flex-1 space-y-0.5 p-2.5">
          {visibleNav.map((item) => {
            const badge = item.key === 'aufgaben' ? counts.open : item.key === 'projekte' ? counts.running : 0
            const alert = item.key === 'aufgaben' && counts.overdue > 0
            const isStammdaten = item.key === 'stammdaten'

            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => {
                    if (item.key === 'stammdaten') {
                      setStammdatenMenuOpen((v) => !v)
                      return
                    }
                    if (item.key === 'problem-melden') {
                      setReportingProblem(true)
                      return
                    }
                    setView({ kind: item.key } as View)
                  }}
                  className={clsx(
                    'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition',
                    activeNav === item.key
                      ? 'bg-surface-3 font-medium text-ink'
                      : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                  )}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="shrink-0"
                  >
                    <path d={item.icon} />
                  </svg>
                  <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                  {isStammdaten && (
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className={clsx('shrink-0 transition-transform', stammdatenMenuOpen && 'rotate-180')}
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  )}
                  {badge > 0 && (
                    <span
                      className={clsx(
                        'shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                        alert ? 'bg-red-500/20 text-red-600 dark:text-red-300' : 'bg-surface-3 text-ink-faint',
                      )}
                    >
                      {badge}
                    </span>
                  )}
                </button>

                {isStammdaten && stammdatenMenuOpen && (
                  <ul className="mt-0.5 ml-3.5 space-y-0.5 border-l border-line-soft pl-3.5">
                    {STAMMDATEN_FLYOUT_ITEMS.map((entry) => (
                      <li key={entry.tab}>
                        <button
                          type="button"
                          onClick={() => setView({ kind: 'stammdaten', tab: entry.tab })}
                          className={clsx(
                            'block w-full rounded-lg px-2.5 py-1.5 text-left text-xs transition',
                            view.kind === 'stammdaten' && view.tab === entry.tab
                              ? 'bg-surface-3 font-medium text-ink'
                              : 'text-ink-faint hover:bg-surface-2 hover:text-ink',
                          )}
                        >
                          {entry.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>

        <div className="space-y-2 border-t border-line p-3">
          <ThemeToggle />
          <p className="text-[10px] leading-relaxed text-ink-faint">Alle Daten sind live über Ihr Konto synchronisiert.</p>
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end gap-2 border-b border-line px-5 py-2">
          <GlobalSearch
            onOpenInstance={(instanceId) => setView({ kind: 'instanz', instanceId })}
            onOpenProject={(projectId) => setView({ kind: 'projekt', projectId })}
            onOpenTemplate={(templateId) => setView({ kind: 'editor', templateId })}
            onOpenContacts={() => setView({ kind: 'kontakte' })}
            onOpenChecklisten={() => setView({ kind: 'checklisten' })}
            onOpenRollen={() => setView({ kind: 'rollen' })}
          />
          <AccountBar />
          {counts.overdue > 0 && (
            <button
              type="button"
              onClick={() => setView({ kind: 'aufgaben' })}
              className="rounded-lg bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-600 transition hover:bg-red-500/20 dark:text-red-300"
            >
              {counts.overdue} überfällig
            </button>
          )}
          <NotificationCenter onOpenInstance={(id) => setView({ kind: 'instanz', instanceId: id })} />
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          {view.kind === 'uebersicht' && (
            <HomeOverview
              onOpenTemplate={(templateId) => setView({ kind: 'editor', templateId })}
              onOpenInstance={(instanceId) => setView({ kind: 'instanz', instanceId })}
              onOpenTasks={() => setView({ kind: 'aufgaben' })}
              onOpenProject={(projectId) => setView({ kind: 'projekt', projectId })}
            />
          )}

          {view.kind === 'prozesse' && (
            <ProcessList
              onOpen={(templateId) => setView({ kind: 'editor', templateId })}
              onOpenInstance={(instanceId) => setView({ kind: 'instanz', instanceId })}
            />
          )}

          {view.kind === 'editor' && (
            <ProcessEditor
              templateId={view.templateId}
              onBack={() => setView({ kind: 'prozesse' })}
              onStart={(templateId) => setStartTemplateId(templateId)}
              onOpenTemplate={(templateId) => setView({ kind: 'editor', templateId })}
            />
          )}

          {view.kind === 'projekte' && (
            <InstanceList
              onOpen={(instanceId) => setView({ kind: 'instanz', instanceId })}
              onOpenProject={(projectId) => setView({ kind: 'projekt', projectId })}
            />
          )}

          {view.kind === 'instanz' && (
            <InstanceDetail
              instanceId={view.instanceId}
              onBack={() => setView({ kind: 'projekte' })}
              onOpenProject={(projectId) => setView({ kind: 'projekt', projectId })}
            />
          )}

          {view.kind === 'projekt' && (
            <ProjectDetail
              projectId={view.projectId}
              onBack={() => setView({ kind: 'projekte' })}
              onOpenInstance={(instanceId) => setView({ kind: 'instanz', instanceId })}
            />
          )}

          {view.kind === 'aufgaben' && (
            <TaskList onOpenInstance={(instanceId) => setView({ kind: 'instanz', instanceId })} />
          )}

          {view.kind === 'checklisten' && <ChecklistLibrary />}

          {view.kind === 'kontakte' && (
            <ContactManager onOpenProject={(instanceId) => setView({ kind: 'instanz', instanceId })} />
          )}

          {view.kind === 'rollen' && <PeoplePage onOpenProject={(projectId) => setView({ kind: 'projekt', projectId })} />}

          {view.kind === 'auswertungen' && <AnalyticsPage onOpenPeople={() => setView({ kind: 'rollen' })} />}

          {view.kind === 'assistent' && <AssistantPage />}

          {view.kind === 'stammdaten' && (
            <StammdatenPage tab={view.tab} onTabChange={(tab) => setView({ kind: 'stammdaten', tab })} />
          )}
        </main>
      </div>

      {startTemplate && (
        <CreateProjectDialog
          template={startTemplate}
          onClose={() => setStartTemplateId(null)}
          onCreated={(instanceId) => {
            setStartTemplateId(null)
            setView({ kind: 'instanz', instanceId })
          }}
        />
      )}

      {reportingProblem && (
        <ReportProblemLauncher
          onClose={() => setReportingProblem(false)}
          onCreated={(instanceId) => {
            setReportingProblem(false)
            setView({ kind: 'instanz', instanceId })
          }}
        />
      )}
    </div>
  )
}

/** Wer angemeldet ist (echte Anmeldung seit Paket 6a) + Organisation + Abmelden. */
function AccountBar() {
  const store = useAppStore()
  const auth = useAuth()
  const currentUser = store.data.users.find((u) => u.id === store.data.currentUserId)

  return (
    <div className="flex items-center gap-2 text-xs text-ink-faint">
      <span className="hidden text-ink-soft sm:inline">
        {currentUser?.name ?? '…'} <span className="text-ink-faint">· {store.organization.name}</span>
      </span>
      <button
        type="button"
        onClick={() => auth.signOut()}
        className="rounded-lg px-2 py-1 transition hover:bg-surface-3 hover:text-ink"
      >
        Abmelden
      </button>
    </div>
  )
}
