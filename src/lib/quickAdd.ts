import type { NodeKind, ProcessNode } from '../types/process'
import type { Box } from './shapes'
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

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

/**
 * Position für den neuen, per Schnell-Einfügen erzeugten Baustein.
 *
 * Landet die berechnete Position auf einem bestehenden Baustein (z.B. weil dort schon
 * über eine andere Kante etwas angehängt wurde), wird in derselben Richtung schrittweise
 * weitergerückt, bis eine freie Stelle gefunden ist - sonst würden sich neue und
 * bestehende Bausteine überlappend übereinander stapeln.
 */
export function quickInsertPosition(
  node: ProcessNode,
  side: Side,
  newWidth: number,
  newHeight: number,
  existingNodes: ProcessNode[] = [],
): { x: number; y: number } {
  const box = boxOf(node)
  const base = (() => {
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
  })()

  const otherBoxes = existingNodes.filter((n) => n.id !== node.id).map(boxOf)
  const step = { oben: { x: 0, y: -1 }, unten: { x: 0, y: 1 }, links: { x: -1, y: 0 }, rechts: { x: 1, y: 0 } }[side]
  let position = base
  let attempts = 0
  while (otherBoxes.some((other) => overlaps({ ...position, width: newWidth, height: newHeight }, other)) && attempts < 20) {
    position = { x: position.x + step.x * (newWidth + QUICK_ADD_GAP), y: position.y + step.y * (newHeight + QUICK_ADD_GAP) }
    attempts += 1
  }
  return position
}
