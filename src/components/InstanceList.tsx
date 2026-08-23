import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { InstanceStatus } from '../types/process'
import { computeInstanceView } from '../lib/engine/runtime'
import { formatDate, formatRelative } from '../lib/format'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { canSeeProject } from '../lib/permissions'
import { CreateProjectContainerDialog } from './CreateProjectContainerDialog'
import { Badge, Button, Card, EmptyState, ProgressBar, RoleBadge } from './ui'

const FILTERS: { key: InstanceStatus | 'alle'; label: string }[] = [
  { key: 'aktiv', label: 'Aktiv' },
  { key: 'geplant', label: 'Geplant' },
  { key: 'pausiert', label: 'Pausiert' },
  { key: 'abgeschlossen', label: 'Abgeschlossen' },
  { key: 'abgebrochen', label: 'Abgebrochen' },
  { key: 'alle', label: 'Alle' },
]

const STATUS_BADGE: Record<InstanceStatus, { label: string; className: string }> = {
  geplant: { label: 'Geplant', className: 'bg-surface-3 text-ink-soft' },
  aktiv: { label: 'Aktiv', className: 'bg-brand/15 text-brand' },
  pausiert: { label: 'Pausiert', className: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  abgeschlossen: { label: 'Abgeschlossen', className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  abgebrochen: { label: 'Abgebrochen', className: 'bg-surface-3 text-ink-faint' },
}

/** Alle Projekte - konkret gestartete (oder geplante) Fälle einer Prozessvorlage (Konzept §2). */
export function InstanceList({
  onOpen,
  onOpenProject,
}: {
  onOpen: (instanceId: string) => void
  onOpenProject?: (projectId: string) => void
}) {
  const store = useAppStore()
  const { can, currentUser } = usePermissions()
  const [filter, setFilter] = useState<InstanceStatus | 'alle'>('aktiv')
  const [createProjectOpen, setCreateProjectOpen] = useState(false)

  const rows = useMemo(
    () =>
      store.data.instances
        .filter((i) => filter === 'alle' || i.status === filter)
        .filter((i) => canSeeProject(i, currentUser, can))
        .map((instance) => ({ instance, view: computeInstanceView(instance) })),
    [store.data.instances, filter, can, currentUser],
  )

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold">Projekte</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Jeder konkrete Fall mit aktuellem Stand — ohne dass Sie jemanden fragen müssen.
        </p>
      </header>

      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-ink-faint uppercase">Bauvorhaben</h2>
          {can.prozesseStarten && (
            <Button variant="primary" onClick={() => setCreateProjectOpen(true)}>
              + Neues Bauvorhaben
            </Button>
          )}
        </div>
        {store.data.projects.length === 0 ? (
          <EmptyState
            title="Noch kein Bauvorhaben"
            detail="Ein Bauvorhaben bündelt mehrere Prozesse eines Kundenprojekts - mit Phasen, Dateiablage und Beteiligten an einem Ort."
            action={
              can.prozesseStarten ? (
                <Button variant="primary" onClick={() => setCreateProjectOpen(true)}>
                  + Neues Bauvorhaben
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {store.data.projects.map((project) => {
              const customer = store.data.contacts.find((c) => c.id === project.customerContactId)
              const processCount = store.data.instances.filter((i) => i.projectId === project.id).length
              return (
                <button key={project.id} type="button" onClick={() => onOpenProject?.(project.id)} className="text-left">
                  <Card className="h-full transition hover:border-line-soft">
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <h3 className="min-w-0 truncate text-sm font-semibold">{project.title}</h3>
                      <Badge className="shrink-0 bg-brand/15 text-brand">{STATUS_BADGE[project.status].label}</Badge>
                    </div>
                    <p className="text-xs text-ink-faint">
                      {customer ? customer.name : 'Kein Kunde hinterlegt'}
                      {' · '}
                      {processCount} {processCount === 1 ? 'Prozess' : 'Prozesse'}
                    </p>
                  </Card>
                </button>
              )
            })}
          </div>
        )}
      </section>

      <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Alle laufenden Prozesse</h2>
      <div className="mb-5 flex flex-wrap gap-1.5">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={clsx(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition',
              filter === item.key ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:bg-surface-2 hover:text-ink',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="Keine Projekte in dieser Ansicht"
          detail="Legen Sie aus einer Prozessvorlage ein neues Projekt an, um es hier zu verfolgen."
        />
      ) : (
        <div className="space-y-2.5">
          {rows.map(({ instance, view }) => {
            const next = view.active[0]
            const nextRole = store.data.roles.find((r) => r.id === next?.node.roleId)
            const badge = STATUS_BADGE[instance.status]
            const participantNames = (instance.participants ?? [])
              .map((p) => {
                const contact = store.data.contacts.find((c) => c.id === p.contactId)
                return contact ? `${p.label}: ${contact.name}` : undefined
              })
              .filter((s): s is string => Boolean(s))

            return (
              <article
                key={instance.id}
                className={clsx(
                  'rounded-xl border bg-surface p-4 transition hover:border-line-soft',
                  instance.status === 'aktiv' && view.overdue.length > 0 ? 'border-red-500/30' : 'border-line',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button type="button" onClick={() => onOpen(instance.id)} className="min-w-0 flex-1 text-left">
                    <h3 className="truncate text-sm font-semibold transition hover:text-brand">{instance.title}</h3>
                    <p className="mt-0.5 text-xs text-ink-faint">
                      {instance.snapshot.name}
                      {instance.plannedStart && <> · Beginn {formatDate(instance.plannedStart)}</>}
                      {instance.status !== 'geplant' && <> · angelegt {formatRelative(instance.startedAt)}</>}
                    </p>
                    {participantNames.length > 0 && (
                      <p className="mt-0.5 truncate text-[11px] text-ink-faint">{participantNames.join(' · ')}</p>
                    )}
                  </button>

                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {instance.projectId && onOpenProject && (
                      <button
                        type="button"
                        onClick={() => onOpenProject(instance.projectId!)}
                        className="rounded-md bg-brand/10 px-2 py-1 text-[11px] font-medium text-brand transition hover:bg-brand/20"
                      >
                        Projektakte
                      </button>
                    )}
                    {instance.status === 'aktiv' && view.overdue.length > 0 && (
                      <Badge className="bg-red-500/15 text-red-600 dark:text-red-300">{view.overdue.length} überfällig</Badge>
                    )}
                    <Badge className={badge.className}>{badge.label}</Badge>
                    <ProjectQuickActions instance={instance} />
                    <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => onOpen(instance.id)}>
                      Öffnen
                    </Button>
                  </div>
                </div>

                {instance.status !== 'geplant' && (
                  <div className="mt-3 flex flex-wrap items-center gap-4">
                    <div className="min-w-[180px] flex-1">
                      <div className="mb-1.5 flex justify-between text-[11px] text-ink-faint">
                        <span>
                          {view.doneCount}/{view.relevantCount} Schritte
                        </span>
                        <span className="tabular-nums">{Math.round(view.progress * 100)}%</span>
                      </div>
                      <ProgressBar value={view.progress} />
                    </div>

                    {instance.status === 'aktiv' && (
                      <div className="min-w-0 flex-1 text-xs">
                        {next ? (
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="shrink-0 text-ink-faint">Jetzt:</span>
                            <span className="truncate text-ink-soft">{next.node.name}</span>
                            <RoleBadge role={nextRole} />
                          </div>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-300">Kein Schritt aktiv — Projekt hängt.</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {createProjectOpen && (
        <CreateProjectContainerDialog
          onClose={() => setCreateProjectOpen(false)}
          onCreated={(projectId) => onOpenProject?.(projectId)}
        />
      )}
    </div>
  )
}

function ProjectQuickActions({ instance }: { instance: { id: string; status: InstanceStatus } }) {
  const store = useAppStore()
  const { can } = usePermissions()
  if (instance.status === 'geplant') {
    if (!can.prozesseStarten) return null
    return (
      <Button
        variant="ghost"
        className="px-2.5 py-1 text-xs"
        onClick={(e) => {
          e.stopPropagation()
          store.activateProject(instance.id)
        }}
      >
        Starten
      </Button>
    )
  }
  if (instance.status === 'aktiv') {
    return (
      <Button
        variant="ghost"
        className="px-2.5 py-1 text-xs"
        onClick={(e) => {
          e.stopPropagation()
          store.pauseProject(instance.id)
        }}
      >
        Pausieren
      </Button>
    )
  }
  if (instance.status === 'pausiert') {
    return (
      <Button
        variant="ghost"
        className="px-2.5 py-1 text-xs"
        onClick={(e) => {
          e.stopPropagation()
          store.resumeProject(instance.id)
        }}
      >
        Fortsetzen
      </Button>
    )
  }
  return null
}
