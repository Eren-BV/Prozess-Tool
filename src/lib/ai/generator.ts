import type { ChecklistItem, ChecklistTemplate, ProcessEdge, ProcessGroup, ProcessNode, ProcessTemplate, Role, System } from '../../types/process'
import { createId } from '../id'
import { autoLayout } from '../layout'
import { ROLE_HINTS, STEP_PATTERNS, SYSTEM_HINTS } from './knowledge'

/**
 * Erzeugt aus einer Freitextbeschreibung einen vollständigen Prozessentwurf.
 *
 * WICHTIG - Umsetzung in dieser Version:
 * Der Assistent arbeitet regelbasiert und vollständig im Browser. Das ist bewusst so:
 * die Demo läuft ohne Backend auf der Website, und ein API-Schlüssel im Frontend wäre
 * öffentlich einsehbar. Die Schnittstelle unten (`generateProcess`) ist der Austauschpunkt -
 * für die spätere Produktivversion wird hier ein Aufruf an die Claude-API gegen einen
 * eigenen Server gesetzt, der dasselbe `GeneratedProcess` zurückliefert. Der restliche
 * Code, insbesondere Editor und Engine, bleibt davon unberührt.
 *
 * Die Regeln bilden die Vorgaben aus Konzept §11 ab: kurze eindeutige Schrittnamen,
 * eine Tätigkeit pro Schritt, immer ein Verantwortlicher, Systeme benennen,
 * Entscheidungen als Bedingung, Checklisten nur wo sinnvoll.
 *
 * Vorlagenbibliothek als Ground Truth (Konzept "Vorlagenbibliothek + KI"): der Assistent
 * erfindet Checklisten nicht frei, sondern verknüpft eine passende Checkliste aus der
 * Bibliothek, wenn ihr Name zum Schritt passt (`matchChecklistTemplate`) - genau derselbe
 * Mechanismus wie bei manueller Verknüpfung im Editor (`applyChecklistTemplate`). Existiert
 * bereits ein Prozess mit demselben Namen, schlägt er dessen Wiederverwendung vor, statt
 * eine Dublette anzulegen (`findSimilarTemplate`).
 */

export interface GeneratedProcess {
  name: string
  category: string
  /** Roher Prompt-Text, gehört auf `ProcessTemplate.sourcePrompt` - keine echte Kurzbeschreibung. */
  sourcePrompt: string
  nodes: ProcessNode[]
  edges: ProcessEdge[]
  /** Was der Assistent aus dem Text gelesen hat - wird dem Nutzer transparent gezeigt. */
  notes: string[]
  /** Gesetzt, wenn bereits ein Prozess mit demselben Namen in der Bibliothek existiert. */
  similarTemplateId?: string
  /** Wie detectSystem per Namensabgleich gegen hinterlegte Prozessgruppen ermittelt - bewusst ohne hartkodierten Fallback (keine allgemeingültige Standard-Gliederung). */
  processGroupId?: string
}

export interface AiLibrary {
  templates: ProcessTemplate[]
  checklistTemplates: ChecklistTemplate[]
}

const CONNECTORS =
  /\b(danach|dann|anschließend|im anschluss|zunächst|zuerst|abschließend|zum schluss|daraufhin|als n(ä|ae)chstes|außerdem|zudem)\b/gi

const NOISE = /^(und|der|die|das|dabei|hier|dort|es|dies|außerdem|zudem)\b/i

export interface Clause {
  text: string
  /** Zweigzuordnung, falls der Satz sich auf eine vorangegangene Entscheidung bezieht. */
  branch?: 'ja' | 'nein'
}

