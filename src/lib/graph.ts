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

/** Entfernt einen Knoten samt aller anhängenden Kanten. */
export function removeNode(template: ProcessTemplate, nodeId: string): Pick<ProcessTemplate, 'nodes' | 'edges'> {
  return {
    nodes: template.nodes.filter((n) => n.id !== nodeId),
    edges: template.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
  }
}
