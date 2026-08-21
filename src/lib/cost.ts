import type { ProcessInstance, ProcessNode, Project, Role } from '../types/process'
import { durationToMinutes } from './format'
import { isAutomaticKind } from './nodeKinds'

/** Zeitkosten eines Schrittes: Soll-Zeit × Stundensatz der verantwortlichen Rolle, plus Fixkosten (Konzept "Prozesskosten"). */
export function computeStepPlannedCost(node: Pick<ProcessNode, 'duration' | 'roleId' | 'fixedCost'>, roles: Role[]): number {
  const role = roles.find((r) => r.id === node.roleId)
  const rate = role?.hourlyRate ?? 0
  const minutes = node.duration ? durationToMinutes(node.duration) : 0
  return (minutes / 60) * rate + (node.fixedCost ?? 0)
}

/** Ist-Kosten aus der tatsächlich erfassten Bearbeitungszeit (Start/Stop-Zeiterfassung) statt der Soll-Zeit. */
export function computeStepActualCost(node: Pick<ProcessNode, 'roleId' | 'fixedCost'>, workSeconds: number | undefined, roles: Role[]): number {
  const role = roles.find((r) => r.id === node.roleId)
  const rate = role?.hourlyRate ?? 0
  return ((workSeconds ?? 0) / 3600) * rate + (node.fixedCost ?? 0)
}

export interface InstanceCost {
  planned: number
  actual: number
  /** Zusätzliche Kosten allein durch Zeitüberschreitung (Ist über Soll) - macht Verzögerungskosten sichtbar (Konzept "Kosten durch Verzögerungen"). */
  delayCost: number
}

/** Kosten einer laufenden/abgeschlossenen Instanz, aufsummiert über alle relevanten Schritte. */
export function computeInstanceCost(instance: ProcessInstance, roles: Role[]): InstanceCost {
  let planned = 0
  let actual = 0
  let delayCost = 0

  instance.snapshot.nodes
    .filter((n) => !isAutomaticKind(n.kind) && n.kind !== 'start' && n.kind !== 'ende')
    .forEach((node) => {
      const state = instance.steps.find((s) => s.nodeId === node.id)
      const stepPlanned = computeStepPlannedCost(node, roles)
      planned += stepPlanned

      if (state?.workSeconds) {
        const stepActual = computeStepActualCost(node, state.workSeconds, roles)
        actual += stepActual
        if (stepActual > stepPlanned) delayCost += stepActual - stepPlanned
      }
    })

  return { planned, actual, delayCost }
}

/** Kosten aller Prozesse eines Projekts zusammengefasst. */
export function computeProjectCost(project: Pick<Project, 'id'>, instances: ProcessInstance[], roles: Role[]): InstanceCost {
  return instances
    .filter((i) => i.projectId === project.id)
    .reduce(
      (sum, i) => {
        const c = computeInstanceCost(i, roles)
        return { planned: sum.planned + c.planned, actual: sum.actual + c.actual, delayCost: sum.delayCost + c.delayCost }
      },
      { planned: 0, actual: 0, delayCost: 0 },
    )
}

export interface RoleCostRow {
  role: Role
  planned: number
  actual: number
}

/** Kosten je Rolle über eine Menge von Instanzen - zeigt, wo im Betrieb das Geld für Prozessarbeit hingeht. */
export function computeCostByRole(instances: ProcessInstance[], roles: Role[]): RoleCostRow[] {
  const byRole = new Map<string, RoleCostRow>()

  instances.forEach((instance) => {
    instance.snapshot.nodes
      .filter((n) => !isAutomaticKind(n.kind) && n.kind !== 'start' && n.kind !== 'ende' && n.roleId)
      .forEach((node) => {
        const role = roles.find((r) => r.id === node.roleId)
        if (!role) return
        const state = instance.steps.find((s) => s.nodeId === node.id)
        const entry = byRole.get(role.id) ?? { role, planned: 0, actual: 0 }
        entry.planned += computeStepPlannedCost(node, roles)
        if (state?.workSeconds) entry.actual += computeStepActualCost(node, state.workSeconds, roles)
        byRole.set(role.id, entry)
      })
  })

  return [...byRole.values()].sort((a, b) => b.planned - a.planned)
}

export function formatEuro(value: number): string {
  return value.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
}