export function generateProcess(
  prompt: string,
  roles: Role[],
  library: AiLibrary = { templates: [], checklistTemplates: [] },
  systems: System[] = [],
  processGroups: ProcessGroup[] = [],
): GeneratedProcess {
  const notes: string[] = []
  const clauses = splitIntoClauses(prompt)
  const topic = deriveTopic(prompt)
  const roleId = roleResolver(roles, notes)

  const nodes: ProcessNode[] = []
  const edges: ProcessEdge[] = []
  const link = (from: string, to: string, label?: string) => {
    edges.push({ id: createId('edge'), from, to, label })
  }

  const start: ProcessNode = {
    id: createId('node'),
    kind: 'start',
    name: startName(prompt),
    checklist: [],
    notify: [],
    position: { x: 0, y: 0 },
  }
  nodes.push(start)

  // `tips` sind die offenen Enden, an die der nächste Schritt angehängt wird. Nach einer
  // Entscheidung gibt es mehrere davon - einen je Zweig.
  let tips: { id: string; branch?: 'ja' | 'nein' }[] = [{ id: start.id }]
  let openDecision: string | undefined
  // Sobald beide Wege einer Entscheidung belegt sind, gilt sie als abgehandelt - sonst
  // würde ein späteres "geeignete ..." erneut an dieselbe alte Entscheidung andocken.
  let branchesTaken = 0

  for (const clause of clauses) {
    if (isDecision(clause.text)) {
      const node = buildDecision(clause.text, roleId)
      nodes.push(node)
      tips.forEach((tip) => link(tip.id, node.id))
      tips = []
      openDecision = node.id
      branchesTaken = 0
      notes.push(`Entscheidung erkannt: „${node.name}"`)
      continue
    }

    const node = buildStep(clause.text, roleId, notes, topic, library.checklistTemplates, systems)
    if (!node) continue
    nodes.push(node)

    if (openDecision && clause.branch) {
      // Satz gehört klar zu einem Zweig ("geeignete Kunden ...", "ungeeignete Kunden ...").
      link(openDecision, node.id, clause.branch === 'ja' ? 'JA' : 'NEIN')
      tips = [...tips.filter((t) => t.branch !== clause.branch), { id: node.id, branch: clause.branch }]
      if (++branchesTaken >= 2) openDecision = undefined
    } else if (openDecision && tips.length === 0) {
      // Erster Satz nach einer Entscheidung ohne Zweigwort: als JA-Weg annehmen.
      link(openDecision, node.id, 'JA')
      tips = [{ id: node.id, branch: 'ja' }]
      branchesTaken++
    } else {
      tips.forEach((tip) => link(tip.id, node.id))
      tips = [{ id: node.id }]
    }
  }

  // Jeder offene Strang bekommt einen eigenen Endpunkt (Konzept §4: mehrere Enden erlaubt).
  const openTips = tips.length > 0 ? tips : [{ id: start.id, branch: undefined }]
  const labelForBranch = (branch?: 'ja' | 'nein') =>
    branch === 'nein' ? 'Vorgang abgelehnt' : openTips.length > 1 ? 'Vorgang erfolgreich' : 'Prozess beendet'

  openTips.forEach((tip) => {
    const end: ProcessNode = {
      id: createId('node'),
      kind: 'ende',
      name: labelForBranch(tip.branch),
      checklist: [],
      notify: [],
      position: { x: 0, y: 0 },
    }
    nodes.push(end)
    link(tip.id, end.id)
  })

  // Entscheidung ohne zweiten Zweig ist ein Modellierungsfehler - fehlenden Weg ergänzen.
  const decisionsWithOneBranch = nodes.filter(
    (n) => n.kind === 'entscheidung' && edges.filter((e) => e.from === n.id).length < 2,
  )
  decisionsWithOneBranch.forEach((decision) => {
    const end: ProcessNode = {
      id: createId('node'),
      kind: 'ende',
      name: 'Vorgang abgelehnt',
      checklist: [],
      notify: [],
      position: { x: 0, y: 0 },
    }
    nodes.push(end)
    link(decision.id, end.id, 'NEIN')
    notes.push(`Für „${decision.name}" wurde der fehlende NEIN-Weg ergänzt.`)
  })

  const draft: ProcessTemplate = {
    id: 'draft',
    name: deriveName(prompt),
    category: deriveCategory(nodes),
    status: 'entwurf',
    version: 1,
    nodes,
    edges,
    createdAt: '',
    updatedAt: '',
  }

  if (notes.length === 0) notes.push('Der Text wurde Satz für Satz in Schritte übersetzt.')
  notes.push(`${nodes.filter((n) => n.kind !== 'start' && n.kind !== 'ende').length} Schritte erzeugt.`)

  const similar = findSimilarTemplate(draft.name, library.templates)
  if (similar) {
    notes.push(`In der Bibliothek existiert bereits ein Prozess „${similar.name}" - eventuell reicht Duplizieren statt Neuanlage.`)
  }

  return {
    name: draft.name,
    category: draft.category,
    sourcePrompt: prompt.trim().slice(0, 300),
    nodes: autoLayout(draft),
    edges,
    notes,
    similarTemplateId: similar?.id,
    processGroupId: detectProcessGroup(prompt, draft.category, processGroups),
  }
}

