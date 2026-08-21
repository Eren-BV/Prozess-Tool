import type { EscalationRule, EscalationStage, ProcessInstance } from '../types/process'
import type { StepView } from './engine/runtime'
import { computeInstanceView } from './engine/runtime'
import { isAutomaticKind } from './nodeKinds'

export const ESCALATION_STAGE_LABEL: Record<EscalationStage, string> = {
  mitarbeiter: 'Mitarbeiter',
  projektleiter: 'Projektleiter',
  geschaeftsfuehrer: 'Geschäftsführer',
}

export const ESCALATION_STAGE_ORDER: EscalationStage[] = ['mitarbeiter', 'projektleiter', 'geschaeftsfuehrer']

export interface Escalation {
  instance: ProcessInstance
  step: StepView
  category: 'termin' | 'zeit'
  stage: EscalationStage
  reason: string
}

/**
 * Eskaliert NACH OBEN, wenn eine Abweichung bestehen bleibt - bewusst getrennt von
 * `NotifyRule` (informiert nur die zuständige Rolle). Termin-Eskalation schaut auf
 * Tage seit Fälligkeit, Zeit-Eskalation auf die Soll-Zeit-Überschreitung eines bereits
 * abgeschlossenen Schrittes sowie wiederholte Überschreitungen (Konzept "Eskalationsregeln").
 */
export function computeEscalations(instances: ProcessInstance[], rules: EscalationRule[]): Escalation[] {
  const results: Escalation[] = []
  const active = instances.filter((i) => i.status === 'aktiv')

  const terminRule = rules.find((r) => r.category === 'termin' && r.active)
  const zeitRule = rules.find((r) => r.category === 'zeit' && r.active)

  active.forEach((instance) => {
    const view = computeInstanceView(instance)
    view.active
      .filter((s) => !isAutomaticKind(s.node.kind))
      .forEach((step) => {
        if (terminRule?.terminStages && step.overdue && step.state.dueAt) {
          const daysOverdue = (Date.now() - new Date(step.state.dueAt).getTime()) / 86_400_000
          const stage = stageForDays(terminRule.terminStages, daysOverdue)
          if (stage) {
            results.push({
              instance,
              step,
              category: 'termin',
              stage,
              reason: `${Math.round(daysOverdue)} Tag(e) überfällig`,
            })
          }
        }
      })
  })

  if (zeitRule?.zeitSchwellePercent) {
    const overshootByPerson = new Map<string, number>()
    active.forEach((instance) => {
      instance.steps.forEach((state) => {
        const node = instance.snapshot.nodes.find((n) => n.id === state.nodeId)
        if (!node?.duration || !state.completedAt || !state.workSeconds) return
        const sollSeconds = toSeconds(node.duration.value, node.duration.unit)
        if (sollSeconds <= 0) return
        const overshoot = ((state.workSeconds - sollSeconds) / sollSeconds) * 100
        if (overshoot < zeitRule.zeitSchwellePercent!) return
        const person = state.completedByUserId ?? 'unbekannt'
        overshootByPerson.set(person, (overshootByPerson.get(person) ?? 0) + 1)

        const view = computeInstanceView(instance)
        const step = view.byNodeId.get(node.id)
        if (!step) return
        const repeated = overshootByPerson.get(person) ?? 1
        const stage: EscalationStage =
          repeated >= (zeitRule.wiederholungenSchwelle ?? 3)
            ? 'geschaeftsfuehrer'
            : repeated >= 2
              ? 'projektleiter'
              : 'mitarbeiter'
        results.push({
          instance,
          step,
          category: 'zeit',
          stage,
          reason: `Soll-Zeit um ${Math.round(overshoot)}% überschritten${repeated > 1 ? ` (${repeated}. Mal)` : ''}`,
        })
      })
    })
  }

  return results
}

function stageForDays(
  stages: { stage: EscalationStage; afterDays: number }[],
  daysOverdue: number,
): EscalationStage | undefined {
  const eligible = stages.filter((s) => daysOverdue >= s.afterDays).sort((a, b) => b.afterDays - a.afterDays)
  return eligible[0]?.stage
}

function toSeconds(value: number, unit: 'min' | 'std' | 'tage' | 'wochen'): number {
  switch (unit) {
    case 'min':
      return value * 60
    case 'std':
      return value * 3600
    case 'tage':
      return value * 86_400
    case 'wochen':
      return value * 604_800
  }
}
