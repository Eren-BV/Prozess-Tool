import type { NodeKind } from '../types/process'

export interface NodeKindMeta {
  kind: NodeKind
  label: string
  /** Kurzerklärung für Palette und Tooltips - der Nutzer soll kein BPMN lernen müssen. */
  hint: string
  /** Akzentfarbe (Hex, damit sie auch im SVG direkt nutzbar ist). */
  color: string
  width: number
  height: number
}

/**
 * Zentrale Definition aller Bausteine (Konzept §4). Größen stehen hier, weil Canvas,
 * Auto-Layout und Kanten-Geometrie dieselben Maße brauchen.
 */
export const NODE_KINDS: Record<NodeKind, NodeKindMeta> = {
  start: {
    kind: 'start',
    label: 'Start',
    hint: 'Auslöser des Prozesses. Jeder Prozess braucht mindestens einen Start.',
    color: '#22c55e',
    width: 150,
    height: 56,
  },
  aufgabe: {
    kind: 'aufgabe',
    label: 'Aufgabe',
    hint: 'Eine Person oder ein System führt eine konkrete Tätigkeit aus.',
    color: '#3b82f6',
    width: 210,
    height: 82,
  },
  entscheidung: {
    kind: 'entscheidung',
    label: 'Entscheidung',
    hint: 'Der Prozess teilt sich abhängig von einer Bedingung. Mehr als zwei Wege sind möglich.',
    color: '#f59e0b',
    width: 190,
    height: 110,
  },
  dokument: {
    kind: 'dokument',
    label: 'Dokument',
    hint: 'Ein Dokument wird erstellt, benötigt, geprüft oder übergeben.',
    color: '#a855f7',
    width: 190,
    height: 82,
  },
  checkliste: {
    kind: 'checkliste',
    label: 'Checkliste',
    hint: 'Mehrere Punkte müssen abgehakt werden, bevor es weitergeht.',
    color: '#14b8a6',
    width: 200,
    height: 82,
  },
  benachrichtigung: {
    kind: 'benachrichtigung',
    label: 'Benachrichtigung',
    hint: 'Eine Rolle wird automatisch informiert. Läuft ohne Zutun durch.',
    color: '#ec4899',
    width: 190,
    height: 70,
  },
  warten: {
    kind: 'warten',
    label: 'Wartepunkt',
    hint: 'Es geht erst nach einer Zeit oder einem externen Ereignis weiter.',
    color: '#64748b',
    width: 180,
    height: 74,
  },
  ende: {
    kind: 'ende',
    label: 'Ende',
    hint: 'Endpunkt. Ein Prozess darf mehrere Enden haben (z.B. gewonnen / verloren).',
    color: '#ef4444',
    width: 150,
    height: 56,
  },
}

/** Reihenfolge in der Bausteinpalette. */
export const PALETTE_ORDER: NodeKind[] = [
  'start',
  'aufgabe',
  'entscheidung',
  'dokument',
  'checkliste',
  'benachrichtigung',
  'warten',
  'ende',
]

/** Schritte, die im laufenden Prozess von einem Menschen erledigt werden müssen. */
export function isManualKind(kind: NodeKind): boolean {
  return kind === 'aufgabe' || kind === 'entscheidung' || kind === 'dokument' || kind === 'checkliste'
}

/**
 * Schritte, die die Engine ohne Zutun durchlaufen lässt.
 *
 * Start und Ende sind Marken im Ablauf, keine Arbeit - und eine Benachrichtigung
 * verschickt das System selbst. Würde das Ende auf eine Bestätigung warten, bliebe
 * jeder Prozess auf 80% stehen und ein "Erledigt"-Knopf ohne Tätigkeit dahinter
 * tauchte in der Aufgabenliste auf.
 */
export function isAutomaticKind(kind: NodeKind): boolean {
  return kind === 'start' || kind === 'ende' || kind === 'benachrichtigung'
}
