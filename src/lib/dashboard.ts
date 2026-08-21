import type { AppData, Permissions, Project, ProjectPhase, User } from '../types/process'
import { computeInstanceView } from './engine/runtime'
import { isAutomaticKind } from './nodeKinds'
import { canSeeProject } from './permissions'
import { resolveEffectiveRole } from './deputy'
import { computeEscalations, ESCALATION_STAGE_LABEL } from './escalation'
import { durationToMinutes } from './format'

// --- Projektübersicht -----------------------------------------------------------------

export type Zeitstatus = 'im_soll' | 'verzug' | 'kritisch'

export interface ProjectRow {
  project: Project
  currentPhase?: ProjectPhase
  progress: number
  zeitstatus: Zeitstatus
  verzugTage: number
  problemCount: number
}

/** Konzept "Dashboard - Projektstatus": eine Zeile je aktivem Projekt für die Hauptkachel. */
export function computeProjectRows(data: Pick<AppData, 'projects' | 'instances'>, currentUser: User | undefined, can: Permissions): ProjectRow[] {
  return data.projects
    .filter((p) => p.status === 'aktiv')
    .map((project) => {
      const instances = data.instances.filter((i) => i.projectId === project.id && canSeeProject(i, currentUser, can))
      const phases = [...project.phases].sort((a, b) => a.order - b.order)
      const currentPhase = [...phases].reverse().find((phase) => instances.some((i) => i.phaseId === phase.id))

      let progressSum = 0
      let progressCount = 0
      let maxOverdueDays = 0
      let problemCount = 0
      let stuck = false

      instances.forEach((instance) => {
        const view = computeInstanceView(instance)
        progressSum += view.progress
        progressCount += 1
        const relevantActive = view.active.filter((s) => !isAutomaticKind(s.node.kind))
        if (relevantActive.length === 0 && !view.finished) stuck = true
        view.overdue.forEach((s) => {
          problemCount += 1
          if (s.state.dueAt) {
            const days = (Date.now() - new Date(s.state.dueAt).getTime()) / 86_400_000
            if (days > maxOverdueDays) maxOverdueDays = days
          }
        })
      })

      const zeitstatus: Zeitstatus = stuck || maxOverdueDays > 5 ? 'kritisch' : maxOverdueDays > 0 ? 'verzug' : 'im_soll'

      return {
        project,
        currentPhase,
        progress: progressCount > 0 ? progressSum / progressCount : 0,
        zeitstatus,
        verzugTage: Math.round(maxOverdueDays),
        problemCount,
      }
    })
    .sort((a, b) => b.problemCount - a.problemCount)
}

// --- Probleme / Blockierungen ----------------------------------------------------------

export interface ProblemEntry {
  id: string
  title: string
  subtitle: string
  severity: 'kritisch' | 'warnung'
  instanceId?: string
  projectId?: string
}

/** Konzept "Dashboard - Probleme/Blockierungen": Eskalationen + blockierte Schritte, konkret statt nur gezählt. */
export function computeProblems(data: Pick<AppData, 'instances' | 'escalationRules'>, currentUser: User | undefined, can: Permissions): ProblemEntry[] {
  const problems: ProblemEntry[] = []
  const visible = data.instances.filter((i) => i.status === 'aktiv' && canSeeProject(i, currentUser, can))

  const escalations = computeEscalations(visible, data.escalationRules)
  escalations.forEach((e) => {
    problems.push({
      id: `esk-${e.instance.id}-${e.step.node.id}`,
      title: `${e.instance.title}: ${e.step.node.name}`,
      subtitle: `${e.reason} · eskaliert an ${ESCALATION_STAGE_LABEL[e.stage]}`,
      severity: e.stage === 'geschaeftsfuehrer' ? 'kritisch' : 'warnung',
      instanceId: e.instance.id,
      projectId: e.instance.projectId,
    })
  })

  visible.forEach((instance) => {
    computeInstanceView(instance).steps
      .filter((s) => s.status === 'blockiert')
      .forEach((s) => {
        problems.push({
          id: `block-${instance.id}-${s.node.id}`,
          title: `${instance.title}: ${s.node.name}`,
          subtitle: `Blockiert - wartet auf ${s.waitingFor.map((n) => n.name).join(', ') || 'externes Ereignis'}`,
          severity: 'warnung',
          instanceId: instance.id,
          projectId: instance.projectId,
        })
      })
  })

  return problems
}

