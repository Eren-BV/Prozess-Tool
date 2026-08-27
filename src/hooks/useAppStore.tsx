import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  AdHocTask,
  AppData,
  AppNotification,
  AutomationRule,
  ChecklistTemplate,
  Contact,
  DelayReason,
  DocumentComparison,
  ExternalGrant,
  ExternalPermissions,
  ExternalRoleLabel,
  EscalationRule,
  InstanceStatus,
  Priority,
  Project,
  Risk,
  ProjectActivityEntry,
  ProjectDocument,
  ProjectFile,
  ProjectPhase,
  ActivityVisibility,
  ProcessEdge,
  ProcessGroup,
  ProcessInstance,
  ImprovementSuggestion,
  ProcessNode,
  ProcessTemplate,
  ProjectType,
  QualificationType,
  Role,
  System,
  Team,
  TemplateVersionSnapshot,
  User,
  UserQualification,
} from '../types/process'
import { loadData, saveData } from '../lib/storage'
import {
  activateInstance,
  completeStep,
  createInstance,
  linkProjectFile,
  pauseInstance,
  reopenStep,
  resumeInstance,
  startWork,
  stopWork,
  toggleChecklistItem,
  unlinkProjectFile,
} from '../lib/engine/runtime'
import type { ProjectMeta } from '../lib/engine/runtime'
import { resyncAll } from '../lib/seedInstances'
import { createId } from '../lib/id'
import { autoLayout } from '../lib/layout'
import { fileToAttachment } from '../lib/attachments'
import { buildActivityEntry } from '../lib/activity'
import { reviewTemplate } from '../lib/ai/templateReview'
import { findMentionedUsers } from '../lib/notifications'
import { compareDocumentVersions } from '../lib/documentAi'
import { BASE_EXTERNAL_PERMISSIONS } from '../lib/permissions'
import { matchingRules } from '../lib/automation'
import type { AutomationEvent } from '../lib/automation'
import { useAuth } from './useAuth'
import { supabase } from '../lib/supabaseClient'
import {
  mapAdHocTaskFromDb,
  mapAdHocTaskToDb,
  mapActivityFromDb,
  mapActivityToDb,
  mapAutomationRuleFromDb,
  mapAutomationRuleToDb,
  mapChecklistTemplateFromDb,
  mapChecklistTemplateToDb,
  mapContactFromDb,
  mapContactToDb,
  mapDocumentComparisonFromDb,
  mapDocumentComparisonToDb,
  mapEscalationRuleFromDb,
  mapEscalationRuleToDb,
  mapNotificationFromDb,
  mapNotificationToDb,
  mapProcessGroupFromDb,
  mapProcessGroupToDb,
  mapProcessInstanceFromDb,
  mapProcessInstanceToDb,
  mapProcessTemplateFromDb,
  mapProcessTemplateToDb,
  mapProjectFromDb,
  mapProjectToDb,
  mapProjectTypeFromDb,
  mapProjectTypeToDb,
  mapQualificationTypeFromDb,
  mapQualificationTypeToDb,
  mapRoleFromDb,
  mapRoleToDb,
  mapSystemFromDb,
  mapSystemToDb,
  mapTeamFromDb,
  mapTeamToDb,
  mapUserFromDb,
  mapUserToDb,
} from '../lib/supabaseMappers'
import type {
  AdHocTaskRow,
  AutomationRuleRow,
  ChecklistTemplateRow,
  ContactRow,
  DocumentComparisonRow,
  EscalationRuleRow,
  NotificationRow,
  Organization,
  ProcessGroupRow,
  ProcessInstanceRow,
  ProcessTemplateRow,
  ProfileRow,
  ProjectActivityRow,
  ProjectTypeRow,
  QualificationTypeRow,
  ProjectRow,
  RoleRow,
  SystemRow,
  TeamRow,
  UserRoleRow,
} from '../lib/supabaseMappers'

// Stabile Referenz für den Rest-des-Renderns-vor-Login-Fallback unten (AppStoreProvider
// mountet ohnehin nur, wenn AuthGate bereits 'ready' meldet) - ein frisches Objektliteral an
// der Fallback-Stelle würde bei jedem Render eine neue Referenz erzeugen und den `useMemo`
// unten unnötig neu berechnen lassen.
const EMPTY_ORGANIZATION: Organization = { id: '', name: '', joinCode: '' }

/**
 * Aktivität/Benachrichtigungen referenzieren eine Instanz (instance_id, teils NOT NULL FK) -
 * `createProject`/`reportProblem` legen Instanz und ihre ersten Benachrichtigungen im selben
 * lokalen setData an, feuern die beiden Supabase-Inserts aber unabhängig voneinander ab. Der
 * Diff-Effekt für notifications/project_activity kann deshalb schneller sein als der
 * Instanz-Insert und an der Fremdschlüssel-Prüfung scheitern (23503) - einmal kurz verzögert
 * erneut versuchen, statt einen echten Fehler zu zeigen, behebt das robust für jeden Fall
 * (nicht nur die zwei bekannten), ohne dass die Aktionen selbst voneinander wissen müssten.
 */
async function upsertWithRetryOnMissingParent(table: string, rows: Record<string, unknown>[], label: string): Promise<void> {
  const { error } = await supabase.from(table).upsert(rows)
  if (!error) return
  if (error.code === '23503') {
    await new Promise((resolve) => setTimeout(resolve, 800))
    const retry = await supabase.from(table).upsert(rows)
    if (retry.error) console.error(`${label} speichern fehlgeschlagen:`, retry.error.message)
    return
  }
  console.error(`${label} speichern fehlgeschlagen:`, error.message)
}

/**
 * Rollen/Benutzer/Teams leben seit Paket 6a in Supabase (Mandantentrennung per RLS), nicht
 * mehr in `AppData`/localStorage - siehe CLAUDE.md. `roleIds` ist dort eine eigene
 * user_roles-Zeile je Zuordnung statt eines Arrays auf dem Benutzer; diese Funktion gleicht
 * eine gewünschte `roleIds`-Liste dorthin ab (nur die tatsächliche Differenz schreiben).
 */
async function syncUserRoles(userId: string, roleIds: string[]): Promise<void> {
  const { data: existing, error: readError } = await supabase.from('user_roles').select('role_id').eq('user_id', userId)
  if (readError) throw readError
  const current = new Set((existing ?? []).map((r) => r.role_id as string))
  const next = new Set(roleIds)
  const toAdd = roleIds.filter((id) => !current.has(id))
  const toRemove = [...current].filter((id) => !next.has(id))
  if (toAdd.length > 0) {
    const { error } = await supabase.from('user_roles').insert(toAdd.map((role_id) => ({ user_id: userId, role_id })))
    if (error) throw error
  }
  if (toRemove.length > 0) {
    const { error } = await supabase.from('user_roles').delete().eq('user_id', userId).in('role_id', toRemove)
    if (error) throw error
  }
}

/**
 * Wertet das Wenn-Dann-Regelwerk für ein Ereignis aus und liefert, was zu tun ist - reine
 * Funktion ohne `setData`, damit sie sowohl beim Abschließen eines Schritts als auch beim
 * Nachrechnen überfälliger Aufgaben (Mount-Effekt) gleich verwendet werden kann.
 */
function runAutomationRules(
  automationRules: AutomationRule[],
  event: AutomationEvent,
): {
  instance: ProcessInstance
  notifications: AppNotification[]
  activity: ProjectActivityEntry[]
  projectStatusUpdates: { projectId: string; status: InstanceStatus }[]
} {
  let instance = event.instance
  const notifications: AppNotification[] = []
  const activity: ProjectActivityEntry[] = []
  const projectStatusUpdates: { projectId: string; status: InstanceStatus }[] = []
  const now = new Date().toISOString()

  matchingRules(event, automationRules).forEach((rule) => {
    rule.actions.forEach((action) => {
      if (action.kind === 'benachrichtigen' && action.roleId) {
        notifications.push({
          // Echte UUID statt createId('notif') seit Paket 6d: notifications.id ist eine
          // Postgres-uuid-Spalte.
          id: crypto.randomUUID(),
          instanceId: instance.id,
          nodeId: event.node?.id,
          roleId: action.roleId,
          trigger: 'automatisierung',
          text: action.text || `Automatisierung „${rule.name}" ausgelöst`,
          createdAt: now,
          read: false,
        })
      }
      if (action.kind === 'prioritaet_setzen' && action.priority && event.node) {
        const targetNodeId = event.node.id
        instance = {
          ...instance,
          snapshot: {
            ...instance.snapshot,
            nodes: instance.snapshot.nodes.map((n) => (n.id === targetNodeId ? { ...n, priority: action.priority } : n)),
          },
        }
      }
      if (action.kind === 'aktivitaet_eintragen' && instance.projectId) {
        activity.push(
          buildActivityEntry(instance.projectId, 'kommentar', action.text || `Automatisierung „${rule.name}" ausgelöst`, {
            visibility: 'intern',
            instanceId: instance.id,
            nodeId: event.node?.id,
          }),
        )
      }
      if (action.kind === 'projekt_status_setzen' && action.projectStatus && instance.projectId) {
        projectStatusUpdates.push({ projectId: instance.projectId, status: action.projectStatus })
      }
    })
  })

  return { instance, notifications, activity, projectStatusUpdates }
}

/** Wendet gematchte `projekt_status_setzen`-Aktionen auf die Projektliste an - reine Funktion, damit sie an jeder `runAutomationRules`-Aufrufstelle gleich genutzt werden kann. */
function applyProjectStatusUpdates(projects: Project[], updates: { projectId: string; status: InstanceStatus }[]): Project[] {
  if (updates.length === 0) return projects
  const now = new Date().toISOString()
  return projects.map((p) => {
    const update = updates.find((u) => u.projectId === p.id)
    return update ? { ...p, status: update.status, updatedAt: now } : p
  })
}

/**
 * Zentraler Zustand der Anwendung.
 *
 * Grafik- und Textansicht arbeiten beide über `updateTemplate` auf demselben
 * ProcessTemplate. Es gibt bewusst keine zweite, abgeleitete Datenstruktur für die
 * Textansicht - dadurch ist die Synchronität aus Konzept §14 keine Funktion, die man
 * vergessen kann aufzurufen, sondern eine Eigenschaft des Datenmodells.
 */
export interface AppStore {
  data: AppData
  /** Mandant der angemeldeten Person (Paket 6a) - roles/users/teams in `data` kommen aus Supabase, gescoped auf diese Organisation. */
  organization: Organization

  // Vorlagen
  createTemplate: (name: string, category: string) => string
  updateTemplate: (id: string, patch: Partial<ProcessTemplate>) => void
  duplicateTemplate: (id: string) => string | undefined
  deleteTemplate: (id: string) => void
  replaceGraph: (id: string, nodes: ProcessNode[], edges: ProcessEdge[]) => void
  layoutTemplate: (id: string) => void
  /** Basiert eine neue Vorlage auf dieser Version - Herkunft bleibt nachvollziehbar (Konzept "Versionierung"). */
  createTemplateFromVersion: (id: string) => string | undefined

  // KI-Prüfung vor Freigabe (Konzept "KI-Prüfung vor Freigabe")
  submitTemplateForReview: (id: string) => void
  /** Setzt auf "Freigegeben" und friert den bisherigen Stand als neue Versionshistorie-Eintrag ein (Konzept "Versionshistorie"). */
  approveTemplate: (id: string, changeNote?: string) => void
  /** Bestätigt für die aktuelle Person, dass sie die freigegebene Version gelesen hat (Konzept "Lesebestätigung"). */
  acknowledgeTemplateVersion: (templateId: string) => void

  // Verbesserungsvorschläge (Konzept "Verbesserungsvorschläge") - offen für alle, die den Prozess sehen dürfen
  addSuggestion: (templateId: string, suggestion: Omit<ImprovementSuggestion, 'id' | 'createdAt' | 'status'>) => void
  updateSuggestion: (templateId: string, suggestionId: string, patch: Partial<ImprovementSuggestion>) => void
  deleteSuggestion: (templateId: string, suggestionId: string) => void

