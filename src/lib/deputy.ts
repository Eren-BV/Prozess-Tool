import type { ProcessNode, ProcessTemplate, User } from '../types/process'

/** Konzept "Vertretung": ist die Person zum Zeitpunkt `atISO` als abwesend hinterlegt? */
export function isUserAbsent(user: User, atISO: string): boolean {
  return (user.absences ?? []).some((a) => atISO >= a.from && atISO <= a.to)
}

/**
 * Wer ist gerade tatsächlich zuständig? Live berechnet statt gespeichert, damit sich eine
 * neu eingetragene Abwesenheit sofort auswirkt, ohne alte Zuweisungen nachträglich zu
 * korrigieren. Sind ALLE Träger der Rolle abwesend, übernimmt die Vertretungsrolle (Schritt-
 * eigene zuerst, sonst die des Prozesses) - Konzept: "System weist automatisch der
 * Vertretung zu oder fragt den Projektleiter" (Anfrage-Teil bleibt Aufgabe der Eskalation).
 */
export function resolveEffectiveRole(
  node: Pick<ProcessNode, 'roleId' | 'deputyRoleId'>,
  template: Pick<ProcessTemplate, 'deputyRoleId'>,
  users: User[],
  atISO: string = new Date().toISOString(),
): { roleId: string | undefined; viaDeputy: boolean } {
  const roleId = node.roleId
  if (!roleId) return { roleId, viaDeputy: false }

  const holders = users.filter((u) => u.roleIds.includes(roleId))
  const allAbsent = holders.length > 0 && holders.every((u) => isUserAbsent(u, atISO))
  if (!allAbsent) return { roleId, viaDeputy: false }

  const deputyRoleId = node.deputyRoleId ?? template.deputyRoleId
  if (!deputyRoleId) return { roleId, viaDeputy: false }
  return { roleId: deputyRoleId, viaDeputy: true }
}
