import type { AppData, ProcessInstance, Project } from '../types/process'
import { computeInstanceView } from './engine/runtime'
import { computeScheduledReminders } from './scheduling'
import { isAutomaticKind } from './nodeKinds'

export type TimelineBucket = 'heute' | 'woche' | 'monat'

export interface TimelineEntry {
  id: string
  at: Date
  bucket: TimelineBucket
  title: string
  subtitle: string
  overdue: boolean
  instanceId?: string
  projectId?: string
}

/**
 * Termine/Kalender ohne eigenes Kalendersystem (Konzept "Projekttermine/Kalender"): fasst
 * bereits vorhandene Zeitquellen - fällige Aufgaben, Rückwärtsplanungs-Vormerkungen und
 * geplante Projekt-Meilensteine - zu EINEM Zeitstrahl zusammen, statt eine neue Datenquelle
 * einzuführen. "Fensterbestellung muss bis 28.08. erfolgen" kommt aus den Vorlaufzeiten,
 * "Abnahme geplant für 04.12." aus `Project`/`ProcessInstance.plannedEnd`.
 */
export function computeTimeline(data: Pick<AppData, 'instances' | 'projects'>, withinDays = 30): TimelineEntry[] {
  const now = new Date()
  const horizon = new Date(now.getTime() + withinDays * 86_400_000)
  const entries: TimelineEntry[] = []
  const bucketOf = (at: Date): TimelineBucket => {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    if (at < new Date(startOfToday.getTime() + 86_400_000)) return 'heute'
    if (at < new Date(startOfToday.getTime() + 7 * 86_400_000)) return 'woche'
    return 'monat'
  }

  const activeAndPlanned = data.instances.filter((i) => i.status === 'aktiv' || i.status === 'geplant')

  activeAndPlanned.forEach((instance: ProcessInstance) => {
    if (instance.status === 'aktiv') {
      computeInstanceView(instance).active.forEach((step) => {
        if (isAutomaticKind(step.node.kind) || !step.state.dueAt) return
        const at = new Date(step.state.dueAt)
        if (at > horizon && !step.overdue) return
        entries.push({
          id: `task-${instance.id}-${step.node.id}`,
          at,
          bucket: step.overdue ? 'heute' : bucketOf(at),
          title: step.node.name,
          subtitle: `${instance.title} · fällig`,
          overdue: step.overdue,
          instanceId: instance.id,
          projectId: instance.projectId,
        })
      })
    }

    computeScheduledReminders(instance).forEach((r) => {
      if (r.dueAt > horizon && !r.overdue) return
      entries.push({
        id: `reminder-${instance.id}-${r.node.id}`,
        at: r.dueAt,
        bucket: r.overdue ? 'heute' : bucketOf(r.dueAt),
        title: r.node.name,
        subtitle: `${instance.title} · muss angestoßen werden`,
        overdue: r.overdue,
        instanceId: instance.id,
        projectId: instance.projectId,
      })
    })
  })

  data.projects.forEach((project: Project) => {
    if (project.status !== 'aktiv') return
    const instances = data.instances.filter((i) => i.projectId === project.id)
    const plannedEnd = instances.map((i) => i.plannedEnd).find(Boolean)
    if (plannedEnd) {
      const at = new Date(plannedEnd)
      if (at <= horizon) {
        entries.push({
          id: `projekt-ende-${project.id}`,
          at,
          bucket: bucketOf(at),
          title: `${project.title} - geplantes Ende`,
          subtitle: 'Projekt-Meilenstein',
          overdue: at.getTime() < now.getTime(),
          projectId: project.id,
        })
      }
    }
  })

  return entries.sort((a, b) => a.at.getTime() - b.at.getTime())
}
