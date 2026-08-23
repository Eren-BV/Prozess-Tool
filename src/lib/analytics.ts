import type { DelayReason, ProcessInstance } from '../types/process'
import { durationToMinutes } from './format'

/**
 * Soll-Ist-Auswertung (Konzept §13/§14/§15).
 *
 * Wichtig, und im Konzept ausdrücklich so gefordert: das System bewertet nie direkt die
 * Person ("Thomas arbeitet schlecht"). Es liefert nur Zahlen (Soll/Ist, Trefferquote) und
 * - separat - eine neutral formulierte Auffälligkeit, die zum Nachschauen einlädt statt
 * ein Urteil zu fällen. Ob eine Abweichung an der Person, am Material oder an einem
 * schlecht geplanten Prozess liegt, sagen die erfassten Gründe (`DelayReason`), nicht
 * eine automatische Bewertung.
 */

export interface UserPerformance {
  userId: string
  completedCount: number
  /** Nur Schritte, bei denen tatsächlich eine Ist-Zeit erfasst wurde (Start/Stop genutzt). */
  timedCount: number
  sollMinutes: number
  istMinutes: number
  /** (Ist - Soll) / Soll in Prozent - nur aussagekräftig, wenn timedCount > 0. */
  deviationPct: number | undefined
  onTimeCount: number
  onTimeRate: number
  overdueCount: number
  reasonCounts: Partial<Record<DelayReason, number>>
}

interface CompletedEntry {
  userId: string
  instance: ProcessInstance
  templateId: string
  nodeId: string
  nodeName: string
  templateName: string
  sollMinutes: number
  istMinutes: number
  onTime: boolean
  reason?: DelayReason
}

function collectCompletedEntries(instances: ProcessInstance[]): CompletedEntry[] {
  const entries: CompletedEntry[] = []
  for (const instance of instances) {
    for (const state of instance.steps) {
      if (!state.completedAt || !state.completedByUserId) continue
      const node = instance.snapshot.nodes.find((n) => n.id === state.nodeId)
      if (!node) continue
      const sollMinutes = node.duration ? durationToMinutes(node.duration) : 0
      const istMinutes = state.workSeconds ? state.workSeconds / 60 : 0
      const onTime = !state.dueAt || new Date(state.completedAt).getTime() <= new Date(state.dueAt).getTime()
      entries.push({
        userId: state.completedByUserId,
        instance,
        templateId: instance.templateId,
        nodeId: node.id,
        nodeName: node.name,
        templateName: instance.snapshot.name,
        sollMinutes,
        istMinutes,
        onTime,
        reason: state.delayReason,
      })
    }
  }
  return entries
}

export function computeUserPerformance(instances: ProcessInstance[], userId: string): UserPerformance {
  const entries = collectCompletedEntries(instances).filter((e) => e.userId === userId)
  const timed = entries.filter((e) => e.istMinutes > 0 && e.sollMinutes > 0)
  const sollMinutes = timed.reduce((sum, e) => sum + e.sollMinutes, 0)
  const istMinutes = timed.reduce((sum, e) => sum + e.istMinutes, 0)
  const onTimeCount = entries.filter((e) => e.onTime).length
  const overdueCount = entries.filter((e) => !e.onTime).length

  const reasonCounts: Partial<Record<DelayReason, number>> = {}
  entries.forEach((e) => {
    if (!e.reason) return
    reasonCounts[e.reason] = (reasonCounts[e.reason] ?? 0) + 1
  })

  return {
    userId,
    completedCount: entries.length,
    timedCount: timed.length,
    sollMinutes,
    istMinutes,
    deviationPct: sollMinutes > 0 ? ((istMinutes - sollMinutes) / sollMinutes) * 100 : undefined,
    onTimeCount,
    onTimeRate: entries.length > 0 ? onTimeCount / entries.length : 0,
    overdueCount,
    reasonCounts,
  }
}

export interface ProjectPerformance {
  projectId: string
  completedCount: number
  timedCount: number
  sollMinutes: number
  istMinutes: number
  deviationPct: number | undefined
  onTimeCount: number
  onTimeRate: number
  overdueCount: number
}

