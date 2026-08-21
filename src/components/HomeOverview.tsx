import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { ProcessTemplate } from '../types/process'
import { computeInstanceView } from '../lib/engine/runtime'
import { isAutomaticKind } from '../lib/nodeKinds'
import { formatDate, formatRelative } from '../lib/format'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { canSeeProject } from '../lib/permissions'
import { computeTimeline } from '../lib/timeline'
import { computeDueRecurrences } from '../lib/recurrence'
import { computeProjectRows, computeProblems, computeCapacityOverview, computeOpenApprovals, computeRecentCommunication } from '../lib/dashboard'
import { effectivePriority, PRIORITY_COLOR, PRIORITY_LABEL } from '../lib/priority'
import { Tile, StatTile, ProgressRing, CapacityBar, TrafficDot } from './dashboard/widgets'
import { Badge, RoleBadge } from './ui'

/**
 * Unternehmer-Zentrale als modulares Kachel-Dashboard (Konzept "Dashboard").
 *
 * Jede Kachel entscheidet über die vorhandenen Rechte, ob sie überhaupt erscheint - dadurch
 * ergibt sich das "je Rolle unterschiedliche Dashboard" von selbst aus der bestehenden
 * Rechteverwaltung, statt eine zweite, parallele "Rollen-Layout"-Konfiguration zu brauchen.
 */
