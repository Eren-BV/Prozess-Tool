import type { AppData, Role } from '../types/process'
import { createSeedData } from './seed'
import { createSeedInstances } from './seedInstances'
import { BASE_PERMISSIONS } from './permissions'

// v2: Datenmodell für Projekte/Kontakte/Benutzer/Checklisten-Bibliothek (Betriebszentrale-
// Ausbau) ist nicht kompatibel mit v1 (u.a. InstanceStatus 'laeuft' -> 'aktiv'/'geplant'/
// 'pausiert'). Ein neuer Schlüssel ist hier ehrlicher als eine Migrationsfunktion für
// Demo-Daten, die ohnehin per "Demo zurücksetzen" jederzeit neu erzeugt werden können.
const STORAGE_KEY = 'buildvision-prozesse:v2'

/** Erstinhalt inklusive laufender Demo-Projekte. */
export function bootstrapData(): AppData {
  const base = createSeedData()
  const { instances, notifications, projects, activity } = createSeedInstances(base.templates, base.roles, base.contacts)
  return { ...base, instances, notifications, projects, activity }
}

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return bootstrapData()
    const parsed = JSON.parse(raw) as Partial<AppData>
    // Defensiv: ein halb geschriebener oder älterer Stand darf die App nicht blockieren.
    if (!Array.isArray(parsed.templates) || !Array.isArray(parsed.roles)) return bootstrapData()
    const seedDefaults = createSeedData()
    // Rückwärtskompatibel zu Ständen vor der Rechteverwaltung: Rollen ohne `permissions`
    // bekommen die restriktive Basis, statt die gesamte Demo zurückzusetzen.
    const backfillPermissions = (roles: Partial<Role>[]): Role[] =>
      roles.map((r) => ({ ...r, permissions: r.permissions ?? BASE_PERMISSIONS })) as Role[]
    return {
      roles: backfillPermissions(parsed.roles),
      users: parsed.users ?? seedDefaults.users,
      teams: parsed.teams ?? seedDefaults.teams,
      qualificationTypes: parsed.qualificationTypes ?? seedDefaults.qualificationTypes,
      contacts: parsed.contacts ?? seedDefaults.contacts,
      templates: parsed.templates,
      instances: parsed.instances ?? [],
      checklistTemplates: parsed.checklistTemplates ?? seedDefaults.checklistTemplates,
      notifications: parsed.notifications ?? [],
      systems: parsed.systems ?? seedDefaults.systems,
      currentUserId: parsed.currentUserId,
      // Rückwärtskompatibel zu Ständen vor Projektphasen/Projektakte/Eskalation/Dokumenten-KI.
      projects: parsed.projects ?? [],
      activity: parsed.activity ?? [],
      documentComparisons: parsed.documentComparisons ?? [],
      escalationRules: parsed.escalationRules ?? seedDefaults.escalationRules,
      automationRules: parsed.automationRules ?? seedDefaults.automationRules,
    }
  } catch {
    return bootstrapData()
  }
}

export function saveData(data: AppData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Speicher voll oder gesperrt (privater Modus) - die App läuft ohne Persistenz weiter.
  }
}

export function clearData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // bewusst ignoriert
  }
}
