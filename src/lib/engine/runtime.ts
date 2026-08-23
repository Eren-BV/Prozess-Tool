import type {
  AppNotification,
  DelayReason,
  ExternalParticipant,
  NotifyTrigger,
  ProcessInstance,
  ProcessNode,
  ProcessTemplate,
  Role,
  StepState,
  StepStatus,
} from '../../types/process'
import { incomingEdges, outgoingEdges, startNodes } from '../graph'
import { isAutomaticKind } from '../nodeKinds'
import { dueDateFrom } from '../format'

export interface StepView {
  node: ProcessNode
  state: StepState
  status: StepStatus
  /** Aktiv und Fälligkeit überschritten. */
  overdue: boolean
  /** Noch offene Vorgänger - die Erklärung, warum ein Schritt nicht startet. */
  waitingFor: ProcessNode[]
  /** Ein noch nicht gestarteter Vorgänger ist bereits überfällig (Konzept "Abhängigkeiten → Termine"). */
  atRisk: boolean
}

export interface InstanceView {
  steps: StepView[]
  byNodeId: Map<string, StepView>
  active: StepView[]
  overdue: StepView[]
  doneCount: number
  relevantCount: number
  /** Fortschritt 0..1; übersprungene Zweige zählen nicht als offene Arbeit. */
  progress: number
  finished: boolean
}

/**
 * Berechnet den Zustand aller Schritte neu, statt ihn inkrementell fortzuschreiben.
 *
 * Gespeichert wird nur, was tatsächlich passiert ist (abgeschlossen, gewählter Zweig).
 * Alles andere - aktiv, blockiert, übersprungen - ist abgeleitet. Das ist der Grund,
 * warum parallele Zweige, Zusammenführungen und Entscheidungen zusammen funktionieren,
 * ohne dass sich einzelne Statusübergänge gegenseitig widersprechen können.
 */
export function computeInstanceView(instance: ProcessInstance): InstanceView {
  const template = instance.snapshot
  const stateByNode = new Map(instance.steps.map((s) => [s.nodeId, s]))
  const nodeById = new Map(template.nodes.map((n) => [n.id, n]))
  const isCompleted = (id: string) => Boolean(stateByNode.get(id)?.completedAt)

  // Eine Kante ist tot, wenn die Quelle eine bereits getroffene Entscheidung ist und
  // ein anderer Zweig gewählt wurde. Solange die Entscheidung offen ist, bleiben alle
  // Zweige möglich - sonst würden Folgeschritte vorschnell als übersprungen gelten.
  const isDeadEdge = (edgeId: string, fromId: string): boolean => {
    if (nodeById.get(fromId)?.kind !== 'entscheidung') return false
    const chosen = stateByNode.get(fromId)?.chosenEdgeId
    return chosen !== undefined && chosen !== edgeId
  }

  // 1) Erreichbarkeit: Vorwärtssuche ab den Startknoten über lebende Kanten.
  const reachable = new Set<string>()
  const queue = startNodes(template).map((n) => n.id)
  while (queue.length > 0) {
    const id = queue.shift()!
    if (reachable.has(id)) continue
    reachable.add(id)
    outgoingEdges(template, id).forEach((e) => {
      if (!isDeadEdge(e.id, e.from) && !reachable.has(e.to)) queue.push(e.to)
    })
  }

  // 2) Status je Knoten aus Erreichbarkeit + erfüllten Vorgängern ableiten.
  const steps: StepView[] = template.nodes.map((node) => {
    const state = stateByNode.get(node.id) ?? { nodeId: node.id, checked: [] }

    if (!reachable.has(node.id)) {
      return { node, state, status: 'uebersprungen', overdue: false, waitingFor: [], atRisk: false }
    }
    if (state.completedAt) {
      return { node, state, status: 'erledigt', overdue: false, waitingFor: [], atRisk: false }
    }

    // Nur Kanten aus erreichbaren Zweigen zählen. Dadurch wirkt eine Zusammenführung
    // nach einer Entscheidung als "einer reicht", nach einer Aufspaltung dagegen als
    // "alle müssen fertig sein" - ohne dass der Nutzer den Join-Typ einstellen muss.
    const live = incomingEdges(template, node.id).filter((e) => reachable.has(e.from) && !isDeadEdge(e.id, e.from))
    const unsatisfied = live.filter((e) => !isCompleted(e.from))

    if (live.length === 0 || unsatisfied.length === 0) {
      const overdue = Boolean(state.dueAt && new Date(state.dueAt).getTime() < Date.now())
      return { node, state, status: 'aktiv', overdue, waitingFor: [], atRisk: false }
    }

    const waitingFor = unsatisfied
      .map((e) => nodeById.get(e.from))
      .filter((n): n is ProcessNode => n !== undefined)

    // "Blockiert" heißt: es hängt an einem externen Ereignis, nicht nur an der Reihenfolge.
    const externallyBlocked = waitingFor.some((n) => n.kind === 'warten' && n.wait?.kind === 'ereignis')
    return { node, state, status: externallyBlocked ? 'blockiert' : 'offen', overdue: false, waitingFor, atRisk: false }
  })

  // Abhängigkeits-Risiko (Konzept "Abhängigkeiten → Termine"): ein noch nicht gestarteter
  // Schritt gilt als "gefährdet", wenn einer seiner Vorgänger bereits überfällig ist - der
  // eigene Start verschiebt sich dadurch zwangsläufig mit.
  const overdueNodeIds = new Set(steps.filter((s) => s.overdue).map((s) => s.node.id))
  steps.forEach((s) => {
    if (s.waitingFor.length > 0) s.atRisk = s.waitingFor.some((pred) => overdueNodeIds.has(pred.id))
  })

  const byNodeId = new Map(steps.map((s) => [s.node.id, s]))
  const relevant = steps.filter((s) => s.status !== 'uebersprungen')
  const doneCount = relevant.filter((s) => s.status === 'erledigt').length

  return {
    steps,
    byNodeId,
    active: steps.filter((s) => s.status === 'aktiv'),
    overdue: steps.filter((s) => s.overdue),
    doneCount,
    relevantCount: relevant.length,
    progress: relevant.length === 0 ? 0 : doneCount / relevant.length,
    finished: steps.every((s) => s.status === 'erledigt' || s.status === 'uebersprungen'),
  }
}