/** Gleiche Auswertung wie `computeUserPerformance`, nur nach Bauvorhaben statt Mitarbeiter gruppiert. */
export function computeProjectPerformance(instances: ProcessInstance[], projectId: string): ProjectPerformance {
  const entries = collectCompletedEntries(instances).filter((e) => e.instance.projectId === projectId)
  const timed = entries.filter((e) => e.istMinutes > 0 && e.sollMinutes > 0)
  const sollMinutes = timed.reduce((sum, e) => sum + e.sollMinutes, 0)
  const istMinutes = timed.reduce((sum, e) => sum + e.istMinutes, 0)
  const onTimeCount = entries.filter((e) => e.onTime).length
  const overdueCount = entries.filter((e) => !e.onTime).length

  return {
    projectId,
    completedCount: entries.length,
    timedCount: timed.length,
    sollMinutes,
    istMinutes,
    deviationPct: sollMinutes > 0 ? ((istMinutes - sollMinutes) / sollMinutes) * 100 : undefined,
    onTimeCount,
    onTimeRate: entries.length > 0 ? onTimeCount / entries.length : 0,
    overdueCount,
  }
}

export interface StepAdherence {
  templateId: string
  templateName: string
  nodeId: string
  nodeName: string
  runCount: number
  timedCount: number
  sollMinutes: number
  istMinutes: number
  deviationPct: number | undefined
  onTimeRate: number
}

/**
 * Wie genau ein einzelner Prozessschritt eingehalten wird - über alle Durchläufe und
 * Versionen des Prozesses hinweg (Gruppierung nach Vorlage+Baustein, nicht nach
 * Mitarbeiter oder Version). Anders als `computeEffectivenessByVersion`, das ganze
 * Vorlagen-Versionen vergleicht, nicht einzelne Schritte.
 */
export function computeStepAdherence(instances: ProcessInstance[]): StepAdherence[] {
  const entries = collectCompletedEntries(instances)
  const groups = new Map<string, CompletedEntry[]>()
  entries.forEach((e) => {
    const key = `${e.templateId}::${e.nodeId}`
    const list = groups.get(key) ?? []
    list.push(e)
    groups.set(key, list)
  })

  const result: StepAdherence[] = []
  groups.forEach((list) => {
    const timed = list.filter((e) => e.istMinutes > 0 && e.sollMinutes > 0)
    const sollMinutes = timed.reduce((sum, e) => sum + e.sollMinutes, 0)
    const istMinutes = timed.reduce((sum, e) => sum + e.istMinutes, 0)
    const onTimeCount = list.filter((e) => e.onTime).length
    result.push({
      templateId: list[0].templateId,
      templateName: list[0].templateName,
      nodeId: list[0].nodeId,
      nodeName: list[0].nodeName,
      runCount: list.length,
      timedCount: timed.length,
      sollMinutes,
      istMinutes,
      deviationPct: sollMinutes > 0 ? ((istMinutes - sollMinutes) / sollMinutes) * 100 : undefined,
      onTimeRate: list.length > 0 ? onTimeCount / list.length : 0,
    })
  })

  return result.sort((a, b) => a.templateName.localeCompare(b.templateName) || a.nodeName.localeCompare(b.nodeName))
}

export interface DeviationInsight {
  userId: string
  templateName: string
  sampleSize: number
  avgDeviationPct: number
}

/**
 * Findet Nutzer/Prozess-Kombinationen mit auffälliger, wiederkehrender Zeitüberschreitung.
 * Absichtlich nur ab einer Mindeststichprobe (`minSamples`), damit nicht schon eine
 * einzelne lange Aufgabe eine Meldung auslöst.
 */
export function findDeviationInsights(
  instances: ProcessInstance[],
  thresholdPct = 20,
  minSamples = 4,
): DeviationInsight[] {
  const entries = collectCompletedEntries(instances).filter((e) => e.istMinutes > 0 && e.sollMinutes > 0)
  const groups = new Map<string, CompletedEntry[]>()
  entries.forEach((e) => {
    const key = `${e.userId}::${e.templateName}`
    const list = groups.get(key) ?? []
    list.push(e)
    groups.set(key, list)
  })

  const insights: DeviationInsight[] = []
  groups.forEach((list) => {
    if (list.length < minSamples) return
    const sollSum = list.reduce((sum, e) => sum + e.sollMinutes, 0)
    const istSum = list.reduce((sum, e) => sum + e.istMinutes, 0)
    const avgDeviationPct = ((istSum - sollSum) / sollSum) * 100
    if (avgDeviationPct >= thresholdPct) {
      insights.push({ userId: list[0].userId, templateName: list[0].templateName, sampleSize: list.length, avgDeviationPct })
    }
  })

  return insights.sort((a, b) => b.avgDeviationPct - a.avgDeviationPct)
}

export const DELAY_REASON_LABEL: Record<DelayReason, string> = {
  kunde: 'Warten auf Kunden',
  material: 'Warten auf Material',
  mitarbeiter: 'Warten auf Mitarbeiter',
  information: 'Fehlende Information',
  technik: 'Technisches Problem',
  aufwand: 'Aufwand größer als geplant',
  sonstiges: 'Sonstiger Grund',
}
