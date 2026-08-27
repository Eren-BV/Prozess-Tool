// Datenmodell des Prozess-Tools.
//
// Zentrale Trennung (Konzept §17), die konsequent durchgehalten wird:
//   ProcessTemplate     - die allgemeine Definition   ("Angebotsprozess")
//   ProcessNode         - ein Schritt darin           ("Angebot kalkulieren")
//   ProcessInstance     - ein konkret gestarteter Fall ("Angebotsprozess - Kunde Müller")
//   StepState           - Status eines Schrittes darin ("in Bearbeitung")
//
// Vorlagen sind unveränderlich gegenüber laufenden Instanzen: eine Instanz hält eine
// eingefrorene Kopie der Vorlage (`snapshot`), damit spätere Änderungen an der Vorlage
// laufende Projekte nicht rückwirkend umbauen.

/** Bausteintypen der grafischen Darstellung (Konzept §4). */
export type NodeKind =
  | 'start'
  | 'ende'
  | 'aufgabe'
  | 'entscheidung'
  | 'dokument'
  | 'checkliste'
  | 'benachrichtigung'
  | 'warten'

/**
 * Zwei Ebenen (Konzept "Prioritäten"): die Prozess-Priorität ist ein Vorschlag/Kontext für
 * seine Schritte, eine explizit gesetzte Aufgaben-Priorität am Schritt gewinnt aber immer -
 * "Prozess = hoch" darf eine einzelne kritische Aufgabe nicht überschreiben.
 */
export type Priority = 'niedrig' | 'normal' | 'hoch' | 'kritisch'

export type DurationUnit = 'min' | 'std' | 'tage' | 'wochen'

export interface Duration {
  value: number
  unit: DurationUnit
}

export interface ChecklistItem {
  id: string
  label: string
  /** Pflichtpunkt: Schritt kann erst abgeschlossen werden, wenn bestätigt. */
  required: boolean
}

/** Auslöser, zu denen benachrichtigt wird (Konzept §10). */
export type NotifyTrigger = 'start' | 'abschluss' | 'ueberfaellig'

export interface NotifyRule {
  roleId: string
  trigger: NotifyTrigger
}

/** Worauf ein Wartepunkt wartet (Konzept §4, Wartepunkt). */
export interface WaitCondition {
  kind: 'dauer' | 'ereignis'
  /** Nur bei kind === 'dauer'. */
  duration?: Duration
  /** Nur bei kind === 'ereignis', z.B. "auf Kundenfreigabe warten". */
  event?: string
}

/** Grobe Einordnung für Icon/Badge - keine echte Dateiablage, siehe lib/attachments.ts. */
export type AttachmentKind = 'bild' | 'pdf' | 'excel' | 'word'

/**
 * Referenz auf ein Dokument an einem Schritt (Konzept: "Dokumente einfügen").
 *
 * `dataUrl` ist nur bei kleinen Bildern gesetzt (Vorschau, siehe lib/attachments.ts) -
 * localStorage ist als Speicher zu knapp für echte PDF/Excel/Word-Dateien. Für alles
 * andere bleibt es bei Name/Größe als Referenz, wie in der Praxis ein Verweis auf die
 * eigentliche Ablage im Dokumentensystem.
 */
export interface Attachment {
  id: string
  name: string
  kind: AttachmentKind
  size: number
  dataUrl?: string
}

export interface ProcessNode {
  id: string
  kind: NodeKind
  /** Kurze eindeutige Bezeichnung, z.B. "Angebot erstellen". */
  name: string
  /** Was konkret zu tun ist - so formuliert, dass es ohne Rückfrage verständlich ist. */
  description?: string
  /** Verantwortliche Rolle (bewusst Rolle, nicht Person - Konzept §5). */
  roleId?: string
  /** Übergeordneter Bereich, z.B. "Vertrieb". */
  area?: string
  /** Arbeitssystem, z.B. "CRM". Freitext erlaubt. */
  system?: string
  checklist: ChecklistItem[]
  /** Soll-Zeit für die Bearbeitung. */
  duration?: Duration
  notify: NotifyRule[]
  /** Nur bei kind === 'entscheidung': die Frage, z.B. "Budget größer 50.000 €?". */
  condition?: string
  /** Nur bei kind === 'warten'. */
  wait?: WaitCondition
  /** Optional, deshalb an vielen älteren Erzeugungsstellen (Seed, KI) einfach weggelassen. */
  attachments?: Attachment[]

  /** Verknüpfung zu einer zentralen Checklisten-Vorlage (Bibliothek) statt einer rein lokalen Liste. */
  checklistTemplateId?: string
  /** Version der Bibliotheksvorlage, die zuletzt in `checklist` übernommen wurde - zeigt, ob die Bibliothek inzwischen weiter ist. */
  checklistTemplateVersion?: number

  /** Zusätzliche Nachweise, die beim Abschließen erbracht werden müssen (Konzept "Pflichtnachweis"). */
  completionRequirements?: CompletionRequirement[]