export interface SyncResult {
  instance: ProcessInstance
  notifications: AppNotification[]
}

/**
 * Bringt eine Instanz auf Stand: aktiviert startbare Schritte, stempelt Fälligkeiten,
 * lässt automatische Schritte durchlaufen und erzeugt Benachrichtigungen.
 *
 * Läuft als Fixpunkt-Schleife, weil ein automatisch abgeschlossener Schritt direkt den
 * nächsten aktivieren kann (Start -> Benachrichtigung -> Aufgabe in einem Durchgang).
 * Läuft NUR für aktive Projekte - geplante und pausierte Projekte bleiben unangetastet,
 * bis sie explizit gestartet/fortgesetzt werden (`activateInstance`/`resumeInstance`).
 */
export function syncInstance(instance: ProcessInstance, roles: Role[]): SyncResult {
  if (instance.status !== 'aktiv') return { instance, notifications: [] }

  let current = instance
  const notifications: AppNotification[] = []

  // Obergrenze gegen Endlosschleifen bei zyklischen Prozessen mit automatischen Knoten.
  for (let guard = 0; guard < 200; guard++) {
    const view = computeInstanceView(current)
    let changed = false

    for (const step of view.active) {
      const state = getState(current, step.node.id)

      // a) Erstmalige Aktivierung: Fälligkeit setzen und Zuständige informieren.
      if (!state.activatedAt) {
        const activatedAt = new Date()
        const dueAt = computeDueAt(step.node, activatedAt)
        current = patchStep(current, step.node.id, {
          activatedAt: activatedAt.toISOString(),
          dueAt: dueAt?.toISOString(),
        })
        notifications.push(...buildNotifications(current, step.node, 'start', roles))
        changed = true
        continue
      }

      // b) Automatische Schritte (Start, Benachrichtigung) laufen ohne Zutun durch.
      if (isAutomaticKind(step.node.kind)) {
        current = completeInternal(current, step.node.id)
        notifications.push(...buildNotifications(current, step.node, 'abschluss', roles))
        changed = true
        continue
      }

      // c) Zeitbasierte Wartepunkte lösen sich selbst auf, sobald die Frist um ist.
      if (
        step.node.kind === 'warten' &&
        step.node.wait?.kind === 'dauer' &&
        state.dueAt &&
        new Date(state.dueAt).getTime() <= Date.now()
      ) {
        current = completeInternal(current, step.node.id)
        changed = true
        continue
      }

      // d) Überfälligkeit genau einmal melden - der Zeitstempel verhindert, dass bei
      //    jedem Neuberechnen erneut dieselbe Meldung entsteht.
      if (step.overdue && !state.overdueNotifiedAt) {
        current = patchStep(current, step.node.id, { overdueNotifiedAt: new Date().toISOString() })
        notifications.push(...buildNotifications(current, step.node, 'ueberfaellig', roles))
        changed = true
      }
    }

    if (!changed) break
  }

  const finalView = computeInstanceView(current)
  if (finalView.finished && current.status === 'aktiv') {
    current = { ...current, status: 'abgeschlossen', finishedAt: new Date().toISOString() }
  }

  return { instance: current, notifications }
}

