import { useMemo, useState } from 'react'
import clsx from 'clsx'
import {
  computeUserPerformance,
  computeProjectPerformance,
  computeStepAdherence,
  findDeviationInsights,
  DELAY_REASON_LABEL,
} from '../lib/analytics'
import type { StepAdherence } from '../lib/analytics'
import { computeEscalations, ESCALATION_STAGE_LABEL, ESCALATION_STAGE_ORDER } from '../lib/escalation'
import { computeCapacityByRole, computeCapacityByTeam } from '../lib/capacity'
import type { UserCapacity } from '../lib/capacity'
import { computeCostByRole, formatEuro } from '../lib/cost'
import { isCriticalRisk, riskScore } from '../lib/risk'
import { findExpiringQualifications } from '../lib/qualifications'
import { formatDate } from '../lib/format'
import { useAppStore } from '../hooks/useAppStore'
import { Badge, Card, EmptyState, Select } from './ui'

/**
 * Auswertungen (Konzept §13-§15).
 *
 * Bewusste Grenze: das System bewertet nie direkt die Person ("Thomas arbeitet
 * schlecht"). Es zeigt Zahlen (Soll/Ist, Trefferquote) und - getrennt davon - eine
 * neutral formulierte Auffälligkeit, die zum Nachschauen einlädt statt ein Urteil zu
 * fällen. Ob eine Abweichung an der Person, an Material oder an einem schlecht
 * geplanten Prozess liegt, zeigen die erfassten Gründe, nicht eine automatische Wertung.
 */
