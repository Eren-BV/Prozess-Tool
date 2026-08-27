import type { ProcessEdge, ProcessNode, ProcessTemplate } from '../types/process'

export function nodeById(template: ProcessTemplate, id: string): ProcessNode | undefined {
  return template.nodes.find((n) => n.id === id)
}

export function incomingEdges(template: ProcessTemplate, nodeId: string): ProcessEdge[] {
  return template.edges.filter((e) => e.to === nodeId)
}

export function outgoingEdges(template: ProcessTemplate, nodeId: string): ProcessEdge[] {
  return template.edges.filter((e) => e.from === nodeId)
}

/** Vorgänger-Schritte - abgeleitet, nie separat gespeichert (Konzept §5/§14). */
export function predecessors(template: ProcessTemplate, nodeId: string): ProcessNode[] {
  return incomingEdges(template, nodeId)
    .map((e) => nodeById(template, e.from))
    .filter((n): n is ProcessNode => n !== undefined)
}

export function successors(template: ProcessTemplate, nodeId: string): ProcessNode[] {
  return outgoingEdges(template, nodeId)
    .map((e) => nodeById(template, e.to))
    .filter((n): n is ProcessNode => n !== undefined)
}

export function startNodes(template: ProcessTemplate): ProcessNode[] {
  const explicit = template.nodes.filter((n) => n.kind === 'start')
  if (explicit.length > 0) return explicit
  // Fallback für unfertige Entwürfe: alles ohne Vorgänger gilt als Einstieg.
  return template.nodes.filter((n) => incomingEdges(template, n.id).length === 0)
}

/**
 * Topologische Reihenfolge für die Textansicht. Zyklen (z.B. Nachfass-Schleifen) sind
 * erlaubt - übrig gebliebene Knoten werden hinten in Originalreihenfolge angehängt,
 * damit die Liste nie Schritte verschluckt.
 */
export function topologicalOrder(template: ProcessTemplate): ProcessNode[] {
  const indegree = new Map<string, number>()
  template.nodes.forEach((n) => indegree.set(n.id, 0))
  template.edges.forEach((e) => {
    if (indegree.has(e.to)) indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1)
  })

  const queue = startNodes(template)
    .map((n) => n.id)
    .filter((id) => (indegree.get(id) ?? 0) === 0)
  template.nodes.forEach((n) => {
    if ((indegree.get(n.id) ?? 0) === 0 && !queue.includes(n.id)) queue.push(n.id)
  })

  const ordered: ProcessNode[] = []
  const visited = new Set<string>()
  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    const node = nodeById(template, id)
    if (node) ordered.push(node)
    outgoingEdges(template, id).forEach((e) => {
      const next = (indegree.get(e.to) ?? 0) - 1
      indegree.set(e.to, next)
      if (next <= 0 && !visited.has(e.to)) queue.push(e.to)
    })
  }

  template.nodes.forEach((n) => {
    if (!visited.has(n.id)) ordered.push(n)
  })
  return ordered
}

export interface BranchStep {
  node: ProcessNode
  /** z.B. "4" vor jeder Abzweigung, "5a"/"6a"/"7a" für den ersten Zweig, "5b"/"6b" für den zweiten. */
  label: string
}

const BRANCH_LETTERS = 'abcdefghijklmnopqrstuvwxyz'

/**
 * Reihenfolge für die Textansicht, bei der eine Abzweigung vollständig zu Ende gelaufen wird,
 * bevor der nächste Zweig beginnt - anders als `topologicalOrder`, das beide Zweige
 * wellenweise verschachtelt (Breitensuche über eine gemeinsame Warteschlange). Der erste Zweig
 * einer Entscheidung bekommt den Buchstaben "a", der zweite "b", jeder weitere Zweig (laut
 * Konzept sind mehr als zwei Wege erlaubt) den nächsten Buchstaben der Reihe - dabei zählt "JA"
 * immer als erster, "NEIN" als zweiter Zweig, unabhängig von der Kantenreihenfolge. Die Nummer
 * läuft in jedem Zweig unabhängig weiter, ab der Zahl direkt nach der Entscheidung (Schritt 4
 * verzweigt zu 5a…8a, danach 5b…8b, nicht 9…12 im NEIN-Zweig).
 *
 * Ein Knoten, der von mehreren Zweigen aus erreichbar ist (Zusammenführung), wird nur unter dem
 * Zweig gelistet, der ihn zuerst erreicht - der zweite Zweig endet einen Schritt davor, statt
 * den bereits gelisteten Knoten ein zweites Mal aufzuführen. Verschachtelte Entscheidungen
 * bekommen für ihre eigenen Zweige die jeweils nächsten, noch unbenutzten Buchstaben aus
 * derselben fortlaufenden Reihe (kein zusammengesetztes Label wie "6a-a").
 */
export function branchOrder(template: ProcessTemplate): BranchStep[] {
  const visited = new Set<string>()
  const result: BranchStep[] = []
  let counter = 0
  let nextLetterIndex = 0

  const sortByYesFirst = (edges: ProcessEdge[]) =>
    [...edges].sort((a, b) => branchRank(a.label) - branchRank(b.label))

  function walk(nodeId: string, letter: string | null) {
    if (visited.has(nodeId)) return
    const node = nodeById(template, nodeId)
    if (!node) return
    visited.add(nodeId)
    counter += 1
    result.push({ node, label: letter ? `${counter}${letter}` : `${counter}` })

    const outgoing = outgoingEdges(template, nodeId)
    if (node.kind === 'entscheidung' && outgoing.length > 1) {
      const resumeAt = counter + 1
      sortByYesFirst(outgoing).forEach((edge) => {
        if (visited.has(edge.to)) return
        counter = resumeAt - 1
        walk(edge.to, BRANCH_LETTERS[nextLetterIndex] ?? String(nextLetterIndex))
        nextLetterIndex += 1
      })
      return
    }

    outgoing.forEach((edge) => walk(edge.to, letter))
  }

  startNodes(template).forEach((start) => walk(start.id, null))
  // Von keinem Start erreichbare Knoten (unfertiger Entwurf) am Ende anhängen - Fallback wie topologicalOrder.
  template.nodes.forEach((n) => walk(n.id, null))

  return result
}

function branchRank(label: string | undefined): number {
  if (label === 'JA') return 0
  if (label === 'NEIN') return 1
  return 2
}

/** Entfernt einen Knoten samt aller anhängenden Kanten. */
export function removeNode(template: ProcessTemplate, nodeId: string): Pick<ProcessTemplate, 'nodes' | 'edges'> {
  return {
    nodes: template.nodes.filter((n) => n.id !== nodeId),
    edges: template.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
  }
}