// --- Kapazität (Dashboard-Kachel, über alle Rollen hinweg) ----------------------------

export interface CapacityRow {
  user: User
  openCount: number
  overdueCount: number
  plannedMinutes: number
  /** Geplante Soll-Zeit als Anteil einer 40-Stunden-Woche - eine echte, nachvollziehbare Kennzahl statt einer erfundenen Prozentzahl. */
  utilizationPercent: number
}

const FULL_WEEK_MINUTES = 40 * 60

export function computeCapacityOverview(data: Pick<AppData, 'instances' | 'users'>): CapacityRow[] {
  const byUser = new Map<string, CapacityRow>()

  data.instances
    .filter((i) => i.status === 'aktiv')
    .forEach((instance) => {
      computeInstanceView(instance).active.forEach((step) => {
        if (isAutomaticKind(step.node.kind)) return
        const { roleId } = resolveEffectiveRole(step.node, instance.snapshot, data.users)
        if (!roleId) return
        const holders = data.users.filter((u) => u.roleIds.includes(roleId))
        const assignee = step.state.assignedUserId
        const targets = assignee ? holders.filter((u) => u.id === assignee) : holders
        const minutes = step.node.duration ? durationToMinutes(step.node.duration) : 0

        targets.forEach((u) => {
          const entry = byUser.get(u.id) ?? { user: u, openCount: 0, overdueCount: 0, plannedMinutes: 0, utilizationPercent: 0 }
          entry.openCount += 1
          if (step.overdue) entry.overdueCount += 1
          entry.plannedMinutes += minutes
          byUser.set(u.id, entry)
        })
      })
    })

  return [...byUser.values()]
    .map((row) => ({ ...row, utilizationPercent: Math.round((row.plannedMinutes / FULL_WEEK_MINUTES) * 100) }))
    .sort((a, b) => b.utilizationPercent - a.utilizationPercent)
}

// --- Freigaben offen --------------------------------------------------------------------

export interface OpenApprovals {
  intern: number
  extern: number
}

export function computeOpenApprovals(data: Pick<AppData, 'instances' | 'activity'>, currentUser: User | undefined, can: Permissions): OpenApprovals {
  let intern = 0
  let extern = 0

  data.instances
    .filter((i) => i.status === 'aktiv' && canSeeProject(i, currentUser, can))
    .forEach((instance) => {
      computeInstanceView(instance).active.forEach((step) => {
        const requirement = step.node.completionRequirements?.find((r) => r.kind === 'freigabe')
        if (!requirement || step.state.approvedByRoleId) return
        if (requirement.externalApproverRole) extern += 1
        else intern += 1
      })
    })

  data.activity
    .filter((a) => a.kind === 'aenderung' && a.requiresApproval && !a.approvedByUserId)
    .forEach(() => {
      intern += 1
    })

  return { intern, extern }
}

// --- Kommunikation -----------------------------------------------------------------------

export interface CommunicationEntry {
  id: string
  text: string
  at: string
  projectId: string
  sent: boolean
}

export function computeRecentCommunication(data: Pick<AppData, 'activity'>, limit = 5): CommunicationEntry[] {
  return data.activity
    .filter((a) => a.kind === 'email_gesendet' || a.kind === 'email_empfangen')
    .slice(0, limit)
    .map((a) => ({ id: a.id, text: a.text, at: a.at, projectId: a.projectId, sent: a.kind === 'email_gesendet' }))
}
