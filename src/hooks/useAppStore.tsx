import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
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
  Priority,
  Project,
  Risk,
  ProjectActivityEntry,
  ProjectDocument,
  ProjectFile,
  ProjectPhase,
  ActivityVisibility,
  ProcessEdge,
  ProcessInstance,
  ImprovementSuggestion,
  ProcessNode,
  ProcessTemplate,
  QualificationType,
  Role,
  Team,
  TemplateVersionSnapshot,
  User,
  UserQualification,
} from '../types/process'
import { bootstrapData, loadData, saveData } from '../lib/storage'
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

/**
 * Wertet das Wenn-Dann-Regelwerk für ein Ereignis aus und liefert, was zu tun ist - reine
 * Funktion ohne `setData`, damit sie sowohl beim Abschließen eines Schritts als auch beim
 * Nachrechnen überfälliger Aufgaben (Mount-Effekt) gleich verwendet werden kann.
 */
function runAutomationRules(
  automationRules: AutomationRule[],
  event: AutomationEvent,
): { instance: ProcessInstance; notifications: AppNotification[]; activity: ProjectActivityEntry[] } {
  let instance = event.instance
  const notifications: AppNotification[] = []
  const activity: ProjectActivityEntry[] = []
  const now = new Date().toISOString()

  matchingRules(event, automationRules).forEach((rule) => {
    rule.actions.forEach((action) => {
      if (action.kind === 'benachrichtigen' && action.roleId) {
        notifications.push({
          id: createId('notif'),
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
    })
  })

  return { instance, notifications, activity }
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

  // Rollen, Benutzer, Systeme
  addRole: (role: Omit<Role, 'id'>) => void
  updateRole: (id: string, patch: Partial<Role>) => void
  deleteRole: (id: string) => void
  addSystem: (name: string) => void
  addUser: (user: Omit<User, 'id'>) => void
  updateUser: (id: string, patch: Partial<User>) => void
  deleteUser: (id: string) => void
  setCurrentUser: (id: string | undefined) => void

  // Teams/Abteilungen (Konzept "Teams/Abteilungen")
  addTeam: (team: Omit<Team, 'id'>) => void
  updateTeam: (id: string, patch: Partial<Team>) => void
  deleteTeam: (id: string) => void

  // Qualifikationsmanagement (Konzept "Qualifikationsmanagement")
  addQualificationType: (type: Omit<QualificationType, 'id'>) => void
  updateQualificationType: (id: string, patch: Partial<QualificationType>) => void
  deleteQualificationType: (id: string) => void
  addUserQualification: (userId: string, qualification: Omit<UserQualification, 'id'>) => void
  updateUserQualification: (userId: string, qualificationId: string, patch: Partial<UserQualification>) => void
  deleteUserQualification: (userId: string, qualificationId: string) => void

  // Kontakte
  addContact: (contact: Omit<Contact, 'id'>) => string
  updateContact: (id: string, patch: Partial<Contact>) => void
  deleteContact: (id: string) => void

  // Checklisten-Bibliothek
  addChecklistTemplate: (name: string) => string
  updateChecklistTemplate: (id: string, patch: Partial<ChecklistTemplate>) => void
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
  createProjectContainer: (title: string, customerContactId?: string) => string
  updateProjectContainer: (id: string, patch: Partial<Project>) => void
  deleteProjectContainer: (id: string) => void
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

  resetDemo: () => void
}

const StoreContext = createContext<AppStore | null>(null)

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(() => loadData())
  const synced = useRef(false)

  // Beim ersten Rendern einmal nachrechnen: abgelaufene Wartezeiten und inzwischen
  // überfällige Aufgaben werden so beim Öffnen der App sichtbar.
  useEffect(() => {
    if (synced.current) return
    synced.current = true
    setData((prev) => {
      const { instances, notifications } = resyncAll(prev.instances, prev.roles)

      // Wenn-Dann-Regelwerk: jede neu erkannte Überfälligkeit ist ein möglicher Trigger - per
      // Vorher/Nachher-Vergleich erkannt statt über die (nur bei konfigurierter Benachrichtigungsregel
      // entstehenden) `notifications`, sonst würden Schritte ohne eigene Regel nie automatisiert.
      let finalInstances = instances
      const autoNotifications: AppNotification[] = []
      let autoActivity: ProjectActivityEntry[] = prev.activity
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
        })
      })

      const allNotifications = [...notifications, ...autoNotifications]
      if (allNotifications.length === 0 && finalInstances === instances) return { ...prev, instances: finalInstances }
      return { ...prev, instances: finalInstances, notifications: [...allNotifications, ...prev.notifications], activity: autoActivity }
    })
  }, [])

  useEffect(() => {
    saveData(data)
  }, [data])

  const patchTemplate = useCallback((id: string, patch: Partial<ProcessTemplate>) => {
    setData((prev) => ({
      ...prev,
      templates: prev.templates.map((t) =>
        t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t,
      ),
    }))
  }, [])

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

    /** Wendet eine Engine-Funktion auf eine Instanz an und schreibt Ergebnis + Meldungen zurück. */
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
        return {
          ...prev,
          instances: prev.instances.map((i) => (i.id === instanceId ? finalInstance : i)),
          notifications: pushNotifications(prev, [...result.notifications, ...(auto?.notifications ?? [])]),
          activity: [...(auto?.activity ?? []), ...appendActivity(prev, result.instance, activity?.(result.instance))],
        }
      })
    }

    /** Für Engine-Funktionen ohne Benachrichtigungen (reine State-Transformation). */
    const mapInstance = (
      instanceId: string,
      fn: (instance: ProcessInstance) => ProcessInstance,
      activity?: (result: ProcessInstance) => ActivityDraft | undefined,
    ) => {
      setData((prev) => {
        const target = prev.instances.find((i) => i.id === instanceId)
        if (!target) return prev
        const result = fn(target)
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
        const id = createId('tpl')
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
          createdAt: now,
          updatedAt: now,
        }
        setData((prev) => ({ ...prev, templates: [template, ...prev.templates] }))
        return id
      },

      updateTemplate: patchTemplate,

      duplicateTemplate(id) {
        const source = data.templates.find((t) => t.id === id)
        if (!source) return undefined
        const newId = createId('tpl')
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
        return newId
      },

      deleteTemplate(id) {
        setData((prev) => ({ ...prev, templates: prev.templates.filter((t) => t.id !== id) }))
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
        const newId = createId('tpl')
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
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) => {
            if (t.id !== templateId) return t
            if ((t.readAcknowledgments ?? []).some((a) => a.userId === userId)) return t
            return {
              ...t,
              readAcknowledgments: [...(t.readAcknowledgments ?? []), { userId, acknowledgedAt: new Date().toISOString() }],
            }
          }),
        }))
      },

      addSuggestion(templateId, suggestion) {
        const entry: ImprovementSuggestion = { ...suggestion, id: createId('vorschlag'), createdAt: new Date().toISOString(), status: 'offen' }
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) => (t.id === templateId ? { ...t, suggestions: [...(t.suggestions ?? []), entry] } : t)),
        }))
      },

      updateSuggestion(templateId, suggestionId, patch) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? { ...t, suggestions: (t.suggestions ?? []).map((s) => (s.id === suggestionId ? { ...s, ...patch } : s)) }
              : t,
          ),
        }))
      },

      deleteSuggestion(templateId, suggestionId) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId ? { ...t, suggestions: (t.suggestions ?? []).filter((s) => s.id !== suggestionId) } : t,
          ),
        }))
      },

      addTemplateRisk(templateId, risk) {
        const now = new Date().toISOString()
        const entry: Risk = { ...risk, id: createId('risiko'), createdAt: now, updatedAt: now }
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) => (t.id === templateId ? { ...t, risks: [...(t.risks ?? []), entry] } : t)),
        }))
      },

      updateTemplateRisk(templateId, riskId, patch) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? { ...t, risks: (t.risks ?? []).map((r) => (r.id === riskId ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)) }
              : t,
          ),
        }))
      },

      deleteTemplateRisk(templateId, riskId) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) => (t.id === templateId ? { ...t, risks: (t.risks ?? []).filter((r) => r.id !== riskId) } : t)),
        }))
      },

      addProjectRisk(projectId, risk) {
        const now = new Date().toISOString()
        const entry: Risk = { ...risk, id: createId('risiko'), createdAt: now, updatedAt: now }
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) => (p.id === projectId ? { ...p, risks: [...(p.risks ?? []), entry] } : p)),
        }))
      },

      updateProjectRisk(projectId, riskId, patch) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? { ...p, risks: (p.risks ?? []).map((r) => (r.id === riskId ? { ...r, ...patch, updatedAt: new Date().toISOString() } : r)) }
              : p,
          ),
        }))
      },

      deleteProjectRisk(projectId, riskId) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) => (p.id === projectId ? { ...p, risks: (p.risks ?? []).filter((r) => r.id !== riskId) } : p)),
        }))
      },

      addNode(templateId, node) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? { ...t, nodes: [...t.nodes, node], updatedAt: new Date().toISOString() }
              : t,
          ),
        }))
      },

      updateNode(templateId, nodeId, patch) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? {
                  ...t,
                  nodes: t.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
                  updatedAt: new Date().toISOString(),
                }
              : t,
          ),
        }))
      },

      deleteNode(templateId, nodeId) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? {
                  ...t,
                  nodes: t.nodes.filter((n) => n.id !== nodeId),
                  // Kanten mitlöschen, sonst blieben Verbindungen ins Leere zurück.
                  edges: t.edges.filter((e) => e.from !== nodeId && e.to !== nodeId),
                  updatedAt: new Date().toISOString(),
                }
              : t,
          ),
        }))
      },

      addEdge(templateId, from, to, label) {
        if (from === to) return
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) => {
            if (t.id !== templateId) return t
            // Doppelte Verbindungen zwischen denselben zwei Schritten vermeiden.
            if (t.edges.some((e) => e.from === from && e.to === to)) return t
            return {
              ...t,
              edges: [...t.edges, { id: createId('edge'), from, to, label }],
              updatedAt: new Date().toISOString(),
            }
          }),
        }))
      },

      updateEdge(templateId, edgeId, patch) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? {
                  ...t,
                  edges: t.edges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e)),
                  updatedAt: new Date().toISOString(),
                }
              : t,
          ),
        }))
      },

      deleteEdge(templateId, edgeId) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === templateId
              ? { ...t, edges: t.edges.filter((e) => e.id !== edgeId), updatedAt: new Date().toISOString() }
              : t,
          ),
        }))
      },

      reassignEdgeEndpoint(templateId, edgeId, end, nodeId) {
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) => {
            if (t.id !== templateId) return t
            const edge = t.edges.find((e) => e.id === edgeId)
            if (!edge) return t
            const other = end === 'from' ? edge.to : edge.from
            // Kein Selbstbezug und keine Dopplung einer bereits vorhandenen Verbindung.
            if (nodeId === other) return t
            const wouldDuplicate = t.edges.some(
              (e) =>
                e.id !== edgeId &&
                e.from === (end === 'from' ? nodeId : edge.from) &&
                e.to === (end === 'to' ? nodeId : edge.to),
            )
            if (wouldDuplicate) return t
            return {
              ...t,
              edges: t.edges.map((e) => (e.id === edgeId ? { ...e, [end]: nodeId } : e)),
              updatedAt: new Date().toISOString(),
            }
          }),
        }))
      },

      addRole(role) {
        setData((prev) => ({ ...prev, roles: [...prev.roles, { ...role, id: createId('rolle') }] }))
      },

      updateRole(id, patch) {
        setData((prev) => ({
          ...prev,
          roles: prev.roles.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }))
      },

      deleteRole(id) {
        setData((prev) => ({
          ...prev,
          roles: prev.roles.filter((r) => r.id !== id),
          users: prev.users.map((u) => ({ ...u, roleIds: u.roleIds.filter((r) => r !== id) })),
          instances: prev.instances.map((i) => ({
            ...i,
            involvedRoleIds: i.involvedRoleIds?.filter((r) => r !== id),
          })),
          // Zuweisungen in Vorlagen mit entfernen, damit keine toten Rollen-IDs bleiben.
          templates: prev.templates.map((t) => ({
            ...t,
            mainRoleId: t.mainRoleId === id ? undefined : t.mainRoleId,
            nodes: t.nodes.map((n) => ({
              ...n,
              roleId: n.roleId === id ? undefined : n.roleId,
              notify: n.notify.filter((x) => x.roleId !== id),
              completionRequirements: n.completionRequirements?.map((r) =>
                r.approverRoleId === id ? { ...r, approverRoleId: undefined } : r,
              ),
            })),
          })),
        }))
      },

      addSystem(name) {
        const clean = name.trim()
        if (!clean) return
        setData((prev) =>
          prev.systems.includes(clean) ? prev : { ...prev, systems: [...prev.systems, clean].sort() },
        )
      },

      addUser(user) {
        setData((prev) => ({ ...prev, users: [...prev.users, { ...user, id: createId('user') }] }))
      },

      updateUser(id, patch) {
        setData((prev) => ({ ...prev, users: prev.users.map((u) => (u.id === id ? { ...u, ...patch } : u)) }))
      },

      deleteUser(id) {
        setData((prev) => ({
          ...prev,
          users: prev.users.filter((u) => u.id !== id),
          currentUserId: prev.currentUserId === id ? undefined : prev.currentUserId,
        }))
      },

      setCurrentUser(id) {
        setData((prev) => ({ ...prev, currentUserId: id }))
      },

      addTeam(team) {
        setData((prev) => ({ ...prev, teams: [...prev.teams, { ...team, id: createId('team') }] }))
      },

      updateTeam(id, patch) {
        setData((prev) => ({ ...prev, teams: prev.teams.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
      },

      deleteTeam(id) {
        setData((prev) => ({
          ...prev,
          teams: prev.teams.filter((t) => t.id !== id),
          users: prev.users.map((u) => (u.teamId === id ? { ...u, teamId: undefined } : u)),
        }))
      },

      addQualificationType(type) {
        setData((prev) => ({ ...prev, qualificationTypes: [...prev.qualificationTypes, { ...type, id: createId('qual') }] }))
      },

      updateQualificationType(id, patch) {
        setData((prev) => ({
          ...prev,
          qualificationTypes: prev.qualificationTypes.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }))
      },

      deleteQualificationType(id) {
        setData((prev) => ({
          ...prev,
          qualificationTypes: prev.qualificationTypes.filter((t) => t.id !== id),
          users: prev.users.map((u) => ({
            ...u,
            qualifications: u.qualifications?.filter((q) => q.qualificationTypeId !== id),
          })),
          templates: prev.templates.map((t) => ({
            ...t,
            nodes: t.nodes.map((n) => ({
              ...n,
              requiredQualificationTypeIds: n.requiredQualificationTypeIds?.filter((qid) => qid !== id),
            })),
          })),
        }))
      },

      addUserQualification(userId, qualification) {
        const entry: UserQualification = { ...qualification, id: createId('nachweis') }
        setData((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === userId ? { ...u, qualifications: [...(u.qualifications ?? []), entry] } : u)),
        }))
      },

      updateUserQualification(userId, qualificationId, patch) {
        setData((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId
              ? { ...u, qualifications: (u.qualifications ?? []).map((q) => (q.id === qualificationId ? { ...q, ...patch } : q)) }
              : u,
          ),
        }))
      },

      deleteUserQualification(userId, qualificationId) {
        setData((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId ? { ...u, qualifications: (u.qualifications ?? []).filter((q) => q.id !== qualificationId) } : u,
          ),
        }))
      },

      addContact(contact) {
        const id = createId('kontakt')
        setData((prev) => ({ ...prev, contacts: [...prev.contacts, { ...contact, id }] }))
        return id
      },

      updateContact(id, patch) {
        setData((prev) => ({ ...prev, contacts: prev.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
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
      },

      addChecklistTemplate(name) {
        const id = createId('checkliste')
        setData((prev) => ({
          ...prev,
          checklistTemplates: [
            ...prev.checklistTemplates,
            { id, name, items: [], version: 1, updatedAt: new Date().toISOString() },
          ],
        }))
        return id
      },

      updateChecklistTemplate(id, patch) {
        setData((prev) => ({
          ...prev,
          // Jede inhaltliche Änderung zählt als neue Version - Schritte, die verlinkt sind,
          // sehen dadurch (per Vergleich mit `checklistTemplateVersion`), dass es Neueres gibt.
          checklistTemplates: prev.checklistTemplates.map((c) =>
            c.id === id
              ? { ...c, ...patch, version: c.version + 1, updatedAt: new Date().toISOString() }
              : c,
          ),
        }))
      },

      deleteChecklistTemplate(id) {
        setData((prev) => ({
          ...prev,
          checklistTemplates: prev.checklistTemplates.filter((c) => c.id !== id),
          templates: prev.templates.map((t) => ({
            ...t,
            nodes: t.nodes.map((n) =>
              n.checklistTemplateId === id
                ? { ...n, checklistTemplateId: undefined, checklistTemplateVersion: undefined }
                : n,
            ),
          })),
        }))
      },

      applyChecklistTemplate(processTemplateId, nodeId, checklistTemplateId) {
        const lib = data.checklistTemplates.find((c) => c.id === checklistTemplateId)
        if (!lib) return
        // Frische Ids für die Kopie, damit Abhaken in verschiedenen Schritten nicht kollidiert.
        const checklist = lib.items.map((item) => ({ ...item, id: createId('chk') }))
        setData((prev) => ({
          ...prev,
          templates: prev.templates.map((t) =>
            t.id === processTemplateId
              ? {
                  ...t,
                  nodes: t.nodes.map((n) =>
                    n.id === nodeId
                      ? { ...n, checklist, checklistTemplateId, checklistTemplateVersion: lib.version }
                      : n,
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : t,
          ),
        }))
      },

      createProject(templateId, meta, activate) {
        const template = data.templates.find((t) => t.id === templateId)
        if (!template) return undefined
        const { instance, notifications } = createInstance(template, meta, data.roles, activate)
        const auto =
          instance.status === 'aktiv' ? runAutomationRules(data.automationRules, { kind: 'prozess_gestartet', instance }) : undefined
        const finalInstance = auto?.instance ?? instance
        setData((prev) => ({
          ...prev,
          instances: [finalInstance, ...prev.instances],
          notifications: pushNotifications(prev, [...notifications, ...(auto?.notifications ?? [])]),
          activity: [...(auto?.activity ?? []), ...prev.activity],
        }))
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

        setData((prev) => ({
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
        }))

        if (photoAttachment) {
          const uploaded = { ...photoAttachment, uploadedAt: new Date().toISOString() }
          setData((prev) => ({
            ...prev,
            instances: prev.instances.map((i) => (i.id === instance.id ? { ...i, files: [...(i.files ?? []), uploaded] } : i)),
          }))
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
        setData((prev) => ({
          ...prev,
          instances: prev.instances.map((instance) => {
            if (instance.id !== instanceId) return instance
            const state = instance.steps.find((s) => s.nodeId === nodeId)
            const nextUploads = [...(state?.uploads ?? []), ...uploads]
            const steps = state
              ? instance.steps.map((s) => (s.nodeId === nodeId ? { ...s, uploads: nextUploads } : s))
              : [...instance.steps, { nodeId, checked: [], uploads: nextUploads }]
            return { ...instance, steps }
          }),
        }))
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
        const target = data.instances.find((i) => i.id === instanceId)
        setData((prev) => ({
          ...prev,
          instances: prev.instances.map((i) =>
            i.id === instanceId ? { ...i, status: 'abgebrochen', finishedAt: new Date().toISOString() } : i,
          ),
          activity: target
            ? appendActivity(prev, { ...target, status: 'abgebrochen' }, { kind: 'status_geaendert', text: 'Prozess abgebrochen' })
            : prev.activity,
        }))
      },

      deleteInstance(instanceId) {
        setData((prev) => ({
          ...prev,
          instances: prev.instances.filter((i) => i.id !== instanceId),
          notifications: prev.notifications.filter((n) => n.instanceId !== instanceId),
        }))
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

      createProjectContainer(title, customerContactId) {
        const id = createId('projekt')
        const now = new Date().toISOString()
        const project: Project = {
          id,
          title,
          status: 'aktiv',
          customerContactId,
          phases: [],
          files: [],
          documents: [],
          externalGrants: [],
          createdAt: now,
          updatedAt: now,
        }
        setData((prev) => ({
          ...prev,
          projects: [project, ...prev.projects],
          activity: [buildActivityEntry(id, 'projekt_angelegt', `Projekt „${title}" angelegt`, { userId: prev.currentUserId }), ...prev.activity],
        }))
        return id
      },

      updateProjectContainer(id, patch) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p)),
        }))
      },

      deleteProjectContainer(id) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.filter((p) => p.id !== id),
          instances: prev.instances.map((i) => (i.projectId === id ? { ...i, projectId: undefined, phaseId: undefined } : i)),
          activity: prev.activity.filter((a) => a.projectId !== id),
        }))
      },

      addPhase(projectId, name) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? { ...p, phases: [...p.phases, { id: createId('phase'), name, order: p.phases.length }], updatedAt: new Date().toISOString() }
              : p,
          ),
        }))
      },

      updatePhase(projectId, phaseId, patch) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? { ...p, phases: p.phases.map((ph) => (ph.id === phaseId ? { ...ph, ...patch } : ph)), updatedAt: new Date().toISOString() }
              : p,
          ),
        }))
      },

      deletePhase(projectId, phaseId) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, phases: p.phases.filter((ph) => ph.id !== phaseId) } : p,
          ),
          instances: prev.instances.map((i) => (i.phaseId === phaseId ? { ...i, phaseId: undefined } : i)),
        }))
      },

      assignInstanceToPhase(instanceId, projectId, phaseId) {
        const project = data.projects.find((p) => p.id === projectId)
        const phaseName = project?.phases.find((p) => p.id === phaseId)?.name
        setData((prev) => ({
          ...prev,
          instances: prev.instances.map((i) => (i.id === instanceId ? { ...i, projectId, phaseId } : i)),
          activity:
            projectId && phaseName
              ? [
                  buildActivityEntry(projectId, 'phase_gewechselt', `Phase gewechselt zu „${phaseName}"`, {
                    userId: prev.currentUserId,
                    instanceId,
                  }),
                  ...prev.activity,
                ]
              : prev.activity,
        }))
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
              id: createId('notif'),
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
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) => (p.id === projectId ? { ...p, files: [...(p.files ?? []), ...added] } : p)),
          activity: [
            buildActivityEntry(projectId, 'datei_hinzugefuegt', `${added.length} Datei(en) hinzugefügt: ${added.map((f) => f.name).join(', ')}`, {
              userId: prev.currentUserId,
            }),
            ...prev.activity,
          ],
        }))
      },

      removeProjectContainerFile(projectId, fileId) {
        const fileName = data.projects.find((p) => p.id === projectId)?.files?.find((f) => f.id === fileId)?.name
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, files: (p.files ?? []).filter((f) => f.id !== fileId) } : p,
          ),
          activity: [
            buildActivityEntry(projectId, 'datei_entfernt', `Datei entfernt: ${fileName ?? fileId}`, { userId: prev.currentUserId }),
            ...prev.activity,
          ],
        }))
      },

      addProjectDocument(projectId, name, file, visibility) {
        const docId = createId('doc')
        const version = { id: createId('ver'), label: 'v1', file, createdAt: new Date().toISOString(), createdByUserId: data.currentUserId }
        const doc: ProjectDocument = { id: docId, name, kind: file.kind, visibility, versions: [version] }
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) => (p.id === projectId ? { ...p, documents: [...(p.documents ?? []), doc] } : p)),
          activity: [
            buildActivityEntry(projectId, 'dokument_version', `Dokument „${name}" angelegt (v1)`, { visibility, userId: prev.currentUserId }),
            ...prev.activity,
          ],
        }))
        return docId
      },

      addDocumentVersion(projectId, documentId, label, file, note) {
        const version = { id: createId('ver'), label, file, createdAt: new Date().toISOString(), createdByUserId: data.currentUserId, note }
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? {
                  ...p,
                  documents: (p.documents ?? []).map((d) => (d.id === documentId ? { ...d, versions: [...d.versions, version] } : d)),
                }
              : p,
          ),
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
          id: createId('vergleich'),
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
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) => (p.id === projectId ? { ...p, externalGrants: [...(p.externalGrants ?? []), grant] } : p)),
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
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId
              ? { ...p, externalGrants: (p.externalGrants ?? []).map((g) => (g.id === grantId ? { ...g, ...patch } : g)) }
              : p,
          ),
        }))
      },

      revokeExternalGrant(projectId, grantId) {
        setData((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === projectId ? { ...p, externalGrants: (p.externalGrants ?? []).filter((g) => g.id !== grantId) } : p,
          ),
        }))
      },

      addEscalationRule(rule) {
        setData((prev) => ({ ...prev, escalationRules: [...prev.escalationRules, { ...rule, id: createId('esk') }] }))
      },

      updateEscalationRule(id, patch) {
        setData((prev) => ({
          ...prev,
          escalationRules: prev.escalationRules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }))
      },

      deleteEscalationRule(id) {
        setData((prev) => ({ ...prev, escalationRules: prev.escalationRules.filter((r) => r.id !== id) }))
      },

      addAutomationRule(rule) {
        setData((prev) => ({
          ...prev,
          automationRules: [...prev.automationRules, { ...rule, id: createId('auto'), createdAt: new Date().toISOString() }],
        }))
      },

      updateAutomationRule(id, patch) {
        setData((prev) => ({
          ...prev,
          automationRules: prev.automationRules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
        }))
      },

      deleteAutomationRule(id) {
        setData((prev) => ({ ...prev, automationRules: prev.automationRules.filter((r) => r.id !== id) }))
      },

      resetDemo() {
        setData(bootstrapData())
      },
    }
  }, [data, patchTemplate])

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>
}

export function useAppStore(): AppStore {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useAppStore muss innerhalb von AppStoreProvider verwendet werden')
  return store
}
