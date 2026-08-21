import type { ProcessTemplate, User } from '../types/process'

/** Wer diesen Prozess im Alltag tatsächlich ausführt - Grundlage für die Lesebestätigung (Konzept "Lesebestätigung"). */
export function affectedRoleIds(template: Pick<ProcessTemplate, 'mainRoleId' | 'nodes'>): string[] {
  const ids = new Set<string>()
  if (template.mainRoleId) ids.add(template.mainRoleId)
  template.nodes.forEach((n) => n.roleId && ids.add(n.roleId))
  return [...ids]
}

export function affectedUsers(template: Pick<ProcessTemplate, 'mainRoleId' | 'nodes'>, users: User[]): User[] {
  const roleIds = new Set(affectedRoleIds(template))
  if (roleIds.size === 0) return []
  return users.filter((u) => u.roleIds.some((r) => roleIds.has(r)))
}

export interface AcknowledgmentProgress {
  confirmed: User[]
  pending: User[]
}

/**
 * Fortschritt der Lesebestätigung der aktuell freigegebenen Version, z.B. "14 von 16 haben bestätigt".
 * Ohne Versionshistorie gibt es nichts zu bestätigen - eine Vorlage, die nie über die neue
 * Freigabe-Funktion veröffentlicht wurde, soll nicht rückwirkend eine Bestätigung verlangen.
 */
export function acknowledgmentProgress(
  template: Pick<ProcessTemplate, 'mainRoleId' | 'nodes' | 'readAcknowledgments' | 'versionHistory'>,
  users: User[],
): AcknowledgmentProgress {
  if ((template.versionHistory ?? []).length === 0) return { confirmed: [], pending: [] }
  const audience = affectedUsers(template, users)
  const acknowledgedIds = new Set((template.readAcknowledgments ?? []).map((a) => a.userId))
  return {
    confirmed: audience.filter((u) => acknowledgedIds.has(u.id)),
    pending: audience.filter((u) => !acknowledgedIds.has(u.id)),
  }
}

export function hasAcknowledged(
  template: Pick<ProcessTemplate, 'readAcknowledgments' | 'versionHistory'>,
  userId: string | undefined,
): boolean {
  if (!userId) return true
  if ((template.versionHistory ?? []).length === 0) return true
  return (template.readAcknowledgments ?? []).some((a) => a.userId === userId)
}
