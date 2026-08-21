import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { ProcessInstance } from '../types/process'
import type { StepView } from '../lib/engine/runtime'
import { computeInstanceView, openRequiredItems } from '../lib/engine/runtime'
import { computeScheduledReminders } from '../lib/scheduling'
import { outgoingEdges } from '../lib/graph'
import { formatDate, formatRelative } from '../lib/format'
import { NODE_KINDS, isAutomaticKind } from '../lib/nodeKinds'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { effectivePriority, PRIORITY_COLOR, PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { resolveEffectiveRole } from '../lib/deputy'
import { missingQualifications } from '../lib/qualifications'
import type { Priority } from '../types/process'
import { Badge, Button, EmptyState, RoleBadge, Select } from './ui'

interface Task {
  instance: ProcessInstance
  step: StepView
}

type Scope = 'meine' | 'alle'
type GroupBy = 'keine' | 'projekt' | 'rolle'
type Bucket = 'ueberfaellig' | 'heute' | 'woche' | 'demnaechst'

const BUCKET_ORDER: Bucket[] = ['ueberfaellig', 'heute', 'woche', 'demnaechst']
const BUCKET_LABEL: Record<Bucket, string> = {
  ueberfaellig: 'Überfällig',
  heute: 'Heute',
  woche: 'Diese Woche',
  demnaechst: 'Demnächst',
}

function bucketOf(task: Task): Bucket {
  if (task.step.overdue) return 'ueberfaellig'
  const dueAt = task.step.state.dueAt
  if (!dueAt) return 'demnaechst'
  const due = new Date(dueAt)
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const endOfToday = new Date(startOfToday.getTime() + 86_400_000)
  if (due < endOfToday) return 'heute'
  const endOfWeek = new Date(startOfToday.getTime() + 7 * 86_400_000)
  if (due < endOfWeek) return 'woche'
  return 'demnaechst'
}

/**
 * Aufgabenliste über alle aktiven Projekte (Konzept §9, §11 "Persönliche Aufgaben").
 *
 * "Meine Aufgaben" ersetzt eine echte Anmeldung: der in Rollen & Benutzer gewählte
 * aktuelle Benutzer bestimmt, welche Rollen "mir" gehören. Ohne gewählten Benutzer bleibt
 * nur "Alle Aufgaben" sinnvoll nutzbar.
 */
export function TaskList({ onOpenInstance }: { onOpenInstance: (id: string) => void }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const currentUser = store.data.users.find((u) => u.id === store.data.currentUserId)
  const canSeeAll = can.fremdeAufgabenSehen
  const [rawScope, setScope] = useState<Scope>(currentUser ? 'meine' : 'alle')
  const scope = canSeeAll ? rawScope : 'meine'
  const [roleFilter, setRoleFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState<Priority | ''>('')
  const [groupBy, setGroupBy] = useState<GroupBy>('keine')

  const allTasks = useMemo(() => {
    const list: Task[] = []
    store.data.instances
      .filter((i) => i.status === 'aktiv')
      .forEach((instance) => {
        computeInstanceView(instance).active.forEach((step) => {
          // Automatische Knoten laufen ohne Zutun durch und sind nie eine Aufgabe für
          // einen Menschen - sie dürfen deshalb auch nicht in der Liste auftauchen.
          if (isAutomaticKind(step.node.kind)) return
          list.push({ instance, step })
        })
      })
    return list
  }, [store.data.instances])

  const tasks = useMemo(() => {
    let list = allTasks
    if (scope === 'meine' && currentUser) {
      list = list.filter((t) => {
        // Explizite Zuweisung (Konzept "Kapazität/Umverteilen") geht vor Rollen-Zugehörigkeit -
        // an jemand anderen übertragene Aufgaben tauchen dann nicht mehr bei "Meine Aufgaben" auf.
        if (t.step.state.assignedUserId) return t.step.state.assignedUserId === currentUser.id
        const { roleId } = resolveEffectiveRole(t.step.node, t.instance.snapshot, store.data.users)
        return Boolean(roleId && currentUser.roleIds.includes(roleId))
      })
    } else if (roleFilter) {
      list = list.filter((t) => t.step.node.roleId === roleFilter)
    }
    if (priorityFilter) {
      list = list.filter((t) => effectivePriority(t.step.node, t.instance.snapshot) === priorityFilter)
    }
    const priorityRank: Record<Priority, number> = { kritisch: 0, hoch: 1, normal: 2, niedrig: 3 }
    return list.sort((a, b) => {
      if (a.step.overdue !== b.step.overdue) return a.step.overdue ? -1 : 1
      const aPrio = priorityRank[effectivePriority(a.step.node, a.instance.snapshot)]
      const bPrio = priorityRank[effectivePriority(b.step.node, b.instance.snapshot)]
      if (aPrio !== bPrio) return aPrio - bPrio
      const aDue = a.step.state.dueAt ? new Date(a.step.state.dueAt).getTime() : Infinity
      const bDue = b.step.state.dueAt ? new Date(b.step.state.dueAt).getTime() : Infinity
      return aDue - bDue
    })
  }, [allTasks, scope, currentUser, roleFilter, priorityFilter, store.data.users])

  const overdueCount = tasks.filter((t) => t.step.overdue).length

  // Rückwärtsplanung (Konzept §10): Erinnerungen, die unabhängig vom normalen Ablauf
  // schon lange vor der eigentlichen Aktivierung auftauchen sollen. Geplante Projekte
  // zählen mit - genau da ist "rechtzeitig vorher bestellen" am wertvollsten.
  const reminders = useMemo(() => {
    const list = store.data.instances
      .filter((i) => i.status === 'aktiv' || i.status === 'geplant')
      .flatMap((instance) => computeScheduledReminders(instance).map((r) => ({ instance, reminder: r })))
    const filtered =
      scope === 'meine' && currentUser
        ? list.filter((x) => x.reminder.node.roleId && currentUser.roleIds.includes(x.reminder.node.roleId))
        : roleFilter
          ? list.filter((x) => x.reminder.node.roleId === roleFilter)
          : list
    return filtered.sort((a, b) => a.reminder.dueAt.getTime() - b.reminder.dueAt.getTime())
  }, [store.data.instances, scope, currentUser, roleFilter])

  const buckets = useMemo(() => {
    const map = new Map<Bucket, Task[]>()
    tasks.forEach((t) => {
      const b = bucketOf(t)
      const list = map.get(b) ?? []
      list.push(t)
      map.set(b, list)
    })
    return BUCKET_ORDER.filter((b) => (map.get(b)?.length ?? 0) > 0).map((b) => [b, map.get(b)!] as const)
  }, [tasks])

  return (
    <div className="mx-auto max-w-4xl p-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Aufgaben</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {scope === 'meine' && currentUser
              ? `Was gerade bei ${currentUser.name.split(' ')[0]} liegt.`
              : 'Alles, was gerade offen ist — über alle aktiven Projekte hinweg.'}
          </p>
        </div>
        {overdueCount > 0 && <Badge className="bg-red-500/15 text-red-600 dark:text-red-300">{overdueCount} überfällig</Badge>}
      </header>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg bg-surface-2 p-0.5">
          <button
            type="button"
            onClick={() => setScope('meine')}
            disabled={!currentUser}
            className={clsx(
              'rounded-md px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40',
              scope === 'meine' ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
            )}
            title={currentUser ? undefined : 'Wählen Sie unter Rollen & Benutzer einen aktuellen Benutzer'}
          >
            Meine Aufgaben
          </button>
          {canSeeAll && (
            <button
              type="button"
              onClick={() => setScope('alle')}
              className={clsx(
                'rounded-md px-3 py-1.5 text-xs font-medium transition',
                scope === 'alle' ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
              )}
            >
              Alle Aufgaben
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as Priority | '')} className="w-36 py-1.5 text-xs">
            <option value="">Alle Prioritäten</option>
            {PRIORITY_ORDER.map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </Select>
          {scope === 'alle' && canSeeAll && (
            <>
              <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="w-44 py-1.5 text-xs">
                <option value="">Alle Rollen</option>
                {store.data.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
              <Select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className="w-44 py-1.5 text-xs">
                <option value="keine">Nicht gruppieren</option>
                <option value="projekt">Nach Projekt</option>
                <option value="rolle">Nach Rolle</option>
              </Select>
            </>
          )}
        </div>
      </div>

      {tasks.length === 0 ? (
        <EmptyState
          title="Keine offenen Aufgaben"
          detail={
            scope === 'meine'
              ? 'Für Sie liegt gerade nichts an.'
              : roleFilter
                ? 'Für diese Rolle liegt gerade nichts an.'
                : 'Alle aktiven Projekte warten auf Zeitpunkte oder sind abgeschlossen.'
          }
        />
      ) : (
        <div className="space-y-6">
          {buckets.map(([bucket, bucketTasks]) => (
            <section key={bucket}>
              <h2 className="mb-2.5 text-xs font-semibold tracking-wide text-ink-faint uppercase">
                {BUCKET_LABEL[bucket]} <span className="tabular-nums">({bucketTasks.length})</span>
              </h2>
              {groupBy === 'keine' ? (
                <div className="space-y-2">
                  {bucketTasks.map(({ instance, step }) => (
                    <TaskRow key={`${instance.id}-${step.node.id}`} instance={instance} step={step} onOpen={() => onOpenInstance(instance.id)} />
                  ))}
                </div>
              ) : (
                <GroupedTasks tasks={bucketTasks} groupBy={groupBy} onOpenInstance={onOpenInstance} />
              )}
            </section>
          ))}
        </div>
      )}

      {reminders.length > 0 && (
        <section className="mt-8 border-t border-line-soft pt-6">
          <h2 className="mb-1 text-xs font-semibold tracking-wide text-ink-faint uppercase">Vorausschau</h2>
          <p className="mb-2.5 text-xs text-ink-faint">
            Noch nicht dran, aber mit Vorlaufzeit hinterlegt - rechtzeitig anstoßen, bevor der Ablauf hier ankommt.
          </p>
          <div className="space-y-2">
            {reminders.map(({ instance, reminder }) => {
              const role = store.data.roles.find((r) => r.id === reminder.node.roleId)
              return (
                <button
                  key={`${instance.id}-${reminder.node.id}`}
                  type="button"
                  onClick={() => onOpenInstance(instance.id)}
                  className={clsx(
                    'flex w-full items-center justify-between gap-3 rounded-xl border bg-surface p-3 text-left transition hover:border-line-soft',
                    reminder.overdue ? 'border-red-500/40' : 'border-line',
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] text-ink-faint">{instance.title}</p>
                    <p className="truncate text-sm font-medium">{reminder.node.name}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <RoleBadge role={role} />
                    <span className={clsx('text-xs', reminder.overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-ink-faint')}>
                      spätestens {formatDate(reminder.dueAt.toISOString())}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

function GroupedTasks({
  tasks,
  groupBy,
  onOpenInstance,
}: {
  tasks: Task[]
  groupBy: GroupBy
  onOpenInstance: (id: string) => void
}) {
  const store = useAppStore()
  const groups = new Map<string, Task[]>()
  tasks.forEach((t) => {
    const key =
      groupBy === 'projekt' ? t.instance.title : store.data.roles.find((r) => r.id === t.step.node.roleId)?.name ?? 'Ohne Rolle'
    const list = groups.get(key) ?? []
    list.push(t)
    groups.set(key, list)
  })

  return (
    <div className="space-y-4">
      {[...groups.entries()].map(([key, groupTasks]) => (
        <div key={key}>
          <p className="mb-1.5 text-[11px] font-medium text-ink-faint">{key}</p>
          <div className="space-y-2">
            {groupTasks.map(({ instance, step }) => (
              <TaskRow key={`${instance.id}-${step.node.id}`} instance={instance} step={step} onOpen={() => onOpenInstance(instance.id)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function TaskRow({ instance, step, onOpen }: { instance: ProcessInstance; step: StepView; onOpen: () => void }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const { node, state, overdue, atRisk } = step
  const { roleId: effectiveRoleId, viaDeputy } = resolveEffectiveRole(node, instance.snapshot, store.data.users)
  const role = store.data.roles.find((r) => r.id === effectiveRoleId)
  const missing = openRequiredItems(node, state)
  const branches = outgoingEdges(instance.snapshot, node.id)
  const meta = NODE_KINDS[node.kind]
  const priority = effectivePriority(node, instance.snapshot)
  const assignedUser = store.data.users.find((u) => u.id === state.assignedUserId)
  const roleUsers = role ? store.data.users.filter((u) => u.roleIds.includes(role.id)) : []
  const qualificationGaps = assignedUser ? missingQualifications(assignedUser, node, store.data.qualificationTypes) : []

  return (
    <article
      className={clsx(
        'rounded-xl border bg-surface p-4 transition',
        overdue ? 'border-red-500/40' : atRisk ? 'border-amber-500/40' : 'border-line hover:border-line-soft',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onOpen} className="block max-w-full text-left">
            <p className="truncate text-[11px] text-ink-faint transition hover:text-brand">{instance.title}</p>
            <h3 className="truncate text-sm font-semibold">{node.name}</h3>
          </button>
          {node.description && (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-soft">{node.description}</p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-ink-faint">
            <Badge color={meta.color}>{meta.label}</Badge>
            <RoleBadge role={role} />
            {viaDeputy && <Badge className="bg-blue-500/15 text-blue-600 dark:text-blue-300">Vertretung</Badge>}
            {(priority === 'kritisch' || priority === 'hoch') && <Badge className={PRIORITY_COLOR[priority]}>{PRIORITY_LABEL[priority]}</Badge>}
            {atRisk && <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-300">Gefährdet</Badge>}
            {node.system && <span>{node.system}</span>}
            {state.dueAt && (
              <span className={overdue ? 'font-medium text-red-600 dark:text-red-400' : undefined}>
                Fällig {formatRelative(state.dueAt)}
              </span>
            )}
            {assignedUser && <span>Zugewiesen: {assignedUser.name}</span>}
          </div>
          {qualificationGaps.length > 0 && (
            <p className="mt-1.5 text-[11px] text-red-600 dark:text-red-400">
              ⚠ {assignedUser?.name} fehlt: {qualificationGaps.map((g) => g.type.name).join(', ')}
            </p>
          )}
          {can.fremdeAufgabenSehen && roleUsers.length > 1 && (
            <Select
              value={state.assignedUserId ?? ''}
              onChange={(e) => store.reassignStep(instance.id, node.id, e.target.value || undefined)}
              className="mt-2 w-52 py-1 text-[11px]"
            >
              <option value="">Nicht speziell zugewiesen ({role?.name})</option>
              {roleUsers.map((u) => (
                <option key={u.id} value={u.id}>An {u.name} übertragen</option>
              ))}
            </Select>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {node.kind === 'entscheidung' ? (
            <div className="flex flex-wrap justify-end gap-1.5">
              {branches.map((edge) => (
                <Button
                  key={edge.id}
                  variant="primary"
                  className="px-2.5 py-1 text-xs"
                  onClick={() => store.finishStep(instance.id, node.id, edge.id)}
                >
                  {edge.label || instance.snapshot.nodes.find((n) => n.id === edge.to)?.name || 'Weiter'}
                </Button>
              ))}
            </div>
          ) : node.kind === 'warten' ? (
            <Button className="px-2.5 py-1 text-xs" onClick={() => store.finishStep(instance.id, node.id)}>
              Ist eingetreten
            </Button>
          ) : (
            <Button
              variant="primary"
              className="px-2.5 py-1 text-xs"
              disabled={missing.length > 0}
              onClick={() => store.finishStep(instance.id, node.id)}
              title={missing.length > 0 ? `Offene Pflichtpunkte: ${missing.join(', ')}` : undefined}
            >
              Erledigt
            </Button>
          )}
          {missing.length > 0 && (
            <button type="button" onClick={onOpen} className="text-[11px] text-amber-600 hover:underline dark:text-amber-300">
              {missing.length} Pflichtpunkt(e) offen
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