  /** Extern statt intern verantwortlich, z.B. "Statiker des Projekts" (Konzept "externe Rollen"). */
  externalResponsible?: ExternalRoleLabel
  /** Rückwärtsplanung: gegen welches Projekt-Datum die Vorlaufzeit gerechnet wird. */
  scheduleAnchor?: 'projektstart' | 'projektende'
  /** Wie lange VOR dem Anker der Schritt spätestens angestoßen werden muss. */
  leadTime?: Duration
  /** Prozessdauer in Kalenderzeit (z.B. Behördenbearbeitung) - anders als `duration` (aktive Soll-Bearbeitungszeit). */
  processDuration?: Duration

  /** Aufgaben-Priorität - überschreibt die Prozess-Priorität, wenn gesetzt (Konzept "Prioritäten"). */
  priority?: Priority
  /** Vertretungsrolle nur für diesen Schritt, sonst gilt `ProcessTemplate.deputyRoleId` (Konzept "Vertretung"). */
  deputyRoleId?: string

  /** Zusätzliche Fixkosten je Durchführung, z.B. Material/Gebühren - kommen zur Zeitkosten (Rolle × Soll-Zeit) hinzu (Konzept "Prozesskosten"). */
  fixedCost?: number

  /** Qualifikationen, die die zugewiesene Person für diesen Schritt braucht - warnt bei Zuweisung, blockiert aber nicht (Konzept "Qualifikationsmanagement"). */
  requiredQualificationTypeIds?: string[]

  /** Position auf der Arbeitsfläche. */
  position: { x: number; y: number }
}

/**
 * Zusätzlicher Nachweis, den ein Schritt beim Abschließen verlangt (Konzept
 * "Pflichtnachweis für Prozessschritte"). Eine geforderte, aber noch nicht vollständig
 * abgehakte Checkliste blockiert bereits über `ChecklistItem.required` - das hier deckt
 * die Fälle ab, die darüber hinausgehen.
 */
export interface CompletionRequirement {
  id: string
  kind: 'dokument' | 'foto' | 'fotos' | 'freigabe' | 'kommentar'
  /** Nur bei kind === 'fotos': Mindestanzahl. */
  minCount?: number
  /** Nur bei kind === 'freigabe': welche Rolle freigeben muss. */
  approverRoleId?: string
  /** Nur bei kind === 'freigabe': alternativ eine externe Rolle statt einer internen (Konzept "Freigabe anfordern"). */
  externalApproverRole?: ExternalRoleLabel
}

/**
 * Verbindung zwischen zwei Schritten. Vorgänger/Nachfolger werden NICHT separat
 * gespeichert, sondern immer aus den Kanten abgeleitet - sonst könnten Grafik- und
 * Textansicht auseinanderlaufen (Konzept §14).
 */
export interface ProcessEdge {
  id: string
  from: string
  to: string
  /** Zweig-Beschriftung bei Entscheidungen, z.B. "JA" / "NEIN". */
  label?: string
}

/**
 * Freigabe-Workflow (Konzept "KI-Prüfung vor Freigabe"): Entwurf → Prüfung → Freigegeben
 * (intern weiter als 'aktiv' geführt, um bestehende Vergleiche nicht überall umzubenennen).
 */
export type TemplateStatus = 'entwurf' | 'pruefung' | 'aktiv' | 'archiviert'

/** Ein einzelner Befund der KI-Prüfung (Konzept "KI-Prüfung vor Freigabe"). */
export interface TemplateReviewFinding {
  id: string
  severity: 'hinweis' | 'warnung'
  text: string
  nodeId?: string
}

export type RecurrenceKind = 'einmalig' | 'taeglich' | 'woechentlich' | 'monatlich' | 'jaehrlich' | 'benutzerdefiniert'

/** Konzept "Wiederkehrende Prozesse": Eigenschaft der Vorlage, kein eigener Hauptbereich. */
export interface Recurrence {
  kind: RecurrenceKind
  /** Nur bei kind === 'benutzerdefiniert': Intervall in Tagen. */
  intervalDays?: number
}

