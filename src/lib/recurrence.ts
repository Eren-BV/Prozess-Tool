import type { AppData, ProcessTemplate, RecurrenceKind } from '../types/process'

const INTERVAL_DAYS: Record<Exclude<RecurrenceKind, 'einmalig' | 'benutzerdefiniert'>, number> = {
  taeglich: 1,
  woechentlich: 7,
  monatlich: 30,
  jaehrlich: 365,
}

export function recurrenceIntervalDays(template: Pick<ProcessTemplate, 'recurrence'>): number | undefined {
  const r = template.recurrence
  if (!r || r.kind === 'einmalig') return undefined
  return r.kind === 'benutzerdefiniert' ? r.intervalDays : INTERVAL_DAYS[r.kind]
}

export interface DueRecurrence {
  template: ProcessTemplate
  lastRunAt?: string
  daysOverdue: number
}

/**
 * Wiederkehrende Prozesse (Konzept "Wiederkehrende Prozesse"): keine automatische,
 * unbeaufsichtigte Neuanlage - stattdessen ein sichtbarer Hinweis "ist fällig", den
 * jemand bewusst mit einem Klick bestätigt (Konzept-Grenze: kein echter Cron im Browser).
 */
export function computeDueRecurrences(data: Pick<AppData, 'templates' | 'instances'>): DueRecurrence[] {
  const due: DueRecurrence[] = []

  data.templates
    .filter((t) => t.status === 'aktiv' && t.recurrence && t.recurrence.kind !== 'einmalig')
    .forEach((template) => {
      const intervalDays = recurrenceIntervalDays(template)
      if (!intervalDays) return
      const runs = data.instances
        .filter((i) => i.templateId === template.id)
        .map((i) => i.finishedAt ?? i.startedAt)
        .sort()
      const lastRunAt = runs[runs.length - 1]
      const sinceMs = lastRunAt ? Date.now() - new Date(lastRunAt).getTime() : Infinity
      const daysSince = sinceMs / 86_400_000
      if (daysSince >= intervalDays) {
        due.push({ template, lastRunAt, daysOverdue: Math.floor(daysSince - intervalDays) })
      }
    })

  return due.sort((a, b) => b.daysOverdue - a.daysOverdue)
}
