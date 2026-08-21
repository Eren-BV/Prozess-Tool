import type { NodeKind, ProcessNode } from '../types/process'
import { boxOf } from './shapes'

export type Side = 'oben' | 'unten' | 'links' | 'rechts'

const QUICK_ADD_GAP = 60

export function quickAddSides(kind: NodeKind): Side[] {
  if (kind === 'ende') return []
  if (kind === 'start') return ['unten', 'links', 'rechts']
  return ['oben', 'unten', 'links', 'rechts']
}

/** Punkt am Rand des Bausteins, an dem der Schnell-Einfügen-Knopf sitzt. */
export function quickAddAnchor(node: ProcessNode, side: Side): { x: number; y: number } {
  const box = boxOf(node)
  switch (side) {
    case 'oben':
      return { x: box.x + box.width / 2, y: box.y - 18 }
    case 'unten':
      return { x: box.x + box.width / 2, y: box.y + box.height + 18 }
    case 'links':
      return { x: box.x - 18, y: box.y + box.height / 2 }
    case 'rechts':
      return { x: box.x + box.width + 18, y: box.y + box.height / 2 }
  }
}

/** Position für den neuen, per Schnell-Einfügen erzeugten Baustein. */
export function quickInsertPosition(node: ProcessNode, side: Side, newWidth: number, newHeight: number): { x: number; y: number } {
  const box = boxOf(node)
  switch (side) {
    case 'oben':
      return { x: box.x + box.width / 2 - newWidth / 2, y: box.y - newHeight - QUICK_ADD_GAP }
    case 'unten':
      return { x: box.x + box.width / 2 - newWidth / 2, y: box.y + box.height + QUICK_ADD_GAP }
    case 'links':
      return { x: box.x - newWidth - QUICK_ADD_GAP, y: box.y + box.height / 2 - newHeight / 2 }
    case 'rechts':
      return { x: box.x + box.width + QUICK_ADD_GAP, y: box.y + box.height / 2 - newHeight / 2 }
  }
}