export interface ProcessTemplate {
  id: string
  name: string
  category: string
  description?: string
  status: TemplateStatus
  version: number
  /** Sichtbare Versionsbezeichnung, z.B. "1.0"/"1.1"/"2.0" (Konzept "Versionierung") - getrennt vom internen Zähler `version`. */
  templateVersion?: string
  /** Herkunft, wenn diese Vorlage über "Neue Vorlage auf Basis dieser Version erstellen" entstand. */
  basedOnTemplateId?: string
  basedOnTemplateVersion?: string
  /** Hauptverantwortliche Rolle des gesamten Prozesses. */
  mainRoleId?: string
  /** Vertretungsrolle für den gesamten Prozess, sofern nicht an einem Schritt überschrieben (Konzept "Vertretung"). */
  deputyRoleId?: string
  /** Prozess-Priorität - beeinflusst, überschreibt aber nicht zwingend die Aufgaben-Priorität (Konzept "Prioritäten"). */
  priority?: Priority
  recurrence?: Recurrence
  /** Ergebnis der letzten KI-Prüfung, siehe lib/ai/templateReview.ts. */
  reviewFindings?: TemplateReviewFinding[]
  /** Grundsätzliche Risiken dieses Prozesses (Konzept "Risikomanagement") - unabhängig von einem konkreten Projekt. */
  risks?: Risk[]
  /** Eingefrorene Stände bei jeder Freigabe - Grundlage für Versionshistorie und grafischen Vergleich (Konzept "Versionshistorie"). */
  versionHistory?: TemplateVersionSnapshot[]
  /** Wer die aktuell freigegebene Version gelesen hat - wird bei jeder neuen Freigabe geleert (Konzept "Lesebestätigung"). */
  readAcknowledgments?: ReadAcknowledgment[]
  /** Verbesserungsvorschläge zu diesem Prozess oder einzelnen Schritten darin (Konzept "Verbesserungsvorschläge"). */
  suggestions?: ImprovementSuggestion[]
  nodes: ProcessNode[]
  edges: ProcessEdge[]
  /** Roher KI-Prompt, falls per KI erstellt - bewusst getrennt von `description` (das auch für
   * die Suche und den Versions-Diff genutzt wird und dort nicht den Prompt zeigen soll). */
  sourcePrompt?: string
  createdByUserId?: string
  /** Übergeordnete Gliederung (Konzept "Prozessgruppen") - zusätzlich zum freien `category`-Textfeld, das für Suche/Versions-Diff unverändert bleibt. */
  processGroupId?: string
  createdAt: string
  updatedAt: string
}

/** Übergeordnete Gliederung der Prozessbibliothek (Konzept "Prozessgruppen") - eigene Reihenfolge, damit sich bei großen Projekten grob darstellen lässt, welche Gruppe nach welcher kommt. */
export interface ProcessGroup {
  id: string
  name: string
  description?: string
  order: number
}

// --- Verbesserungskreislauf (Konzept "Verbesserungsvorschläge", "Lessons Learned", "Wirksamkeitsprüfung") --------

export type SuggestionStatus = 'offen' | 'angenommen' | 'abgelehnt' | 'umgesetzt'

/** Verbesserungsvorschlag zu einem Prozess oder einem einzelnen Schritt darin - schließt den Kreislauf zurück zur Vorlage. */
export interface ImprovementSuggestion {
  id: string
  text: string
  /** Bezug auf einen einzelnen Schritt - fehlt, wenn der Vorschlag den ganzen Prozess betrifft. */
  nodeId?: string
  createdByUserId?: string
  createdAt: string
  status: SuggestionStatus
  /** Begründung/Antwort zur Entscheidung, z.B. warum abgelehnt. */
  response?: string
}

/** Rückblick bei Projektabschluss (Konzept "Lessons Learned") - bewusst dreigeteilt statt einem Freitextfeld. */
export interface LessonsLearned {
  positives?: string
  negatives?: string
  actionItems?: string
  createdByUserId?: string
}

// --- Versionshistorie & Lesebestätigung (Konzept "Versionshistorie", "Änderungsmanagement") ----------------------

/**
 * Eingefrorener Stand einer Prozessvorlage zum Zeitpunkt einer Freigabe - im Unterschied zu
 * `basedOnTemplateId` (eine neue, eigenständige Entwurfs-Vorlage) bleibt das hier am selben
 * Vorlagen-Datensatz und ermöglicht ein echtes Zurückblättern samt grafischem Vergleich.
 */
export interface TemplateVersionSnapshot {
  id: string
  version: number
  templateVersion?: string
  nodes: ProcessNode[]
  edges: ProcessEdge[]
  publishedAt: string
  publishedByUserId?: string
  /** Was wurde geändert und warum - sichtbar in der Lesebestätigung (Konzept "Änderungsmanagement"). */
  changeNote?: string
}

/** Bestätigt, dass eine Person die aktuell freigegebene Version eines Prozesses zur Kenntnis genommen hat (Konzept "Lesebestätigung"). */
export interface ReadAcknowledgment {
  userId: string
  acknowledgedAt: string
}

/**
 * Rechteverwaltung: was eine Rolle im Betrieb darf. Flach statt verschachtelt, damit
 * sich ein einzelnes Recht ohne Deep-Merge-Logik überschreiben lässt (siehe
 * `User.permissionOverrides` und lib/permissions.ts). Der Administrator (`User.isAdmin`)
 * hat davon unabhängig immer Vollzugriff - das ist keine Berechtigung, die man
 * versehentlich wegkonfigurieren können soll.
 */