  // Risikomanagement (Konzept "Risikomanagement") - je an Vorlage oder Projekt
  addTemplateRisk: (templateId: string, risk: Omit<Risk, 'id' | 'createdAt' | 'updatedAt'>) => void
  updateTemplateRisk: (templateId: string, riskId: string, patch: Partial<Risk>) => void
  deleteTemplateRisk: (templateId: string, riskId: string) => void
  addProjectRisk: (projectId: string, risk: Omit<Risk, 'id' | 'createdAt' | 'updatedAt'>) => void
  updateProjectRisk: (projectId: string, riskId: string, patch: Partial<Risk>) => void
  deleteProjectRisk: (projectId: string, riskId: string) => void

  // Schritte
  addNode: (templateId: string, node: ProcessNode) => void
  updateNode: (templateId: string, nodeId: string, patch: Partial<ProcessNode>) => void
  deleteNode: (templateId: string, nodeId: string) => void
  addEdge: (templateId: string, from: string, to: string, label?: string) => void
  updateEdge: (templateId: string, edgeId: string, patch: Partial<ProcessEdge>) => void
  deleteEdge: (templateId: string, edgeId: string) => void
  /** Zieht Start- oder Endpunkt einer bestehenden Kante auf einen anderen Schritt um. */
  reassignEdgeEndpoint: (templateId: string, edgeId: string, end: 'from' | 'to', nodeId: string) => void

  // Rollen, Benutzer, Systeme - roles/users/teams sind seit Paket 6a Supabase-Tabellen
  // (Mandantentrennung per RLS), deshalb async. "Benutzer hinzufügen" gibt es bewusst nicht
  // mehr als Aktion: neue Kolleg:innen registrieren sich selbst mit dem Einladungscode der
  // Organisation (`organization.joinCode`) - ein serverseitiges "Admin lädt per E-Mail ein"
  // bräuchte den service_role-Key, der niemals im Browser landen darf.
  addRole: (role: Omit<Role, 'id'>) => Promise<void>
  updateRole: (id: string, patch: Partial<Role>) => Promise<void>
  deleteRole: (id: string) => Promise<void>
  addSystem: (name: string) => void
  updateSystem: (id: string, patch: Partial<System>) => void
  deleteSystem: (id: string) => void
  updateUser: (id: string, patch: Partial<User>) => Promise<void>
  deleteUser: (id: string) => Promise<void>

  // Prozessgruppen, Projektarten (Konzept "Stammdaten")
  addProcessGroup: (name: string) => void
  updateProcessGroup: (id: string, patch: Partial<ProcessGroup>) => void
  deleteProcessGroup: (id: string) => void
  addProjectType: (name: string) => void
  updateProjectType: (id: string, patch: Partial<ProjectType>) => void
  deleteProjectType: (id: string) => void

  // Teams/Abteilungen (Konzept "Teams/Abteilungen")
  addTeam: (team: Omit<Team, 'id'>) => Promise<void>
  updateTeam: (id: string, patch: Partial<Team>) => Promise<void>
  deleteTeam: (id: string) => Promise<void>

  // Qualifikationsmanagement (Konzept "Qualifikationsmanagement")
  addQualificationType: (type: Omit<QualificationType, 'id'>) => void
  updateQualificationType: (id: string, patch: Partial<QualificationType>) => void
  deleteQualificationType: (id: string) => void
  addUserQualification: (userId: string, qualification: Omit<UserQualification, 'id'>) => Promise<void>
  updateUserQualification: (userId: string, qualificationId: string, patch: Partial<UserQualification>) => Promise<void>
  deleteUserQualification: (userId: string, qualificationId: string) => Promise<void>

  // Kontakte
  addContact: (contact: Omit<Contact, 'id'>) => string
  importContacts: (contacts: Omit<Contact, 'id'>[]) => void
  updateContact: (id: string, patch: Partial<Contact>) => void
  deleteContact: (id: string) => void

  // Checklisten-Bibliothek
  addChecklistTemplate: (name: string) => string
  updateChecklistTemplate: (id: string, patch: Partial<ChecklistTemplate>) => void
  /** Erhöht `.version` gezielt - siehe Kommentar an der Implementierung. */
  publishChecklistVersion: (id: string) => void
  deleteChecklistTemplate: (id: string) => void
  /** Kopiert die aktuellen Bibliotheks-Punkte in den Schritt und merkt sich Herkunft + Version. */
  applyChecklistTemplate: (processTemplateId: string, nodeId: string, checklistTemplateId: string) => void

  // Projekte
  createProject: (templateId: string, meta: ProjectMeta, activate: boolean) => string | undefined
  activateProject: (instanceId: string) => void
  pauseProject: (instanceId: string) => void
  resumeProject: (instanceId: string) => void
  updateProjectMeta: (instanceId: string, patch: Partial<ProjectMeta>) => void
  finishStep: (instanceId: string, nodeId: string, chosenEdgeId?: string, delayReason?: DelayReason) => void
  undoStep: (instanceId: string, nodeId: string) => void
  toggleCheck: (instanceId: string, nodeId: string, itemId: string) => void
  /** Konzept "Kapazität/Umverteilen": weist einen Schritt explizit einer Person statt "irgendwer mit der Rolle" zu. */
  reassignStep: (instanceId: string, nodeId: string, userId: string | undefined) => void
  /** Setzt die Aufgaben-Priorität nur in DIESER laufenden Instanz (Snapshot ist ohnehin unabhängig von der Vorlage). */
  setSnapshotNodePriority: (instanceId: string, nodeId: string, priority: Priority | undefined) => void

  /** "Problem melden" (Konzept "Mängel/Probleme"): instanziiert die Mängel-Vorlage statt einer eigenen Datenstruktur. */
  reportProblem: (
    projectId: string,
    phaseId: string | undefined,
    input: { description: string; roleId?: string; priority: Priority; dueDate?: string; photo?: File },
  ) => Promise<string | undefined>
  startWork: (instanceId: string, nodeId: string) => void
  stopWork: (instanceId: string, nodeId: string) => void
  addStepUpload: (instanceId: string, nodeId: string, files: FileList) => Promise<void>
  removeStepUpload: (instanceId: string, nodeId: string, attachmentId: string) => void
  linkStepFile: (instanceId: string, nodeId: string, fileId: string) => void
  unlinkStepFile: (instanceId: string, nodeId: string, fileId: string) => void
  approveStep: (instanceId: string, nodeId: string, roleId: string) => void
  setStepComment: (instanceId: string, nodeId: string, comment: string) => void
  addProjectFiles: (instanceId: string, files: FileList) => Promise<void>
  removeProjectFile: (instanceId: string, fileId: string) => void
  cancelInstance: (instanceId: string) => void
  deleteInstance: (instanceId: string) => void

  // Benachrichtigungen
  markNotificationRead: (id: string) => void
  markAllNotificationsRead: () => void

  // Projektphasen & Projektakte (Konzept "Projektphasen/Meilensteine", "Projektakte")
  createProjectContainer: (title: string, customerContactId?: string, folderNote?: string, projectTypeId?: string) => string
  updateProjectContainer: (id: string, patch: Partial<Project>) => void
  deleteProjectContainer: (id: string) => void

  // Eigenständige Aufgaben (unabhängig von Prozessen)
  addAdHocTask: (task: Pick<AdHocTask, 'title' | 'description' | 'assignedUserId' | 'dueAt' | 'priority'>) => string
  updateAdHocTask: (id: string, patch: Partial<AdHocTask>) => void
  completeAdHocTask: (id: string) => void
  reopenAdHocTask: (id: string) => void
  deleteAdHocTask: (id: string) => void
  addPhase: (projectId: string, name: string) => void
  updatePhase: (projectId: string, phaseId: string, patch: Partial<ProjectPhase>) => void
  deletePhase: (projectId: string, phaseId: string) => void
  assignInstanceToPhase: (instanceId: string, projectId: string | undefined, phaseId: string | undefined) => void
  addComment: (projectId: string, text: string, visibility: ActivityVisibility, instanceId?: string) => void
  /** Konzept "Änderungsmanagement": dokumentiert Was/Warum, optional mit Freigabe-Pflicht. */
  addChange: (projectId: string, changeText: string, reason: string, requiresApproval: boolean, instanceId?: string) => void
  approveChange: (projectId: string, entryId: string) => void
  addProjectContainerFiles: (projectId: string, files: FileList) => Promise<void>
  removeProjectContainerFile: (projectId: string, fileId: string) => void

  // Dokumente & Versionierung (Konzept "Dokumente direkt bearbeiten")
  addProjectDocument: (projectId: string, name: string, file: ProjectFile, visibility: ActivityVisibility) => string
  addDocumentVersion: (projectId: string, documentId: string, label: string, file: ProjectFile, note?: string) => void
  compareDocumentVersions: (projectId: string, documentId: string, versionAId: string, versionBId: string) => void

  // E-Mail im Projekt (simuliert, Konzept "E-Mail direkt im Projekt")
  sendProjectEmail: (projectId: string, contactId: string, subject: string, body: string) => void

  // Externe Personen / Gast-Zugang (Konzept "externe Rechteverwaltung")
  grantExternalAccess: (
    projectId: string,
    contactId: string,
    externalRole: ExternalRoleLabel,
    permissions?: Partial<ExternalPermissions>,
  ) => string
  updateExternalGrant: (projectId: string, grantId: string, patch: Partial<ExternalGrant>) => void
  revokeExternalGrant: (projectId: string, grantId: string) => void

  // Eskalationsregeln (Konzept "Eskalationsregeln")
  addEscalationRule: (rule: Omit<EscalationRule, 'id'>) => void
  updateEscalationRule: (id: string, patch: Partial<EscalationRule>) => void
  deleteEscalationRule: (id: string) => void

  // Wenn-Dann-Regelwerk (Konzept "Wenn-Dann-Regelwerk")
  addAutomationRule: (rule: Omit<AutomationRule, 'id' | 'createdAt'>) => void
  updateAutomationRule: (id: string, patch: Partial<AutomationRule>) => void
  deleteAutomationRule: (id: string) => void
}

