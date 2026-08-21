import type { AppData, Permissions, User } from '../../types/process'
import { computeProjectRows, computeProblems, computeCapacityOverview, computeOpenApprovals } from '../dashboard'
import { isCriticalRisk, riskScore } from '../risk'
import { findExpiringQualifications } from '../qualifications'
import { computeCostByRole, formatEuro } from '../cost'

export type BriefingTone = 'kritisch' | 'hinweis' | 'neutral'

export interface BriefingSection {
  title: string
  tone: BriefingTone
  items: string[]
}

export interface Briefing {
  generatedAt: string
  headline: string
  sections: BriefingSection[]
}

/**
 * Managementbriefing (Konzept "Managementbriefing"): keine KI-generierte Zusammenfassung,
 * sondern dieselben Auswertungsfunktionen wie Dashboard/Auswertungen/Risiken/Qualifikationen,
 * einmal zusammengefasst und nach Dringlichkeit sortiert - ehrlich regelbasiert wie der
 * übrige KI-Teil dieses Projekts (siehe lib/ai/templateReview.ts).
 */
export function generateBriefing(data: AppData, currentUser: User | undefined, can: Permissions): Briefing {
  const projectRows = computeProjectRows(data, currentUser, can)
  const problems = computeProblems(data, currentUser, can)
  const capacity = computeCapacityOverview(data)
  const approvals = computeOpenApprovals(data, currentUser, can)
  const overloaded = capacity.filter((c) => c.utilizationPercent > 100)

  const criticalRisks = [
    ...data.templates.flatMap((t) => (t.risks ?? []).filter(isCriticalRisk).map((r) => ({ risk: r, source: t.name }))),
    ...data.projects.flatMap((p) => (p.risks ?? []).filter(isCriticalRisk).map((r) => ({ risk: r, source: p.title }))),
  ].sort((a, b) => riskScore(b.risk) - riskScore(a.risk))

  const expiringQuals = findExpiringQualifications(data.users, data.qualificationTypes)
  const costByRole = computeCostByRole(data.instances, data.roles)
  const totalPlanned = costByRole.reduce((sum, r) => sum + r.planned, 0)
  const totalActual = costByRole.reduce((sum, r) => sum + r.actual, 0)

  const criticalProjects = projectRows.filter((r) => r.zeitstatus === 'kritisch')
  const delayedProjects = projectRows.filter((r) => r.zeitstatus === 'verzug')

  const sections: BriefingSection[] = []

  sections.push({
    title: 'Projekte',
    tone: criticalProjects.length > 0 ? 'kritisch' : delayedProjects.length > 0 ? 'hinweis' : 'neutral',
    items: [
      `${projectRows.length} aktive Projekte, davon ${criticalProjects.length + delayedProjects.length} mit Verzug.`,
      ...criticalProjects.map((r) => `„${r.project.title}" ist kritisch im Verzug (${r.verzugTage} Tag(e)).`),
    ],
  })

  if (problems.length > 0) {
    const kritisch = problems.filter((p) => p.severity === 'kritisch')
    sections.push({
      title: 'Probleme & Eskalationen',
      tone: kritisch.length > 0 ? 'kritisch' : 'hinweis',
      items: [
        `${problems.length} offene Probleme/Blockierungen, davon ${kritisch.length} an die Geschäftsführung eskaliert.`,
        ...kritisch.slice(0, 5).map((p) => `${p.title} — ${p.subtitle}`),
      ],
    })
  }

  if (criticalRisks.length > 0) {
    sections.push({
      title: 'Kritische Risiken',
      tone: 'kritisch',
      items: criticalRisks.slice(0, 5).map(({ risk, source }) => `„${risk.title}" (${source}) — Score ${riskScore(risk)}`),
    })
  }

  if (overloaded.length > 0) {
    sections.push({
      title: 'Kapazität',
      tone: 'hinweis',
      items: overloaded.map((c) => `${c.user.name} ist zu ${c.utilizationPercent}% ausgelastet (${c.overdueCount} überfällig).`),
    })
  }

  if (expiringQuals.length > 0) {
    sections.push({
      title: 'Ablaufende Qualifikationen',
      tone: 'hinweis',
      items: expiringQuals.slice(0, 5).map((e) => `${e.user.name}: ${e.type.name} ${e.status === 'abgelaufen' ? 'bereits abgelaufen' : 'läuft bald ab'}.`),
    })
  }

  sections.push({
    title: 'Kosten & Freigaben',
    tone: 'neutral',
    items: [
      `Geplante Prozesskosten insgesamt: ${formatEuro(totalPlanned)}, davon ${formatEuro(totalActual)} bereits angefallen.`,
      `${approvals.intern + approvals.extern} offene Freigabe(n) (${approvals.intern} intern, ${approvals.extern} extern).`,
    ],
  })

  let headline = 'Kein akuter Handlungsbedarf erkannt.'
  if (criticalProjects.length > 0) headline = `${criticalProjects.length} Projekt(e) kritisch im Verzug - dort zuerst hinschauen.`
  else if (criticalRisks.length > 0) headline = `${criticalRisks.length} kritische(s) Risiko/Risiken offen.`
  else if (overloaded.length > 0) headline = `${overloaded.length} Person(en) über 100% ausgelastet.`
  else if (problems.length > 0) headline = `${problems.length} offene Probleme/Blockierungen.`

  return { generatedAt: new Date().toISOString(), headline, sections }
}
