import type { ProcessNode, ProcessTemplate, Role } from '../../types/process'
import { incomingEdges, outgoingEdges, startNodes } from '../graph'
import { AUTOMATION_HINTS } from './knowledge'
import { createId } from '../id'

/**
 * Prozess-Co-Pilot (Konzept §13).
 *
 * Grundregel: der Assistent ändert nie von sich aus etwas. Jeder Befund ist ein
 * Vorschlag mit optionaler `apply`-Funktion, die der Nutzer bestätigen muss.
 */

export type FindingSeverity = 'fehler' | 'hinweis' | 'idee'

export type AnalysisScope = 'verbessern' | 'luecken' | 'verantwortlichkeiten' | 'automatisierung'

export interface Finding {
  id: string
  scope: AnalysisScope
  severity: FindingSeverity
  title: string
  detail: string
  nodeId?: string
  /** Liefert die geänderte Vorlage. Fehlt sie, ist der Befund nur ein Hinweis. */
  apply?: (template: ProcessTemplate) => ProcessTemplate
}

export function analyzeProcess(template: ProcessTemplate, roles: Role[], scope: AnalysisScope): Finding[] {
  switch (scope) {
    case 'verbessern':
      return findStructuralIssues(template)
    case 'luecken':
      return findGaps(template)
    case 'verantwortlichkeiten':
      return findOwnershipIssues(template, roles)
    case 'automatisierung':
      return findAutomationPotential(template)
  }
}

interface FreeTextRoute {
  keywords: RegExp
  scope: AnalysisScope
}

const FREE_TEXT_ROUTES: FreeTextRoute[] = [
  { keywords: /fehlt|lücke|vergessen/i, scope: 'luecken' },
  { keywords: /verantwort|zuständig|rolle/i, scope: 'verantwortlichkeiten' },
  { keywords: /automat|digital/i, scope: 'automatisierung' },
  { keywords: /struktur|verbesser|sackgasse|fehler|falsch/i, scope: 'verbessern' },
]

const ALL_SCOPES: AnalysisScope[] = ['verbessern', 'luecken', 'verantwortlichkeiten', 'automatisierung']

/**
 * Freitext-Eingabe für den Co-Pilot - ordnet die Frage einer oder mehreren der vier festen
 * Prüfungen zu (Stichworterkennung, gleiches Prinzip wie `lib/ai/assistant.ts`), statt eine
 * eigene, unvorhersehbare Analysekategorie zu erfinden. Passt kein Stichwort, laufen alle vier
 * Prüfungen gemeinsam, damit jede Eingabe eine brauchbare Antwort bekommt.
 */
export function analyzeFreeText(template: ProcessTemplate, roles: Role[], question: string): Finding[] {
  const matched = [...new Set(FREE_TEXT_ROUTES.filter((r) => r.keywords.test(question)).map((r) => r.scope))]
  const scopes = matched.length > 0 ? matched : ALL_SCOPES
  return scopes.flatMap((scope) => analyzeProcess(template, roles, scope))
}

export const SCOPE_LABEL: Record<AnalysisScope, string> = {
  verbessern: 'Prozess verbessern',
  luecken: 'Fehlende Schritte finden',
  verantwortlichkeiten: 'Verantwortlichkeiten prüfen',
  automatisierung: 'Automatisierungspotenzial finden',
}

export const SCOPE_HINT: Record<AnalysisScope, string> = {
  verbessern: 'Struktur, Sackgassen und unklare Entscheidungen',
  luecken: 'Schritte, die im Ablauf typischerweise fehlen',
  verantwortlichkeiten: 'Schritte ohne klare Zuständigkeit',
  automatisierung: 'Tätigkeiten, die sich digitalisieren lassen',
}

// --- Struktur -------------------------------------------------------------------

