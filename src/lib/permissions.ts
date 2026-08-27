import type { ExternalPermissions, Permissions, ProcessInstance, Role, User } from '../types/process'

/** Restriktivster Ausgangspunkt für einen neuen externen Gast-Zugang (Konzept "Extern freigeben"). */
export const BASE_EXTERNAL_PERMISSIONS: ExternalPermissions = {
  prozessschritteAnsehen: true,
  dokumenteAnsehen: true,
  dokumenteHerunterladen: false,
  dokumenteHochladen: false,
  dokumenteBearbeiten: false,
  fotosHochladen: false,
  kommentareSchreiben: false,
  checklistenBearbeiten: false,
  schritteAlsErledigtMarkieren: false,
  freigabenErteilen: false,
  dokumentePruefen: false,
  alleNachrichtenSehen: false,
  andereBeteiligteSehen: false,
}

export const EXTERNAL_PERMISSION_LABELS: { key: keyof ExternalPermissions; label: string }[] = [
  { key: 'prozessschritteAnsehen', label: 'Prozessschritte ansehen' },
  { key: 'dokumenteAnsehen', label: 'Dokumente ansehen' },
  { key: 'dokumenteHerunterladen', label: 'Dokumente herunterladen' },
  { key: 'dokumenteHochladen', label: 'Dokumente hochladen' },
  { key: 'dokumenteBearbeiten', label: 'Dokumente bearbeiten' },
  { key: 'fotosHochladen', label: 'Fotos hochladen' },
  { key: 'kommentareSchreiben', label: 'Kommentare schreiben' },
  { key: 'checklistenBearbeiten', label: 'Checklisten bearbeiten' },
  { key: 'schritteAlsErledigtMarkieren', label: 'Schritte als erledigt markieren' },
  { key: 'freigabenErteilen', label: 'Freigaben erteilen' },
  { key: 'dokumentePruefen', label: 'Dokumente prüfen' },
  { key: 'alleNachrichtenSehen', label: 'E-Mails/Nachrichten sehen (statt nur eigene)' },
  { key: 'andereBeteiligteSehen', label: 'Andere Beteiligte sehen' },
]

/** Restriktivster sinnvoller Ausgangspunkt für eine neu angelegte Rolle. */
export const BASE_PERMISSIONS: Permissions = {
  modulUebersicht: true,
  modulProzesse: false,
  modulProjekte: false,
  modulAufgaben: true,
  modulChecklisten: false,
  modulRollenBenutzer: false,
  modulStammdaten: false,
  projekteSichtbarkeit: 'zugewiesen',
  prozesseBearbeiten: false,
  prozesseStarten: false,
  fremdeAufgabenSehen: false,
  dateienHochladen: false,
  dateienAendern: false,
  dateienLoeschen: false,
  kontakteSichtbarkeit: 'keine',
  benutzerverwaltung: false,
  checklistenBearbeiten: false,
  datenExportieren: false,
  endgueltigLoeschen: false,
  auswertungenSehen: false,
}

/** Der Administrator hat immer Vollzugriff - unabhängig von jeder Rollen-Konfiguration. */
export const FULL_PERMISSIONS: Permissions = {
  modulUebersicht: true,
  modulProzesse: true,
  modulProjekte: true,
  modulAufgaben: true,
  modulChecklisten: true,
  modulRollenBenutzer: true,
  modulStammdaten: true,
  projekteSichtbarkeit: 'alle',
  prozesseBearbeiten: true,
  prozesseStarten: true,
  fremdeAufgabenSehen: true,
  dateienHochladen: true,
  dateienAendern: true,
  dateienLoeschen: true,
  kontakteSichtbarkeit: 'alle',
  benutzerverwaltung: true,
  checklistenBearbeiten: true,
  datenExportieren: true,
  endgueltigLoeschen: true,
  auswertungenSehen: true,
}

type PermissionGroup = {
  title: string
  keys: { key: keyof Permissions; label: string; kind: 'bool' | 'sichtbarkeit-projekt' | 'sichtbarkeit-kontakt' }[]
}

/** Struktur für die Rechte-Matrix im UI - eine Zeile je Eintrag, gruppiert wie im Konzept gefragt. */
export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    title: 'Module',
    keys: [
      { key: 'modulUebersicht', label: 'Übersicht', kind: 'bool' },
      { key: 'modulProzesse', label: 'Prozesse', kind: 'bool' },
      { key: 'modulProjekte', label: 'Projekte', kind: 'bool' },
      { key: 'modulAufgaben', label: 'Aufgaben', kind: 'bool' },
      { key: 'modulChecklisten', label: 'Checklisten', kind: 'bool' },
      { key: 'modulRollenBenutzer', label: 'Rollen & Benutzer', kind: 'bool' },
      { key: 'modulStammdaten', label: 'Stammdaten', kind: 'bool' },
    ],
  },
  {
    title: 'Projekte & Prozesse',
    keys: [
      { key: 'projekteSichtbarkeit', label: 'Welche Projekte sehen?', kind: 'sichtbarkeit-projekt' },
      { key: 'prozesseBearbeiten', label: 'Prozesse bearbeiten (nicht nur ansehen)', kind: 'bool' },
      { key: 'prozesseStarten', label: 'Prozesse starten', kind: 'bool' },
      { key: 'fremdeAufgabenSehen', label: 'Aufgaben anderer Mitarbeiter sehen', kind: 'bool' },
    ],
  },
  {
    title: 'Dateien & Kontakte',
    keys: [
      { key: 'dateienHochladen', label: 'Dateien hochladen', kind: 'bool' },
      { key: 'dateienAendern', label: 'Dateien ändern', kind: 'bool' },
      { key: 'dateienLoeschen', label: 'Dateien löschen', kind: 'bool' },
      { key: 'kontakteSichtbarkeit', label: 'Kontakte sehen', kind: 'sichtbarkeit-kontakt' },
    ],
  },
  {
    title: 'Verwaltung',
    keys: [
      { key: 'benutzerverwaltung', label: 'Benutzer und Rollen verwalten', kind: 'bool' },
      { key: 'checklistenBearbeiten', label: 'Checklisten bearbeiten', kind: 'bool' },
      { key: 'datenExportieren', label: 'Daten exportieren', kind: 'bool' },
      { key: 'endgueltigLoeschen', label: 'Endgültig löschen', kind: 'bool' },
    ],
  },
  {
    title: 'Sensible Bereiche',
    keys: [{ key: 'auswertungenSehen', label: 'Auswertungen & Mitarbeiterzeiten sehen', kind: 'bool' }],
  },
]