export interface Permissions {
  modulUebersicht: boolean
  modulProzesse: boolean
  modulProjekte: boolean
  modulAufgaben: boolean
  modulChecklisten: boolean
  modulRollenBenutzer: boolean
  /** Sichtbarkeit des Stammdaten-Bereichs (Prozessgruppen/Projektarten/Projektstatus-Regeln/Systeme) - Bearbeiten innerhalb bleibt weiterhin über `benutzerverwaltung` geregelt. */
  modulStammdaten: boolean
  /** Nur zugewiesene Projekte (eigene Rolle in `involvedRoleIds`) statt aller. */
  projekteSichtbarkeit: 'alle' | 'zugewiesen'
  prozesseBearbeiten: boolean
  prozesseStarten: boolean
  /** "Alle Aufgaben" statt nur "Meine Aufgaben" in der Aufgabenliste. */
  fremdeAufgabenSehen: boolean
  dateienHochladen: boolean
  dateienAendern: boolean
  dateienLoeschen: boolean
  /** Deckt zugleich den Modulzugriff ab: 'keine' blendet den Bereich Kontakte komplett aus. */
  kontakteSichtbarkeit: 'alle' | 'eingeschraenkt' | 'keine'
  benutzerverwaltung: boolean
  checklistenBearbeiten: boolean
  datenExportieren: boolean
  /** Endgültiges Löschen (nicht Archivieren/Abbrechen, das bleibt immer erlaubt). */
  endgueltigLoeschen: boolean
  /** Eigener, bewusst getrennter Schalter für Mitarbeiterzeiten/-leistung - sensibel. */
  auswertungenSehen: boolean
}

export interface Role {
  id: string
  name: string
  description?: string
  /** Tailwind-unabhängiger Hex-Farbwert für Badges und Knoten-Akzente. */
  color: string
  permissions: Permissions
  /** Kosten/Stunde dieser Rolle in Euro - Grundlage der Prozesskostenrechnung (Konzept "Prozesskosten"). */
  hourlyRate?: number
}

/**
 * Ein Mensch im Unternehmen. Bewusst getrennt von `Role`: eine Rolle bleibt die
 * fachliche Zuständigkeit in der Prozessvorlage (Konzept §6), ein Benutzer ist die
 * reale Person, die diese Rolle(n) im Alltag ausfüllt - deshalb `roleIds` als Liste,
 * nicht `Role.person` als einzelnes Feld wie in der ersten Version.
 */
export interface User {
  id: string
  name: string
  email?: string
  roleIds: string[]
  /** Hat immer Vollzugriff, unabhängig von Rollen-Rechten (Konzept "Rechteverwaltung"). */
  isAdmin?: boolean
  /** Punktuelle Abweichungen von den (über alle Rollen gemeinsamen) Rechten dieser Person. */
  permissionOverrides?: Partial<Permissions>
  /** Abwesenheitszeiträume (Konzept "Vertretung") - während dieser Zeit übernimmt die Vertretungsrolle neue Zuweisungen. */
  absences?: { from: string; to: string }[]
  /** Organisatorische Gruppierung über die fachliche Rolle hinaus (Konzept "Teams/Abteilungen"). */
  teamId?: string
  /** Nachweise über besessene Qualifikationen (Konzept "Qualifikationsmanagement"). */
  qualifications?: UserQualification[]
}

// --- Teams & Qualifikationsmanagement (Konzept "Teams/Abteilungen", "Qualifikationsmanagement") ------------------

/** Organisatorische Gruppierung von Benutzern über die fachliche Rolle hinaus, z.B. eine Abteilung oder ein Baustellen-Team - mit eigener Kapazitätssicht. */
export interface Team {
  id: string
  name: string
  description?: string
  color: string
  leadUserId?: string
}

export type QualificationCategory = 'ausbildung' | 'fuehrerschein' | 'zertifikat' | 'sonstige'

/**
 * Katalogeintrag, z.B. "Kranschein" oder "Erste-Hilfe-Kurs" - global gepflegt, damit ein
 * Nachweis bei einem Benutzer und eine Anforderung an einem Prozessschritt dieselbe
 * Qualifikation referenzieren, statt sich per Freitext zufällig zu treffen.
 */
export interface QualificationType {
  id: string
  name: string
  category: QualificationCategory
  description?: string
}

/** Nachweis, dass ein Benutzer eine Qualifikation besitzt - mit optionalem Ablaufdatum (Konzept "Qualifikationsmanagement"). */
export interface UserQualification {
  id: string
  qualificationTypeId: string
  obtainedAt?: string
  /** Fehlt bei unbefristeten Qualifikationen. */
  expiresAt?: string
}

export type ContactKind = 'kunde' | 'partner' | 'nachunternehmer' | 'lieferant' | 'architekt' | 'planer' | 'sonstige'

/** Externe Person oder Firma - Kunden, Nachunternehmer, Planer usw. (nicht Teil des eigenen Betriebs). */
export interface Contact {
  id: string
  name: string
  kind: ContactKind
  company?: string
  email?: string
  phone?: string
  address?: string
  notes?: string
  /** Zusätzliche Felder für den Adress-Import (Konzept "Adressen-Import") - alle optional, da der Import ohne Pflichtfelder auskommt. */
  firstName?: string
  lastName?: string
  salutation?: string
  title?: string
  mobile?: string
  fax?: string
  website?: string
  postalCode?: string
  city?: string
  street?: string
  industry?: string
  priority?: string
}