export interface CompleteStepMeta {
  completedByUserId?: string
  delayReason?: DelayReason
}

/** Schließt einen Schritt ab. Bei Entscheidungen kommt der gewählte Zweig mit. */
export function completeStep(
  instance: ProcessInstance,
  nodeId: string,
  roles: Role[],
  chosenEdgeId?: string,
  meta?: CompleteStepMeta,
): SyncResult {
  const node = instance.snapshot.nodes.find((n) => n.id === nodeId)
  if (!node) return { instance, notifications: [] }

  const completed = completeInternal(instance, nodeId, chosenEdgeId, meta)
  const notifications = buildNotifications(completed, node, 'abschluss', roles)
  const synced = syncInstance(completed, roles)
  return { instance: synced.instance, notifications: [...notifications, ...synced.notifications] }
}

/** Macht einen Abschluss rückgängig - Folgeschritte fallen dadurch automatisch zurück. */
export function reopenStep(instance: ProcessInstance, nodeId: string, roles: Role[]): SyncResult {
  const cleared = patchStep(instance, nodeId, {
    completedAt: undefined,
    chosenEdgeId: undefined,
    overdueNotifiedAt: undefined,
    completedByUserId: undefined,
  })
  return syncInstance({ ...cleared, status: 'aktiv', finishedAt: undefined }, roles)
}

/** Löst einen auf ein Ereignis wartenden Punkt manuell aus ("Freigabe ist da"). */
export function resolveWait(instance: ProcessInstance, nodeId: string, roles: Role[]): SyncResult {
  return completeStep(instance, nodeId, roles)
}

export function toggleChecklistItem(instance: ProcessInstance, nodeId: string, itemId: string): ProcessInstance {
  const state = getState(instance, nodeId)
  const checked = state.checked.includes(itemId)
    ? state.checked.filter((c) => c !== itemId)
    : [...state.checked, itemId]
  return patchStep(instance, nodeId, { checked })
}

/**
 * Was noch fehlt, bevor ein Schritt abgeschlossen werden darf: offene Pflichtpunkte der
 * Checkliste UND zusätzliche Nachweise (Konzept "Pflichtnachweis für Prozessschritte").
 */
export function openRequiredItems(node: ProcessNode, state: StepState): string[] {
  const missing = node.checklist.filter((i) => i.required && !state.checked.includes(i.id)).map((i) => i.label)
  const provided = (state.uploads?.length ?? 0) + (state.linkedFileIds?.length ?? 0)

  for (const req of node.completionRequirements ?? []) {
    switch (req.kind) {
      case 'dokument':
        if (provided === 0) missing.push('Dokument erforderlich')
        break
      case 'foto':
        if (provided === 0) missing.push('Foto erforderlich')
        break
      case 'fotos': {
        const min = req.minCount ?? 2
        if (provided < min) missing.push(`Mindestens ${min} Fotos (${provided} vorhanden)`)
        break
      }
      case 'freigabe':
        if (!state.approvedByRoleId) missing.push('Freigabe erforderlich')
        break
      case 'kommentar':
        if (!state.comment?.trim()) missing.push('Kommentar erforderlich')
        break
    }
  }
  return missing
}

// --- Zeiterfassung (Start/Stop) --------------------------------------------------