/**
 * Wie detectSystem: nur hinterlegte Prozessgruppen, kein hartkodierter Fallback - anders als
 * Systeme gibt es keine allgemeingültige Standard-Gliederung, die für jeden Betrieb passt.
 */
function detectProcessGroup(prompt: string, category: string, processGroups: ProcessGroup[]): string | undefined {
  const haystack = `${prompt} ${category}`.toLowerCase()
  return processGroups.find((g) => haystack.includes(g.name.toLowerCase()))?.id
}

/** Ground Truth statt Dublette (Konzept "Vorlagenbibliothek als KI-Ground-Truth"). */
function findSimilarTemplate(name: string, templates: ProcessTemplate[]): ProcessTemplate | undefined {
  return templates.find((t) => t.status !== 'archiviert' && t.name.toLowerCase() === name.toLowerCase())
}

// --- Textzerlegung --------------------------------------------------------------

/**
 * Der Satz, mit dem der Nutzer den Auftrag formuliert ("Erstelle mir einen Prozess für …"),
 * beschreibt den Prozess als Ganzes und ist kein Schritt darin.
 */
const META_CLAUSE = /^(erstelle|erzeuge|baue|mach(e)?|entwirf|leg(e)? an|ich (brauche|möchte|will))\b|^(ein )?(prozess|ablauf|workflow)\s+(für|zur|zum)\b/i

/** Der Auslöser steckt bereits im Startknoten und darf nicht doppelt als Aufgabe erscheinen. */
const TRIGGER_CLAUSE = /\b(kommt|kommen)\b.*\b(rein|herein|an)\b|\bgeht\s+ein\b|\btrifft\s+ein\b|\beingegangen\b|\berreicht uns\b/i

export function splitIntoClauses(prompt: string): Clause[] {
  const normalized = prompt.replace(CONNECTORS, '§').replace(/\s+/g, ' ')
  return normalized
    .split(
      // Zusätzlich am Komma trennen, wenn danach ein neuer Teilsatz beginnt.
      //
      // Die Liste deckt drei Fälle ab, die sonst Schritte verschlucken:
      //   Zweigwörter  - "… einen Termin, ungeeignete Kunden eine Absage" (Absage-Zweig)
      //   Passiv-Verben - "… kommt rein, wird vom Innendienst geprüft" (der Prüfschritt)
      //   Artikel      - "…, der Vertrieb entscheidet"
      // Der Doppelpunkt trennt mit: "Prozess für eine Eingangsrechnung: Die Buchhaltung
      // erfasst …" - ohne ihn fiele der erste echte Schritt zusammen mit der Überschrift
      // durch den Meta-Filter.
      /[.;:§\n]|,(?=\s*(?:der|die|das|dem|den|wird|werden|prüft|prüfen|erfasst|erstellt|sendet|schickt|informiert|meldet|klärt|entscheidet|legt|übergibt|anschließend|dann|geeignete?|ungeeignete?|passende?|nicht|bei|wenn|falls|sonst|andernfalls|korrekte?|abweichende?)\b)/i,
    )
    .map((raw) => raw.trim())
    .filter((text) => text.length > 8)
    .filter((text) => !META_CLAUSE.test(text))
    .filter((text) => !TRIGGER_CLAUSE.test(text))
    .map((text) => ({ text, branch: detectBranch(text) }))
}

function detectBranch(text: string): 'ja' | 'nein' | undefined {
  if (
    /\b(ungeeignet|nicht geeignet|nicht passend|abgelehnt|absage|wenn nein|bei nein|negativ|andernfalls|sonst|abweichung|abweichend|unstimmigkeit|fehlerhaft)/i.test(
      text,
    )
  ) {
    return 'nein'
  }
  if (/\b(geeignet|passend|qualifiziert|wenn ja|bei ja|bei zusage|positiv|angenommen|korrekt)/i.test(text)) {
    return 'ja'
  }
  return undefined
}

/**
 * Entscheidung erkennen.
 *
 * Die Prüfung auf Entscheidungswörter läuft bewusst VOR der Zweigerkennung: „entscheidet,
 * ob der Kunde geeignet ist" enthält beides, ist aber die Entscheidung selbst und nicht
 * einer ihrer Zweige. Andersherum wäre der wichtigste Satz des Prozesses eine Aufgabe.
 */
