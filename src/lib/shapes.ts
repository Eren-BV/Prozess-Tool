import type { NodeKind, ProcessEdge, ProcessNode } from '../types/process'
import { NODE_KINDS } from './nodeKinds'

/** Geometrie der Bausteine und Pfeile - gemeinsam genutzt von Editor und Leseansicht. */

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export function boxOf(node: ProcessNode): Box {
  const meta = NODE_KINDS[node.kind]
  return { x: node.position.x, y: node.position.y, width: meta.width, height: meta.height }
}

/**
 * Umriss je Bausteintyp. Die Formen müssen sich auf einen Blick unterscheiden lassen
 * (Konzept §4) - deshalb bekommt jeder Typ eine eigene Silhouette und nicht nur eine
 * andere Farbe.
 */
export function shapePath(kind: NodeKind, box: Box): string {
  const { x, y, width: w, height: h } = box

  switch (kind) {
    case 'start':
    case 'ende': {
      // Stadion-Form: klar als Anfang/Ende erkennbar.
      const r = h / 2
      return `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`
    }
    case 'entscheidung': {
      // Raute.
      const cx = x + w / 2
      const cy = y + h / 2
      return `M ${cx} ${y} L ${x + w} ${cy} L ${cx} ${y + h} L ${x} ${cy} Z`
    }
    case 'dokument': {
      // Rechteck mit gewellter Unterkante - die klassische Dokumentenform.
      const wave = 14
      const bottom = y + h - wave
      return [
        `M ${x} ${y + 6}`,
        `Q ${x} ${y} ${x + 6} ${y}`,
        `H ${x + w - 6}`,
        `Q ${x + w} ${y} ${x + w} ${y + 6}`,
        `V ${bottom}`,
        `C ${x + w * 0.75} ${bottom + wave * 1.6} ${x + w * 0.25} ${bottom - wave * 1.2} ${x} ${bottom + wave * 0.5}`,
        'Z',
      ].join(' ')
    }
    case 'checkliste': {
      // Rechteck mit abgeknickter oberer rechter Ecke (Klemmbrett-Andeutung).
      const cut = 18
      return [
        `M ${x + 8} ${y}`,
        `H ${x + w - cut}`,
        `L ${x + w} ${y + cut}`,
        `V ${y + h - 8}`,
        `Q ${x + w} ${y + h} ${x + w - 8} ${y + h}`,
        `H ${x + 8}`,
        `Q ${x} ${y + h} ${x} ${y + h - 8}`,
        `V ${y + 8}`,
        `Q ${x} ${y} ${x + 8} ${y}`,
        'Z',
      ].join(' ')
    }
    case 'benachrichtigung': {
      // Sprechblasen-Andeutung: unten links ein kleiner Zipfel.
      const tail = 10
      const bh = h - tail
      return [
        `M ${x + 10} ${y}`,
        `H ${x + w - 10}`,
        `Q ${x + w} ${y} ${x + w} ${y + 10}`,
        `V ${y + bh - 10}`,
        `Q ${x + w} ${y + bh} ${x + w - 10} ${y + bh}`,
        `H ${x + 42}`,
        `L ${x + 28} ${y + h}`,
        `L ${x + 26} ${y + bh}`,
        `H ${x + 10}`,
        `Q ${x} ${y + bh} ${x} ${y + bh - 10}`,
        `V ${y + 10}`,
        `Q ${x} ${y} ${x + 10} ${y}`,
        'Z',
      ].join(' ')
    }
    case 'warten': {
      // Sechseck - signalisiert "hier geht es nicht sofort weiter".
      const notch = 20
      return [
        `M ${x + notch} ${y}`,
        `H ${x + w - notch}`,
        `L ${x + w} ${y + h / 2}`,
        `L ${x + w - notch} ${y + h}`,
        `H ${x + notch}`,
        `L ${x} ${y + h / 2}`,
        'Z',
      ].join(' ')
    }
    case 'aufgabe':
    default: {
      const r = 10
      return `M ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} H ${x + r} Q ${x} ${y + h} ${x} ${y + h - r} V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`
    }
  }
}

export interface EdgeGeometry {
  path: string
  labelX: number
  labelY: number
  /** Start-/Endpunkt des Pfades - Grundlage für die Reconnect-Griffe am selektierten Pfeil. */
  sx: number
  sy: number
  tx: number
  ty: number
}

/**
 * Pfeilverlauf zwischen zwei Bausteinen.
 *
 * Nach unten wird als weiche S-Kurve gezeichnet, Rückwärtskanten (z.B. eine
 * Nachfass-Schleife) werden seitlich außen herumgeführt. Ohne diese Sonderbehandlung
 * liefe ein Rücksprung mitten durch die Knoten und wäre nicht lesbar.
 */
export function edgeGeometry(from: ProcessNode, to: ProcessNode): EdgeGeometry {
  const a = boxOf(from)
  const b = boxOf(to)

  const aCx = a.x + a.width / 2
  const bCx = b.x + b.width / 2
  const goingDown = b.y > a.y + a.height / 2

  if (goingDown) {
    const sx = aCx
    const sy = a.y + a.height
    const tx = bCx
    const ty = b.y
    const dy = Math.max(28, (ty - sy) / 2)
    return {
      path: `M ${sx} ${sy} C ${sx} ${sy + dy}, ${tx} ${ty - dy}, ${tx} ${ty}`,
      labelX: (sx + tx) / 2,
      labelY: sy + (ty - sy) / 2,
      sx,
      sy,
      tx,
      ty,
    }
  }

  // Rücksprung: rechts heraus, außen herum, links wieder hinein.
  const sx = a.x + a.width
  const sy = a.y + a.height / 2
  const tx = b.x + b.width
  const ty = b.y + b.height / 2
  const detour = Math.max(a.x + a.width, b.x + b.width) + 70
  return {
    path: `M ${sx} ${sy} C ${detour} ${sy}, ${detour} ${ty}, ${tx} ${ty}`,
    labelX: detour - 10,
    labelY: (sy + ty) / 2,
    sx,
    sy,
    tx,
    ty,
  }
}

export function edgeEndpoints(nodes: ProcessNode[], edge: ProcessEdge) {
  const from = nodes.find((n) => n.id === edge.from)
  const to = nodes.find((n) => n.id === edge.to)
  if (!from || !to) return null
  return { from, to }
}

/** Umschließendes Rechteck aller Bausteine - Grundlage für "Alles einpassen". */
export function graphBounds(nodes: ProcessNode[]) {
  if (nodes.length === 0) return null
  const boxes = nodes.map(boxOf)
  return {
    minX: Math.min(...boxes.map((b) => b.x)),
    minY: Math.min(...boxes.map((b) => b.y)),
    maxX: Math.max(...boxes.map((b) => b.x + b.width)),
    maxY: Math.max(...boxes.map((b) => b.y + b.height)),
  }
}