export function HomeOverview({
  onOpenTemplate,
  onOpenInstance,
  onOpenTasks,
  onOpenProject,
}: {
  onOpenTemplate: (templateId: string) => void
  onOpenInstance: (instanceId: string) => void
  onOpenTasks: () => void
  onOpenProject: (projectId: string) => void
}) {
  const store = useAppStore()
  const { can, currentUser } = usePermissions()

  const visibleActiveInstances = useMemo(
    () => store.data.instances.filter((i) => i.status === 'aktiv' && canSeeProject(i, currentUser, can)),
    [store.data.instances, can, currentUser],
  )

  const kpis = useMemo(() => {
    let overdueTasks = 0
    let dueToday = 0
    let stuck = 0
    const templatesInDelay = new Set<string>()

    visibleActiveInstances.forEach((instance) => {
      const view = computeInstanceView(instance)
      const relevantActive = view.active.filter((s) => !isAutomaticKind(s.node.kind))
      relevantActive.forEach((s) => {
        if (s.state.dueAt && new Date(s.state.dueAt).getTime() - Date.now() < 86_400_000) dueToday++
      })
      const instanceOverdue = view.overdue.filter((s) => !isAutomaticKind(s.node.kind))
      overdueTasks += instanceOverdue.length
      if (instanceOverdue.length > 0) templatesInDelay.add(instance.templateId)
      if (relevantActive.length === 0 && !view.finished) stuck++
    })

    return { activeProjects: visibleActiveInstances.length, templatesInDelay: templatesInDelay.size, overdueTasks, dueToday, critical: stuck }
  }, [visibleActiveInstances])

  const dueRecurrences = useMemo(() => computeDueRecurrences(store.data), [store.data])

  const timeline = useMemo(() => {
    const visibleInstanceIds = new Set(visibleActiveInstances.map((i) => i.id))
    return computeTimeline(store.data).filter((e) => !e.instanceId || visibleInstanceIds.has(e.instanceId))
  }, [store.data, visibleActiveInstances])

  const projectRows = useMemo(() => computeProjectRows(store.data, currentUser, can), [store.data, currentUser, can])
  const problems = useMemo(() => computeProblems(store.data, currentUser, can), [store.data, currentUser, can])
  const capacity = useMemo(() => computeCapacityOverview(store.data), [store.data])
  const approvals = useMemo(() => computeOpenApprovals(store.data, currentUser, can), [store.data, currentUser, can])
  const communication = useMemo(() => computeRecentCommunication(store.data), [store.data])

  const overallProgress = projectRows.length > 0 ? projectRows.reduce((sum, r) => sum + r.progress, 0) / projectRows.length : 0
  const milestonesThisWeek = timeline.filter((e) => e.bucket === 'heute' || e.bucket === 'woche')
  const notifications = store.data.notifications.slice(0, 40)
  const notificationsNeedingAction = notifications.filter((n) => n.trigger === 'start' || n.trigger === 'blockiert' || n.trigger === 'ueberfaellig')

  const byCategory = useMemo(() => {
    const map = new Map<string, ProcessTemplate[]>()
    store.data.templates
      .filter((t) => t.status !== 'archiviert')
      .forEach((t) => {
        const list = map.get(t.category) ?? []
        list.push(t)
        map.set(t.category, list)
      })
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'))
  }, [store.data.templates])

  return (
    <div className="mx-auto max-w-7xl p-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">Übersicht</h1>
        <p className="mt-1 text-sm text-ink-soft">Der Gesamtzustand des Betriebs auf einen Blick.</p>
      </header>

      {/* Reihe 1: kompakte Kennzahlen */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile
          label="Aktive Projekte"
          value={kpis.activeProjects}
          sublines={[
            { text: `${kpis.activeProjects - kpis.templatesInDelay} im Soll` },
            ...(kpis.templatesInDelay > 0 ? [{ text: `${kpis.templatesInDelay} mit Verzug`, tone: 'warn' as const }] : []),
          ]}
        />
        <StatTile
          label="Offene Aufgaben"
          value={visibleActiveInstances.reduce((sum, i) => sum + computeInstanceView(i).active.filter((s) => !isAutomaticKind(s.node.kind)).length, 0)}
          tone={kpis.overdueTasks > 0 ? 'warn' : 'default'}
          onClick={onOpenTasks}
          sublines={[
            { text: `${kpis.dueToday} heute` },
            ...(kpis.overdueTasks > 0 ? [{ text: `${kpis.overdueTasks} überfällig`, tone: 'danger' as const }] : []),
          ]}
        />
        <StatTile
          label="Kritische Probleme"
          value={problems.length}
          tone={problems.length > 0 ? 'danger' : 'default'}
          sublines={[{ text: `${problems.filter((p) => p.severity === 'kritisch').length} eskaliert`, tone: 'danger' }]}
        />
        <StatTile
          label="Meilensteine"
          value={milestonesThisWeek.length}
          sublines={[{ text: 'diese Woche' }, ...(milestonesThisWeek.some((m) => m.overdue) ? [{ text: 'gefährdet', tone: 'warn' as const }] : [])]}
        />
        <StatTile
          label="Freigaben offen"
          value={approvals.intern + approvals.extern}
          tone={approvals.intern + approvals.extern > 0 ? 'warn' : 'default'}
          sublines={[{ text: `${approvals.extern} extern` }, { text: `${approvals.intern} intern` }]}
        />
        <StatTile
          label="Benachrichtigungen"
          value={notifications.filter((n) => !n.read).length}
          sublines={[{ text: `${notificationsNeedingAction.filter((n) => !n.read).length} erfordern Handlung`, tone: 'warn' }]}
        />
      </div>

      {/* Reihe 2: Projektübersicht + Fortschritts-Ring */}
      {can.modulProjekte && projectRows.length > 0 && (
        <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Tile title="Projekte im Überblick" span="wide" className="lg:col-span-2">
            <div className="space-y-2">
              {projectRows.slice(0, 6).map((row) => (
                <button
                  key={row.project.id}
                  type="button"
                  onClick={() => onOpenProject(row.project.id)}
                  className="flex w-full items-center gap-3 rounded-xl border border-line-soft bg-surface-2 px-3 py-2.5 text-left transition hover:border-line"
                >
                  <TrafficDot tone={row.zeitstatus === 'kritisch' ? 'danger' : row.zeitstatus === 'verzug' ? 'warn' : 'good'} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{row.project.title}</p>
                    <p className="truncate text-[11px] text-ink-faint">{row.currentPhase?.name ?? 'Keine Phase'}</p>
                  </div>
                  <div className="hidden w-24 shrink-0 sm:block">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round(row.progress * 100)}%` }} />
                    </div>
                    <p className="mt-0.5 text-right text-[10px] text-ink-faint">{Math.round(row.progress * 100)}%</p>
                  </div>
                  <span className="w-20 shrink-0 text-right text-[11px] text-ink-faint">
                    {row.zeitstatus === 'im_soll' ? 'Im Soll' : row.zeitstatus === 'verzug' ? `${row.verzugTage}T Verzug` : 'Kritisch'}
                  </span>
                  {row.problemCount > 0 && <Badge className="shrink-0 bg-red-500/15 text-red-600 dark:text-red-300">{row.problemCount}</Badge>}
                </button>
              ))}
            </div>
          </Tile>
          <Tile title="Gesamtfortschritt">
            <ProgressRing
              value={overallProgress}
              label="Durchschnittlicher Projektfortschritt"
              sublabel={`über ${projectRows.length} aktive Projekte`}
              tone={overallProgress > 0.7 ? 'good' : overallProgress > 0.4 ? 'brand' : 'warn'}
            />
          </Tile>
        </div>
      )}

      {/* Reihe 3: Kapazität, Probleme, Meilensteine */}
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {can.auswertungenSehen && capacity.length > 0 && (
          <Tile title="Kapazität">
            <div className="space-y-2.5">
              {capacity.slice(0, 5).map((row) => (
                <CapacityBar
                  key={row.user.id}
                  label={row.user.name}
                  percent={row.utilizationPercent}
                  hint={`${row.utilizationPercent}%${row.overdueCount > 0 ? ` · ${row.overdueCount} überfällig` : ''}`}
                />
              ))}
            </div>
            <p className="mt-2.5 text-[10px] leading-relaxed text-ink-faint">Geplante Soll-Zeit offener Aufgaben je 40-Stunden-Woche.</p>
          </Tile>
        )}

        {can.modulProjekte && (
          <Tile title="Probleme & Blockierungen">
            {problems.length === 0 ? (
              <p className="text-xs text-ink-faint">Aktuell nichts Kritisches.</p>
            ) : (
              <ul className="space-y-2">
                {problems.slice(0, 6).map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => (p.instanceId ? onOpenInstance(p.instanceId) : p.projectId && onOpenProject(p.projectId))}
                      className="block w-full text-left"
                    >
                      <p className="flex items-start gap-1.5 text-xs">
                        <span>{p.severity === 'kritisch' ? '🔴' : '🟡'}</span>
                        <span className="min-w-0 flex-1 text-ink">{p.title}</span>
                      </p>
                      <p className="ml-5 truncate text-[10px] text-ink-faint">{p.subtitle}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Tile>
        )}

        {milestonesThisWeek.length > 0 && (
          <Tile title="Nächste Meilensteine">
            <ul className="space-y-2">
              {milestonesThisWeek.slice(0, 6).map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => (m.instanceId ? onOpenInstance(m.instanceId) : m.projectId && onOpenProject(m.projectId))}
                    className="block w-full text-left text-xs"
                  >
                    <span className={m.overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-ink'}>{formatDate(m.at.toISOString())} {m.title}</span>
                    <p className="truncate text-[10px] text-ink-faint">{m.subtitle}</p>
                  </button>
                </li>
              ))}
            </ul>
          </Tile>
        )}
      </div>

      {/* Reihe 4: Aufgaben, Benachrichtigungen, Kommunikation */}
      <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {can.modulAufgaben && <TasksTile instances={visibleActiveInstances} onOpenInstance={onOpenInstance} />}

        <Tile title="Benachrichtigungen">
          {notifications.length === 0 ? (
            <p className="text-xs text-ink-faint">Noch keine Meldungen.</p>
          ) : (
            <ul className="space-y-2">
              {notifications.slice(0, 6).map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => onOpenInstance(n.instanceId)} className={clsx('block w-full text-left text-xs', !n.read && 'font-medium')}>
                    <span className="text-ink">{n.text}</span>
                    <span className="ml-1.5 text-[10px] text-ink-faint">{formatRelative(n.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Tile>

        {communication.length > 0 && can.kontakteSichtbarkeit !== 'keine' && (
          <Tile title="Letzte Kommunikation">
            <ul className="space-y-2">
              {communication.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onOpenProject(c.projectId)} className="block w-full text-left text-xs">
                    <span className="text-ink">{c.sent ? '↗' : '↘'} {c.text}</span>
                    <p className="text-[10px] text-ink-faint">{formatRelative(c.at)}</p>
                  </button>
                </li>
              ))}
            </ul>
          </Tile>
        )}
      </div>

      {can.prozesseStarten && dueRecurrences.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Fällige wiederkehrende Prozesse</h2>
          <div className="space-y-2">
            {dueRecurrences.map(({ template, lastRunAt, daysOverdue }) => (
              <div key={template.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{template.name}</p>
                  <p className="text-xs text-ink-faint">
                    {lastRunAt ? `Zuletzt ${formatRelative(lastRunAt)}` : 'Noch nie gelaufen'} · {daysOverdue > 0 ? `${daysOverdue} Tag(e) überfällig` : 'heute fällig'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => store.createProject(template.id, { title: `${template.name} – ${new Date().toLocaleDateString('de-DE')}` }, true)}
                  className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90"
                >
                  Jetzt starten
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {can.modulProzesse && (
        <section>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Prozesslandschaft</h2>
          <div className="space-y-5">
            {byCategory.map(([category, templates]) => (
              <div key={category}>
                <p className="mb-2 text-xs font-medium text-ink-soft">{category}</p>
                <div className="flex flex-wrap gap-2">
                  {templates.map((template) => (
                    <ProcessTile key={template.id} template={template} onOpen={() => onOpenTemplate(template.id)} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

type TaskTab = 'heute' | 'ueberfaellig' | 'kritisch' | 'meine'

function TasksTile({
  instances,
  onOpenInstance,
}: {
  instances: ReturnType<typeof useAppStore>['data']['instances']
  onOpenInstance: (id: string) => void
}) {
  const store = useAppStore()
  const { currentUser } = usePermissions()
  const [tab, setTab] = useState<TaskTab>('heute')

  const allTasks = useMemo(() => {
    return instances.flatMap((instance) =>
      computeInstanceView(instance)
        .active.filter((s) => !isAutomaticKind(s.node.kind))
        .map((step) => ({ instance, step })),
    )
  }, [instances])

  const filtered = useMemo(() => {
    switch (tab) {
      case 'ueberfaellig':
        return allTasks.filter((t) => t.step.overdue)
      case 'kritisch':
        return allTasks.filter((t) => {
          const p = effectivePriority(t.step.node, t.instance.snapshot)
          return p === 'kritisch' || p === 'hoch'
        })
      case 'meine':
        return currentUser ? allTasks.filter((t) => t.step.node.roleId && currentUser.roleIds.includes(t.step.node.roleId)) : []
      default: {
        const now = Date.now()
        return allTasks.filter((t) => t.step.state.dueAt && new Date(t.step.state.dueAt).getTime() - now < 86_400_000)
      }
    }
  }, [allTasks, tab, currentUser])

  const counts = {
    kritisch: allTasks.filter((t) => effectivePriority(t.step.node, t.instance.snapshot) === 'kritisch').length,
    hoch: allTasks.filter((t) => effectivePriority(t.step.node, t.instance.snapshot) === 'hoch').length,
    normal: allTasks.filter((t) => effectivePriority(t.step.node, t.instance.snapshot) === 'normal').length,
  }

  return (
    <Tile
      title="Aufgaben"
      action={
        <div className="flex flex-wrap gap-1">
          {(['heute', 'ueberfaellig', 'kritisch', 'meine'] as TaskTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={clsx(
                'rounded-md px-1.5 py-0.5 text-[10px] font-medium transition',
                tab === t ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
              )}
            >
              {t === 'heute' ? 'Heute' : t === 'ueberfaellig' ? 'Überfällig' : t === 'kritisch' ? 'Kritisch' : 'Meine'}
            </button>
          ))}
        </div>
      }
    >
      <div className="mb-2 flex flex-wrap gap-1.5">
        <Badge className={PRIORITY_COLOR.kritisch}>kritisch {counts.kritisch}</Badge>
        <Badge className={PRIORITY_COLOR.hoch}>hoch {counts.hoch}</Badge>
        <Badge className="bg-surface-3 text-ink-soft">normal {counts.normal}</Badge>
      </div>
      {filtered.length === 0 ? (
        <p className="text-xs text-ink-faint">Nichts in dieser Ansicht.</p>
      ) : (
        <ul className="space-y-1.5">
          {filtered.slice(0, 6).map(({ instance, step }) => {
            const role = store.data.roles.find((r) => r.id === step.node.roleId)
            const priority = effectivePriority(step.node, instance.snapshot)
            return (
              <li key={`${instance.id}-${step.node.id}`}>
                <button type="button" onClick={() => onOpenInstance(instance.id)} className="flex w-full items-center gap-2 text-left text-xs">
                  <span className="min-w-0 flex-1 truncate">{step.node.name}</span>
                  {(priority === 'kritisch' || priority === 'hoch') && <Badge className={PRIORITY_COLOR[priority]}>{PRIORITY_LABEL[priority]}</Badge>}
                  <RoleBadge role={role} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Tile>
  )
}

function ProcessTile({ template, onOpen }: { template: ProcessTemplate; onOpen: () => void }) {
  const store = useAppStore()
  const { can, currentUser } = usePermissions()
  const mainRole = store.data.roles.find((r) => r.id === template.mainRoleId)
  const stepCount = template.nodes.filter((n) => n.kind !== 'start' && n.kind !== 'ende').length
  const instances = store.data.instances.filter(
    (i) => i.templateId === template.id && canSeeProject(i, currentUser, can),
  )
  const running = instances.filter((i) => i.status === 'aktiv')
  const problems = running.reduce((sum, i) => sum + computeInstanceView(i).overdue.length, 0)

  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-56 shrink-0 rounded-xl border border-line bg-surface p-3.5 text-left transition hover:border-line-soft"
    >
      <div className="mb-1.5 flex items-start justify-between gap-2">
        <p className="truncate text-sm font-semibold">{template.name}</p>
        {problems > 0 && <Badge className="shrink-0 bg-red-500/15 text-red-600 dark:text-red-300">{problems}</Badge>}
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-ink-faint">
        <span>{stepCount} Schritte</span>
        {running.length > 0 && <span>· {running.length} laufend</span>}
        <span>· {formatRelative(template.updatedAt)}</span>
      </div>
      <RoleBadge role={mainRole} fallback="Keine Hauptrolle" />
    </button>
  )
}
