import type { NodeKind, ProcessNode } from '../types/process'
import { createId } from './id'
import { NODE_KINDS } from './nodeKinds'

/** Legt einen neuen Schritt mit sinnvollen Vorgaben an. */
export function createNode(kind: ProcessNode['kind'], position: { x: number; y: number }): ProcessNode {
  const defaults: Partial<Record<ProcessNode['kind'], string>> = {
    start: 'Prozess startet',
    aufgabe: 'Neue Aufgabe',
    entscheidung: 'Bedingung erfüllt?',
    dokument: 'Dokument',
    checkliste: 'Checkliste',
    benachrichtigung: 'Rolle informieren',
    warten: 'Warten auf …',
    ende: 'Ende',
  }
  return {
    id: createId('node'),
    kind,
    name: defaults[kind] ?? NODE_KINDS[kind].label,
    checklist: [],
    notify: [],
    position,
    ...(kind === 'entscheidung' ? { condition: '' } : {}),
    ...(kind === 'warten' ? { wait: { kind: 'ereignis' as const, event: '' } } : {}),
  }
}

/**
 * Patch für einen schnellen Typwechsel an einem bestehenden Schritt.
 *
 * Ergänzt nur die Felder, die der neue Typ braucht und die noch fehlen (z.B. eine
 * Bedingung bei "wird Entscheidung") - vorhandene Inhalte wie Beschreibung,
 * Verantwortlicher oder Checkliste bleiben unverändert erhalten, wie im Konzept
 * gefordert ("Inhalte sollen erhalten bleiben").
 */
export function applyKindChange(node: ProcessNode, kind: NodeKind): Partial<ProcessNode> {
  const patch: Partial<ProcessNode> = { kind }
  if (kind === 'entscheidung' && node.condition === undefined) {
    patch.condition = node.name
  }
  if (kind === 'warten' && !node.wait) {
    patch.wait = { kind: 'ereignis', event: '' }
  }
  return patch
}
