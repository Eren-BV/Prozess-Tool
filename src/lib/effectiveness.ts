import type { ProcessInstance } from '../types/process'
import { durationToMinutes } from './format'

export interface VersionEffectiveness {
  version: number
  templateVersion?: string
  instanceCount: number
  completedStepCount: number
  /** (Ist - Soll) / Soll in Prozent über alle zeiterfassten Schritte dieser Version - undefined ohne Zeiterfassung. */
  avgDeviationPct: number | undefined
  onTimeRate: number
}

/**
 * Wirksamkeitsprüfung nach Prozessänderungen (Konzept "Wirksamkeitsprüfung"): jede Instanz
 * friert beim Start die Vorlage samt `version` ein (`ProcessInstance.snapshot.version`) -
 * dadurch lässt sich ehrlich vergleichen, ob eine neue Version die Soll-Ist-Abweichung
 * tatsächlich verringert hat, statt das nur zu behaupten.
 */
export function computeEffectivenessByVersion(instances: ProcessInstance[], templateId: string): VersionEffectiveness[] {
  const relevant = instances.filter((i) => i.templateId === templateId)
  const byVersion = new Map<number, ProcessInstance[]>()
  relevant.forEach((i) => {
    const version = i.snapshot.version
    const list = byVersion.get(version) ?? []
    list.push(i)
    byVersion.set(version, list)
  })

  const result: VersionEffectiveness[] = []
  byVersion.forEach((instancesOfVersion, version) => {
    let completedStepCount = 0
    let onTimeCount = 0
    let sollMinutes = 0
    let istMinutes = 0

    instancesOfVersion.forEach((instance) => {
      instance.steps.forEach((state) => {
        if (!state.completedAt) return
        completedStepCount += 1
        const onTime = !state.dueAt || new Date(state.completedAt).getTime() <= new Date(state.dueAt).getTime()
        if (onTime) onTimeCount += 1

        const node = instance.snapshot.nodes.find((n) => n.id === state.nodeId)
        const soll = node?.duration ? durationToMinutes(node.duration) : 0
        const ist = state.workSeconds ? state.workSeconds / 60 : 0
        if (soll > 0 && ist > 0) {
          sollMinutes += soll
          istMinutes += ist
        }
      })
    })

    result.push({
      version,
      templateVersion: instancesOfVersion[0]?.snapshot.templateVersion,
      instanceCount: instancesOfVersion.length,
      completedStepCount,
      avgDeviationPct: sollMinutes > 0 ? ((istMinutes - sollMinutes) / sollMinutes) * 100 : undefined,
      onTimeRate: completedStepCount > 0 ? onTimeCount / completedStepCount : 0,
    })
  })

  return result.sort((a, b) => a.version - b.version)
}
