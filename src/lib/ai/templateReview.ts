import type { ProcessTemplate, TemplateReviewFinding } from '../../types/process'
import { createId } from '../id'
import { isAutomaticKind } from '../nodeKinds'
import { outgoingEdges, incomingEdges } from '../graph'

/**
 * KI-Prüfung vor Freigabe (Konzept "KI-Prüfung vor Freigabe"). Regelbasiert wie der übrige
 * KI-Teil dieses Projekts (siehe lib/ai/generator.ts) - der dokumentierte Austauschpunkt für
 * eine spätere echte Modellanbindung. Prüft genau die im Konzept genannten Auffälligkeiten.
 */
export function reviewTemplate(template: ProcessTemplate): TemplateReviewFinding[] {
  const findings: TemplateReviewFinding[] = []
  const push = (severity: TemplateReviewFinding['severity'], text: string, nodeId?: string) =>
    findings.push({ id: createId('finding'), severity, text, nodeId })

  const workNodes = template.nodes.filter((n) => n.kind !== 'start' && n.kind !== 'ende')

  workNodes.forEach((node) => {
    if (!node.roleId && !node.externalResponsible && !isAutomaticKind(node.kind)) {
      push('warnung', `Schritt „${node.name}" hat keinen Verantwortlichen.`, node.id)
    }
    if (outgoingEdges(template, node.id).length === 0) {
      push('warnung', `Schritt „${node.name}" hat keinen Nachfolger - Sackgasse im Ablauf.`, node.id)
    }
    if (node.kind === 'entscheidung' && outgoingEdges(template, node.id).length < 2) {
      push('warnung', `Entscheidung „${node.name}" hat nur einen Pfad - fehlt ein JA/NEIN-Weg?`, node.id)
    }
    if (node.kind === 'aufgabe' && !node.duration) {
      push('hinweis', `Schritt „${node.name}" hat keine Soll-Zeit hinterlegt.`, node.id)
    }
    if (node.kind === 'aufgabe' && node.checklist.length === 0 && !node.checklistTemplateId && /pr(ü|ue)f|kontroll|abnahme/i.test(node.name)) {
      push('hinweis', `Bei „${node.name}" könnte eine Checkliste sinnvoll sein.`, node.id)
    }
    if (node.kind === 'aufgabe' && node.system && /automat|system|erp|crm/i.test(node.system) && incomingEdges(template, node.id).length === 1 && outgoingEdges(template, node.id).length === 1) {
      push('hinweis', `„${node.name}" läuft ohne Verzweigung durch ein System - möglicher Automatisierungsschritt.`, node.id)
    }
  })

  if (!template.mainRoleId) push('hinweis', 'Der Prozess hat keine Hauptrolle hinterlegt.')
  if (workNodes.length === 0) push('warnung', 'Der Prozess hat noch keine Arbeitsschritte.')

  return findings
}
