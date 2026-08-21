import type { Priority, ProcessNode, ProcessTemplate } from '../types/process'

export const PRIORITY_ORDER: Priority[] = ['kritisch', 'hoch', 'normal', 'niedrig']

export const PRIORITY_LABEL: Record<Priority, string> = {
  kritisch: 'Kritisch',
  hoch: 'Hoch',
  normal: 'Normal',
  niedrig: 'Niedrig',
}

export const PRIORITY_COLOR: Record<Priority, string> = {
  kritisch: 'bg-red-500/15 text-red-600 dark:text-red-300',
  hoch: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  normal: 'bg-surface-3 text-ink-soft',
  niedrig: 'bg-surface-3 text-ink-faint',
}

/**
 * Zwei Ebenen (Konzept "Prioritäten"): eine explizit am Schritt gesetzte Aufgaben-Priorität
 * gewinnt immer. Fehlt sie, wirkt die Prozess-Priorität als Vorgabe - "Prozess = hoch" darf
 * eine kritische Einzelaufgabe nicht überschreiben, aber eine unpriorisierte Aufgabe erbt sie.
 */
export function effectivePriority(node: Pick<ProcessNode, 'priority'>, template: Pick<ProcessTemplate, 'priority'>): Priority {
  return node.priority ?? template.priority ?? 'normal'
}