const StoreContext = createContext<AppStore | null>(null)

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(() => loadData())
  const synced = useRef(false)

  // AppStoreProvider wird ausschließlich von AuthGate gerendert, sobald dessen Status 'ready'
  // ist - der Fallback auf '' greift also praktisch nie, dient nur der Typsicherheit ohne
  // gegen die Rules of Hooks zu verstoßen (kein bedingtes Return vor den Hooks oben).
  const auth = useAuth()
  const organizationId = auth.status === 'ready' ? auth.organization.id : ''
  const authUserId = auth.status === 'ready' ? auth.userId : ''
  const organization: Organization = auth.status === 'ready' ? auth.organization : EMPTY_ORGANIZATION
  const [orgDataLoaded, setOrgDataLoaded] = useState(false)
  const [contentDataLoaded, setContentDataLoaded] = useState(false)
  const [instancesLoaded, setInstancesLoaded] = useState(false)
  const [projectsLoaded, setProjectsLoaded] = useState(false)
  const [adHocTasksLoaded, setAdHocTasksLoaded] = useState(false)
  const [rulesLoaded, setRulesLoaded] = useState(false)
  const [activityLoaded, setActivityLoaded] = useState(false)
  // Letzter bekannter Stand von activity/notifications - für den Diff-Effekt weiter unten
  // (erkennt neue/geänderte Einträge, um sie nach Supabase zu schreiben). Hier oben deklariert,
  // weil sowohl der Fetch-Effekt als auch der Diff-Effekt sie brauchen.
  const prevActivityRef = useRef<ProjectActivityEntry[]>([])
  const prevNotificationsRef = useRef<AppNotification[]>([])

  // Debounced Hintergrund-Persistenz für hochfrequent bearbeitete Entitäten (v.a. der
  // Prozess-Editor: Namensfeld ist direkt an updateTemplate gebunden, schreibt also bei jedem
  // Tastendruck). Lokaler State bleibt wie bisher synchron/optimistisch für sofortiges UI-
  // Feedback; ein Netzwerk-Write pro Tastendruck wäre spürbar träge und unnötige Serverlast.
  // Mehrere schnelle Änderungen an derselben Zeile werden zu einem Schreibvorgang zusammengefasst.
  // Weit oben deklariert (vor allen Effekten), weil bereits der Mount-Resync-Effekt unten sie braucht.
  const pendingWrites = useRef(new Map<string, { patch: Record<string, unknown>; timer: ReturnType<typeof setTimeout> }>())
  const schedulePersist = useCallback((table: string, id: string, patch: Record<string, unknown>, delay = 600) => {
    const key = `${table}:${id}`
    const existing = pendingWrites.current.get(key)
    if (existing) clearTimeout(existing.timer)
    const merged = { ...(existing?.patch ?? {}), ...patch }
    const timer = setTimeout(() => {
      pendingWrites.current.delete(key)
      supabase
        .from(table)
        .update(merged)
        .eq('id', id)
        .then(({ error }) => {
          if (error) console.error(`Speichern fehlgeschlagen (${table}/${id}):`, error.message)
        })
    }, delay)
    pendingWrites.current.set(key, { patch: merged, timer })
  }, [])

  // Einmal nachrechnen, sobald die echten Instanzen aus Supabase geladen sind (nicht beim
  // allerersten Rendern wie vor Paket 6c - da stünde in `data.instances` noch der lokale
  // Platzhalter, jede Berechnung darauf würde vom anschließenden Supabase-Fetch ohnehin
  // überschrieben): abgelaufene Wartezeiten und inzwischen überfällige Aufgaben werden so beim
  // Öffnen der App sichtbar. Geänderte Instanzen werden zusätzlich persistiert (schedulePersist)
  // - sonst würde z.B. `overdueNotifiedAt` nur lokal gesetzt und bei jedem Reload / auf jedem
  // anderen Gerät erneut als "gerade überfällig geworden" erkannt (Automatisierungsregeln
  // würden mehrfach statt einmal auslösen).
  useEffect(() => {
    if (!instancesLoaded || synced.current) return
    synced.current = true
    setData((prev) => {
      const { instances, notifications } = resyncAll(prev.instances, prev.roles)

      // Wenn-Dann-Regelwerk: jede neu erkannte Überfälligkeit ist ein möglicher Trigger - per
      // Vorher/Nachher-Vergleich erkannt statt über die (nur bei konfigurierter Benachrichtigungsregel
      // entstehenden) `notifications`, sonst würden Schritte ohne eigene Regel nie automatisiert.
      let finalInstances = instances
      const autoNotifications: AppNotification[] = []
      let autoActivity: ProjectActivityEntry[] = prev.activity
      let autoProjects = prev.projects
      instances.forEach((instance) => {
        const before = prev.instances.find((i) => i.id === instance.id)
        if (!before) return
        instance.steps.forEach((state) => {
          if (!state.overdueNotifiedAt) return
          const beforeState = before.steps.find((s) => s.nodeId === state.nodeId)
          if (beforeState?.overdueNotifiedAt) return
          const node = instance.snapshot.nodes.find((n) => n.id === state.nodeId)
          if (!node) return
          const current = finalInstances.find((i) => i.id === instance.id)
          if (!current) return
          const result = runAutomationRules(prev.automationRules, { kind: 'schritt_ueberfaellig', instance: current, node })
          finalInstances = finalInstances.map((i) => (i.id === instance.id ? result.instance : i))
          autoNotifications.push(...result.notifications)
          autoActivity = [...result.activity, ...autoActivity]
          autoProjects = applyProjectStatusUpdates(autoProjects, result.projectStatusUpdates)
        })
      })

      finalInstances.forEach((instance, index) => {
        if (instance !== prev.instances[index]) schedulePersist('process_instances', instance.id, mapProcessInstanceToDb(instance))
      })
      autoProjects.forEach((p, index) => {
        if (p !== prev.projects[index]) schedulePersist('projects', p.id, mapProjectToDb(p))
      })

      const allNotifications = [...notifications, ...autoNotifications]
      if (allNotifications.length === 0 && finalInstances === instances && autoProjects === prev.projects) {
        return { ...prev, instances: finalInstances }
      }
      return {
        ...prev,
        instances: finalInstances,
        notifications: [...allNotifications, ...prev.notifications],
        activity: autoActivity,
        projects: autoProjects,
      }
    })
  }, [instancesLoaded, schedulePersist])

  useEffect(() => {
    saveData(data)
  }, [data])

  // Rollen/Benutzer/Teams laden + live synchron halten (Paket 6a). Bei jeder Änderung an einer
  // der vier Tabellen wird bewusst komplett neu geladen statt das Realtime-Payload einzeln
  // einzupflegen - bei Organisationsgröße (Dutzende, nicht Tausende Zeilen) ist das die
  // einfachere, weniger fehleranfällige Variante, siehe Plan dieser Sitzung.
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadOrgData() {
      const [{ data: roleRows }, { data: teamRows }, { data: profileRows }, { data: userRoleRows }] = await Promise.all([
        supabase.from('roles').select('*').eq('organization_id', organizationId),
        supabase.from('teams').select('*').eq('organization_id', organizationId),
        supabase.from('profiles').select('*').eq('organization_id', organizationId),
        supabase.from('user_roles').select('*'),
      ])
      if (cancelled) return
      const roles = ((roleRows ?? []) as RoleRow[]).map(mapRoleFromDb)
      const teams = ((teamRows ?? []) as TeamRow[]).map(mapTeamFromDb)
      const userRoles = (userRoleRows ?? []) as UserRoleRow[]
      const users = ((profileRows ?? []) as ProfileRow[]).map((p) => mapUserFromDb(p, userRoles))
      setData((prev) => ({ ...prev, roles, teams, users, currentUserId: authUserId }))
      setOrgDataLoaded(true)
    }

    loadOrgData()

    const channel = supabase
      .channel(`org-${organizationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles', filter: `organization_id=eq.${organizationId}` }, loadOrgData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'teams', filter: `organization_id=eq.${organizationId}` }, loadOrgData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles', filter: `organization_id=eq.${organizationId}` }, loadOrgData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_roles' }, loadOrgData)
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId, authUserId])

  // Kontakte/Checklisten-Bibliothek/Prozessvorlagen laden + live synchron halten (Paket 6b).
  // Gleiches "bei Änderung komplett neu laden"-Muster wie oben.
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadContentData() {
      const [{ data: contactRows }, { data: checklistRows }, { data: templateRows }] = await Promise.all([
        supabase.from('contacts').select('*').eq('organization_id', organizationId),
        supabase.from('checklist_templates').select('*').eq('organization_id', organizationId),
        supabase.from('process_templates').select('*').eq('organization_id', organizationId),
      ])
      if (cancelled) return
      const contacts = ((contactRows ?? []) as ContactRow[]).map(mapContactFromDb)
      const checklistTemplates = ((checklistRows ?? []) as ChecklistTemplateRow[]).map(mapChecklistTemplateFromDb)
      const templates = ((templateRows ?? []) as ProcessTemplateRow[]).map(mapProcessTemplateFromDb)
      setData((prev) => ({ ...prev, contacts, checklistTemplates, templates }))
      setContentDataLoaded(true)
    }

    loadContentData()

    const channel = supabase
      .channel(`org-content-${organizationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contacts', filter: `organization_id=eq.${organizationId}` },
        loadContentData,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'checklist_templates', filter: `organization_id=eq.${organizationId}` },
        loadContentData,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'process_templates', filter: `organization_id=eq.${organizationId}` },
        loadContentData,
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  // Prozessinstanzen laden + live synchron halten (Paket 6c) - eigener Effekt statt im
  // Content-Effekt oben, damit ein Instanz-Update (potenziell häufiger als Vorlagen-Änderungen:
  // jeder Schrittabschluss, jede Zeiterfassung) nicht bei jedem Mal auch Kontakte/Checklisten/
  // Vorlagen neu lädt. (instancesLoaded-State steht weiter oben, der Mount-Resync-Effekt braucht ihn früher.)
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadInstances() {
      const { data: rows } = await supabase.from('process_instances').select('*').eq('organization_id', organizationId)
      if (cancelled) return
      const instances = ((rows ?? []) as ProcessInstanceRow[]).map(mapProcessInstanceFromDb)
      setData((prev) => ({ ...prev, instances }))
      setInstancesLoaded(true)
    }

    loadInstances()

    const channel = supabase
      .channel(`org-instances-${organizationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'process_instances', filter: `organization_id=eq.${organizationId}` },
        loadInstances,
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  // Projekte laden + live synchron halten (Paket 6d).
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadProjects() {
      const { data: rows } = await supabase.from('projects').select('*').eq('organization_id', organizationId)
      if (cancelled) return
      const projects = ((rows ?? []) as ProjectRow[]).map(mapProjectFromDb)
      setData((prev) => ({ ...prev, projects }))
      setProjectsLoaded(true)
    }

    loadProjects()

    const channel = supabase
      .channel(`org-projects-${organizationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'projects', filter: `organization_id=eq.${organizationId}` },
        loadProjects,
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  // Eigenständige Aufgaben laden + live synchron halten (Paket 6e) - eigener Effekt statt im
  // Projekte-Effekt oben, andere Tabelle, kein fachlicher Zusammenhang.
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadAdHocTasks() {
      const { data: rows } = await supabase.from('ad_hoc_tasks').select('*').eq('organization_id', organizationId)
      if (cancelled) return
      const adHocTasks = ((rows ?? []) as AdHocTaskRow[]).map(mapAdHocTaskFromDb)
      setData((prev) => ({ ...prev, adHocTasks }))
      setAdHocTasksLoaded(true)
    }

    loadAdHocTasks()

    const channel = supabase
      .channel(`org-adhoc-tasks-${organizationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ad_hoc_tasks', filter: `organization_id=eq.${organizationId}` },
        loadAdHocTasks,
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  // Eskalations-/Automatisierungsregeln, Dokumentenvergleiche, Systeme, Qualifikationstypen
  // laden + live synchron halten (Paket 6d) - niedrige Änderungsfrequenz, deshalb in einem
  // gemeinsamen Effekt.
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadRules() {
      const [{ data: escRows }, { data: autoRows }, { data: cmpRows }, { data: sysRows }, { data: qualRows }, { data: pgRows }, { data: ptRows }] =
        await Promise.all([
          supabase.from('escalation_rules').select('*').eq('organization_id', organizationId),
          supabase.from('automation_rules').select('*').eq('organization_id', organizationId),
          supabase.from('document_comparisons').select('*').eq('organization_id', organizationId),
          supabase.from('systems').select('*').eq('organization_id', organizationId),
          supabase.from('qualification_types').select('*').eq('organization_id', organizationId),
          supabase.from('process_groups').select('*').eq('organization_id', organizationId),
          supabase.from('project_types').select('*').eq('organization_id', organizationId),
        ])
      if (cancelled) return
      const escalationRules = ((escRows ?? []) as EscalationRuleRow[]).map(mapEscalationRuleFromDb)
      const automationRules = ((autoRows ?? []) as AutomationRuleRow[]).map(mapAutomationRuleFromDb)
      const documentComparisons = ((cmpRows ?? []) as DocumentComparisonRow[]).map(mapDocumentComparisonFromDb)
      const systems = ((sysRows ?? []) as SystemRow[]).map(mapSystemFromDb).sort((a, b) => a.name.localeCompare(b.name))
      const qualificationTypes = ((qualRows ?? []) as QualificationTypeRow[]).map(mapQualificationTypeFromDb)
      const processGroups = ((pgRows ?? []) as ProcessGroupRow[]).map(mapProcessGroupFromDb).sort((a, b) => a.order - b.order)
      const projectTypes = ((ptRows ?? []) as ProjectTypeRow[]).map(mapProjectTypeFromDb)
      setData((prev) => ({
        ...prev,
        escalationRules,
        automationRules,
        documentComparisons,
        systems,
        qualificationTypes,
        processGroups,
        projectTypes,
      }))
      setRulesLoaded(true)
    }

    loadRules()

    const channel = supabase
      .channel(`org-rules-${organizationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'escalation_rules', filter: `organization_id=eq.${organizationId}` },
        loadRules,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'automation_rules', filter: `organization_id=eq.${organizationId}` },
        loadRules,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'document_comparisons', filter: `organization_id=eq.${organizationId}` },
        loadRules,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'systems', filter: `organization_id=eq.${organizationId}` }, loadRules)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'qualification_types', filter: `organization_id=eq.${organizationId}` },
        loadRules,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'process_groups', filter: `organization_id=eq.${organizationId}` },
        loadRules,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'project_types', filter: `organization_id=eq.${organizationId}` },
        loadRules,
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  // Aktivität + Benachrichtigungen: Fetch + Realtime wie oben, ZUSÄTZLICH ein Diff-Effekt
  // weiter unten, der lokale Änderungen zurückschreibt. Grund für die Sonderbehandlung: anders
  // als templates/instances/projects gibt es hier keinen gemeinsamen patchX-Helfer, an dem alle
  // Schreibzugriffe vorbeikommen - rund 15 verstreute Aktionen (Kommentare, Änderungen,
  // Freigaben, Dokumentversionen, Automatisierungs-Ereignisse, ...) hängen Einträge direkt per
  // setData an `prev.activity`/`prev.notifications` an. Jede einzeln umzubauen wäre viel
  // fehleranfälliger als ein Effekt, der die beiden Arrays beobachtet und Neues/Geändertes
  // synchronisiert. `prevActivityRef`/`prevNotificationsRef` werden hier UND im Diff-Effekt
  // verwendet, deshalb weiter oben im Komponentenkörper deklariert (vor beiden Effekten).
  useEffect(() => {
    if (!organizationId) return
    let cancelled = false

    async function loadActivityAndNotifications() {
      const [{ data: activityRows }, { data: notificationRows }] = await Promise.all([
        supabase.from('project_activity').select('*').eq('organization_id', organizationId).order('at', { ascending: false }),
        supabase
          .from('notifications')
          .select('*')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(200),
      ])
      if (cancelled) return
      const activity = ((activityRows ?? []) as ProjectActivityRow[]).map(mapActivityFromDb)
      const notifications = ((notificationRows ?? []) as NotificationRow[]).map(mapNotificationFromDb)
      // Verhindert, dass der Diff-Effekt unten die gerade frisch geladenen Zeilen für "neu"
      // hält und sie postwendend wieder hochschreibt (upsert wäre harmlos, aber unnötig).
      prevActivityRef.current = activity
      prevNotificationsRef.current = notifications
      setData((prev) => ({ ...prev, activity, notifications }))
      setActivityLoaded(true)
    }

    loadActivityAndNotifications()

    const channel = supabase
      .channel(`org-activity-${organizationId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'project_activity', filter: `organization_id=eq.${organizationId}` },
        loadActivityAndNotifications,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `organization_id=eq.${organizationId}` },
        loadActivityAndNotifications,
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [organizationId])

  // Diff-Effekt zu obigem Fetch: vergleicht Inhalt (nicht Referenz - ein Realtime-Refetch oben
  // erzeugt bei jedem Lauf neue Array-Referenzen mit gleichem Inhalt, das darf keine
  // Endlosschleife auslösen) gegen den zuletzt bekannten Stand und schreibt nur echte
  // Neuzugänge/Änderungen nach Supabase.
  useEffect(() => {
    if (!organizationId) return
    const prevById = new Map(prevActivityRef.current.map((a) => [a.id, a]))
    const changed = data.activity.filter((a) => {
      const before = prevById.get(a.id)
      return !before || JSON.stringify(before) !== JSON.stringify(a)
    })
    prevActivityRef.current = data.activity
    if (changed.length === 0) return
    upsertWithRetryOnMissingParent(
      'project_activity',
      changed.map((a) => mapActivityToDb(a, organizationId)),
      'Aktivität',
    )
  }, [data.activity, organizationId])

  useEffect(() => {
    if (!organizationId) return
    const prevById = new Map(prevNotificationsRef.current.map((n) => [n.id, n]))
    const changed = data.notifications.filter((n) => {
      const before = prevById.get(n.id)
      return !before || JSON.stringify(before) !== JSON.stringify(n)
    })
    prevNotificationsRef.current = data.notifications
    if (changed.length === 0) return
    upsertWithRetryOnMissingParent(
      'notifications',
      changed.map((n) => mapNotificationToDb(n, organizationId)),
      'Benachrichtigung',
    )
  }, [data.notifications, organizationId])

  const patchProject = useCallback(
    (id: string, patch: Partial<Project>) => {
      let nextProject: Project | undefined
      setData((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== id) return p
          nextProject = { ...p, ...patch, updatedAt: new Date().toISOString() }
          return nextProject
        }),
      }))
      if (nextProject) schedulePersist('projects', id, mapProjectToDb(nextProject))
    },
    [schedulePersist],
  )

  const patchTemplate = useCallback(
    (id: string, patch: Partial<ProcessTemplate>) => {
      const patchWithTimestamp = { ...patch, updatedAt: new Date().toISOString() }
      setData((prev) => ({
        ...prev,
        templates: prev.templates.map((t) => (t.id === id ? { ...t, ...patchWithTimestamp } : t)),
      }))
      schedulePersist('process_templates', id, mapProcessTemplateToDb(patchWithTimestamp))
    },
    [schedulePersist],
  )

  const patchAdHocTask = useCallback(
    (id: string, patch: Partial<AdHocTask>) => {
      const patchWithTimestamp = { ...patch, updatedAt: new Date().toISOString() }
      setData((prev) => ({
        ...prev,
        adHocTasks: prev.adHocTasks.map((t) => (t.id === id ? { ...t, ...patchWithTimestamp } : t)),
      }))
      schedulePersist('ad_hoc_tasks', id, mapAdHocTaskToDb(patchWithTimestamp))
    },
    [schedulePersist],
  )

  const store = useMemo<AppStore>(() => {
    const pushNotifications = (prev: AppData, incoming: AppNotification[]): AppNotification[] =>
      incoming.length === 0 ? prev.notifications : [...incoming, ...prev.notifications].slice(0, 200)

    type ActivityDraft = { kind: ProjectActivityEntry['kind']; text: string; visibility?: ActivityVisibility; nodeId?: string }

    /** Trägt einen Eintrag in die Projektakte ein - nur wenn die Instanz zu einem `Project` gehört. */
    const appendActivity = (prev: AppData, instance: ProcessInstance, draft?: ActivityDraft): ProjectActivityEntry[] => {
      if (!draft || !instance.projectId) return prev.activity
      const entry = buildActivityEntry(instance.projectId, draft.kind, draft.text, {
        visibility: draft.visibility ?? 'intern',
        userId: data.currentUserId,
        instanceId: instance.id,
        nodeId: draft.nodeId,
      })
      return [entry, ...prev.activity]
    }

    /**
     * Wendet eine Engine-Funktion auf eine Instanz an und schreibt Ergebnis + Meldungen zurück.
     * Persistiert die berechnete Instanz zusätzlich (debounced) nach Supabase (Paket 6c) -
     * notifications/activity bleiben vorerst lokal (Phase 4).
     */
    const patchInstance = (
      instanceId: string,
      fn: (instance: ProcessInstance) => { instance: ProcessInstance; notifications: AppNotification[] },
      activity?: (result: ProcessInstance) => ActivityDraft | undefined,
      automationEvent?: (result: ProcessInstance) => AutomationEvent | undefined,
    ) => {
      setData((prev) => {
        const target = prev.instances.find((i) => i.id === instanceId)
        if (!target) return prev
        const result = fn(target)
        const event = automationEvent?.(result.instance)
        const auto = event ? runAutomationRules(prev.automationRules, event) : undefined
        const finalInstance = auto?.instance ?? result.instance
        schedulePersist('process_instances', instanceId, mapProcessInstanceToDb(finalInstance))
        const nextProjects = applyProjectStatusUpdates(prev.projects, auto?.projectStatusUpdates ?? [])
        nextProjects.forEach((p, i) => {
          if (p !== prev.projects[i]) schedulePersist('projects', p.id, mapProjectToDb(p))
        })
        return {
          ...prev,
          instances: prev.instances.map((i) => (i.id === instanceId ? finalInstance : i)),
          notifications: pushNotifications(prev, [...result.notifications, ...(auto?.notifications ?? [])]),
          activity: [...(auto?.activity ?? []), ...appendActivity(prev, result.instance, activity?.(result.instance))],
          projects: nextProjects,
        }
      })
    }

    /** Für Engine-Funktionen ohne Benachrichtigungen (reine State-Transformation) - persistiert wie patchInstance. */
    const mapInstance = (
      instanceId: string,
      fn: (instance: ProcessInstance) => ProcessInstance,
      activity?: (result: ProcessInstance) => ActivityDraft | undefined,
    ) => {
      setData((prev) => {
        const target = prev.instances.find((i) => i.id === instanceId)
        if (!target) return prev
        const result = fn(target)
        schedulePersist('process_instances', instanceId, mapProcessInstanceToDb(result))
        return {
          ...prev,
          instances: prev.instances.map((i) => (i.id === instanceId ? result : i)),
          activity: appendActivity(prev, result, activity?.(result)),
        }
      })
    }

    return {
      data,

      createTemplate(name, category) {
        // ID clientseitig erzeugt (statt DB-Default), damit sie synchron zurückgegeben werden
        // kann - Aufrufer (z.B. ProcessList.tsx) navigieren direkt zum neuen Editor, ohne auf
        // den Netzwerk-Insert zu warten. Optimistisches lokales Update + Insert im Hintergrund,
        // gleiches Muster wie patchTemplate.
        const id = crypto.randomUUID()
        const now = new Date().toISOString()
        const startId = `${id}-start`
        const template: ProcessTemplate = {
          id,
          name,
          category,
          status: 'entwurf',
          version: 1,
          // Ein neuer Prozess startet nie leer - der Startknoten nimmt dem Nutzer die
          // Frage ab, womit er anfangen soll.
          nodes: [
            {
              id: startId,
              kind: 'start',
              name: 'Prozess startet',
              checklist: [],
              notify: [],
              position: { x: 320, y: 80 },
            },
          ],
          edges: [],
          createdByUserId: data.currentUserId,
          createdAt: now,
          updatedAt: now,
        }
        setData((prev) => ({ ...prev, templates: [template, ...prev.templates] }))
        supabase
          .from('process_templates')
          .insert(mapProcessTemplateToDb(template, organizationId))
          .then(({ error }) => {
            if (error) console.error('Vorlage anlegen fehlgeschlagen:', error.message)
          })
        return id
      },

      updateTemplate: patchTemplate,

      duplicateTemplate(id) {
        const source = data.templates.find((t) => t.id === id)
        if (!source) return undefined
        const newId = crypto.randomUUID()
        // IDs aller Knoten und Kanten neu vergeben, sonst teilen sich Kopie und Original
        // dieselben Schlüssel und Instanzen würden auf die falsche Vorlage zeigen.
        const idMap = new Map(source.nodes.map((n) => [n.id, `${newId}-${n.id.split('-').pop()}`]))
        const now = new Date().toISOString()
        const copy: ProcessTemplate = {
          ...structuredClone(source),
          id: newId,
          name: `${source.name} (Kopie)`,
          status: 'entwurf',
          version: 1,
          createdAt: now,
          updatedAt: now,
          nodes: source.nodes.map((n) => ({
            ...structuredClone(n),
            id: idMap.get(n.id)!,
            checklist: n.checklist.map((c, i) => ({ ...c, id: `${idMap.get(n.id)}-c${i}` })),
          })),
          edges: source.edges.map((e) => ({
            ...e,
            id: createId('edge'),
            from: idMap.get(e.from) ?? e.from,
            to: idMap.get(e.to) ?? e.to,
          })),
        }
        setData((prev) => ({ ...prev, templates: [copy, ...prev.templates] }))
        supabase
          .from('process_templates')
          .insert(mapProcessTemplateToDb(copy, organizationId))
          .then(({ error }) => {
            if (error) console.error('Vorlage duplizieren fehlgeschlagen:', error.message)
          })
        return newId
      },

      deleteTemplate(id) {
        setData((prev) => ({ ...prev, templates: prev.templates.filter((t) => t.id !== id) }))
        supabase
          .from('process_templates')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Vorlage löschen fehlgeschlagen:', error.message)
          })
      },

      replaceGraph(id, nodes, edges) {
        patchTemplate(id, { nodes, edges })
      },

      layoutTemplate(id) {
        const template = data.templates.find((t) => t.id === id)
        if (!template) return
        patchTemplate(id, { nodes: autoLayout(template) })
      },

      createTemplateFromVersion(id) {
        const source = data.templates.find((t) => t.id === id)
        if (!source) return undefined
        const newId = crypto.randomUUID()
        const idMap = new Map(source.nodes.map((n) => [n.id, `${newId}-${n.id.split('-').pop()}`]))
        const now = new Date().toISOString()
        const copy: ProcessTemplate = {
          ...structuredClone(source),
          id: newId,
          status: 'entwurf',
          version: 1,
          templateVersion: undefined,
          basedOnTemplateId: source.id,
          basedOnTemplateVersion: source.templateVersion,
          reviewFindings: undefined,
          createdAt: now,
          updatedAt: now,
          nodes: source.nodes.map((n) => ({
            ...structuredClone(n),
            id: idMap.get(n.id)!,
            checklist: n.checklist.map((c, i) => ({ ...c, id: `${idMap.get(n.id)}-c${i}` })),
          })),
          edges: source.edges.map((e) => ({
            ...e,
            id: createId('edge'),
            from: idMap.get(e.from) ?? e.from,
            to: idMap.get(e.to) ?? e.to,
          })),
        }
        setData((prev) => ({ ...prev, templates: [copy, ...prev.templates] }))
        supabase
          .from('process_templates')
          .insert(mapProcessTemplateToDb(copy, organizationId))
          .then(({ error }) => {
            if (error) console.error('Vorlage aus Version erstellen fehlgeschlagen:', error.message)
          })
        return newId
      },

      submitTemplateForReview(id) {
        const template = data.templates.find((t) => t.id === id)
        if (!template) return
        const findings = reviewTemplate(template)
        patchTemplate(id, { status: 'pruefung', reviewFindings: findings })
      },

      approveTemplate(id, changeNote) {
        const template = data.templates.find((t) => t.id === id)
        if (!template) return
        const history = template.versionHistory ?? []
        // Die Anzahl bisheriger Freigaben ist die verlässliche Quelle für die Versionsnummer -
        // der aktuelle Inhalt von `template` ist bereits der bearbeitete Stand, der jetzt live geht.
        const publishedVersion = history.length + 1
        const snapshot: TemplateVersionSnapshot = {
          id: createId('version'),
          version: publishedVersion,
          templateVersion: template.templateVersion,
          nodes: template.nodes,
          edges: template.edges,
          publishedAt: new Date().toISOString(),
          publishedByUserId: data.currentUserId,
          changeNote: changeNote?.trim() || undefined,
        }
        patchTemplate(id, {
          status: 'aktiv',
          version: publishedVersion,
          versionHistory: [...history, snapshot],
          // Eine neue Freigabe verlangt frische Lesebestätigungen - alte Bestätigungen galten der vorigen Version.
          readAcknowledgments: [],
        })
      },

      acknowledgeTemplateVersion(templateId) {
        const userId = data.currentUserId
        if (!userId) return
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        if ((template.readAcknowledgments ?? []).some((a) => a.userId === userId)) return
        patchTemplate(templateId, {
          readAcknowledgments: [...(template.readAcknowledgments ?? []), { userId, acknowledgedAt: new Date().toISOString() }],
        })
      },

      addSuggestion(templateId, suggestion) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        const entry: ImprovementSuggestion = { ...suggestion, id: createId('vorschlag'), createdAt: new Date().toISOString(), status: 'offen' }
        patchTemplate(templateId, { suggestions: [...(template.suggestions ?? []), entry] })
      },

      updateSuggestion(templateId, suggestionId, patch) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, {
          suggestions: (template.suggestions ?? []).map((s) => (s.id === suggestionId ? { ...s, ...patch } : s)),
        })
      },

      deleteSuggestion(templateId, suggestionId) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, { suggestions: (template.suggestions ?? []).filter((s) => s.id !== suggestionId) })
      },

      addTemplateRisk(templateId, risk) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        const now = new Date().toISOString()
        const entry: Risk = { ...risk, id: createId('risiko'), createdAt: now, updatedAt: now }
        patchTemplate(templateId, { risks: [...(template.risks ?? []), entry] })
      },

      updateTemplateRisk(templateId, riskId, patch) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, {
          risks: (template.risks ?? []).map((r) => (r.id === riskId ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)),
        })
      },

      deleteTemplateRisk(templateId, riskId) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, { risks: (template.risks ?? []).filter((r) => r.id !== riskId) })
      },

      addProjectRisk(projectId, risk) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        const now = new Date().toISOString()
        const entry: Risk = { ...risk, id: createId('risiko'), createdAt: now, updatedAt: now }
        patchProject(projectId, { risks: [...(project.risks ?? []), entry] })
      },

      updateProjectRisk(projectId, riskId, patch) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, {
          risks: (project.risks ?? []).map((r) => (r.id === riskId ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)),
        })
      },

      deleteProjectRisk(projectId, riskId) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, { risks: (project.risks ?? []).filter((r) => r.id !== riskId) })
      },

      addNode(templateId, node) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, { nodes: [...template.nodes, node] })
      },

      updateNode(templateId, nodeId, patch) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, { nodes: template.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)) })
      },

      deleteNode(templateId, nodeId) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, {
          nodes: template.nodes.filter((n) => n.id !== nodeId),
          // Kanten mitlöschen, sonst blieben Verbindungen ins Leere zurück.
          edges: template.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
        })
      },

      addEdge(templateId, from, to, label) {
        if (from === to) return
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        // Doppelte Verbindungen zwischen denselben zwei Schritten vermeiden.
        if (template.edges.some((e) => e.from === from && e.to === to)) return
        patchTemplate(templateId, { edges: [...template.edges, { id: createId('edge'), from, to, label }] })
      },

      updateEdge(templateId, edgeId, patch) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, { edges: template.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)) })
      },

      deleteEdge(templateId, edgeId) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        patchTemplate(templateId, { edges: template.edges.filter((e) => e.id !== edgeId) })
      },

      reassignEdgeEndpoint(templateId, edgeId, end, nodeId) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return
        const edge = template.edges.find((e) => e.id === edgeId)
        if (!edge) return
        const other = end === 'from' ? edge.to : edge.from
        // Kein Selbstbezug und keine Dopplung einer bereits vorhandenen Verbindung.
        if (nodeId === other) return
        const wouldDuplicate = template.edges.some(
          (e) =>
            e.id !== edgeId &&
            e.from === (end === 'from' ? nodeId : edge.from) &&
            e.to === (end === 'to' ? nodeId : edge.to),
        )
        if (wouldDuplicate) return
        patchTemplate(templateId, { edges: template.edges.map((e) => (e.id === edgeId ? { ...e, [end]: nodeId } : e)) })
      },

      // roles/users/teams: Supabase ist die Quelle der Wahrheit (siehe Fetch+Realtime-Effekt
      // oben), diese Aktionen schreiben nur noch dorthin - `data.roles`/`data.users`/
      // `data.teams` aktualisieren sich danach über die Realtime-Subscription von selbst, kein
      // setData hier nötig außer für Kaskaden in weiterhin lokalen Entitäten.
      async addRole(role) {
        const { error } = await supabase.from('roles').insert(mapRoleToDb(role, organizationId))
        if (error) throw error
      },

      async updateRole(id, patch) {
        const { error } = await supabase.from('roles').update(mapRoleToDb(patch)).eq('id', id)
        if (error) throw error
      },

      async deleteRole(id) {
        const { error } = await supabase.from('roles').delete().eq('id', id)
        if (error) throw error
        // user_roles UND process_templates.main_role_id/deputy_role_id räumt Postgres per
        // on-delete-cascade/-set-null auf (echte Fremdschlüssel, siehe Phase-2-Migration).
        // nodes[].roleId etc. stecken dagegen in JSONB, keine DB-Kaskade möglich - je
        // betroffener Vorlage gezielt patchen (persistiert automatisch mit, siehe patchTemplate).
        // Instanzen sind noch lokal (Phase 3) und werden hier weiterhin direkt bereinigt.
        data.templates.forEach((t) => {
          const touchesNode = t.nodes.some(
            (n) => n.roleId === id || n.notify.some((x) => x.roleId === id) || n.completionRequirements?.some((r) => r.approverRoleId === id),
          )
          if (!touchesNode) return
          patchTemplate(t.id, {
            nodes: t.nodes.map((n) => ({
              ...n,
              roleId: n.roleId === id ? undefined : n.roleId,
              notify: n.notify.filter((x) => x.roleId !== id),
              completionRequirements: n.completionRequirements?.map((r) =>
                r.approverRoleId === id ? { ...r, approverRoleId: undefined } : r,
              ),
            })),
          })
        })
        setData((prev) => ({
          ...prev,
          instances: prev.instances.map((i) => ({
            ...i,
            involvedRoleIds: i.involvedRoleIds?.filter((r) => r !== id),
          })),
        }))
      },

      addSystem(name) {
        const clean = name.trim()
        if (!clean || data.systems.some((s) => s.name === clean)) return
        const system: System = { id: crypto.randomUUID(), name: clean, kind: 'sonstiges' }
        setData((prev) =>
          prev.systems.some((s) => s.name === clean)
            ? prev
            : { ...prev, systems: [...prev.systems, system].sort((a, b) => a.name.localeCompare(b.name)) },
        )
        supabase
          .from('systems')
          .insert(mapSystemToDb(system, organizationId))
          .then(({ error }) => {
            // 23505 = unique_violation (organization_id, name) - zwei Tabs legen dasselbe
            // System gleichzeitig an, kein echter Fehler, das Ergebnis ist ohnehin dasselbe.
            if (error && error.code !== '23505') console.error('System anlegen fehlgeschlagen:', error.message)
          })
      },

      updateSystem(id, patch) {
        setData((prev) => ({ ...prev, systems: prev.systems.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
        schedulePersist('systems', id, mapSystemToDb(patch))
      },

      deleteSystem(id) {
        setData((prev) => ({ ...prev, systems: prev.systems.filter((s) => s.id !== id) }))
        supabase
          .from('systems')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('System löschen fehlgeschlagen:', error.message)
          })
      },

      addProcessGroup(name) {
        const clean = name.trim()
        if (!clean || data.processGroups.some((g) => g.name === clean)) return
        const order = Math.max(0, ...data.processGroups.map((g) => g.order)) + 1
        const group: ProcessGroup = { id: crypto.randomUUID(), name: clean, order }
        setData((prev) => (prev.processGroups.some((g) => g.name === clean) ? prev : { ...prev, processGroups: [...prev.processGroups, group] }))
        supabase
          .from('process_groups')
          .insert(mapProcessGroupToDb(group, organizationId))
          .then(({ error }) => {
            if (error && error.code !== '23505') console.error('Prozessgruppe anlegen fehlgeschlagen:', error.message)
          })
      },

      updateProcessGroup(id, patch) {
        setData((prev) => ({ ...prev, processGroups: prev.processGroups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }))
        schedulePersist('process_groups', id, mapProcessGroupToDb(patch))
      },

      deleteProcessGroup(id) {
        setData((prev) => ({ ...prev, processGroups: prev.processGroups.filter((g) => g.id !== id) }))
        supabase
          .from('process_groups')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Prozessgruppe löschen fehlgeschlagen:', error.message)
          })
      },

      addProjectType(name) {
        const clean = name.trim()
        if (!clean || data.projectTypes.some((t) => t.name === clean)) return
        const type: ProjectType = { id: crypto.randomUUID(), name: clean, defaultPhases: [], defaultTemplateIds: [], defaultProcessGroupIds: [] }
        setData((prev) => (prev.projectTypes.some((t) => t.name === clean) ? prev : { ...prev, projectTypes: [...prev.projectTypes, type] }))
        supabase
          .from('project_types')
          .insert(mapProjectTypeToDb(type, organizationId))
          .then(({ error }) => {
            if (error && error.code !== '23505') console.error('Projektart anlegen fehlgeschlagen:', error.message)
          })
      },

      updateProjectType(id, patch) {
        setData((prev) => ({ ...prev, projectTypes: prev.projectTypes.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
        schedulePersist('project_types', id, mapProjectTypeToDb(patch))
      },

      deleteProjectType(id) {
        setData((prev) => ({ ...prev, projectTypes: prev.projectTypes.filter((t) => t.id !== id) }))
        supabase
          .from('project_types')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Projektart löschen fehlgeschlagen:', error.message)
          })
      },

      async updateUser(id, patch) {
        const { roleIds, ...rest } = patch
        const dbPatch = mapUserToDb(rest)
        if (Object.keys(dbPatch).length > 0) {
          const { error } = await supabase.from('profiles').update(dbPatch).eq('id', id)
          if (error) throw error
        }
        if (roleIds !== undefined) await syncUserRoles(id, roleIds)
      },

      async deleteUser(id) {
        const { error } = await supabase.from('profiles').delete().eq('id', id)
        if (error) throw error
      },

      async addTeam(team) {
        const { error } = await supabase.from('teams').insert(mapTeamToDb(team, organizationId))
        if (error) throw error
      },

      async updateTeam(id, patch) {
        const { error } = await supabase.from('teams').update(mapTeamToDb(patch)).eq('id', id)
        if (error) throw error
      },

      async deleteTeam(id) {
        // profiles.team_id steht in der Migration auf "on delete set null" - keine lokale
        // Kaskade nötig, Team ist sonst in keiner lokalen Entität referenziert.
        const { error } = await supabase.from('teams').delete().eq('id', id)
        if (error) throw error
      },

      addQualificationType(type) {
        supabase
          .from('qualification_types')
          .insert(mapQualificationTypeToDb(type, organizationId))
          .then(({ error }) => {
            if (error) console.error('Qualifikationstyp anlegen fehlgeschlagen:', error.message)
          })
      },

      updateQualificationType(id, patch) {
        supabase
          .from('qualification_types')
          .update(mapQualificationTypeToDb(patch))
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Qualifikationstyp speichern fehlgeschlagen:', error.message)
          })
      },

      deleteQualificationType(id) {
        supabase
          .from('qualification_types')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Qualifikationstyp löschen fehlgeschlagen:', error.message)
          })
        // users/profiles UND templates sind seit Phase 1/2 in Supabase - die Kaskade dorthin
        // muss deshalb explizit geschrieben werden, ein reines setData würde nicht persistieren.
        data.users.forEach((u) => {
          if (!u.qualifications?.some((q) => q.qualificationTypeId === id)) return
          supabase
            .from('profiles')
            .update({ qualifications: u.qualifications.filter((q) => q.qualificationTypeId !== id) })
            .eq('id', u.id)
            .then(({ error }) => {
              if (error) console.error('Qualifikation entfernen fehlgeschlagen:', error.message)
            })
        })
        data.templates.forEach((t) => {
          const touchesNode = t.nodes.some((n) => n.requiredQualificationTypeIds?.includes(id))
          if (!touchesNode) return
          patchTemplate(t.id, {
            nodes: t.nodes.map((n) => ({
              ...n,
              requiredQualificationTypeIds: n.requiredQualificationTypeIds?.filter((qid) => qid !== id),
            })),
          })
        })
      },

      // qualifications liegt als jsonb direkt auf profiles (keine eigene Tabelle, siehe
      // Migration) - Lesen aus dem aktuell bekannten `data.users` + Schreiben des ganzen
      // Arrays zurück. Bei zwei Admins, die gleichzeitig dieselbe Person bearbeiten, kann das
      // letzte "Schreiben gewinnt" (bekannte, für Phase 1 akzeptierte Einschränkung).
      async addUserQualification(userId, qualification) {
        const entry: UserQualification = { ...qualification, id: createId('nachweis') }
        const user = data.users.find((u) => u.id === userId)
        const { error } = await supabase
          .from('profiles')
          .update({ qualifications: [...(user?.qualifications ?? []), entry] })
          .eq('id', userId)
        if (error) throw error
      },

      async updateUserQualification(userId, qualificationId, patch) {
        const user = data.users.find((u) => u.id === userId)
        const next = (user?.qualifications ?? []).map((q) => (q.id === qualificationId ? { ...q, ...patch } : q))
        const { error } = await supabase.from('profiles').update({ qualifications: next }).eq('id', userId)
        if (error) throw error
      },

      async deleteUserQualification(userId, qualificationId) {
        const user = data.users.find((u) => u.id === userId)
        const next = (user?.qualifications ?? []).filter((q) => q.id !== qualificationId)
        const { error } = await supabase.from('profiles').update({ qualifications: next }).eq('id', userId)
        if (error) throw error
      },

      addContact(contact) {
        const id = crypto.randomUUID()
        setData((prev) => ({ ...prev, contacts: [...prev.contacts, { ...contact, id }] }))
        supabase
          .from('contacts')
          .insert(mapContactToDb({ ...contact, id }, organizationId))
          .then(({ error }) => {
            if (error) console.error('Kontakt anlegen fehlgeschlagen:', error.message)
          })
        return id
      },

      importContacts(contacts) {
        if (contacts.length === 0) return
        const withIds: Contact[] = contacts.map((c) => ({ ...c, id: crypto.randomUUID() }))
        setData((prev) => ({ ...prev, contacts: [...prev.contacts, ...withIds] }))
        supabase
          .from('contacts')
          .insert(withIds.map((c) => mapContactToDb(c, organizationId)))
          .then(({ error }) => {
            if (error) console.error('Adressen importieren fehlgeschlagen:', error.message)
          })
      },

      updateContact(id, patch) {
        setData((prev) => ({ ...prev, contacts: prev.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
        schedulePersist('contacts', id, mapContactToDb(patch))
      },

      deleteContact(id) {
        setData((prev) => ({
          ...prev,
          contacts: prev.contacts.filter((c) => c.id !== id),
          instances: prev.instances.map((i) => ({
            ...i,
            participants: i.participants?.filter((p) => p.contactId !== id),
          })),
        }))
        supabase
          .from('contacts')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Kontakt löschen fehlgeschlagen:', error.message)
          })
      },

      addChecklistTemplate(name) {
        const id = crypto.randomUUID()
        const entry: ChecklistTemplate = { id, name, items: [], version: 1, updatedAt: new Date().toISOString() }
        setData((prev) => ({ ...prev, checklistTemplates: [...prev.checklistTemplates, entry] }))
        supabase
          .from('checklist_templates')
          .insert(mapChecklistTemplateToDb(entry, organizationId))
          .then(({ error }) => {
            if (error) console.error('Checkliste anlegen fehlgeschlagen:', error.message)
          })
        return id
      },

      updateChecklistTemplate(id, patch) {
        const fullPatch = { ...patch, updatedAt: new Date().toISOString() }
        setData((prev) => ({
          ...prev,
          checklistTemplates: prev.checklistTemplates.map((c) => (c.id === id ? { ...c, ...fullPatch } : c)),
        }))
        schedulePersist('checklist_templates', id, mapChecklistTemplateToDb(fullPatch))
      },

      // `.version` steigt bewusst nur hier, nicht bei jeder Bearbeitung (das wären sonst mehrere
      // Versionssprünge pro Tastendruck) - Schritte, die diese Checkliste verlinkt haben, sehen
      // per Vergleich mit ihrer gemerkten `checklistTemplateVersion`, dass es eine veröffentlichte
      // Neuerung gibt (siehe Inspector). Gleiches Prinzip wie `approveTemplate` bei Prozessen.
      publishChecklistVersion(id) {
        const current = data.checklistTemplates.find((c) => c.id === id)
        if (!current) return
        const fullPatch = { version: current.version + 1, updatedAt: new Date().toISOString() }
        setData((prev) => ({
          ...prev,
          checklistTemplates: prev.checklistTemplates.map((c) => (c.id === id ? { ...c, ...fullPatch } : c)),
        }))
        schedulePersist('checklist_templates', id, mapChecklistTemplateToDb(fullPatch))
      },

      deleteChecklistTemplate(id) {
        setData((prev) => ({ ...prev, checklistTemplates: prev.checklistTemplates.filter((c) => c.id !== id) }))
        supabase
          .from('checklist_templates')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Checkliste löschen fehlgeschlagen:', error.message)
          })
        data.templates.forEach((t) => {
          if (!t.nodes.some((n) => n.checklistTemplateId === id)) return
          patchTemplate(t.id, {
            nodes: t.nodes.map((n) =>
              n.checklistTemplateId === id
                ? { ...n, checklistTemplateId: undefined, checklistTemplateVersion: undefined }
                : n,
            ),
          })
        })
      },

      applyChecklistTemplate(processTemplateId, nodeId, checklistTemplateId) {
        const lib = data.checklistTemplates.find((c) => c.id === checklistTemplateId)
        if (!lib) return
        const template = data.templates.find((t) => t.id === processTemplateId)
        if (!template) return
        // Frische Ids für die Kopie, damit Abhaken in verschiedenen Schritten nicht kollidiert.
        const checklist = lib.items.map((item) => ({ ...item, id: createId('chk') }))
        patchTemplate(processTemplateId, {
          nodes: template.nodes.map((n) =>
            n.id === nodeId ? { ...n, checklist, checklistTemplateId, checklistTemplateVersion: lib.version } : n,
          ),
        })
      },

      createProject(templateId, meta, activate) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return undefined
        const { instance, notifications } = createInstance(template, meta, data.roles, activate)
        const auto =
          instance.status === 'aktiv' ? runAutomationRules(data.automationRules, { kind: 'prozess_gestartet', instance }) : undefined
        const finalInstance = auto?.instance ?? instance
        setData((prev) => {
          const nextProjects = applyProjectStatusUpdates(prev.projects, auto?.projectStatusUpdates ?? [])
          nextProjects.forEach((p, i) => {
            if (p !== prev.projects[i]) schedulePersist('projects', p.id, mapProjectToDb(p))
          })
          return {
            ...prev,
            instances: [finalInstance, ...prev.instances],
            notifications: pushNotifications(prev, [...notifications, ...(auto?.notifications ?? [])]),
            activity: [...(auto?.activity ?? []), ...prev.activity],
            projects: nextProjects,
          }
        })
        supabase
          .from('process_instances')
          .insert(mapProcessInstanceToDb(finalInstance, organizationId))
          .then(({ error }) => {
            if (error) console.error('Projekt anlegen fehlgeschlagen:', error.message)
          })
        return finalInstance.id
      },

      activateProject(instanceId) {
        patchInstance(
          instanceId,
          (i) => activateInstance(i, data.roles),
          () => ({ kind: 'status_geaendert', text: 'Prozess gestartet' }),
          (resultInstance) => ({ kind: 'prozess_gestartet', instance: resultInstance }),
        )
      },

      pauseProject(instanceId) {
        mapInstance(instanceId, pauseInstance, () => ({ kind: 'status_geaendert', text: 'Prozess pausiert' }))
      },

      resumeProject(instanceId) {
        patchInstance(instanceId, (i) => resumeInstance(i, data.roles), () => ({
          kind: 'status_geaendert',
          text: 'Prozess fortgesetzt',
        }))
      },

      updateProjectMeta(instanceId, patch) {
        mapInstance(instanceId, (i) => ({ ...i, ...patch }))
      },

      finishStep(instanceId, nodeId, chosenEdgeId, delayReason) {
        const nodeName = data.instances.find((i) => i.id === instanceId)?.snapshot.nodes.find((n) => n.id === nodeId)?.name
        patchInstance(
          instanceId,
          (i) =>
            completeStep(i, nodeId, data.roles, chosenEdgeId, {
              completedByUserId: data.currentUserId,
              delayReason,
            }),
          () => ({ kind: 'schritt_erledigt', text: `Schritt „${nodeName ?? nodeId}" abgeschlossen`, nodeId }),
          (resultInstance) => {
            const node = resultInstance.snapshot.nodes.find((n) => n.id === nodeId)
            return node ? { kind: 'schritt_abgeschlossen', instance: resultInstance, node } : undefined
          },
        )
      },

      undoStep(instanceId, nodeId) {
        patchInstance(instanceId, (i) => reopenStep(i, nodeId, data.roles))
      },

      toggleCheck(instanceId, nodeId, itemId) {
        mapInstance(instanceId, (i) => toggleChecklistItem(i, nodeId, itemId))
      },

      reassignStep(instanceId, nodeId, userId) {
        const userName = data.users.find((u) => u.id === userId)?.name
        mapInstance(
          instanceId,
          (instance) => ({
            ...instance,
            steps: instance.steps.some((s) => s.nodeId === nodeId)
              ? instance.steps.map((s) => (s.nodeId === nodeId ? { ...s, assignedUserId: userId } : s))
              : [...instance.steps, { nodeId, checked: [], assignedUserId: userId }],
          }),
          () => ({ kind: 'status_geaendert', text: userName ? `Aufgabe an ${userName} übertragen` : 'Zuweisung aufgehoben', nodeId }),
        )
      },

      setSnapshotNodePriority(instanceId, nodeId, priority) {
        mapInstance(instanceId, (instance) => ({
          ...instance,
          snapshot: {
            ...instance.snapshot,
            nodes: instance.snapshot.nodes.map((n) => (n.id === nodeId ? { ...n, priority } : n)),
          },
        }))
      },

      async reportProblem(projectId, phaseId, input) {
        const template = data.templates.find((t) => t.id === 'tpl-maengel') ?? data.templates.find((t) => /mangel|mängel/i.test(t.name))
        if (!template) return undefined
        const { instance: created, notifications } = createInstance(
          template,
          {
            title: `Problem: ${input.description.slice(0, 60)}`,
            plannedEnd: input.dueDate || undefined,
            involvedRoleIds: input.roleId ? [input.roleId] : undefined,
          },
          data.roles,
          true,
        )
        const firstWorkNode = template.nodes.find((n) => n.kind !== 'start' && n.kind !== 'ende')
        const instance = firstWorkNode
          ? {
              ...created,
              snapshot: {
                ...created.snapshot,
                nodes: created.snapshot.nodes.map((n) => (n.id === firstWorkNode.id ? { ...n, priority: input.priority } : n)),
              },
              projectId,
              phaseId,
            }
          : { ...created, projectId, phaseId }

        const photoAttachment = input.photo ? await fileToAttachment(input.photo) : undefined
        const auto = runAutomationRules(data.automationRules, { kind: 'prozess_gestartet', instance })

        setData((prev) => {
          const nextProjects = applyProjectStatusUpdates(prev.projects, auto.projectStatusUpdates)
          nextProjects.forEach((p, i) => {
            if (p !== prev.projects[i]) schedulePersist('projects', p.id, mapProjectToDb(p))
          })
          return {
            ...prev,
            instances: [auto.instance, ...prev.instances],
            notifications: pushNotifications(prev, [...notifications, ...auto.notifications]),
            activity: [
              ...auto.activity,
              buildActivityEntry(projectId, 'mangel_gemeldet', input.description, {
                userId: prev.currentUserId,
                instanceId: instance.id,
              }),
              ...prev.activity,
            ],
            projects: nextProjects,
          }
        })

        if (photoAttachment) {
          const uploaded = { ...photoAttachment, uploadedAt: new Date().toISOString() }
          const withPhoto = { ...auto.instance, files: [...(auto.instance.files ?? []), uploaded] }
          setData((prev) => ({
            ...prev,
            instances: prev.instances.map((i) => (i.id === instance.id ? withPhoto : i)),
          }))
          supabase
            .from('process_instances')
            .insert(mapProcessInstanceToDb(withPhoto, organizationId))
            .then(({ error }) => {
              if (error) console.error('Problem melden fehlgeschlagen:', error.message)
            })
        } else {
          supabase
            .from('process_instances')
            .insert(mapProcessInstanceToDb(auto.instance, organizationId))
            .then(({ error }) => {
              if (error) console.error('Problem melden fehlgeschlagen:', error.message)
            })
        }

        return instance.id
      },

      startWork(instanceId, nodeId) {
        mapInstance(instanceId, (i) => startWork(i, nodeId))
      },

      stopWork(instanceId, nodeId) {
        mapInstance(instanceId, (i) => stopWork(i, nodeId))
      },

      async addStepUpload(instanceId, nodeId, files) {
        const uploads = await Promise.all([...files].map(fileToAttachment))
        mapInstance(instanceId, (instance) => {
          const state = instance.steps.find((s) => s.nodeId === nodeId)
          const nextUploads = [...(state?.uploads ?? []), ...uploads]
          const steps = state
            ? instance.steps.map((s) => (s.nodeId === nodeId ? { ...s, uploads: nextUploads } : s))
            : [...instance.steps, { nodeId, checked: [], uploads: nextUploads }]
          return { ...instance, steps }
        })
      },

      removeStepUpload(instanceId, nodeId, attachmentId) {
        mapInstance(instanceId, (instance) => ({
          ...instance,
          steps: instance.steps.map((s) =>
            s.nodeId === nodeId ? { ...s, uploads: (s.uploads ?? []).filter((u) => u.id !== attachmentId) } : s,
          ),
        }))
      },

      linkStepFile(instanceId, nodeId, fileId) {
        mapInstance(instanceId, (i) => linkProjectFile(i, nodeId, fileId))
      },

      unlinkStepFile(instanceId, nodeId, fileId) {
        mapInstance(instanceId, (i) => unlinkProjectFile(i, nodeId, fileId))
      },

      approveStep(instanceId, nodeId, roleId) {
        const roleName = data.roles.find((r) => r.id === roleId)?.name
        mapInstance(
          instanceId,
          (instance) => ({
            ...instance,
            steps: instance.steps.map((s) => (s.nodeId === nodeId ? { ...s, approvedByRoleId: roleId } : s)),
          }),
          () => ({ kind: 'freigabe_erteilt', text: `Freigabe erteilt${roleName ? ` durch ${roleName}` : ''}`, nodeId }),
        )
      },

      setStepComment(instanceId, nodeId, comment) {
        mapInstance(instanceId, (instance) => ({
          ...instance,
          steps: instance.steps.some((s) => s.nodeId === nodeId)
            ? instance.steps.map((s) => (s.nodeId === nodeId ? { ...s, comment } : s))
            : [...instance.steps, { nodeId, checked: [], comment }],
        }))
      },

      async addProjectFiles(instanceId, files) {
        const added = await Promise.all(
          [...files].map(async (file) => {
            const att = await fileToAttachment(file)
            return { ...att, uploadedAt: new Date().toISOString() }
          }),
        )
        mapInstance(
          instanceId,
          (instance) => ({ ...instance, files: [...(instance.files ?? []), ...added] }),
          () => ({ kind: 'datei_hinzugefuegt', text: `${added.length} Datei(en) hinzugefügt: ${added.map((f) => f.name).join(', ')}` }),
        )
      },

      removeProjectFile(instanceId, fileId) {
        const fileName = data.instances.find((i) => i.id === instanceId)?.files?.find((f) => f.id === fileId)?.name
        mapInstance(
          instanceId,
          (instance) => ({
            ...instance,
            files: (instance.files ?? []).filter((f) => f.id !== fileId),
            // Verweise aus Schritten mit entfernen, sonst zeigen sie ins Leere.
            steps: instance.steps.map((s) => ({
              ...s,
              linkedFileIds: s.linkedFileIds?.filter((id) => id !== fileId),
            })),
          }),
          () => ({ kind: 'datei_entfernt', text: `Datei entfernt: ${fileName ?? fileId}` }),
        )
      },

      cancelInstance(instanceId) {
        mapInstance(
          instanceId,
          (i) => ({ ...i, status: 'abgebrochen', finishedAt: new Date().toISOString() }),
          () => ({ kind: 'status_geaendert', text: 'Prozess abgebrochen' }),
        )
      },

      deleteInstance(instanceId) {
        setData((prev) => ({
          ...prev,
          instances: prev.instances.filter((i) => i.id !== instanceId),
          notifications: prev.notifications.filter((n) => n.instanceId !== instanceId),
        }))
        supabase
          .from('process_instances')
          .delete()
          .eq('id', instanceId)
          .then(({ error }) => {
            if (error) console.error('Projekt löschen fehlgeschlagen:', error.message)
          })
      },

      markNotificationRead(id) {
        setData((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        }))
      },

      markAllNotificationsRead() {
        setData((prev) => ({ ...prev, notifications: prev.notifications.map((n) => ({ ...n, read: true })) }))
      },

      createProjectContainer(title, customerContactId, folderNote, projectTypeId) {
        const id = crypto.randomUUID()
        const now = new Date().toISOString()
        const projectType = projectTypeId ? data.projectTypes.find((t) => t.id === projectTypeId) : undefined

        // Standard-Phasen der Projektart übernehmen - mit frisch erzeugten IDs (wie
        // duplicateTemplates ID-Umschreibung), nie die Projektart-internen Platzhalter wiederverwenden.
        const phases: ProjectPhase[] = (projectType?.defaultPhases ?? [])
          .map((p) => ({ id: crypto.randomUUID(), name: p.name, order: p.order }))
          .sort((a, b) => a.order - b.order)

        let project: Project = {
          id,
          title,
          status: 'aktiv',
          customerContactId,
          folderNote,
          projectTypeId,
          phases,
          files: [],
          documents: [],
          externalGrants: [],
          createdAt: now,
          updatedAt: now,
        }

        // Automatisch zu startende Vorlagen: einzeln gelistete + alle aktiven Vorlagen der
        // gelisteten Prozessgruppen, dedupliziert. Phase bleibt bewusst unzugeordnet - landet in
        // der bestehenden "Noch keiner Phase zugeordnet"-Ansicht, kein aufgesetztes Zuordnungs-Raten.
        const groupTemplateIds = (projectType?.defaultProcessGroupIds ?? []).flatMap((gid) =>
          data.templates.filter((t) => t.processGroupId === gid && t.status === 'aktiv').map((t) => t.id),
        )
        const templateIdsToStart = [...new Set([...(projectType?.defaultTemplateIds ?? []), ...groupTemplateIds])]

        const startedInstances: ProcessInstance[] = []
        let allNotifications: AppNotification[] = []
        let allActivity: ProjectActivityEntry[] = []
        templateIdsToStart.forEach((templateId) => {
          const template = data.templates.find((t) => t.id === templateId && t.status === 'aktiv')
          if (!template) return
          const { instance: created, notifications } = createInstance(template, { title: template.name }, data.roles, true)
          const instance = { ...created, projectId: id }
          const auto = runAutomationRules(data.automationRules, { kind: 'prozess_gestartet', instance })
          startedInstances.push(auto.instance)
          allNotifications = [...allNotifications, ...notifications, ...auto.notifications]
          allActivity = [...auto.activity, ...allActivity]
          project = applyProjectStatusUpdates([project], auto.projectStatusUpdates)[0]
        })

        setData((prev) => ({
          ...prev,
          projects: [project, ...prev.projects],
          instances: [...startedInstances, ...prev.instances],
          notifications: pushNotifications(prev, allNotifications),
          activity: [
            ...allActivity,
            buildActivityEntry(id, 'projekt_angelegt', `Projekt „${title}" angelegt`, { userId: prev.currentUserId }),
            ...prev.activity,
          ],
        }))
        supabase
          .from('projects')
          .insert(mapProjectToDb(project, organizationId))
          .then(({ error }) => {
            if (error) console.error('Projekt anlegen fehlgeschlagen:', error.message)
          })
        if (startedInstances.length > 0) {
          supabase
            .from('process_instances')
            .insert(startedInstances.map((i) => mapProcessInstanceToDb(i, organizationId)))
            .then(({ error }) => {
              if (error) console.error('Automatisch gestartete Prozesse anlegen fehlgeschlagen:', error.message)
            })
        }
        return id
      },

      updateProjectContainer(id, patch) {
        patchProject(id, patch)
      },

      deleteProjectContainer(id) {
        // Instanzen-Kaskade (projectId/phaseId lösen) läuft über mapInstance, damit sie
        // mitpersistiert - ein reines setData würde hier (wie bei assignInstanceToPhase/
        // deletePhase unten) nur lokal sichtbar bleiben.
        data.instances.forEach((i) => {
          if (i.projectId === id) mapInstance(i.id, (instance) => ({ ...instance, projectId: undefined, phaseId: undefined }))
        })
        setData((prev) => ({
          ...prev,
          projects: prev.projects.filter((p) => p.id !== id),
          activity: prev.activity.filter((a) => a.projectId !== id),
        }))
        supabase
          .from('projects')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Projekt löschen fehlgeschlagen:', error.message)
          })
      },

      addPhase(projectId, name) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, { phases: [...project.phases, { id: createId('phase'), name, order: project.phases.length }] })
      },

      updatePhase(projectId, phaseId, patch) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, { phases: project.phases.map((ph) => (ph.id === phaseId ? { ...ph, ...patch } : ph)) })
      },

      deletePhase(projectId, phaseId) {
        const project = data.projects.find((p) => p.id === projectId)
        if (project) patchProject(projectId, { phases: project.phases.filter((ph) => ph.id !== phaseId) })
        data.instances.forEach((i) => {
          if (i.phaseId === phaseId) mapInstance(i.id, (instance) => ({ ...instance, phaseId: undefined }))
        })
      },

      assignInstanceToPhase(instanceId, projectId, phaseId) {
        const project = data.projects.find((p) => p.id === projectId)
        const phaseName = project?.phases.find((p) => p.id === phaseId)?.name
        mapInstance(
          instanceId,
          (instance) => ({ ...instance, projectId, phaseId }),
          () => (projectId && phaseName ? { kind: 'phase_gewechselt', text: `Phase gewechselt zu „${phaseName}"` } : undefined),
        )
      },

      addAdHocTask(task) {
        const id = crypto.randomUUID()
        const now = new Date().toISOString()
        const entry: AdHocTask = { ...task, id, status: 'offen', createdByUserId: data.currentUserId, createdAt: now, updatedAt: now }
        setData((prev) => ({ ...prev, adHocTasks: [entry, ...prev.adHocTasks] }))
        supabase
          .from('ad_hoc_tasks')
          .insert(mapAdHocTaskToDb(entry, organizationId))
          .then(({ error }) => {
            if (error) console.error('Aufgabe anlegen fehlgeschlagen:', error.message)
          })
        return id
      },

      updateAdHocTask(id, patch) {
        patchAdHocTask(id, patch)
      },

      completeAdHocTask(id) {
        patchAdHocTask(id, { status: 'erledigt', completedAt: new Date().toISOString() })
      },

      reopenAdHocTask(id) {
        patchAdHocTask(id, { status: 'offen', completedAt: undefined })
      },

      deleteAdHocTask(id) {
        setData((prev) => ({ ...prev, adHocTasks: prev.adHocTasks.filter((t) => t.id !== id) }))
        supabase
          .from('ad_hoc_tasks')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Aufgabe löschen fehlgeschlagen:', error.message)
          })
      },

      addComment(projectId, text, visibility, instanceId) {
        const clean = text.trim()
        if (!clean) return
        // Erwähnungen (Konzept "Benachrichtigungszentrale"): nur möglich, wenn der Kommentar
        // an einem konkreten Prozess hängt - AppNotification braucht ein Sprungziel.
        const mentioned = instanceId ? findMentionedUsers(clean, data.users) : []
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'kommentar', clean, { visibility, userId: prev.currentUserId, instanceId }),
            ...prev.activity,
          ],
          notifications: pushNotifications(
            prev,
            mentioned.map((u) => ({
              id: crypto.randomUUID(),
              instanceId: instanceId!,
              userId: u.id,
              trigger: 'erwaehnung' as const,
              text: `Erwähnt in einem Kommentar: „${clean.slice(0, 100)}"`,
              createdAt: new Date().toISOString(),
              read: false,
            })),
          ),
        }))
      },

      addChange(projectId, changeText, reason, requiresApproval, instanceId) {
        const clean = changeText.trim()
        if (!clean) return
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'aenderung', clean, {
              userId: prev.currentUserId,
              instanceId,
              visibility: 'intern',
            }),
            ...prev.activity,
          ].map((e, i) => (i === 0 ? { ...e, changeReason: reason.trim() || undefined, requiresApproval } : e)),
        }))
      },

      approveChange(projectId, entryId) {
        // "Nicht angemeldet" ist der Vorschau-/Admin-Modus dieser Demo (siehe usePermissions) -
        // eine Freigabe darf dort nicht spurlos verpuffen, nur weil niemand konkret angemeldet ist.
        setData((prev) => ({
          ...prev,
          activity: prev.activity.map((e) =>
            e.id === entryId && e.projectId === projectId ? { ...e, approvedByUserId: prev.currentUserId ?? 'system' } : e,
          ),
        }))
      },

      async addProjectContainerFiles(projectId, files) {
        const added = await Promise.all(
          [...files].map(async (file) => {
            const att = await fileToAttachment(file)
            return { ...att, uploadedAt: new Date().toISOString() }
          }),
        )
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, { files: [...(project.files ?? []), ...added] })
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'datei_hinzugefuegt', `${added.length} Datei(en) hinzugefügt: ${added.map((f) => f.name).join(', ')}`, {
              userId: prev.currentUserId,
            }),
            ...prev.activity,
          ],
        }))
      },

      removeProjectContainerFile(projectId, fileId) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        const fileName = project.files?.find((f) => f.id === fileId)?.name
        patchProject(projectId, { files: (project.files ?? []).filter((f) => f.id !== fileId) })
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'datei_entfernt', `Datei entfernt: ${fileName ?? fileId}`, { userId: prev.currentUserId }),
            ...prev.activity,
          ],
        }))
      },

      addProjectDocument(projectId, name, file, visibility) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return ''
        const docId = createId('doc')
        const version = { id: createId('ver'), label: 'v1', file, createdAt: new Date().toISOString(), createdByUserId: data.currentUserId }
        const doc: ProjectDocument = { id: docId, name, kind: file.kind, visibility, versions: [version] }
        patchProject(projectId, { documents: [...(project.documents ?? []), doc] })
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'dokument_version', `Dokument „${name}" angelegt (v1)`, { visibility, userId: prev.currentUserId }),
            ...prev.activity,
          ],
        }))
        return docId
      },

      addDocumentVersion(projectId, documentId, label, file, note) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        const version = { id: createId('ver'), label, file, createdAt: new Date().toISOString(), createdByUserId: data.currentUserId, note }
        patchProject(projectId, {
          documents: (project.documents ?? []).map((d) => (d.id === documentId ? { ...d, versions: [...d.versions, version] } : d)),
        })
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'dokument_version', `Neue Version „${label}" hinzugefügt${note ? `: ${note}` : ''}`, {
              userId: prev.currentUserId,
            }),
            ...prev.activity,
          ],
        }))
      },

      compareDocumentVersions(projectId, documentId, versionAId, versionBId) {
        const doc = data.projects.find((p) => p.id === projectId)?.documents?.find((d) => d.id === documentId)
        const versionA = doc?.versions.find((v) => v.id === versionAId)
        const versionB = doc?.versions.find((v) => v.id === versionBId)
        if (!versionA || !versionB) return
        const result = compareDocumentVersions(versionA, versionB)
        const comparison: DocumentComparison = {
          // Echte UUID statt createId('vergleich') seit Paket 6d: document_comparisons.id ist
          // eine Postgres-uuid-Spalte.
          id: crypto.randomUUID(),
          documentId,
          versionAId,
          versionBId,
          createdAt: new Date().toISOString(),
          ...result,
        }
        setData((prev) => ({
          ...prev,
          documentComparisons: [comparison, ...prev.documentComparisons],
          activity: [
            buildActivityEntry(projectId, 'dokument_vergleich', `Dokumente verglichen: „${versionA.label}" vs. „${versionB.label}"`, {
              userId: prev.currentUserId,
            }),
            ...prev.activity,
          ],
        }))
        supabase
          .from('document_comparisons')
          .insert(mapDocumentComparisonToDb(comparison, organizationId))
          .then(({ error }) => {
            if (error) console.error('Dokumentenvergleich speichern fehlgeschlagen:', error.message)
          })
      },

      sendProjectEmail(projectId, contactId, subject, body) {
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'email_gesendet', subject || body.slice(0, 80), {
              visibility: 'alle',
              userId: prev.currentUserId,
              contactId,
            }),
            ...prev.activity,
          ],
        }))
      },

      grantExternalAccess(projectId, contactId, externalRole, permissions) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return ''
        const id = createId('grant')
        const grant: ExternalGrant = {
          id,
          projectId,
          contactId,
          externalRole,
          permissions: { ...BASE_EXTERNAL_PERMISSIONS, ...permissions },
          extraVisibleNodeIds: [],
          createdAt: new Date().toISOString(),
        }
        const contactName = data.contacts.find((c) => c.id === contactId)?.name
        patchProject(projectId, { externalGrants: [...(project.externalGrants ?? []), grant] })
        setData((prev) => ({
          ...prev,
          activity: [
            buildActivityEntry(projectId, 'extern_freigegeben', `Extern freigegeben: ${contactName ?? 'Kontakt'}`, {
              userId: prev.currentUserId,
              contactId,
            }),
            ...prev.activity,
          ],
        }))
        return id
      },

      updateExternalGrant(projectId, grantId, patch) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, {
          externalGrants: (project.externalGrants ?? []).map((g) => (g.id === grantId ? { ...g, ...patch } : g)),
        })
      },

      revokeExternalGrant(projectId, grantId) {
        const project = data.projects.find((p) => p.id === projectId)
        if (!project) return
        patchProject(projectId, { externalGrants: (project.externalGrants ?? []).filter((g) => g.id !== grantId) })
      },

      addEscalationRule(rule) {
        supabase
          .from('escalation_rules')
          .insert(mapEscalationRuleToDb(rule, organizationId))
          .then(({ error }) => {
            if (error) console.error('Eskalationsregel anlegen fehlgeschlagen:', error.message)
          })
      },

      updateEscalationRule(id, patch) {
        supabase
          .from('escalation_rules')
          .update(mapEscalationRuleToDb(patch))
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Eskalationsregel speichern fehlgeschlagen:', error.message)
          })
      },

      deleteEscalationRule(id) {
        supabase
          .from('escalation_rules')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Eskalationsregel löschen fehlgeschlagen:', error.message)
          })
      },

      addAutomationRule(rule) {
        supabase
          .from('automation_rules')
          .insert(mapAutomationRuleToDb({ ...rule, createdAt: new Date().toISOString() }, organizationId))
          .then(({ error }) => {
            if (error) console.error('Automatisierungsregel anlegen fehlgeschlagen:', error.message)
          })
      },

      updateAutomationRule(id, patch) {
        supabase
          .from('automation_rules')
          .update(mapAutomationRuleToDb(patch))
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Automatisierungsregel speichern fehlgeschlagen:', error.message)
          })
      },

      deleteAutomationRule(id) {
        supabase
          .from('automation_rules')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (error) console.error('Automatisierungsregel löschen fehlgeschlagen:', error.message)
          })
      },

      organization,
    }
  }, [data, patchTemplate, patchProject, patchAdHocTask, schedulePersist, organizationId, organization])

  if (
    !orgDataLoaded ||
    !contentDataLoaded ||
    !instancesLoaded ||
    !projectsLoaded ||
    !adHocTasksLoaded ||
    !rulesLoaded ||
    !activityLoaded
  ) {
    return <div className="flex h-full items-center justify-center text-sm text-ink-faint">Wird geladen …</div>
  }

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

export function useAppStore(): AppStore {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useAppStore muss innerhalb von AppStoreProvider verwendet werden')
  return store
}
