import type { ProcessInstance, ProcessNode } from '../types/process'
import { subtractCalendarDuration } from './format'

export interface ScheduledReminder {
  node: ProcessNode
  dueAt: Date
  overdue: boolean
}

/**
 * Rückwärtsplanung (Konzept §10).
 *
 * Für jeden Schritt mit `scheduleAnchor` + `leadTime` wird ein Termin errechnet, der
 * unabhängig vom normalen Ablauf-Status ist: "Fenster bestellen" mit 8 Wochen Vorlauf
 * vor Baustart soll auftauchen, LANGE bevor der eigentliche Prozessfluss den Schritt
 * überhaupt aktivieren würde (der hängt ja an ganz anderen Vorgängern). Das ist bewusst
 * eine separate Vormerkung und keine echte Vorzeit-Aktivierung - sonst würde die
 * Abhängigkeitslogik der Engine durchbrochen (ein Schritt wäre "aktiv", obwohl seine
 * Vorgänger noch offen sind).
 */
export function computeScheduledReminders(instance: ProcessInstance): ScheduledReminder[] {
  const stateByNode = new Map(instance.steps.map((s) => [s.nodeId, s]))
  const reminders: ScheduledReminder[] = []

  for (const node of instance.snapshot.nodes) {
    if (!node.scheduleAnchor || !node.leadTime) continue
    const state = stateByNode.get(node.id)
    if (state?.completedAt) continue

    const anchorRaw = node.scheduleAnchor === 'projektstart' ? instance.plannedStart : instance.plannedEnd
    if (!anchorRaw) continue

    const dueAt = subtractCalendarDuration(new Date(anchorRaw), node.leadTime)
    reminders.push({ node, dueAt, overdue: dueAt.getTime() < Date.now() })
  }

  return reminders.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
}