export function AnalyticsPage({ onOpenPeople }: { onOpenPeople: () => void }) {
  const store = useAppStore()
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [capacityRoleId, setCapacityRoleId] = useState(store.data.roles[0]?.id ?? '')
  const [capacityTeamId, setCapacityTeamId] = useState(store.data.teams[0]?.id ?? '')
  const [breakdown, setBreakdown] = useState<'mitarbeiter' | 'projekt' | 'prozess'>('mitarbeiter')

  const insights = useMemo(() => findDeviationInsights(store.data.instances), [store.data.instances])

  const capacityRole = store.data.roles.find((r) => r.id === capacityRoleId)
  const capacity = useMemo(
    () => (capacityRole ? computeCapacityByRole(store.data, capacityRole) : []),
    [store.data, capacityRole],
  )

  const capacityTeam = store.data.teams.find((t) => t.id === capacityTeamId)
  const teamCapacity = useMemo(
    () => (capacityTeam ? computeCapacityByTeam(store.data, capacityTeam) : []),
    [store.data, capacityTeam],
  )

  const expiringQualifications = useMemo(
    () => findExpiringQualifications(store.data.users, store.data.qualificationTypes),
    [store.data.users, store.data.qualificationTypes],
  )

  const escalations = useMemo(
    () => computeEscalations(store.data.instances, store.data.escalationRules),
    [store.data.instances, store.data.escalationRules],
  )

  const performances = useMemo(
    () =>
      store.data.users
        .map((user) => ({ user, perf: computeUserPerformance(store.data.instances, user.id) }))
        .filter(({ perf }) => perf.completedCount > 0)
        .sort((a, b) => b.perf.completedCount - a.perf.completedCount),
    [store.data.instances, store.data.users],
  )

  const projectPerformances = useMemo(
    () =>
      store.data.projects
        .map((project) => ({ project, perf: computeProjectPerformance(store.data.instances, project.id) }))
        .filter(({ perf }) => perf.completedCount > 0)
        .sort((a, b) => b.perf.completedCount - a.perf.completedCount),
    [store.data.instances, store.data.projects],
  )

  const stepAdherence = useMemo(() => computeStepAdherence(store.data.instances), [store.data.instances])

  const costByRole = useMemo(
    () => computeCostByRole(store.data.instances, store.data.roles),
    [store.data.instances, store.data.roles],
  )
  const totalPlannedCost = costByRole.reduce((sum, r) => sum + r.planned, 0)
  const totalActualCost = costByRole.reduce((sum, r) => sum + r.actual, 0)

  const criticalRisks = useMemo(() => {
    const fromTemplates = store.data.templates.flatMap((t) =>
      (t.risks ?? []).filter(isCriticalRisk).map((r) => ({ risk: r, source: t.name })),
    )
    const fromProjects = store.data.projects.flatMap((p) =>
      (p.risks ?? []).filter(isCriticalRisk).map((r) => ({ risk: r, source: p.title })),
    )
    return [...fromTemplates, ...fromProjects].sort((a, b) => riskScore(b.risk) - riskScore(a.risk))
  }, [store.data.templates, store.data.projects])

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">Auswertungen</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Soll-Ist-Vergleich pro Mitarbeiter und auffällige Abweichungen — als Anstoß zum Nachschauen,
          nicht als automatisches Urteil über eine Person.
        </p>
      </header>

      {escalations.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Aktive Eskalationen</h2>
          <div className="space-y-2.5">
            {ESCALATION_STAGE_ORDER.filter((stage) => escalations.some((e) => e.stage === stage)).map((stage) => (
              <Card key={stage}>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-medium">{ESCALATION_STAGE_LABEL[stage]}</h3>
                  <Badge className={stage === 'geschaeftsfuehrer' ? 'bg-red-500/15 text-red-600 dark:text-red-300' : stage === 'projektleiter' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300' : 'bg-surface-3 text-ink-faint'}>
                    {escalations.filter((e) => e.stage === stage).length}
                  </Badge>
                </div>
                <ul className="space-y-1.5">
                  {escalations
                    .filter((e) => e.stage === stage)
                    .map((e, i) => (
                      <li key={i} className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
                        <span className="font-medium">{e.instance.title}</span>
                        <span className="text-ink-faint"> · {e.step.node.name} · {e.reason}</span>
                      </li>
                    ))}
                </ul>
              </Card>
            ))}
          </div>
        </section>
      )}

      {(costByRole.length > 0 || criticalRisks.length > 0) && (
        <section className="mb-8 grid gap-4 sm:grid-cols-2">
          <Card>
            <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Prozesskosten</p>
            <div className="mb-3 flex gap-4">
              <div>
                <p className="text-[11px] text-ink-faint">Geplant</p>
                <p className="text-lg font-semibold">{formatEuro(totalPlannedCost)}</p>
              </div>
              <div>
                <p className="text-[11px] text-ink-faint">Ist</p>
                <p className="text-lg font-semibold">{formatEuro(totalActualCost)}</p>
              </div>
            </div>
            {costByRole.length === 0 ? (
              <p className="text-xs text-ink-faint">Noch keine Stundensätze hinterlegt (Rollen & Benutzer).</p>
            ) : (
              <ul className="space-y-1.5">
                {costByRole.map(({ role, planned, actual }) => (
                  <li key={role.id} className="flex items-center justify-between text-xs">
                    <Badge color={role.color}>{role.name}</Badge>
                    <span className="tabular-nums text-ink-soft">{formatEuro(planned)} geplant · {formatEuro(actual)} ist</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Kritische Risiken</p>
              <Badge className={criticalRisks.length > 0 ? 'bg-red-500/15 text-red-600 dark:text-red-300' : 'bg-surface-3 text-ink-faint'}>
                {criticalRisks.length}
              </Badge>
            </div>
            {criticalRisks.length === 0 ? (
              <p className="text-xs text-ink-faint">Keine kritischen Risiken erfasst.</p>
            ) : (
              <ul className="space-y-1.5">
                {criticalRisks.map(({ risk, source }) => (
                  <li key={risk.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate">{risk.title}</span>
                    <span className="shrink-0 text-ink-faint">{source} · Score {riskScore(risk)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      )}

      {store.data.roles.length > 0 && (
        <section className="mb-8">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold tracking-wide text-ink-faint uppercase">Kapazität nach Rolle</h2>
            <Select value={capacityRoleId} onChange={(e) => setCapacityRoleId(e.target.value)} className="w-48 py-1 text-xs">
              {store.data.roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
          </div>
          {capacity.length === 0 ? (
            <p className="text-sm text-ink-faint">Niemand füllt diese Rolle aus.</p>
          ) : (
            <CapacityTable capacity={capacity} />
          )}
          <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
            Eine explizit übertragene Aufgabe zählt nur bei dieser Person, sonst bei allen, die diese Rolle ausfüllen -
            als Anhaltspunkt zum Umverteilen, nicht als exakte Zuordnung.
          </p>
        </section>
      )}

      {store.data.teams.length > 0 && (
        <section className="mb-8">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold tracking-wide text-ink-faint uppercase">Kapazität nach Team</h2>
            <Select value={capacityTeamId} onChange={(e) => setCapacityTeamId(e.target.value)} className="w-48 py-1 text-xs">
              {store.data.teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </Select>
          </div>
          {teamCapacity.length === 0 ? (
            <p className="text-sm text-ink-faint">Niemand gehört zu diesem Team.</p>
          ) : (
            <CapacityTable capacity={teamCapacity} />
          )}
        </section>
      )}

      {expiringQualifications.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Ablaufende Qualifikationen</h2>
          <Card>
            <ul className="space-y-1.5">
              {expiringQualifications.map(({ user, type, entry, status }) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0 truncate">{user.name} · {type.name}</span>
                  <Badge
                    className={
                      status === 'abgelaufen'
                        ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                    }
                  >
                    {status === 'abgelaufen' ? 'Abgelaufen' : 'Läuft ab'} {entry.expiresAt && formatDate(entry.expiresAt)}
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Auffällige Abweichungen</h2>
        {insights.length === 0 ? (
          <p className="text-sm text-ink-faint">Aktuell keine wiederkehrende Abweichung über der Schwelle erkannt.</p>
        ) : (
          <div className="space-y-2.5">
            {insights.map((insight) => {
              const user = store.data.users.find((u) => u.id === insight.userId)
              const key = `${insight.userId}-${insight.templateName}`
              const expanded = expandedKey === key
              const reasonCounts = user ? computeUserPerformance(store.data.instances, user.id).reasonCounts : {}

              return (
                <Card key={key}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">Auffällige Zeitabweichung erkannt</p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                        {user?.name ?? 'Unbekannt'} überschreitet bei dem Prozess „{insight.templateName}" die
                        hinterlegte Soll-Zeit in den vergangenen {insight.sampleSize} Aufgaben durchschnittlich um{' '}
                        {Math.round(insight.avgDeviationPct)}%.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExpandedKey(expanded ? null : key)}
                      className="shrink-0 text-xs text-brand hover:underline"
                    >
                      {expanded ? 'Details ausblenden' : 'Details ansehen'}
                    </button>
                  </div>
                  {expanded && (
                    <div className="mt-3 border-t border-line-soft pt-3">
                      <p className="mb-2 text-xs text-ink-faint">
                        Erfasste Gründe bei den Aufgaben dieser Person (über alle Prozesse) - zeigt, ob es an der
                        Person, an Material, an anderen Beteiligten oder am Prozess selbst liegt:
                      </p>
                      {Object.keys(reasonCounts).length === 0 ? (
                        <p className="text-xs text-ink-faint">Noch keine Gründe erfasst.</p>
                      ) : (
                        <ul className="flex flex-wrap gap-1.5">
                          {Object.entries(reasonCounts).map(([reason, count]) => (
                            <li key={reason}>
                              <Badge className="bg-surface-3 text-ink-soft">
                                {DELAY_REASON_LABEL[reason as keyof typeof DELAY_REASON_LABEL]} · {count}
                              </Badge>
                            </li>
                          ))}
                        </ul>
                      )}
                      <button type="button" onClick={onOpenPeople} className="mt-3 text-xs text-brand hover:underline">
                        Zu Rollen &amp; Benutzer
                      </button>
                    </div>
                  )}
                </Card>
              )
            })}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-ink-faint uppercase">Soll-Ist</h2>
          <div className="flex rounded-lg bg-surface-2 p-0.5">
            {BREAKDOWN_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setBreakdown(t.key)}
                className={clsx(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition',
                  breakdown === t.key ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {breakdown === 'mitarbeiter' &&
          (performances.length === 0 ? (
            <EmptyState
              title="Noch keine Daten"
              detail="Sobald Aufgaben mit Zeiterfassung abgeschlossen werden, erscheint hier die Auswertung."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[720px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                    <th className="px-3 py-2">Mitarbeiter</th>
                    <th className="px-3 py-2">Abgeschlossen</th>
                    <th className="px-3 py-2">Soll-Zeit</th>
                    <th className="px-3 py-2">Ist-Zeit</th>
                    <th className="px-3 py-2">Abweichung</th>
                    <th className="px-3 py-2">Termingerecht</th>
                    <th className="px-3 py-2">Überfällig</th>
                  </tr>
                </thead>
                <tbody>
                  {performances.map(({ user, perf }) => (
                    <tr key={user.id} className="border-b border-line-soft">
                      <td className="px-3 py-2 font-medium">{user.name}</td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">{perf.completedCount}</td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">
                        {perf.timedCount > 0 ? `${Math.round(perf.sollMinutes)} Min.` : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">
                        {perf.timedCount > 0 ? `${Math.round(perf.istMinutes)} Min.` : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        <DeviationCell value={perf.deviationPct} />
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">{Math.round(perf.onTimeRate * 100)}%</td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">{perf.overdueCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        {breakdown === 'projekt' &&
          (projectPerformances.length === 0 ? (
            <EmptyState
              title="Noch keine Daten"
              detail="Sobald Aufgaben in einem Bauvorhaben mit Zeiterfassung abgeschlossen werden, erscheint hier die Auswertung."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full min-w-[720px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                    <th className="px-3 py-2">Bauvorhaben</th>
                    <th className="px-3 py-2">Abgeschlossen</th>
                    <th className="px-3 py-2">Soll-Zeit</th>
                    <th className="px-3 py-2">Ist-Zeit</th>
                    <th className="px-3 py-2">Abweichung</th>
                    <th className="px-3 py-2">Termingerecht</th>
                    <th className="px-3 py-2">Überfällig</th>
                  </tr>
                </thead>
                <tbody>
                  {projectPerformances.map(({ project, perf }) => (
                    <tr key={project.id} className="border-b border-line-soft">
                      <td className="px-3 py-2 font-medium">{project.title}</td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">{perf.completedCount}</td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">
                        {perf.timedCount > 0 ? `${Math.round(perf.sollMinutes)} Min.` : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">
                        {perf.timedCount > 0 ? `${Math.round(perf.istMinutes)} Min.` : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        <DeviationCell value={perf.deviationPct} />
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">{Math.round(perf.onTimeRate * 100)}%</td>
                      <td className="px-3 py-2 tabular-nums text-ink-soft">{perf.overdueCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        {breakdown === 'prozess' &&
          (stepAdherence.length === 0 ? (
            <EmptyState
              title="Noch keine Daten"
              detail="Sobald Prozessschritte mit Zeiterfassung abgeschlossen werden, erscheint hier, wie genau der Prozess eingehalten wird."
            />
          ) : (
            <StepAdherenceTable entries={stepAdherence} />
          ))}

        <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
          "Ist-Zeit" stammt aus der Start/Stopp-Zeiterfassung am Schritt - Aufgaben ohne genutzte Zeiterfassung
          fließen nur in Anzahl und Trefferquote ein, nicht in Soll/Ist.
        </p>
      </section>
    </div>
  )
}

const BREAKDOWN_TABS: { key: 'mitarbeiter' | 'projekt' | 'prozess'; label: string }[] = [
  { key: 'mitarbeiter', label: 'Nach Mitarbeiter' },
  { key: 'projekt', label: 'Nach Projekt' },
  { key: 'prozess', label: 'Nach Prozess' },
]

function DeviationCell({ value }: { value: number | undefined }) {
  if (value === undefined) return <span className="text-ink-faint">—</span>
  return (
    <span
      className={clsx(
        'font-medium',
        value > 15 ? 'text-red-600 dark:text-red-400' : value < -5 ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink-soft',
      )}
    >
      {value > 0 ? '+' : ''}
      {Math.round(value)}%
    </span>
  )
}

/** Wie genau ein Prozess eingehalten wird: je Vorlage die einzelnen Schritte darunter. */
function StepAdherenceTable({ entries }: { entries: StepAdherence[] }) {
  const byTemplate = new Map<string, { templateName: string; steps: StepAdherence[] }>()
  entries.forEach((e) => {
    const group = byTemplate.get(e.templateId) ?? { templateName: e.templateName, steps: [] }
    group.steps.push(e)
    byTemplate.set(e.templateId, group)
  })

  return (
    <div className="space-y-4">
      {[...byTemplate.values()].map(({ templateName, steps }) => (
        <div key={templateName} className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                <th className="px-3 py-2" colSpan={6}>
                  {templateName}
                </th>
              </tr>
              <tr className="border-b border-line text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                <th className="px-3 py-2">Schritt</th>
                <th className="px-3 py-2">Durchläufe</th>
                <th className="px-3 py-2">Soll-Zeit</th>
                <th className="px-3 py-2">Ist-Zeit</th>
                <th className="px-3 py-2">Abweichung</th>
                <th className="px-3 py-2">Termingerecht</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s) => (
                <tr key={s.nodeId} className="border-b border-line-soft">
                  <td className="px-3 py-2 font-medium">{s.nodeName}</td>
                  <td className="px-3 py-2 tabular-nums text-ink-soft">{s.runCount}</td>
                  <td className="px-3 py-2 tabular-nums text-ink-soft">
                    {s.timedCount > 0 ? `${Math.round(s.sollMinutes)} Min.` : '—'}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-ink-soft">
                    {s.timedCount > 0 ? `${Math.round(s.istMinutes)} Min.` : '—'}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <DeviationCell value={s.deviationPct} />
                  </td>
                  <td className="px-3 py-2 tabular-nums text-ink-soft">{Math.round(s.onTimeRate * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

function CapacityTable({ capacity }: { capacity: UserCapacity[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[560px] border-collapse text-xs">
        <thead>
          <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
            <th className="px-3 py-2">Person</th>
            <th className="px-3 py-2">Offene Aufgaben</th>
            <th className="px-3 py-2">Auslastung diese Woche</th>
            <th className="px-3 py-2">Überfällig</th>
            <th className="px-3 py-2">Geplante Soll-Zeit</th>
          </tr>
        </thead>
        <tbody>
          {capacity.map(({ user, openCount, dueThisWeek, overdueCount, plannedMinutes }) => (
            <tr key={user.id} className="border-b border-line-soft">
              <td className="px-3 py-2 font-medium">{user.name}</td>
              <td className="px-3 py-2 tabular-nums text-ink-soft">{openCount}</td>
              <td className="px-3 py-2 tabular-nums text-ink-soft">{dueThisWeek}</td>
              <td className={clsx('px-3 py-2 tabular-nums', overdueCount > 0 ? 'font-medium text-red-600 dark:text-red-400' : 'text-ink-soft')}>
                {overdueCount}
              </td>
              <td className="px-3 py-2 tabular-nums text-ink-soft">
                {plannedMinutes >= 60 ? `${(plannedMinutes / 60).toFixed(1)} Std.` : `${plannedMinutes} Min.`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