/** Startet die aktive Bearbeitungszeit - wirkungslos, wenn bereits eine Uhr läuft. */
export function startWork(instance: ProcessInstance, nodeId: string): ProcessInstance {
  const state = getState(instance, nodeId)
  if (state.workStartedAt) return instance
  return patchStep(instance, nodeId, { workStartedAt: new Date().toISOString() })
}

/** Stoppt die Uhr und addiert die vergangene Zeit zur bisherigen Ist-Bearbeitungszeit. */
export function stopWork(instance: ProcessInstance, nodeId: string): ProcessInstance {
  const state = getState(instance, nodeId)
  if (!state.workStartedAt) return instance
  const elapsed = Math.max(0, (Date.now() - new Date(state.workStartedAt).getTime()) / 1000)
  return patchStep(instance, nodeId, {
    workStartedAt: undefined,
    workSeconds: Math.round((state.workSeconds ?? 0) + elapsed),
  })
}

// --- Projektdateien ---------------------------------------------------------------

/** Verknüpft eine vorhandene Projektdatei mit dem Nachweis eines Schrittes (keine Kopie). */
export function linkProjectFile(instance: ProcessInstance, nodeId: string, fileId: string): ProcessInstance {
  const state = getState(instance, nodeId)
  if (state.linkedFileIds?.includes(fileId)) return instance
  return patchStep(instance, nodeId, { linkedFileIds: [...(state.linkedFileIds ?? []), fileId] })
}

export function unlinkProjectFile(instance: ProcessInstance, nodeId: string, fileId: string): ProcessInstance {
  const state = getState(instance, nodeId)
  return patchStep(instance, nodeId, { linkedFileIds: (state.linkedFileIds ?? []).filter((id) => id !== fileId) })
}

// --- Projekt-Lebenszyklus (Konzept "Geplant · Aktiv · Pausiert · ...") -----------

export interface ProjectMeta {
  title: string
  plannedStart?: string
  plannedEnd?: string
  involvedRoleIds?: string[]
  participants?: ExternalParticipant[]
  folderNote?: string
}

/**
 * Legt ein Projekt aus einer Vorlage an. `activate: false` erzeugt es im Status
 * "geplant" - komplett mit allen Metadaten, aber ohne dass die Engine schon einen
 * Schritt aktiviert oder eine Benachrichtigung verschickt (Konzept §3 "Projekt
 * anlegen" vs. Start). `syncInstance` würde bei diesem Status ohnehin nichts tun, der
 * frühe Rücksprung hier spart nur die unnötige Berechnung.
 */
export function createInstance(
  template: ProcessTemplate,
  meta: ProjectMeta,
  roles: Role[],
  activate: boolean,
): SyncResult {
  const instance: ProcessInstance = {
    // Echte UUID statt createId('inst') seit Paket 6c: process_instances.id ist eine
    // Postgres-uuid-Spalte (siehe supabase/migrations) - createId()s Format wäre dort ungültig.
    id: crypto.randomUUID(),
    templateId: template.id,
    // Bewusst eine tiefe Kopie: spätere Änderungen an der Vorlage dürfen laufende
    // Projekte nicht rückwirkend umbauen (Konzept §17).
    snapshot: structuredClone(template),
    title: meta.title,
    status: activate ? 'aktiv' : 'geplant',
    startedAt: new Date().toISOString(),
    steps: template.nodes.map((n) => ({ nodeId: n.id, checked: [] })),
    plannedStart: meta.plannedStart,
    plannedEnd: meta.plannedEnd,
    involvedRoleIds: meta.involvedRoleIds,
    participants: meta.participants,
    folderNote: meta.folderNote,
    files: [],
  }
  if (!activate) return { instance, notifications: [] }
  return syncInstance(instance, roles)
}

export function activateInstance(instance: ProcessInstance, roles: Role[]): SyncResult {
  if (instance.status !== 'geplant') return { instance, notifications: [] }
  return syncInstance({ ...instance, status: 'aktiv' }, roles)
}

/** Friert die Ausführung ein: keine neuen Aktivierungen, Fristen, Benachrichtigungen. */
export function pauseInstance(instance: ProcessInstance): ProcessInstance {
  if (instance.status !== 'aktiv') return instance
  return { ...instance, status: 'pausiert' }
}

