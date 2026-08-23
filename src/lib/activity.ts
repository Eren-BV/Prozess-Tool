import type { ActivityKind, ActivityVisibility, ProjectActivityEntry } from '../types/process'

/** Deutsche Bezeichnung je Aktivitäts-Typ - speist Projektakte (gruppiert) und Zeitstrahl (chronologisch). */
export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  projekt_angelegt: 'Projekt angelegt',
  phase_gewechselt: 'Phase gewechselt',
  schritt_erledigt: 'Schritt erledigt',
  schritt_uebersprungen: 'Schritt übersprungen',
  datei_hinzugefuegt: 'Datei hinzugefügt',
  datei_entfernt: 'Datei entfernt',
  dokument_version: 'Neue Dokumentversion',
  dokument_vergleich: 'Dokumente verglichen',
  freigabe_erteilt: 'Freigabe erteilt',
  freigabe_abgelehnt: 'Freigabe abgelehnt',
  kommentar: 'Kommentar',
  email_gesendet: 'E-Mail gesendet',
  email_empfangen: 'E-Mail empfangen',
  status_geaendert: 'Status geändert',
  termin_gesetzt: 'Termin gesetzt',
  extern_freigegeben: 'Extern freigegeben',
  eskalation: 'Eskalation',
  aenderung: 'Änderung',
  mangel_gemeldet: 'Mangel/Problem gemeldet',
}

/** Gruppen für die strukturierte Projektakte-Ansicht (Konzept "Projektakte"). */
export const PROJEKTAKTE_GROUPS: { title: string; kinds: ActivityKind[] }[] = [
  { title: 'Prozessschritte', kinds: ['schritt_erledigt', 'schritt_uebersprungen'] },
  { title: 'Dokumente', kinds: ['datei_hinzugefuegt', 'datei_entfernt', 'dokument_version', 'dokument_vergleich'] },
  { title: 'Freigaben', kinds: ['freigabe_erteilt', 'freigabe_abgelehnt'] },
  { title: 'Kommentare', kinds: ['kommentar'] },
  { title: 'E-Mails', kinds: ['email_gesendet', 'email_empfangen'] },
  { title: 'Änderungen', kinds: ['aenderung'] },
  { title: 'Mängel & Probleme', kinds: ['mangel_gemeldet'] },
  { title: 'Status & Termine', kinds: ['status_geaendert', 'termin_gesetzt', 'phase_gewechselt'] },
  { title: 'Sonstiges', kinds: ['projekt_angelegt', 'extern_freigegeben', 'eskalation'] },
]

export function buildActivityEntry(
  projectId: string,
  kind: ActivityKind,
  text: string,
  opts: {
    visibility?: ActivityVisibility
    userId?: string
    contactId?: string
    instanceId?: string
    nodeId?: string
    at?: string
  } = {},
): ProjectActivityEntry {
  return {
    // Echte UUID statt createId('akt') seit Paket 6d: project_activity.id ist eine
    // Postgres-uuid-Spalte (siehe supabase/migrations) - createId()s Format wäre dort ungültig.
    id: crypto.randomUUID(),
    projectId,
    at: opts.at ?? new Date().toISOString(),
    kind,
    text,
    visibility: opts.visibility ?? 'intern',
    userId: opts.userId,
    contactId: opts.contactId,
    instanceId: opts.instanceId,
    nodeId: opts.nodeId,
  }
}
