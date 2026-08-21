import type { AppData, Role, Team, User } from '../types/process'
import { computeInstanceView } from './engine/runtime'
import { isAutomaticKind } from './nodeKinds'
import { resolveEffectiveRole } from './deputy'
import { durationToMinutes } from './format'

export interface UserCapacity {
  user: User
  openCount: number
  overdueCount: number
  /** Aufgaben mit Fälligkeit in den nächsten 7 Tagen (inkl. überfällig). */
  dueThisWeek: number
  /** Summe der Soll-Bearbeitungszeit aller offenen, dieser Person zuzurechnenden Aufgaben. */
  plannedMinutes: number
}

/**
 * Kapazitätsübersicht je Rolle (Konzept "Kapazitätsübersicht"): zeigt nicht nur die
 * Aufgabenzahl, sondern auch Auslastung diese Woche, Überfällige und geplante Soll-Zeit -
 * erst damit lässt sich "Thomas ist überlastet → an Markus übertragen" wirklich beurteilen.
 * Eine Aufgabe zählt bei der Person, der sie explizit zugewiesen ist, sonst bei ALLEN
 * Trägern der (ggf. per Vertretung aufgelösten) Rolle - ohne feste 1:1-Zuordnung ist das
 * die ehrlichste Näherung an "wer könnte das gerade bearbeiten".
 */
export function computeCapacityByRole(data: Pick<AppData, 'instances' | 'users'>, role: Role): UserCapacity[] {
  const holders = data.users.filter((u) => u.roleIds.includes(role.id))
  const byUser = new Map<string, UserCapacity>(holders.map((u) => [u.id, { user: u, openCount: 0, overdueCount: 0, dueThisWeek: 0, plannedMinutes: 0 }]))
  const weekFromNow = Date.now() + 7 * 86_400_000

  data.instances
    .filter((i) => i.status === 'aktiv')
    .forEach((instance) => {
      computeInstanceView(instance).active.forEach((step) => {
        if (isAutomaticKind(step.node.kind)) return
        const { roleId } = resolveEffectiveRole(step.node, instance.snapshot, data.users)
        if (roleId !== role.id) return

        const assignee = step.state.assignedUserId
        const targets = assignee ? holders.filter((u) => u.id === assignee) : holders
        const minutes = step.node.duration ? durationToMinutes(step.node.duration) : 0
        const dueSoon = step.overdue || (step.state.dueAt ? new Date(step.state.dueAt).getTime() <= weekFromNow : false)

        targets.forEach((u) => {
          const entry = byUser.get(u.id)
          if (!entry) return
          entry.openCount += 1
          if (step.overdue) entry.overdueCount += 1
          if (dueSoon) entry.dueThisWeek += 1
          entry.plannedMinutes += minutes
        })
      })
    })

  return [...byUser.values()].sort((a, b) => b.openCount - a.openCount)
}

/** Kapazität einer einzelnen Person über alle ihre Rollen hinweg - Baustein für die teamweite Sicht unten. */
export function computeUserCapacity(data: Pick<AppData, 'instances' | 'users'>, user: User): UserCapacity {
  const entry: UserCapacity = { user, openCount: 0, overdueCount: 0, dueThisWeek: 0, plannedMinutes: 0 }
  const weekFromNow = Date.now() + 7 * 86_400_000

  data.instances
    .filter((i) => i.status === 'aktiv')
    .forEach((instance) => {
      computeInstanceView(instance).active.forEach((step) => {
        if (isAutomaticKind(step.node.kind)) return
        const { roleId } = resolveEffectiveRole(step.node, instance.snapshot, data.users)
        const assignee = step.state.assignedUserId
        const appliesToUser = assignee ? assignee === user.id : Boolean(roleId && user.roleIds.includes(roleId))
        if (!appliesToUser) return

        const minutes = step.node.duration ? durationToMinutes(step.node.duration) : 0
        const dueSoon = step.overdue || (step.state.dueAt ? new Date(step.state.dueAt).getTime() <= weekFromNow : false)
        entry.openCount += 1
        if (step.overdue) entry.overdueCount += 1
        if (dueSoon) entry.dueThisWeek += 1
        entry.plannedMinutes += minutes
      })
    })

  return entry
}

/** Kapazitätsübersicht je Team (Konzept "Teams/Abteilungen") - Summe der Einzelkapazität aller Mitglieder. */
export function computeCapacityByTeam(data: Pick<AppData, 'instances' | 'users'>, team: Pick<Team, 'id'>): UserCapacity[] {
  return data.users
    .filter((u) => u.teamId === team.id)
    .map((u) => computeUserCapacity(data, u))
    .sort((a, b) => b.openCount - a.openCount)
}