export function resumeInstance(instance: ProcessInstance, roles: Role[]): SyncResult {
  if (instance.status !== 'pausiert') return { instance, notifications: [] }
  return syncInstance({ ...instance, status: 'aktiv' }, roles)
}

// --- intern ---------------------------------------------------------------------

function getState(instance: ProcessInstance, nodeId: string): StepState {
  return instance.steps.find((s) => s.nodeId === nodeId) ?? { nodeId, checked: [] }
}

function patchStep(instance: ProcessInstance, nodeId: string, patch: Partial<StepState>): ProcessInstance {
  const exists = instance.steps.some((s) => s.nodeId === nodeId)
  const steps = exists
    ? instance.steps.map((s) => (s.nodeId === nodeId ? { ...s, ...patch } : s))
    : [...instance.steps, { nodeId, checked: [], ...patch }]
  return { ...instance, steps }
}

function completeInternal(
  instance: ProcessInstance,
  nodeId: string,
  chosenEdgeId?: string,
  meta?: CompleteStepMeta,
): ProcessInstance {
  const node = instance.snapshot.nodes.find((n) => n.id === nodeId)
  let chosen = chosenEdgeId
  // Entscheidung ohne explizite Wahl: erster Zweig als Vorgabe, damit ein Prozess in
  // der Demo nie ohne Rückmeldung stehen bleibt.
  if (node?.kind === 'entscheidung' && !chosen) {
    chosen = outgoingEdges(instance.snapshot, nodeId)[0]?.id
  }

  // Läuft noch eine Zeiterfassungs-Uhr, wird sie beim Abschließen automatisch gestoppt -
  // sonst bliebe "Ist-Bearbeitungszeit" für immer unvollständig.
  const state = getState(instance, nodeId)
  const withStoppedClock = state.workStartedAt ? stopWork(instance, nodeId) : instance

  return patchStep(withStoppedClock, nodeId, {
    completedAt: new Date().toISOString(),
    chosenEdgeId: chosen,
    completedByUserId: meta?.completedByUserId,
    delayReason: meta?.delayReason,
  })
}

function computeDueAt(node: ProcessNode, from: Date): Date | undefined {
  if (node.kind === 'warten' && node.wait?.kind === 'dauer' && node.wait.duration) {
    // Wartezeiten laufen in Kalenderzeit ("7 Tage warten"), nicht in Arbeitszeit.
    return dueDateFrom(from, node.wait.duration, true)
  }
  if (node.duration) return dueDateFrom(from, node.duration)
  return undefined
}

function buildNotifications(
  instance: ProcessInstance,
  node: ProcessNode,
  trigger: NotifyTrigger,
  roles: Role[],
): AppNotification[] {
  const roleName = (id: string | undefined) => roles.find((r) => r.id === id)?.name ?? 'Nicht zugewiesen'

  const targets = node.notify.filter((n) => n.trigger === trigger)
  // Beim Start bekommt zusätzlich immer der Verantwortliche seine Aufgabe (Konzept §9).
  if (trigger === 'start' && node.roleId && !targets.some((t) => t.roleId === node.roleId)) {
    targets.push({ roleId: node.roleId, trigger: 'start' })
  }

  return targets.map((target) => ({
    // Echte UUID statt createId('ntf') seit Paket 6d: notifications.id ist eine
    // Postgres-uuid-Spalte.
    id: crypto.randomUUID(),
    instanceId: instance.id,
    nodeId: node.id,
    roleId: target.roleId,
    trigger,
    text: notificationText(trigger, node.name, instance.title, roleName(target.roleId)),
    createdAt: new Date().toISOString(),
    read: false,
  }))
}

function notificationText(
  trigger: NotifyTrigger,
  nodeName: string,
  instanceTitle: string,
  roleName: string,
): string {
  switch (trigger) {
    case 'start':
      return `${roleName}: Sie sind jetzt für „${nodeName}“ zuständig (${instanceTitle}).`
    case 'abschluss':
      return `„${nodeName}“ wurde abgeschlossen (${instanceTitle}). Der nächste Schritt kann beginnen.`
    case 'ueberfaellig':
      return `„${nodeName}“ ist überfällig (${instanceTitle}).`
  }
}