function findStructuralIssues(template: ProcessTemplate): Finding[] {
  const findings: Finding[] = []
  const { nodes } = template

  if (nodes.filter((n) => n.kind === 'start').length === 0) {
    findings.push({
      id: createId('f'),
      scope: 'verbessern',
      severity: 'fehler',
      title: 'Kein Startpunkt',
      detail: 'Der Prozess hat keinen Start und lässt sich deshalb nicht ausführen.',
      apply: (t) => {
        const start: ProcessNode = {
          id: createId('node'),
          kind: 'start',
          name: 'Prozess startet',
          checklist: [],
          notify: [],
          position: { x: 320, y: 40 },
        }
        // Direkt an den ersten vorgängerlosen Schritt hängen, sonst bleibt er wirkungslos.
        const orphan = t.nodes.find((n) => n.kind !== 'start' && incomingEdges(t, n.id).length === 0)
        return {
          ...t,
          nodes: [start, ...t.nodes],
          edges: orphan ? [...t.edges, { id: createId('edge'), from: start.id, to: orphan.id }] : t.edges,
        }
      },
    })
  }

  if (nodes.filter((n) => n.kind === 'ende').length === 0) {
    findings.push({
      id: createId('f'),
      scope: 'verbessern',
      severity: 'fehler',
      title: 'Kein Endpunkt',
      detail: 'Ohne Ende gilt der Prozess nie als abgeschlossen.',
      apply: (t) => {
        const last = t.nodes.filter((n) => n.kind !== 'ende' && outgoingEdges(t, n.id).length === 0)
        const end: ProcessNode = {
          id: createId('node'),
          kind: 'ende',
          name: 'Prozess beendet',
          checklist: [],
          notify: [],
          position: { x: 320, y: 640 },
        }
        return {
          ...t,
          nodes: [...t.nodes, end],
          edges: [...t.edges, ...last.map((n) => ({ id: createId('edge'), from: n.id, to: end.id }))],
        }
      },
    })
  }

  // Sackgassen: Schritte ohne Nachfolger, die kein Ende sind.
  nodes
    .filter((n) => n.kind !== 'ende' && outgoingEdges(template, n.id).length === 0)
    .forEach((node) => {
      findings.push({
        id: createId('f'),
        scope: 'verbessern',
        severity: 'fehler',
        title: `„${node.name}" führt nirgendwohin`,
        detail: 'Der Schritt hat keinen Nachfolger. Der Prozess bleibt hier stehen.',
        nodeId: node.id,
        apply: (t) => {
          const end: ProcessNode = {
            id: createId('node'),
            kind: 'ende',
            name: 'Prozess beendet',
            checklist: [],
            notify: [],
            position: { x: node.position.x, y: node.position.y + 140 },
          }
          return {
            ...t,
            nodes: [...t.nodes, end],
            edges: [...t.edges, { id: createId('edge'), from: node.id, to: end.id }],
          }
        },
      })
    })

  // Nicht erreichbare Schritte.
  const reachable = new Set<string>()
  const queue = startNodes(template).map((n) => n.id)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (reachable.has(id)) continue
    reachable.add(id)
    outgoingEdges(template, id).forEach((e) => queue.push(e.to))
  }
  nodes
    .filter((n) => !reachable.has(n.id))
    .forEach((node) => {
      findings.push({
        id: createId('f'),
        scope: 'verbessern',
        severity: 'fehler',
        title: `„${node.name}" ist nicht erreichbar`,
        detail: 'Vom Start aus führt kein Weg zu diesem Schritt.',
        nodeId: node.id,
      })
    })

  // Entscheidungen brauchen mindestens zwei Wege und eine formulierte Bedingung.
  nodes
    .filter((n) => n.kind === 'entscheidung')
    .forEach((node) => {
      const out = outgoingEdges(template, node.id)
      if (out.length < 2) {
        findings.push({
          id: createId('f'),
          scope: 'verbessern',
          severity: 'fehler',
          title: `„${node.name}" hat nur einen Weg`,
          detail: 'Eine Entscheidung ohne Alternative ist keine Entscheidung.',
          nodeId: node.id,
        })
      }
      if (out.some((e) => !e.label)) {
        findings.push({
          id: createId('f'),
          scope: 'verbessern',
          severity: 'hinweis',
          title: `Zweige von „${node.name}" sind unbeschriftet`,
          detail: 'Ohne JA/NEIN am Pfeil ist im Bild nicht erkennbar, welcher Weg wann gilt.',
          nodeId: node.id,
          apply: (t) => ({
            ...t,
            edges: t.edges.map((e, i) =>
              e.from === node.id && !e.label ? { ...e, label: i % 2 === 0 ? 'JA' : 'NEIN' } : e,
            ),
          }),
        })
      }
      if (!node.condition?.trim()) {
        findings.push({
          id: createId('f'),
          scope: 'verbessern',
          severity: 'hinweis',
          title: `„${node.name}" hat keine formulierte Bedingung`,
          detail: 'Ohne Bedingung entscheidet jeder Mitarbeiter nach Gefühl.',
          nodeId: node.id,
          apply: (t) => ({
            ...t,
            nodes: t.nodes.map((n) => (n.id === node.id ? { ...n, condition: n.name } : n)),
          }),
        })
      }
    })

  // Zu lange Schrittnamen deuten auf mehrere Tätigkeiten in einem Schritt hin.
  nodes
    .filter((n) => n.name.split(' ').length > 6 || / und /i.test(n.name))
    .forEach((node) => {
      findings.push({
        id: createId('f'),
        scope: 'verbessern',
        severity: 'hinweis',
        title: `„${node.name}" beschreibt mehr als eine Tätigkeit`,
        detail: 'Pro Schritt eine klare Tätigkeit - sonst lässt sich nicht sauber abhaken, was fertig ist.',
        nodeId: node.id,
      })
    })

  return findings
}

