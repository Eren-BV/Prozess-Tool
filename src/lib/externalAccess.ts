import type { ExternalGrant, ExternalRoleLabel, ProcessTemplate } from '../types/process'

export const EXTERNAL_ROLE_LABEL: Record<ExternalRoleLabel, string> = {
  kunde: 'Kunde',
  architekt: 'Architekt',
  statiker: 'Statiker',
  lieferant: 'Lieferant',
  nachunternehmer: 'Nachunternehmer',
  fachplaner: 'Fachplaner',
  gutachter: 'Gutachter',
  sonstiger_partner: 'Sonstiger Partner',
}

/**
 * Welche Schritte sieht eine externe Person standardmäßig? (Konzept: "eigene Schritte,
 * direkter Vorgänger/Nachfolger, Schritte zur Information/Prüfung/Freigabe, plus manuell
 * freigegebene"). Bewusst ein enger Ausschnitt statt des kompletten internen Ablaufs -
 * der externe Kontakt bekommt Kontext, ohne den ganzen Betriebsprozess zu sehen.
 */
export function computeVisibleNodeIds(template: ProcessTemplate, grant: ExternalGrant): Set<string> {
  const visible = new Set<string>(grant.extraVisibleNodeIds)

  const ownNodes = template.nodes.filter(
    (n) =>
      n.externalResponsible === grant.externalRole ||
      n.completionRequirements?.some((r) => r.kind === 'freigabe' && r.externalApproverRole === grant.externalRole),
  )
  ownNodes.forEach((n) => visible.add(n.id))

  const ownIds = new Set(ownNodes.map((n) => n.id))
  template.edges.forEach((edge) => {
    if (ownIds.has(edge.to)) visible.add(edge.from) // direkter Vorgänger
    if (ownIds.has(edge.from)) visible.add(edge.to) // direkter Nachfolger
  })

  return visible
}
