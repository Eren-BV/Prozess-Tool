import type { ProcessNode, ProcessTemplate, Role, User } from '../types/process'
import { outgoingEdges } from './graph'
import { durationToMinutes, calendarMinutes } from './format'
import { isAutomaticKind } from './nodeKinds'

/**
 * Prozesssimulation mit Engpassanalyse (Konzept "Prozesssimulation"): deterministische
 * Graph-Analyse über die bereits vorhandenen Soll-Zeiten - keine Monte-Carlo-Schätzung,
 * sondern derselbe Zeit-Mechanismus, den die Instanz-Engine für Fälligkeiten nutzt
 * (`computeDueAt` in lib/engine/runtime.ts), nur einmal komplett durch den Graphen gerechnet.
 */
function nodeTimelineMinutes(node: ProcessNode): number {
  if (node.kind === 'warten' && node.wait?.kind === 'dauer' && node.wait.duration) {
    return calendarMinutes(node.wait.duration)
  }
  return node.duration ? durationToMinutes(node.duration) : 0
}

export interface CriticalPathStep {
  node: ProcessNode
  minutes: number
  cumulativeMinutes: number
}

export interface RoleWorkload {
  role: Role
  minutes: number
  holderCount: number
}

export interface SimulationResult {
  criticalPath: CriticalPathStep[]
  totalMinutes: number
  /** Die zeitintensivsten Arbeitsschritte auf dem kritischen Pfad - hier lohnt sich Verkürzung am meisten. */
  bottlenecks: CriticalPathStep[]
  /** Wieviel Zeit je Rolle im gesamten Prozess anfällt, plus wie viele Personen diese Rolle ausfüllen. */
  roleWorkload: RoleWorkload[]
}

/** Längster Weg (nach Zeit) von jedem Knoten bis zu einem Ende - mit Memoisierung und Zyklus-Schutz für Schleifen. */
function computeLongestPaths(template: ProcessTemplate): Map<string, { minutes: number; via?: string }> {
  const memo = new Map<string, { minutes: number; via?: string }>()
  const nodesById = new Map(template.nodes.map((n) => [n.id, n]))

  function visit(nodeId: string, stack: Set<string>): { minutes: number; via?: string } {
    const cached = memo.get(nodeId)
    if (cached) return cached
    const node = nodesById.get(nodeId)
    if (!node || stack.has(nodeId)) return { minutes: 0 }

    const nextStack = new Set(stack)
    nextStack.add(nodeId)
    const outs = outgoingEdges(template, nodeId)
    let best: { minutes: number; via?: string } = { minutes: 0 }
    outs.forEach((edge) => {
      const downstream = visit(edge.to, nextStack)
      if (downstream.minutes >= best.minutes) best = { minutes: downstream.minutes, via: edge.to }
    })

    const result = { minutes: nodeTimelineMinutes(node) + best.minutes, via: best.via }
    memo.set(nodeId, result)
    return result
  }

  template.nodes.forEach((n) => visit(n.id, new Set()))
  return memo
}

export function simulateTemplate(template: ProcessTemplate, roles: Role[], users: User[]): SimulationResult {
  const startNode = template.nodes.find((n) => n.kind === 'start') ?? template.nodes[0]
  const nodesById = new Map(template.nodes.map((n) => [n.id, n]))
  const longest = computeLongestPaths(template)

  const criticalPath: CriticalPathStep[] = []
  let cumulative = 0
  let currentId: string | undefined = startNode?.id
  const visited = new Set<string>()
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const node = nodesById.get(currentId)
    if (!node) break
    const minutes = nodeTimelineMinutes(node)
    cumulative += minutes
    criticalPath.push({ node, minutes, cumulativeMinutes: cumulative })
    currentId = longest.get(currentId)?.via
  }

  const bottlenecks = criticalPath
    .filter((s) => !isAutomaticKind(s.node.kind) && s.node.kind !== 'start' && s.node.kind !== 'ende' && s.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 3)

  const roleMinutes = new Map<string, number>()
  template.nodes.forEach((n) => {
    if (!n.roleId || isAutomaticKind(n.kind)) return
    roleMinutes.set(n.roleId, (roleMinutes.get(n.roleId) ?? 0) + nodeTimelineMinutes(n))
  })
  const roleWorkload: RoleWorkload[] = [...roleMinutes.entries()]
    .map(([roleId, minutes]) => {
      const role = roles.find((r) => r.id === roleId)
      return role ? { role, minutes, holderCount: users.filter((u) => u.roleIds.includes(roleId)).length } : undefined
    })
    .filter((entry): entry is RoleWorkload => Boolean(entry))
    .sort((a, b) => b.minutes - a.minutes)

  return { criticalPath, totalMinutes: cumulative, bottlenecks, roleWorkload }
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} Min.`
  if (minutes < 8 * 60) return `${(minutes / 60).toFixed(1)} Std.`
  if (minutes < 5 * 8 * 60) return `${(minutes / (8 * 60)).toFixed(1)} Arbeitstage`
  return `${(minutes / (5 * 8 * 60)).toFixed(1)} Wochen`
}