// --- Lücken ---------------------------------------------------------------------

function findGaps(template: ProcessTemplate): Finding[] {
  const findings: Finding[] = []
  const text = template.nodes.map((n) => `${n.name} ${n.description ?? ''}`).join(' ').toLowerCase()

  const expectations: { when: RegExp; missing: RegExp; title: string; detail: string }[] = [
    {
      when: /angebot/,
      missing: /nachfass|nachhak|erinner/,
      title: 'Nachfassen fehlt',
      detail: 'Nach einem Angebot fehlt der Schritt, der die Kundenentscheidung aktiv einholt.',
    },
    {
      when: /angebot|kalkul/,
      missing: /freigabe|freigeb|genehmig/,
      title: 'Freigabe fehlt',
      detail: 'Ab einer bestimmten Auftragsgröße sollte eine Freigabe durch die Leitung stehen.',
    },
    {
      when: /baustelle|montage|ausführ/,
      missing: /abnahme|übergabe/,
      title: 'Abnahme fehlt',
      detail: 'Ohne dokumentierte Abnahme fehlt die Grundlage für die Schlussrechnung.',
    },
    {
      when: /auftrag|baustelle/,
      missing: /material|bestell/,
      title: 'Materialbeschaffung fehlt',
      detail: 'Der Ablauf enthält keinen Schritt für Bestellung und Liefertermin.',
    },
    {
      when: /abnahme|fertigstell|projektabschluss/,
      missing: /rechnung|faktur/,
      title: 'Rechnungsstellung fehlt',
      detail: 'Nach der Abnahme fehlt der Schritt, der die Leistung in Rechnung stellt.',
    },
    {
      when: /einstell|vertrag|bewerb/,
      missing: /onboarding|einarbeit/,
      title: 'Onboarding fehlt',
      detail: 'Nach der Einstellung fehlt die Vorbereitung des ersten Arbeitstags.',
    },
  ]

  expectations
    .filter((e) => e.when.test(text) && !e.missing.test(text))
    .forEach((e) => {
      findings.push({
        id: createId('f'),
        scope: 'luecken',
        severity: 'idee',
        title: e.title,
        detail: e.detail,
      })
    })

  // Ein Prozess ganz ohne Dokument ist im Baubereich fast immer unvollständig.
  if (template.nodes.length > 4 && !template.nodes.some((n) => n.kind === 'dokument')) {
    findings.push({
      id: createId('f'),
      scope: 'luecken',
      severity: 'idee',
      title: 'Kein Dokument im Prozess',
      detail: 'Es entsteht kein nachweisbares Ergebnis. Prüfen Sie, welches Dokument hier festgehalten werden muss.',
    })
  }

  if (findings.length === 0) {
    findings.push({
      id: createId('f'),
      scope: 'luecken',
      severity: 'hinweis',
      title: 'Keine typischen Lücken gefunden',
      detail: 'Der Ablauf enthält die Schritte, die in vergleichbaren Prozessen üblich sind.',
    })
  }
  return findings
}

// --- Verantwortlichkeiten -------------------------------------------------------

