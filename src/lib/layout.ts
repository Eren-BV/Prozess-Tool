import type { ProcessNode, ProcessTemplate } from '../types/process'
import { NODE_KINDS } from './nodeKinds'
import { incomingEdges, startNodes } from './graph'

const LAYER_GAP = 70
const COLUMN_GAP = 60
const ORIGIN = { x: 120, y: 80 }

/**
 * Ebenen-Layout (Longest-Path-Ranking + Schwerpunkt-Sortierung).
 *
 * Wird gebraucht, weil KI-generierte und textbasiert erstellte Prozesse keine
 * Koordinaten mitbringen - ohne Auto-Layout lägen alle Knoten übereinander.
 * Bewusst kein vollständiges Sugiyama: für die typische Prozessgröße (10-25 Schritte)
 * liefert das hier ein sauberes Top-Down-Bild bei einem Bruchteil der Komplexität.
 */
export function autoLayout(template: ProcessTemplate): ProcessNode[] {
  const rank = computeRanks(template)

  const layers = new Map<number, string[]>()
  template.nodes.forEach((n) => {
    const r = rank.get(n.id) ?? 0
    const layer = layers.get(r) ?? []
    layer.push(n.id)
    layers.set(r, layer)
  })

  const sortedRanks = [...layers.keys()].sort((a, b) => a - b)
  const orderIndex = new Map<string, number>()

  // Ebene für Ebene nach dem Mittelwert der Vorgängerpositionen sortieren. Das entwirrt
  // parallele Zweige, ohne dass Kanten sich unnötig kreuzen.
  sortedRanks.forEach((r) => {
    const layer = layers.get(r)!
    const barycenter = new Map<string, number>()
    layer.forEach((id, fallback) => {
      const preds = incomingEdges(template, id)
        .map((e) => orderIndex.get(e.from))
        .filter((v): v is number => v !== undefined)
      barycenter.set(id, preds.length > 0 ? preds.reduce((a, b) => a + b, 0) / preds.length : fallback)
    })
    layer.sort((a, b) => (barycenter.get(a) ?? 0) - (barycenter.get(b) ?? 0))
    layer.forEach((id, i) => orderIndex.set(id, i))
  })

  // Höchste Ebene bestimmt die Gesamtbreite, an der alle Ebenen zentriert werden.
  const layerWidths = new Map<number, number>()
  sortedRanks.forEach((r) => {
    const width = layers
      .get(r)!
      .map((id) => NODE_KINDS[nodeKind(template, id)].width)
      .reduce((sum, w) => sum + w + COLUMN_GAP, -COLUMN_GAP)
    layerWidths.set(r, width)
  })
  const maxWidth = Math.max(0, ...layerWidths.values())

  const positions = new Map<string, { x: number; y: number }>()
  let y = ORIGIN.y
  sortedRanks.forEach((r) => {
    const layer = layers.get(r)!
    const layerHeight = Math.max(...layer.map((id) => NODE_KINDS[nodeKind(template, id)].height))
    let x = ORIGIN.x + (maxWidth - (layerWidths.get(r) ?? 0)) / 2
    layer.forEach((id) => {
      const meta = NODE_KINDS[nodeKind(template, id)]
      // Innerhalb der Ebene vertikal zentrieren, damit unterschiedlich hohe Formen
      // (z.B. Rauten neben Rechtecken) auf einer Linie sitzen.
      positions.set(id, { x, y: y + (layerHeight - meta.height) / 2 })
      x += meta.width + COLUMN_GAP
    })
    y += layerHeight + LAYER_GAP
  })

  return template.nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position }))
}

function nodeKind(template: ProcessTemplate, id: string) {
  return template.nodes.find((n) => n.id === id)!.kind
}

/**
 * Ebene = längster Pfad vom Start. Rückwärtskanten (Nachfass-Schleifen) werden über
 * eine Besuchsmarke gekappt, sonst würde die Rekursion bei Zyklen nicht terminieren.
 */
function computeRanks(template: ProcessTemplate): Map<string, number> {
  const rank = new Map<string, number>()
  const inProgress = new Set<string>()

  const visit = (id: string): number => {
    const cached = rank.get(id)
    if (cached !== undefined) return cached
    if (inProgress.has(id)) return 0
    inProgress.add(id)
    const preds = incomingEdges(template, id)
    const value = preds.length === 0 ? 0 : Math.max(...preds.map((e) => visit(e.from) + 1))
    inProgress.delete(id)
    rank.set(id, value)
    return value
  }

  startNodes(template).forEach((n) => visit(n.id))
  template.nodes.forEach((n) => visit(n.id))
  return rank
}