function isDecision(text: string): boolean {
  if (/\bentscheid/i.test(text)) return true
  if (/\b(prüft|prüfen|klärt|klären)\b,?\s+ob\b/i.test(text)) return true
  if (/\bob\b.*\b(geeignet|passt|passend|korrekt|angenommen|erfüllt|vorliegt|berechtigt|qualifiziert)\b/i.test(text)) {
    return true
  }
  if (text.trim().endsWith('?')) return true
  // Zweigsätze sind nie selbst die Entscheidung.
  if (detectBranch(text)) return false
  return /\b(falls|sofern)\b/i.test(text)
}

/**
 * Hauptgegenstand des Prozesses. Viele Sätze lassen das Subjekt weg („wird vom Innendienst
 * geprüft"); mit dem Thema davor greifen die Fachmuster trotzdem.
 */
function deriveTopic(prompt: string): string {
  return (
    prompt.match(/\b(kundenanfrage|anfrage|angebot|eingangsrechnung|rechnung|bewerbung|auftrag|baustelle|mängel|mangel|material)\b/i)?.[0] ??
    ''
  )
}

// --- Knotenbau ------------------------------------------------------------------

function buildStep(
  text: string,
  roleId: (name: string | undefined) => string | undefined,
  notes: string[],
  topic: string,
  checklistTemplates: ChecklistTemplate[],
  systems: System[],
) {
  // Erst der Satz allein, dann mit vorangestelltem Thema - so wird auch "wird vom
  // Innendienst geprüft" als "Anfrage prüfen" erkannt.
  const pattern =
    STEP_PATTERNS.find((p) => p.match.test(text)) ??
    (topic ? STEP_PATTERNS.find((p) => p.match.test(`${topic} ${text}`)) : undefined)
  const name = pattern?.name ?? deriveStepName(text)
  if (!name) return undefined

  const detectedRole = detectRole(text) ?? pattern?.role
  const detectedSystem = detectSystem(text, systems) ?? (systems.length === 0 ? pattern?.system : undefined)

  // Bibliotheks-Checkliste geht vor generischem Muster - dieselbe zentrale Checkliste
  // taucht dann nicht in zehn Prozessen als zehn eigene Kopien auf (Konzept §7/§17).
  const libraryMatch = matchChecklistTemplate(name, text, checklistTemplates)
  const checklist: ChecklistItem[] = libraryMatch
    ? libraryMatch.items.map((item) => ({ ...item, id: createId('chk') }))
    : (pattern?.checklist ?? []).map((label, i) => ({ id: createId(`chk${i}`), label, required: true }))

  if (libraryMatch) {
    notes.push(`Zentrale Checkliste „${libraryMatch.name}" aus der Bibliothek verknüpft statt neu erfunden.`)
  } else if (pattern) {
    notes.push(`„${pattern.name}" erkannt - Rolle, System und Soll-Zeit vorbelegt.`)
  }

  const node: ProcessNode = {
    id: createId('node'),
    // Checklisten-Schritte bleiben Aufgaben mit Checkliste, außer das Muster sagt etwas anderes.
    kind: pattern?.kind ?? 'aufgabe',
    name,
    description: pattern?.description ?? capitalize(text),
    roleId: roleId(detectedRole),
    area: pattern?.area,
    system: detectedSystem,
    checklist,
    checklistTemplateId: libraryMatch?.id,
    checklistTemplateVersion: libraryMatch?.version,
    duration: pattern?.duration,
    notify: [],
    position: { x: 0, y: 0 },
  }
  return node
}

/** Eine Bibliotheks-Checkliste passt, wenn ihr Name im Schrittnamen oder im Originalsatz auftaucht. */
function matchChecklistTemplate(
  stepName: string,
  text: string,
  checklistTemplates: ChecklistTemplate[],
): ChecklistTemplate | undefined {
  const haystack = `${stepName} ${text}`.toLowerCase()
  return checklistTemplates.find((c) => c.items.length > 0 && haystack.includes(c.name.toLowerCase()))
}

function buildDecision(text: string, roleId: (name: string | undefined) => string | undefined): ProcessNode {
  return {
    id: createId('node'),
    kind: 'entscheidung',
    name: deriveDecisionName(text),
    condition: capitalize(text),
    roleId: roleId(detectRole(text)),
    checklist: [],
    notify: [],
    duration: { value: 15, unit: 'min' },
    position: { x: 0, y: 0 },
  }
}