/**
 * Rechte über alle Rollen einer Person zusammenführen: das großzügigste Recht gewinnt
 * je Feld (jemand mit zwei Rollen soll nie WENIGER dürfen als die bessere seiner beiden
 * Rollen). Danach werden persönliche Ausnahmen (`permissionOverrides`) darübergelegt.
 */
export function effectivePermissions(user: User | undefined, roles: Role[]): Permissions {
  // Seit Paket 6a (echte Anmeldung statt Demo-Nutzerwechsel) ist "kein Benutzer" nur noch der
  // kurze Ladezustand vor dem ersten Rollen/Benutzer-Fetch, nie mehr ein bewusster
  // Vorschau-Modus - deshalb restriktiv statt FULL_PERMISSIONS. Die eigentliche
  // Sicherheitsgrenze ist ohnehin serverseitig RLS, das hier ist nur UI-Gating.
  if (!user) return BASE_PERMISSIONS
  if (user.isAdmin) return FULL_PERMISSIONS

  const userRoles = roles.filter((r) => user.roleIds.includes(r.id))
  const base = userRoles.length === 0 ? BASE_PERMISSIONS : mergeMostPermissive(userRoles.map((r) => r.permissions))
  return { ...base, ...user.permissionOverrides }
}

function mergeMostPermissive(list: Permissions[]): Permissions {
  const sichtbarkeitProjektRank = { zugewiesen: 0, alle: 1 } as const
  const sichtbarkeitKontaktRank = { keine: 0, eingeschraenkt: 1, alle: 2 } as const

  return list.reduce((acc, perm) => ({
    modulUebersicht: acc.modulUebersicht || perm.modulUebersicht,
    modulProzesse: acc.modulProzesse || perm.modulProzesse,
    modulProjekte: acc.modulProjekte || perm.modulProjekte,
    modulAufgaben: acc.modulAufgaben || perm.modulAufgaben,
    modulChecklisten: acc.modulChecklisten || perm.modulChecklisten,
    modulRollenBenutzer: acc.modulRollenBenutzer || perm.modulRollenBenutzer,
    modulStammdaten: acc.modulStammdaten || perm.modulStammdaten,
    projekteSichtbarkeit:
      sichtbarkeitProjektRank[perm.projekteSichtbarkeit] > sichtbarkeitProjektRank[acc.projekteSichtbarkeit]
        ? perm.projekteSichtbarkeit
        : acc.projekteSichtbarkeit,
    prozesseBearbeiten: acc.prozesseBearbeiten || perm.prozesseBearbeiten,
    prozesseStarten: acc.prozesseStarten || perm.prozesseStarten,
    fremdeAufgabenSehen: acc.fremdeAufgabenSehen || perm.fremdeAufgabenSehen,
    dateienHochladen: acc.dateienHochladen || perm.dateienHochladen,
    dateienAendern: acc.dateienAendern || perm.dateienAendern,
    dateienLoeschen: acc.dateienLoeschen || perm.dateienLoeschen,
    kontakteSichtbarkeit:
      sichtbarkeitKontaktRank[perm.kontakteSichtbarkeit] > sichtbarkeitKontaktRank[acc.kontakteSichtbarkeit]
        ? perm.kontakteSichtbarkeit
        : acc.kontakteSichtbarkeit,
    benutzerverwaltung: acc.benutzerverwaltung || perm.benutzerverwaltung,
    checklistenBearbeiten: acc.checklistenBearbeiten || perm.checklistenBearbeiten,
    datenExportieren: acc.datenExportieren || perm.datenExportieren,
    endgueltigLoeschen: acc.endgueltigLoeschen || perm.endgueltigLoeschen,
    auswertungenSehen: acc.auswertungenSehen || perm.auswertungenSehen,
  }))
}

/** Darf `user` dieses Projekt überhaupt sehen? Greift bei `projekteSichtbarkeit: 'zugewiesen'`. */
export function canSeeProject(instance: ProcessInstance, user: User | undefined, permissions: Permissions): boolean {
  if (permissions.projekteSichtbarkeit === 'alle') return true
  if (!user) return true
  const involved = instance.involvedRoleIds ?? []
  const stepRoles = instance.snapshot.nodes.map((n) => n.roleId).filter((id): id is string => Boolean(id))
  return user.roleIds.some((r) => involved.includes(r) || stepRoles.includes(r))
}