/** Ein externer Beteiligter an einem konkreten Projekt, mit seiner Rolle darin. */
export interface ExternalParticipant {
  contactId: string
  /** Freitext, z.B. "Architekt", "Statiker", "Kunde". */
  label: string
}

// --- Ausführung (Konzept §8/§9) -------------------------------------------------

/** Abgeleiteter Status eines Schrittes innerhalb einer laufenden Instanz. */
export type StepStatus = 'offen' | 'blockiert' | 'aktiv' | 'erledigt' | 'uebersprungen'

/**
 * Gespeicherter (nicht abgeleiteter) Zustand eines Schrittes. Alles andere - ob ein
 * Schritt aktiv, blockiert oder übersprungen ist - berechnet die Engine daraus neu.
 */
export interface StepState {
  nodeId: string
  completedAt?: string
  activatedAt?: string
  /** Bei Entscheidungen: welche ausgehende Kante gewählt wurde. */
  chosenEdgeId?: string
  /** Bestätigte Checklistenpunkte. */
  checked: string[]
  /** Fälligkeitszeitpunkt, beim Aktivieren aus der Soll-Zeit berechnet. */
  dueAt?: string
  /** Verhindert, dass bei jeder Neuberechnung erneut eine Überfälligkeits-Meldung entsteht. */
  overdueNotifiedAt?: string

  /** Während der Ausführung hochgeladene Nachweise (Fotos, Dokumente) - nicht die Vorlagen-Anhänge. */
  uploads?: Attachment[]
  /** Ids aus `ProcessInstance.files`, die als Nachweis verknüpft statt neu hochgeladen wurden. */
  linkedFileIds?: string[]
  /** Rolle, die eine geforderte Freigabe erteilt hat. */
  approvedByRoleId?: string
  /** Pflichtkommentar, falls gefordert. */
  comment?: string

  /** Zeitpunkt, seit dem aktiv an der Aufgabe gearbeitet wird (Start/Stop-Zeiterfassung). */
  workStartedAt?: string
  /** Aufsummierte tatsächliche Bearbeitungszeit in Sekunden. */
  workSeconds?: number
  /** Wer den Schritt abgeschlossen hat - Grundlage für den Soll-Ist-Vergleich pro Mitarbeiter. */
  completedByUserId?: string
  /** Grund bei deutlicher Zeitüberschreitung, siehe lib/analytics.ts. */
  delayReason?: DelayReason
  /** Explizite Zuweisung an eine Person statt "irgendwer mit dieser Rolle" (Konzept "Kapazität/Umverteilen"). */
  assignedUserId?: string
  /** Gesetzt, wenn die Zuweisung automatisch wegen Abwesenheit auf die Vertretung ging (Konzept "Vertretung"). */
  assignedViaDeputy?: boolean
}

export type DelayReason =
  | 'kunde'
  | 'material'
  | 'mitarbeiter'
  | 'information'
  | 'technik'
  | 'aufwand'
  | 'sonstiges'

export type InstanceStatus = 'geplant' | 'aktiv' | 'pausiert' | 'abgeschlossen' | 'abgebrochen'

/** Projektdatei - liegt am Projekt, Schritte verweisen darauf statt sie zu duplizieren (Konzept "Projektdateien"). */
export interface ProjectFile {
  id: string
  name: string
  kind: AttachmentKind
  size: number
  dataUrl?: string
  uploadedAt: string
}

export interface ProcessInstance {
  id: string
  templateId: string
  /** Eingefrorene Vorlage - schützt laufende Projekte vor späteren Vorlagenänderungen. */
  snapshot: ProcessTemplate
  /** Konkreter Fall, z.B. "Projekt Müller - Neubau Einfamilienhaus". */
  title: string
  status: InstanceStatus
  startedAt: string
  finishedAt?: string
  steps: StepState[]

  /** Geplanter Beginn/Ende - auch Anker für die Rückwärtsplanung einzelner Schritte. */
  plannedStart?: string
  plannedEnd?: string
  /** Intern beteiligte Rollen (zusätzlich zu den Rollen, die ohnehin an Schritten hängen). */
  involvedRoleIds?: string[]
  /** Externe Beteiligte mit ihrer Rolle im Projekt, z.B. { contactId, label: 'Architekt' }. */
  participants?: ExternalParticipant[]
  /** Freitext-Verweis auf die Unterlagenablage - siehe README zur Grenze bei echtem Dateisystemzugriff. */
  folderNote?: string
  /** Dateien des Projekts - Schritte referenzieren Einträge hier, statt sie zu duplizieren. */
  files?: ProjectFile[]

  /** Ordnet den Prozess einem `Project` und darin einer `ProjectPhase` zu - siehe dort. */
  projectId?: string
  phaseId?: string
}

// --- Risikomanagement (Konzept "Risikomanagement") -----------------------------------------------

