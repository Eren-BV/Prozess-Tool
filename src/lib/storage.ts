import type { AppData } from '../types/process'

// Seit Paket 6d (Phase 4, letzte Migrationsphase) liegt jedes Feld von AppData in Supabase -
// siehe useAppStore.tsx. localStorage wird hier bewusst nicht mehr beschrieben oder gelesen:
// alles würde ohnehin sofort durch den echten Fetch überschrieben, sobald AppStoreProvider
// mountet. `loadData()` liefert nur noch die leere Ausgangsform, bevor die echten Daten da
// sind - kein Demo-/Seed-Zustand mehr (lib/seed.ts, lib/seedInstances.ts sind seitdem
// unreferenziert, siehe CLAUDE.md).
function emptyAppData(): AppData {
  return {
    roles: [],
    users: [],
    teams: [],
    qualificationTypes: [],
    contacts: [],
    templates: [],
    instances: [],
    checklistTemplates: [],
    notifications: [],
    systems: [],
    currentUserId: undefined,
    projects: [],
    activity: [],
    documentComparisons: [],
    escalationRules: [],
    automationRules: [],
    adHocTasks: [],
    processGroups: [],
    projectTypes: [],
  }
}

export function loadData(): AppData {
  return emptyAppData()
}

export function saveData(_data: AppData): void {
  // bewusst leer - siehe Kommentar oben.
}