function roleResolver(roles: Role[], notes: string[]) {
  return (name: string | undefined): string | undefined => {
    if (!name) return undefined
    const found = roles.find((r) => r.name.toLowerCase() === name.toLowerCase())
    if (!found) {
      notes.push(`Rolle „${name}" existiert noch nicht - Schritt bleibt ohne Verantwortlichen.`)
      return undefined
    }
    return found.id
  }
}

function detectRole(text: string): string | undefined {
  return ROLE_HINTS.find(([re]) => re.test(text))?.[1]
}

/**
 * Bezieht sich zuerst auf die von der Organisation selbst hinterlegten Systeme
 * (Systeme-Verwaltung) - nur wenn dort noch gar keine existieren, greifen die
 * hartkodierten `SYSTEM_HINTS` als Starthilfe für eine frische Organisation.
 */
function detectSystem(text: string, systems: System[]): string | undefined {
  if (systems.length > 0) {
    return systems.find((s) => text.toLowerCase().includes(s.name.toLowerCase()))?.name
  }
  return SYSTEM_HINTS.find(([re]) => re.test(text))?.[1]
}

// --- Namensableitung ------------------------------------------------------------

/** Baut aus einem Satz einen kurzen Schrittnamen: "Verb + Objekt", maximal vier Wörter. */
function deriveStepName(text: string): string {
  const cleaned = text
    .replace(NOISE, '')
    .replace(/\b(wird|werden|soll|sollen|muss|müssen|kann|können|vom|von der|durch den|durch die)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  const words = cleaned.split(' ').filter(Boolean).slice(0, 4)
  return capitalize(words.join(' ').replace(/[,:]$/, ''))
}

function deriveDecisionName(text: string): string {
  const match = text.match(/\bob\s+(.+)$/i)
  const core = (match ? match[1] : text)
    // Führende Artikel und schließende Hilfsverben weglassen: aus "ob der Kunde
    // geeignet ist" wird "Kunde geeignet?" statt "Der Kunde geeignet ist?".
    .replace(/^\s*(der|die|das|dem|den|ein|eine|einen)\s+/i, '')
    .replace(/\s+(ist|sind|wird|werden|war|hat|haben)\s*$/i, '')
    .replace(/[?.,]\s*$/, '')
  const words = core.split(' ').filter(Boolean).slice(0, 5).join(' ')
  return `${capitalize(words)}?`
}

function startName(prompt: string): string {
  if (/website|webseite|homepage|kontaktformular/i.test(prompt)) return 'Anfrage über Website eingegangen'
  if (/anfrage/i.test(prompt)) return 'Anfrage eingegangen'
  if (/bewerbung/i.test(prompt)) return 'Bewerbung eingegangen'
  if (/rechnung/i.test(prompt)) return 'Rechnung eingegangen'
  if (/auftrag/i.test(prompt)) return 'Auftrag erteilt'
  return 'Prozess startet'
}

function deriveName(prompt: string): string {
  const known: [RegExp, string][] = [
    [/kundenanfrage|neue anfrage|anfrage/i, 'Kundenanfrage bearbeiten'],
    [/angebot/i, 'Angebot erstellen'],
    [/bewerbung|einstell|mitarbeiter/i, 'Mitarbeiter einstellen'],
    [/rechnung/i, 'Rechnung bearbeiten'],
    [/baustelle|baubeginn/i, 'Baustelle starten'],
    [/material|bestell/i, 'Material bestellen'],
    [/mangel|mängel|reklamation/i, 'Mängel bearbeiten'],
    [/abnahme|projektabschluss/i, 'Projekt abschließen'],
  ]
  return known.find(([re]) => re.test(prompt))?.[1] ?? 'Neuer Prozess'
}

function deriveCategory(nodes: ProcessNode[]): string {
  const areas = nodes.map((n) => n.area).filter((a): a is string => Boolean(a))
  if (areas.length === 0) return 'Allgemein'
  // Häufigster Bereich bestimmt die Kategorie.
  const counts = new Map<string, number>()
  areas.forEach((a) => counts.set(a, (counts.get(a) ?? 0) + 1))
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

export function capitalize(text: string): string {
  const clean = text.trim()
  if (!clean) return clean
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}