export type RiskLevel = 'niedrig' | 'mittel' | 'hoch'
export type RiskStatus = 'offen' | 'in_bearbeitung' | 'erledigt'

/**
 * Ein Risiko-Eintrag - bewusst einfach gehalten (Konzept: "Halte es zunächst einfach"),
 * je an einer `ProcessTemplate` (grundsätzliches Prozessrisiko) oder einem `Project`
 * (konkretes Projektrisiko) hängend, nicht als eigene globale Liste.
 */
export interface Risk {
  id: string
  title: string
  description?: string
  probability: RiskLevel
  impact: RiskLevel
  responsibleRoleId?: string
  /** Gegenmaßnahme. */
  mitigation?: string
  /** Frühwarnindikator - woran man merkt, dass sich das Risiko konkretisiert. */
  earlyWarningIndicator?: string
  status: RiskStatus
  createdAt: string
  updatedAt: string
}

// --- Projekt, Phasen, Projektakte (Konzept "Projektphasen/Meilensteine", "Projektakte") ---------

/**
 * Ein `Project` bündelt mehrere `ProcessInstance`n zu einem echten Kundenprojekt mit
 * Phasenhierarchie (Konzept: "Projekt → Projektphase → Prozess → Prozessschritt").
 * Bewusst additiv: eine `ProcessInstance` bleibt für sich lauffähig (interne, wiederkehrende
 * Abläufe wie "Mitarbeiter einstellen" brauchen nie ein Project) - erst wenn mehrere Prozesse
 * zu einem Kundenvorhaben gehören, lohnt sich die Klammer. `ProcessInstance.projectId`/`phaseId`
 * sind deshalb optional, bestehende Daten bleiben ohne Migration gültig.
 */
export interface Project {
  id: string
  title: string
  status: InstanceStatus
  customerContactId?: string
  /** Freitext-Verweis auf die Unterlagenablage - siehe README zur Grenze bei echtem Dateisystemzugriff. */
  folderNote?: string
  /** Bestimmt Standard-Phasen und automatisch gestartete Prozesse beim Anlegen (Konzept "Projektarten"). */
  projectTypeId?: string
  phases: ProjectPhase[]
  /** Projektebene statt je Prozess, weil sich mehrere Prozesse einer Phase eine Ablage teilen. */
  files?: ProjectFile[]
  documents?: ProjectDocument[]
  externalGrants?: ExternalGrant[]
  risks?: Risk[]
  /** Rückblick bei Abschluss (Konzept "Lessons Learned"). */
  lessonsLearned?: LessonsLearned
  createdAt: string
  updatedAt: string
}

export interface ProjectPhase {
  id: string
  name: string
  order: number
}

export interface ProjectTypeDefaultPhase {
  name: string
  order: number
}

/**
 * Projektart (Konzept "Projektarten"): frei definierbarer Standard, den ein Betrieb je Art von
 * Bauvorhaben einrichtet - Standard-Phasen und Prozesse/Prozessgruppen, die beim Anlegen eines
 * Projekts dieser Art automatisch mitgestartet werden.
 */
export interface ProjectType {
  id: string
  name: string
  description?: string
  defaultPhases: ProjectTypeDefaultPhase[]
  /** Einzelne Vorlagen, die beim Anlegen automatisch gestartet werden. */
  defaultTemplateIds?: string[]
  /** Ganze Prozessgruppen (alle ihre aktiven Vorlagen), zusätzlich zu einzelnen Vorlagen. */
  defaultProcessGroupIds?: string[]
}

export type ActivityKind =
  | 'projekt_angelegt'
  | 'phase_gewechselt'
  | 'schritt_erledigt'
  | 'schritt_uebersprungen'
  | 'datei_hinzugefuegt'
  | 'datei_entfernt'
  | 'dokument_version'
  | 'dokument_vergleich'
  | 'freigabe_erteilt'
  | 'freigabe_abgelehnt'
  | 'kommentar'
  | 'email_gesendet'
  | 'email_empfangen'
  | 'status_geaendert'
  | 'termin_gesetzt'
  | 'extern_freigegeben'
  | 'eskalation'
  | 'aenderung'
  | 'mangel_gemeldet'

/** 'extern' = nur für freigegebene externe Kontakte sichtbar, 'alle' = intern + freigegebene Externe. */
export type ActivityVisibility = 'intern' | 'extern' | 'alle'

/**
 * Ein Eintrag der digitalen Projektakte. Dieselbe Liste speist zwei Ansichten: die
 * strukturierte Akte (nach Typ gruppiert) und den chronologischen Aktivitäten-Zeitstrahl -
 * beides ist derselbe Datensatz, nur anders sortiert/gefiltert (Konzept "Projektakte" +
 * "Projektaktivitäten").
 */
export interface ProjectActivityEntry {
  id: string
  projectId: string
  at: string
  userId?: string
  contactId?: string
  kind: ActivityKind
  visibility: ActivityVisibility
  text: string
  instanceId?: string
  nodeId?: string