function findOwnershipIssues(template: ProcessTemplate, roles: Role[]): Finding[] {
  const findings: Finding[] = []
  const needsOwner = template.nodes.filter(
    (n) => n.kind !== 'start' && n.kind !== 'ende' && n.kind !== 'warten' && !n.roleId,
  )

  needsOwner.forEach((node) => {
    findings.push({
      id: createId('f'),
      scope: 'verantwortlichkeiten',
      severity: 'fehler',
      title: `„${node.name}" hat keinen Verantwortlichen`,
      detail: 'Ein Schritt ohne Zuständigkeit bleibt im Alltag liegen.',
      nodeId: node.id,
    })
  })

  // Rollenwechsel ohne Benachrichtigung sind die häufigste Stelle, an der ein Prozess hängt.
  template.edges.forEach((edge) => {
    const from = template.nodes.find((n) => n.id === edge.from)
    const to = template.nodes.find((n) => n.id === edge.to)
    if (!from || !to || !from.roleId || !to.roleId || from.roleId === to.roleId) return
    const informed = from.notify.some((n) => n.trigger === 'abschluss' && n.roleId === to.roleId)
    if (informed) return
    const toRole = roles.find((r) => r.id === to.roleId)
    findings.push({
      id: createId('f'),
      scope: 'verantwortlichkeiten',
      severity: 'hinweis',
      title: `Übergabe „${from.name}" → „${to.name}" ohne Benachrichtigung`,
      detail: `Beim Rollenwechsel erfährt ${toRole?.name ?? 'die nächste Rolle'} nicht automatisch, dass es weitergeht.`,
      nodeId: from.id,
      apply: (t) => ({
        ...t,
        nodes: t.nodes.map((n) =>
          n.id === from.id ? { ...n, notify: [...n.notify, { roleId: to.roleId!, trigger: 'abschluss' as const }] } : n,
        ),
      }),
    })
  })

  // Soll-Zeiten fehlen: ohne sie kann das System keine Überfälligkeit erkennen.
  const withoutDuration = template.nodes.filter(
    (n) => (n.kind === 'aufgabe' || n.kind === 'dokument' || n.kind === 'checkliste') && !n.duration,
  )
  if (withoutDuration.length > 0) {
    findings.push({
      id: createId('f'),
      scope: 'verantwortlichkeiten',
      severity: 'hinweis',
      title: `${withoutDuration.length} Schritt(e) ohne Soll-Zeit`,
      detail: 'Ohne Soll-Zeit kann das System nicht melden, wenn etwas liegen bleibt.',
      nodeId: withoutDuration[0].id,
      apply: (t) => ({
        ...t,
        nodes: t.nodes.map((n) =>
          withoutDuration.some((w) => w.id === n.id) ? { ...n, duration: { value: 1, unit: 'std' as const } } : n,
        ),
      }),
    })
  }

  if (findings.length === 0) {
    findings.push({
      id: createId('f'),
      scope: 'verantwortlichkeiten',
      severity: 'hinweis',
      title: 'Alle Schritte haben eine Zuständigkeit',
      detail: 'Jeder ausführbare Schritt ist einer Rolle zugeordnet und Übergaben sind abgesichert.',
    })
  }
  return findings
}

// --- Automatisierung ------------------------------------------------------------

function findAutomationPotential(template: ProcessTemplate): Finding[] {
  const findings: Finding[] = []

  template.nodes.forEach((node) => {
    const haystack = `${node.name} ${node.description ?? ''} ${node.system ?? ''}`
    const hint = AUTOMATION_HINTS.find(([re]) => re.test(haystack))
    if (!hint) return
    findings.push({
      id: createId('f'),
      scope: 'automatisierung',
      severity: 'idee',
      title: `„${node.name}" lässt sich möglicherweise digitalisieren`,
      detail: hint[1],
      nodeId: node.id,
    })
  })

  // Reine Informationsschritte sind der klarste Automatisierungskandidat.
  template.nodes
    .filter((n) => n.kind === 'aufgabe' && /informier|benachrichtig|bescheid geb|melden/i.test(n.name))
    .forEach((node) => {
      findings.push({
        id: createId('f'),
        scope: 'automatisierung',
        severity: 'idee',
        title: `„${node.name}" kann eine automatische Benachrichtigung werden`,
        detail: 'Der Schritt informiert nur - das übernimmt das System beim Abschluss des Vorgängers.',
        nodeId: node.id,
        apply: (t) => ({
          ...t,
          nodes: t.nodes.map((n) => (n.id === node.id ? { ...n, kind: 'benachrichtigung' as const } : n)),
        }),
      })
    })

  if (findings.length === 0) {
    findings.push({
      id: createId('f'),
      scope: 'automatisierung',
      severity: 'hinweis',
      title: 'Kein offensichtliches Automatisierungspotenzial',
      detail: 'Die Schritte enthalten keine typischen Handarbeits-Muster.',
    })
  }
  return findings
}
