import type { Risk, RiskLevel, RiskStatus } from '../types/process'

export const RISK_LEVEL_LABEL: Record<RiskLevel, string> = {
  niedrig: 'Niedrig',
  mittel: 'Mittel',
  hoch: 'Hoch',
}

export const RISK_LEVEL_ORDER: RiskLevel[] = ['niedrig', 'mittel', 'hoch']

export const RISK_STATUS_LABEL: Record<RiskStatus, string> = {
  offen: 'Offen',
  in_bearbeitung: 'In Bearbeitung',
  erledigt: 'Erledigt',
}

const LEVEL_SCORE: Record<RiskLevel, number> = { niedrig: 1, mittel: 2, hoch: 3 }

/** Wahrscheinlichkeit × Auswirkung, 1..9 - einfache, nachvollziehbare Priorisierung statt einer Scoring-Blackbox. */
export function riskScore(risk: Pick<Risk, 'probability' | 'impact'>): number {
  return LEVEL_SCORE[risk.probability] * LEVEL_SCORE[risk.impact]
}

/** Kritisch: hohe Wahrscheinlichkeit UND hohe Auswirkung, oder ein Score ab 6 (z.B. hoch/mittel). */
export function isCriticalRisk(risk: Pick<Risk, 'probability' | 'impact' | 'status'>): boolean {
  return risk.status !== 'erledigt' && riskScore(risk) >= 6
}

export const RISK_SCORE_COLOR = (score: number): string => {
  if (score >= 6) return 'bg-red-500/15 text-red-600 dark:text-red-300'
  if (score >= 3) return 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
  return 'bg-surface-3 text-ink-soft'
}
