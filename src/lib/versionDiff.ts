import type { ProcessEdge, ProcessNode, Role } from '../types/process'
import { NODE_KINDS } from './nodeKinds'
import { formatDuration } from './format'

export type DiffStatus = 'hinzugefuegt' | 'entfernt' | 'geaendert' | 'unveraendert'

export interface FieldChange {
  label: string
  before: string
  after: string
}

export interface NodeDiffEntry {
  status: DiffStatus
  nodeId: string
  before?: ProcessNode
  after?: ProcessNode
  changes: FieldChange[]
}

export interface EdgeDiffEntry {
  status: DiffStatus
  edgeId: string
  before?: ProcessEdge
  after?: ProcessEdge
}

export interface TemplateDiff {
  nodes: NodeDiffEntry[]
  edges: EdgeDiffEntry[]
}

interface Snapshot {
  nodes: ProcessNode[]
  edges: ProcessEdge[]
}

const nodeLabel = (n: ProcessNode | undefined): string => (n ? `${n.name} (${NODE_KINDS[n.kind].label})` : '—')

/** Vergleicht zwei Stände derselben Vorlage Feld für Feld - Knoten/Kanten-IDs bleiben über Freigaben hinweg stabil, deshalb reicht ein Abgleich per ID. */
function diffNode(before: ProcessNode, after: ProcessNode, roles: Role[]): FieldChange[] {
  const roleName = (id: string | undefined) => (id ? (roles.find((r) => r.id === id)?.name ?? id) : '—')
  const changes: FieldChange[] = []
  if (before.name !== after.name) changes.push({ label: 'Name', before: before.name, after: after.name })
  if (before.kind !== after.kind) changes.push({ label: 'Typ', before: NODE_KINDS[before.kind].label, after: NODE_KINDS[after.kind].label })
  if ((before.description ?? '') !== (after.description ?? '')) {
    changes.push({ label: 'Beschreibung', before: before.description ?? '—', after: after.description ?? '—' })
  }
  if (before.roleId !== after.roleId) changes.push({ label: 'Verantwortlich', before: roleName(before.roleId), after: roleName(after.roleId) })
  if (before.system !== after.system) changes.push({ label: 'System', before: before.system ?? '—', after: after.system ?? '—' })
  if (JSON.stringify(before.duration) !== JSON.stringify(after.duration)) {
    changes.push({ label: 'Soll-Zeit', before: formatDuration(before.duration), after: formatDuration(after.duration) })
  }
  if (before.condition !== after.condition) changes.push({ label: 'Bedingung', before: before.condition ?? '—', after: after.condition ?? '—' })
  if ((before.fixedCost ?? 0) !== (after.fixedCost ?? 0)) {
    changes.push({ label: 'Fixkosten', before: String(before.fixedCost ?? 0), after: String(after.fixedCost ?? 0) })
  }
  if (before.checklist.length !== after.checklist.length) {
    changes.push({ label: 'Checkliste', before: `${before.checklist.length} Punkt(e)`, after: `${after.checklist.length} Punkt(e)` })
  }
  return changes
}

/** Grafischer Versionsvergleich (Konzept "Versionshistorie"): welche Schritte/Verbindungen wurden hinzugefügt, entfernt oder geändert. */
export function diffTemplateVersions(before: Snapshot, after: Snapshot, roles: Role[] = []): TemplateDiff {
  const beforeNodes = new Map(before.nodes.map((n) => [n.id, n]))
  const afterNodes = new Map(after.nodes.map((n) => [n.id, n]))
  const allNodeIds = new Set([...beforeNodes.keys(), ...afterNodes.keys()])

  const nodes: NodeDiffEntry[] = [...allNodeIds].map((nodeId) => {
    const b = beforeNodes.get(nodeId)
    const a = afterNodes.get(nodeId)
    if (!b) return { status: 'hinzugefuegt', nodeId, after: a, changes: [] }
    if (!a) return { status: 'entfernt', nodeId, before: b, changes: [] }
    const changes = diffNode(b, a, roles)
    return { status: changes.length > 0 ? 'geaendert' : 'unveraendert', nodeId, before: b, after: a, changes }
  })

  const beforeEdges = new Map(before.edges.map((e) => [e.id, e]))
  const afterEdges = new Map(after.edges.map((e) => [e.id, e]))
  const allEdgeIds = new Set([...beforeEdges.keys(), ...afterEdges.keys()])

  const edges: EdgeDiffEntry[] = [...allEdgeIds].map((edgeId) => {
    const b = beforeEdges.get(edgeId)
    const a = afterEdges.get(edgeId)
    if (!b) return { status: 'hinzugefuegt', edgeId, after: a }
    if (!a) return { status: 'entfernt', edgeId, before: b }
    return { status: 'unveraendert', edgeId, before: b, after: a }
  })

  const rank: Record<DiffStatus, number> = { hinzugefuegt: 0, entfernt: 1, geaendert: 2, unveraendert: 3 }
  nodes.sort((x, y) => rank[x.status] - rank[y.status])

  return { nodes, edges }
}

export { nodeLabel }
