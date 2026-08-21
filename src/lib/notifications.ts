import type { AppNotification, User } from '../types/process'

export type NotificationCategory = 'handlung' | 'freigabe' | 'ueberfaellig' | 'information' | 'erwaehnung'

export const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, string> = {
  handlung: 'Handlung erforderlich',
  freigabe: 'Freigabe erforderlich',
  ueberfaellig: 'Überfällig',
  information: 'Information',
  erwaehnung: 'Erwähnungen',
}

export const NOTIFICATION_CATEGORY_ORDER: NotificationCategory[] = ['ueberfaellig', 'handlung', 'freigabe', 'erwaehnung', 'information']

/** Konzept "Benachrichtigungszentrale": ordnet jede Meldung einer der fünf Kategorien zu. */
export function categoryOf(entry: AppNotification): NotificationCategory {
  switch (entry.trigger) {
    case 'ueberfaellig':
      return 'ueberfaellig'
    case 'erwaehnung':
      return 'erwaehnung'
    case 'start':
      return /freigabe/i.test(entry.text) ? 'freigabe' : 'handlung'
    case 'blockiert':
      return 'handlung'
    case 'automatisierung':
      return 'information'
    default:
      return 'information'
  }
}

/** "Meine Benachrichtigungen": global (ohne Rollenbezug) oder an eine eigene Rolle gerichtet. */
export function isRelevantForUser(entry: AppNotification, user: User | undefined): boolean {
  if (!entry.roleId) return true
  if (!user) return true
  return user.roleIds.includes(entry.roleId)
}

/** Einfache @Vorname-Erkennung für Erwähnungen (Konzept "Benachrichtigungszentrale" - Erwähnungen). */
export function findMentionedUsers(text: string, users: User[]): User[] {
  const matches = text.match(/@[\p{L}]+/gu) ?? []
  if (matches.length === 0) return []
  const names = new Set(matches.map((m) => m.slice(1).toLowerCase()))
  return users.filter((u) => names.has(u.name.split(' ')[0].toLowerCase()))
}
