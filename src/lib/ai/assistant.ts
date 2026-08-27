import type { AppData, Permissions, User } from '../../types/process'
import { computeInstanceView } from '../engine/runtime'
import { canSeeProject } from '../permissions'
import { computeProblems, computeCapacityOverview, computeOpenApprovals } from '../dashboard'
import { computeEscalations, ESCALATION_STAGE_LABEL, ESCALATION_STAGE_ORDER } from '../escalation'
import { isCriticalRisk, riskScore } from '../risk'
import { findExpiringQualifications } from '../qualifications'
import { computeCostByRole, formatEuro } from '../cost'

export interface AssistantAnswer {
  answer: string
  details: string[]
}

export interface AssistantContext {
  data: AppData
  currentUser: User | undefined
  can: Permissions
}

interface Intent {
  id: string
  keywords: RegExp
  example: string
  handle: (ctx: AssistantContext) => AssistantAnswer
}

function visibleActiveInstances(ctx: AssistantContext) {
  return ctx.data.instances.filter((i) => i.status === 'aktiv' && canSeeProject(i, ctx.currentUser, ctx.can))
}

const INTENTS: Intent[] = [
  {
    id: 'ueberfaellig',
    keywords: /überfällig/i,
    example: 'Wie viele Aufgaben sind überfällig?',
    handle: (ctx) => {
      const entries: { title: string; step: string; days: number }[] = []
      visibleActiveInstances(ctx).forEach((instance) => {
        computeInstanceView(instance).overdue.forEach((step) => {
          const days = step.state.dueAt ? Math.round((Date.now() - new Date(step.state.dueAt).getTime()) / 86_400_000) : 0
          entries.push({ title: instance.title, step: step.node.name, days })
        })
      })
      entries.sort((a, b) => b.days - a.days)
      if (entries.length === 0) return { answer: 'Aktuell keine überfälligen Aufgaben.', details: [] }
      return {
        answer: `${entries.length} überfällige Aufgabe(n).`,
        details: entries.slice(0, 8).map((e) => `${e.title}: ${e.step} — ${e.days} Tag(e) überfällig`),
      }
    },
  },
  {
    id: 'risiken',
    keywords: /risik/i,
    example: 'Welche Risiken sind kritisch?',
    handle: (ctx) => {
      const risks = [
        ...ctx.data.templates.flatMap((t) => (t.risks ?? []).filter(isCriticalRisk).map((r) => ({ risk: r, source: t.name }))),
        ...ctx.data.projects.flatMap((p) => (p.risks ?? []).filter(isCriticalRisk).map((r) => ({ risk: r, source: p.title }))),
      ].sort((a, b) => riskScore(b.risk) - riskScore(a.risk))
      if (risks.length === 0) return { answer: 'Keine kritischen Risiken erfasst.', details: [] }
      return {
        answer: `${risks.length} kritische(s) Risiko/Risiken (Score ≥ 6).`,
        details: risks.map(({ risk, source }) => `„${risk.title}" (${source}) — Score ${riskScore(risk)}`),
      }
    },
  },
  {
    id: 'kosten',
    keywords: /kosten/i,
    example: 'Was kosten unsere laufenden Prozesse?',
    handle: (ctx) => {
      const byRole = computeCostByRole(ctx.data.instances, ctx.data.roles)
      const totalPlanned = byRole.reduce((s, r) => s + r.planned, 0)
      const totalActual = byRole.reduce((s, r) => s + r.actual, 0)
      if (byRole.length === 0) return { answer: 'Noch keine Kostendaten - Stundensätze bei Rollen hinterlegen.', details: [] }
      return {
        answer: `Geplante Prozesskosten: ${formatEuro(totalPlanned)}, davon ${formatEuro(totalActual)} bereits angefallen.`,
        details: byRole.slice(0, 6).map((r) => `${r.role.name}: ${formatEuro(r.planned)} geplant · ${formatEuro(r.actual)} ist`),
      }
    },
  },
  {
    id: 'kapazitaet',
    keywords: /kapazit|auslast|überlast/i,
    example: 'Wer ist überlastet?',
    handle: (ctx) => {
      const capacity = computeCapacityOverview(ctx.data)
      const overloaded = capacity.filter((c) => c.utilizationPercent > 100)
      if (overloaded.length === 0) return { answer: 'Niemand ist über 100% ausgelastet.', details: [] }
      return {
        answer: `${overloaded.length} Person(en) über 100% ausgelastet.`,
        details: overloaded.map((c) => `${c.user.name}: ${c.utilizationPercent}% (${c.overdueCount} überfällig)`),
      }
    },
  },
  {
    id: 'qualifikationen',
    keywords: /qualifikation|zertifikat|führerschein|abgelaufen/i,
    example: 'Welche Qualifikationen laufen bald ab?',
    handle: (ctx) => {
      const expiring = findExpiringQualifications(ctx.data.users, ctx.data.qualificationTypes)
      if (expiring.length === 0) return { answer: 'Keine Qualifikation läuft demnächst ab.', details: [] }
      return {
        answer: `${expiring.length} Qualifikation(en) abgelaufen oder laufen bald ab.`,
        details: expiring.map((e) => `${e.user.name}: ${e.type.name} — ${e.status === 'abgelaufen' ? 'abgelaufen' : 'läuft ab'}`),
      }
    },
  },
  {
    id: 'eskalation',
    keywords: /eskalat/i,
    example: 'Was ist aktuell eskaliert?',
    handle: (ctx) => {
      const escalations = computeEscalations(visibleActiveInstances(ctx), ctx.data.escalationRules)
      if (escalations.length === 0) return { answer: 'Keine aktiven Eskalationen.', details: [] }
      return {
        answer: `${escalations.length} aktive Eskalation(en).`,
        details: ESCALATION_STAGE_ORDER.filter((s) => escalations.some((e) => e.stage === s)).map(
          (stage) => `${ESCALATION_STAGE_LABEL[stage]}: ${escalations.filter((e) => e.stage === stage).length}`,
        ),
      }
    },
  },
  {
    id: 'freigaben',
    keywords: /freigabe/i,
    example: 'Wie viele Freigaben stehen offen?',
    handle: (ctx) => {
      const approvals = computeOpenApprovals(ctx.data, ctx.currentUser, ctx.can)
      const total = approvals.intern + approvals.extern
      if (total === 0) return { answer: 'Keine offenen Freigaben.', details: [] }
      return { answer: `${total} offene Freigabe(n).`, details: [`${approvals.intern} intern`, `${approvals.extern} extern`] }
    },
  },
  {
    id: 'probleme',
    keywords: /problem|blockiert/i,
    example: 'Was blockiert gerade?',
    handle: (ctx) => {
      const problems = computeProblems(ctx.data, ctx.currentUser, ctx.can)
      if (problems.length === 0) return { answer: 'Keine offenen Probleme oder Blockierungen.', details: [] }
      return {
        answer: `${problems.length} offene(s) Problem(e)/Blockierung(en).`,
        details: problems.slice(0, 8).map((p) => `${p.title} — ${p.subtitle}`),
      }
    },
  },
  {
    id: 'stammdaten',
    keywords: /prozessgruppe|projektart/i,
    example: 'Welche Projektarten und Prozessgruppen gibt es?',
    handle: (ctx) => {
      const groups = [...ctx.data.processGroups].sort((a, b) => a.order - b.order)
      const types = ctx.data.projectTypes
      if (groups.length === 0 && types.length === 0) {
        return { answer: 'Noch keine Prozessgruppen oder Projektarten angelegt.', details: [] }
      }
      return {
        answer: `${groups.length} Prozessgruppe(n), ${types.length} Projektart(en) angelegt.`,
        details: [
          ...groups.map((g) => `Prozessgruppe „${g.name}": ${ctx.data.templates.filter((t) => t.processGroupId === g.id).length} Prozess(e)`),
          ...types.map((t) => `Projektart „${t.name}": ${t.defaultPhases.length} Standard-Phase(n)`),
        ],
      }
    },
  },
]

/**
 * KI-Unternehmensassistent (Konzept "KI-Unternehmensassistent"): regelbasierte
 * Stichwort-Erkennung statt echtem Sprachmodell - wie der übrige KI-Teil dieses Projekts
 * (siehe lib/ai/templateReview.ts, lib/ai/generator.ts) mit demselben Austauschpunkt für
 * eine spätere echte Modellanbindung. Jede Antwort beruht auf echten, bereits vorhandenen
 * Auswertungsfunktionen - nie auf erfundenen Zahlen.
 */
export function answerQuestion(question: string, ctx: AssistantContext): AssistantAnswer {
  const intent = INTENTS.find((i) => i.keywords.test(question))
  if (!intent) {
    return {
      answer: 'Das kann ich regelbasiert (noch) nicht einordnen. Fragen, die ich verstehe:',
      details: INTENTS.map((i) => i.example),
    }
  }
  return intent.handle(ctx)
}

export const ASSISTANT_EXAMPLES = INTENTS.map((i) => i.example)