  /** Nur bei kind === 'aenderung' (Konzept "Änderungsmanagement"). */
  changeReason?: string
  requiresApproval?: boolean
  approvedByUserId?: string
}

// --- Dokumente: Versionierung + simulierte Dokumenten-KI (Konzept "Dokumente bearbeiten") ------

/**
 * Eine gespeicherte Version eines Projektdokuments. Das Original wird nie überschrieben -
 * jede Änderung legt eine neue Version an (v1, v2, ... oder "final"), siehe `Project.documents`.
 */
export interface DocumentVersion {
  id: string
  label: string
  file: ProjectFile
  createdAt: string
  createdByUserId?: string
  note?: string
}

export interface ProjectDocument {
  id: string
  name: string
  kind: AttachmentKind
  visibility: ActivityVisibility
  versions: DocumentVersion[]
}

/**
 * Ergebnis eines KI-Dokumentenvergleichs zwischen zwei Versionen. Bewusst regelbasiert
 * erzeugt (siehe lib/documentAi.ts) statt an ein echtes Modell angebunden - derselbe
 * dokumentierte Austauschpunkt wie beim KI-Prozessgenerator (lib/ai.ts).
 */
export interface DocumentComparison {
  id: string
  documentId: string
  versionAId: string
  versionBId: string
  createdAt: string
  summary: string
  changes: string[]
}

// --- Eskalationsregeln (Konzept "Eskalationsregeln") --------------------------------------------

export type EscalationCategory = 'termin' | 'zeit'
export type EscalationStage = 'mitarbeiter' | 'projektleiter' | 'geschaeftsfuehrer'

/**
 * Eskalationsstufen sind bewusst getrennt von Benachrichtigungen (`NotifyRule`): eine
 * Benachrichtigung informiert die zuständige Rolle, eine Eskalation eskaliert NACH OBEN,
 * wenn eine Abweichung bestehen bleibt (Konzept: "Mitarbeiter → Projektleiter → Geschäftsführer").
 */
export interface EscalationRule {
  id: string
  category: EscalationCategory
  name: string
  active: boolean
  /** Bei category === 'termin': Tage vor/nach Fälligkeit für die jeweilige Stufe. */
  terminStages?: { stage: EscalationStage; afterDays: number }[]
  /** Bei category === 'zeit': ab wie viel % Soll-Zeit-Überschreitung eskaliert wird. */
  zeitSchwellePercent?: number
  /** Ab wie vielen wiederholten Überschreitungen (derselben Person oder desselben Prozesses) eskaliert wird. */
  wiederholungenSchwelle?: number
}

// --- Wenn-Dann-Regelwerk (Konzept "Wenn-Dann-Regelwerk") -----------------------------------------

export type AutomationTriggerKind = 'schritt_abgeschlossen' | 'schritt_ueberfaellig' | 'prozess_gestartet'

export type AutomationConditionField = 'rolle' | 'prioritaet' | 'vorlage' | 'schritt'

/** Eine Bedingung innerhalb einer Regel - alle Bedingungen einer Regel müssen zutreffen (UND-Verknüpfung). */
export interface AutomationCondition {
  field: AutomationConditionField
  /** roleId | Priority | templateId | nodeId, je nach `field`. */
  value: string
  /** Nur bei field === 'schritt': Vorlage, zu der die Node-ID in `value` gehört - Node-IDs sind
   * nicht vorlagenübergreifend eindeutig, erst zusammen mit `templateId` ist "dieser Schritt in
   * dieser Vorlage" eindeutig bestimmt. */
  templateId?: string
}

export type AutomationActionKind = 'benachrichtigen' | 'prioritaet_setzen' | 'aktivitaet_eintragen' | 'projekt_status_setzen'

export interface AutomationAction {
  kind: AutomationActionKind
  /** Bei kind === 'benachrichtigen': Zielrolle. */
  roleId?: string
  /** Bei kind === 'prioritaet_setzen'. */
  priority?: Priority
  /** Freitext bei 'benachrichtigen' (Meldungstext) und 'aktivitaet_eintragen' (Eintrag in der Projektakte). */
  text?: string
  /** Bei kind === 'projekt_status_setzen': neuer Status des über instance.projectId verknüpften Projekts. */
  projectStatus?: InstanceStatus
}

/**
 * Frei kombinierbare Trigger/Bedingungen/Aktionen (Konzept "Wenn-Dann-Regelwerk") - baut auf
 * den bestehenden Eskalationsstufen auf, ersetzt sie nicht: Eskalation bleibt der feste
 * Sicherheitsnetz-Mechanismus bei Verzug, dieses Regelwerk deckt alles darüber hinaus ab,
 * was sich Betriebe im Alltag frei zusammenstellen wollen (Jira-Stil).
 */
export interface AutomationRule {
  id: string
  name: string
  active: boolean
  trigger: AutomationTriggerKind
  conditions: AutomationCondition[]
  actions: AutomationAction[]
  createdAt: string
}

