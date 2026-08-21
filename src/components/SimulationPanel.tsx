import { useMemo } from 'react'
import type { ProcessTemplate } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { NODE_KINDS } from '../lib/nodeKinds'
import { simulateTemplate, formatMinutes } from '../lib/simulation'
import { Badge, Card, RoleBadge } from './ui'

/**
 * Prozesssimulation mit Engpassanalyse (Konzept "Prozesssimulation"): rechnet den kritischen
 * Pfad einmal komplett durch den Prozessgraphen, statt eine Schätzung zu behaupten - siehe
 * lib/simulation.ts für die genaue, denselben Zeit-Mechanismus wie die Instanz-Engine nutzende Rechnung.
 */
export function SimulationPanel({ template }: { template: ProcessTemplate }) {
  const store = useAppStore()
  const result = useMemo(
    () => simulateTemplate(template, store.data.roles, store.data.users),
    [template, store.data.roles, store.data.users],
  )

  if (result.criticalPath.length === 0) {
    return <p className="text-xs text-ink-faint">Kein Startknoten gefunden - Simulation nicht möglich.</p>
  }

  return (
    <div className="space-y-5">
      <Card>
        <p className="mb-1 text-xs font-semibold tracking-wide text-ink-faint uppercase">Geschätzte Durchlaufzeit</p>
        <p className="text-2xl font-semibold tabular-nums">{formatMinutes(result.totalMinutes)}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">
          Kritischer Pfad = längster Weg vom Start bis zum Ende, wenn jeder Schritt genau seine Soll-Zeit
          (bzw. Wartezeit) braucht. Parallele Stränge verkürzen die Durchlaufzeit nicht automatisch - nur der
          langsamste Strang zählt.
        </p>
      </Card>

      {result.bottlenecks.length > 0 && (
        <Card>
          <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Engpässe auf dem kritischen Pfad</p>
          <ul className="space-y-2">
            {result.bottlenecks.map((step) => (
              <li key={step.node.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{step.node.name}</p>
                  <p className="mt-0.5 text-[11px] text-ink-faint">
                    {Math.round((step.minutes / result.totalMinutes) * 100)}% der Durchlaufzeit
                  </p>
                </div>
                <Badge className="shrink-0 bg-amber-500/15 text-amber-600 dark:text-amber-300">{formatMinutes(step.minutes)}</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
            Diese Schritte kürzen die Durchlaufzeit am meisten, wenn sie beschleunigt werden - alle anderen
            Schritte liegen nicht auf dem kritischen Pfad oder sind zu kurz, um relevant zu sein.
          </p>
        </Card>
      )}

      <Card>
        <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Kritischer Pfad</p>
        <ol className="space-y-1.5">
          {result.criticalPath.map((step, i) => {
            const meta = NODE_KINDS[step.node.kind]
            const isBottleneck = result.bottlenecks.some((b) => b.node.id === step.node.id)
            return (
              <li key={step.node.id} className="flex items-center gap-2 text-xs">
                <span className="w-5 shrink-0 text-right text-ink-faint">{i + 1}</span>
                <Badge color={meta.color} className="shrink-0">{meta.label}</Badge>
                <span className={isBottleneck ? 'min-w-0 flex-1 truncate font-medium text-amber-600 dark:text-amber-300' : 'min-w-0 flex-1 truncate text-ink-soft'}>
                  {step.node.name}
                </span>
                {step.minutes > 0 && <span className="shrink-0 tabular-nums text-ink-faint">{formatMinutes(step.minutes)}</span>}
              </li>
            )
          })}
        </ol>
      </Card>

      {result.roleWorkload.length > 0 && (
        <Card>
          <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Zeitaufwand je Rolle im gesamten Prozess</p>
          <ul className="space-y-2">
            {result.roleWorkload.map(({ role, minutes, holderCount }) => (
              <li key={role.id} className="flex items-center justify-between gap-2 text-xs">
                <RoleBadge role={role} />
                <span className="flex items-center gap-2">
                  {holderCount === 0 && (
                    <Badge className="bg-red-500/15 text-red-600 dark:text-red-300">Niemand ausgefüllt</Badge>
                  )}
                  <span className="tabular-nums text-ink-soft">{formatMinutes(minutes)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
