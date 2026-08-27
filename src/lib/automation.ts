import type {
  AutomationAction,
  AutomationActionKind,
  AutomationCondition,
  AutomationConditionField,
  AutomationRule,
  AutomationTriggerKind,
  ProcessInstance,
  ProcessNode,
} from '../types/process'
import { effectivePriority } from './priority'

export const TRIGGER_LABEL: Record<AutomationTriggerKind, string> = {
  schritt_abgeschlossen: 'Wenn ein Schritt abgeschlossen wird',
  schritt_ueberfaellig: 'Wenn ein Schritt überfällig wird',
  prozess_gestartet: 'Wenn ein Prozess gestartet wird',
}

export const CONDITION_FIELD_LABEL: Record<AutomationConditionField, string> = {
  rolle: 'und die Rolle des Schritts ist',
  prioritaet: 'und die Priorität ist',
  vorlage: 'und die Prozessvorlage ist',
  schritt: 'und der Schritt ist',
}

export const ACTION_KIND_LABEL: Record<AutomationActionKind, string> = {
  benachrichtigen: 'Rolle benachrichtigen',
  prioritaet_setzen: 'Priorität setzen',
  aktivitaet_eintragen: 'In Projektakte eintragen',
  projekt_status_setzen: 'Projektstatus setzen',
}

export interface AutomationEvent {
  kind: AutomationTriggerKind
  instance: ProcessInstance
  /** Bei schritt_*: der konkrete Schritt, der das Ereignis ausgelöst hat. */
  node?: ProcessNode
}

function conditionMatches(event: AutomationEvent, condition: AutomationCondition): boolean {
  switch (condition.field) {
    case 'rolle':
      return event.node?.roleId === condition.value
    case 'prioritaet':
      return event.node
        ? effectivePriority(event.node, event.instance.snapshot) === condition.value
        : (event.instance.snapshot.priority ?? 'normal') === condition.value
    case 'vorlage':
      return event.instance.templateId === condition.value
    case 'schritt':
      return event.node?.id === condition.value && event.instance.templateId === condition.templateId
    default:
      return true
  }
}

/** Welche aktiven Regeln zu diesem Ereignis passen - alle Bedingungen einer Regel müssen zutreffen (UND). */
export function matchingRules(event: AutomationEvent, rules: AutomationRule[]): AutomationRule[] {
  return rules.filter((rule) => rule.active && rule.trigger === event.kind && rule.conditions.every((c) => conditionMatches(event, c)))
}

export function describeAction(action: AutomationAction): string {
  switch (action.kind) {
    case 'benachrichtigen':
      return action.text ? `Rolle benachrichtigen: „${action.text}"` : 'Rolle benachrichtigen'
    case 'prioritaet_setzen':
      return `Priorität setzen auf „${action.priority ?? '—'}"`
    case 'aktivitaet_eintragen':
      return action.text ? `In Projektakte eintragen: „${action.text}"` : 'In Projektakte eintragen'
    case 'projekt_status_setzen':
      return `Projektstatus setzen auf „${action.projectStatus ?? '—'}"`
    default:
      return ''
  }
}
