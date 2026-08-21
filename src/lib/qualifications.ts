import type { ProcessNode, QualificationCategory, QualificationType, User, UserQualification } from '../types/process'

export const QUALIFICATION_CATEGORY_LABEL: Record<QualificationCategory, string> = {
  ausbildung: 'Ausbildung',
  fuehrerschein: 'Führerschein',
  zertifikat: 'Zertifikat',
  sonstige: 'Sonstige',
}

export type QualificationStatus = 'gueltig' | 'laeuft_ab' | 'abgelaufen' | 'fehlt'

const SOON_DAYS = 30

/** Status eines Nachweises: fehlt, abgelaufen, läuft in Kürze ab, oder gültig (Konzept "Qualifikationsmanagement"). */
export function qualificationStatus(uq: UserQualification | undefined, now = Date.now()): QualificationStatus {
  if (!uq) return 'fehlt'
  if (!uq.expiresAt) return 'gueltig'
  const expiresInDays = (new Date(uq.expiresAt).getTime() - now) / 86_400_000
  if (expiresInDays < 0) return 'abgelaufen'
  if (expiresInDays <= SOON_DAYS) return 'laeuft_ab'
  return 'gueltig'
}

export function findUserQualification(user: Pick<User, 'qualifications'>, qualificationTypeId: string): UserQualification | undefined {
  return (user.qualifications ?? []).find((q) => q.qualificationTypeId === qualificationTypeId)
}

/** Status einer Person zu einer bestimmten Qualifikation - berücksichtigt mehrere Nachweise desselben Typs (z.B. erneuerter Kurs). */
export function userQualificationStatus(user: Pick<User, 'qualifications'>, qualificationTypeId: string, now = Date.now()): QualificationStatus {
  const entries = (user.qualifications ?? []).filter((q) => q.qualificationTypeId === qualificationTypeId)
  if (entries.length === 0) return 'fehlt'
  const statuses = entries.map((e) => qualificationStatus(e, now))
  if (statuses.includes('gueltig')) return 'gueltig'
  if (statuses.includes('laeuft_ab')) return 'laeuft_ab'
  return 'abgelaufen'
}

/** Qualifikationen, die ein Schritt verlangt, aber die zugewiesene Person nicht (gültig) besitzt - warnt, blockiert aber nicht. */
export function missingQualifications(
  user: Pick<User, 'qualifications'>,
  node: Pick<ProcessNode, 'requiredQualificationTypeIds'>,
  qualificationTypes: QualificationType[],
  now = Date.now(),
): { type: QualificationType; status: QualificationStatus }[] {
  return (node.requiredQualificationTypeIds ?? [])
    .map((typeId) => qualificationTypes.find((t) => t.id === typeId))
    .filter((t): t is QualificationType => Boolean(t))
    .map((type) => ({ type, status: userQualificationStatus(user, type.id, now) }))
    .filter((entry) => entry.status !== 'gueltig')
}

export interface ExpiringQualification {
  user: User
  type: QualificationType
  entry: UserQualification
  status: QualificationStatus
}

/** Alle Nachweise, die bereits abgelaufen sind oder in Kürze ablaufen - Grundlage für eine Warnliste im Dashboard/Auswertungen. */
export function findExpiringQualifications(users: User[], qualificationTypes: QualificationType[], now = Date.now()): ExpiringQualification[] {
  const result: ExpiringQualification[] = []
  users.forEach((user) => {
    ;(user.qualifications ?? []).forEach((entry) => {
      const status = qualificationStatus(entry, now)
      if (status !== 'laeuft_ab' && status !== 'abgelaufen') return
      const type = qualificationTypes.find((t) => t.id === entry.qualificationTypeId)
      if (!type) return
      result.push({ user, type, entry, status })
    })
  })
  return result.sort((a, b) => (a.entry.expiresAt ?? '').localeCompare(b.entry.expiresAt ?? ''))
}