// --- Externe Personen: Gast-Zugang (Konzept "Rechteverwaltung für externe Personen") ------------

/**
 * Granulare Rechte für einen externen Gast-Zugang - bewusst eigenständig von `Permissions`
 * (interne Rechte), weil ein Gast nie Module, sondern immer nur einen Projektausschnitt sieht.
 */
export interface ExternalPermissions {
  prozessschritteAnsehen: boolean
  dokumenteAnsehen: boolean
  dokumenteHerunterladen: boolean
  dokumenteHochladen: boolean
  dokumenteBearbeiten: boolean
  fotosHochladen: boolean
  kommentareSchreiben: boolean
  checklistenBearbeiten: boolean
  schritteAlsErledigtMarkieren: boolean
  freigabenErteilen: boolean
  dokumentePruefen: boolean
  /** false = sieht nur eigene Kommunikation, nicht die aller Projektbeteiligten. */
  alleNachrichtenSehen: boolean
  andereBeteiligteSehen: boolean
}

export type ExternalRoleLabel =
  | 'kunde' | 'architekt' | 'statiker' | 'lieferant' | 'nachunternehmer' | 'fachplaner' | 'gutachter' | 'sonstiger_partner'

/**
 * "Extern freigeben": macht aus einem `Contact` (kein Login) einen `Gast` für genau dieses
 * Projekt. `visibleNodeIds` steuert, welche Prozessschritte sichtbar sind - standardmäßig
 * nur die eigenen plus direkter Vorgänger/Nachfolger (siehe lib/externalAccess.ts).
 */
export interface ExternalGrant {
  id: string
  projectId: string
  contactId: string
  externalRole: ExternalRoleLabel
  permissions: ExternalPermissions
  /** Zusätzlich zur automatischen Sichtbarkeitsregel manuell freigegebene Schritte. */
  extraVisibleNodeIds: string[]
  validUntil?: string
  createdAt: string
  /** Fehlt = 'aktiv' (Rückwärtskompatibilität älterer Freigaben ohne dieses Feld). */
  status?: 'aktiv' | 'pausiert'
}

export interface AppNotification {
  id: string
  instanceId: string
  nodeId?: string
  roleId?: string
  /** Nur bei trigger === 'erwaehnung': für wen die Erwähnung war. */
  userId?: string
  trigger: NotifyTrigger | 'blockiert' | 'erwaehnung' | 'automatisierung'
  text: string
  createdAt: string
  read: boolean
}

/**
 * Zentrale, wiederverwendbare Checkliste (Konzept "Checklisten-Bibliothek"). Ein Schritt
 * verweist per `ProcessNode.checklistTemplateId` darauf und übernimmt eine Kopie in sein
 * eigenes `checklist` - Vorlagen bleiben dadurch unabhängig editierbar (Konzept §17),
 * und schon gestartete Projekte behalten automatisch den Stand, der beim Start galt.
 */
export interface ChecklistTemplate {
  id: string
  name: string
  items: ChecklistItem[]
  version: number
  updatedAt: string
}

/**
 * Aufgabe unabhängig von einem laufenden Prozess (Konzept "Aufgabe direkt zuweisen") -
 * bewusst eine eigenständige Entität statt einer künstlichen Vorlage/Instanz, siehe
 * TaskList.tsx.
 */
export interface AdHocTask {
  id: string
  title: string
  description?: string
  assignedUserId?: string
  dueAt?: string
  priority?: Priority
  status: 'offen' | 'erledigt'
  createdByUserId?: string
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export type SystemKind = 'mail' | 'api' | 'sonstiges'

/**
 * Ein im Betrieb genutztes System (Konzept "Systeme verwalten") - mit den wichtigsten
 * Eigenschaften je nach Art, statt nur eines Namens. Die KI bezieht sich bei der
 * Prozesserstellung bevorzugt auf hier hinterlegte Systeme (siehe `lib/ai/generator.ts`).
 */
export interface System {
  id: string
  name: string
  kind: SystemKind
  settings?: {
    host?: string
    port?: string
    username?: string
    password?: string
    apiEndpoint?: string
    apiKey?: string
  }
}

export interface AppData {
  roles: Role[]
  users: User[]
  teams: Team[]
  qualificationTypes: QualificationType[]
  contacts: Contact[]
  templates: ProcessTemplate[]
  instances: ProcessInstance[]
  checklistTemplates: ChecklistTemplate[]
  notifications: AppNotification[]
  /** Zuvor angelegte Systeme für die Auswahl im Editor (Freitext bleibt möglich). */
  systems: System[]
  /** Demo-Personalisierung ohne echte Anmeldung - siehe hooks/useCurrentUser. */
  currentUserId?: string

  projects: Project[]
  activity: ProjectActivityEntry[]
  documentComparisons: DocumentComparison[]
  escalationRules: EscalationRule[]
  automationRules: AutomationRule[]
  adHocTasks: AdHocTask[]
  processGroups: ProcessGroup[]
  projectTypes: ProjectType[]
}
