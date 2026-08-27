// Übersetzt zwischen den snake_case-Zeilen aus Supabase (supabase/migrations/*.sql) und den
// camelCase-Typen aus types/process.ts. Deckt alle vier Migrationsphasen ab: Phase 1
// (organizations/roles/teams/profiles), Phase 2 (contacts/checklist_templates/
// process_templates), Phase 3 (process_instances), Phase 4 (projects/project_activity/
// notifications/escalation_rules/automation_rules/document_comparisons/systems/
// qualification_types) - damit vollständig, kein Rest mehr in lib/storage.ts außer der
// App-Bootstrap-Logik selbst.

import type {
  AdHocTask,
  AppNotification,
  AutomationRule,
  Contact,
  ChecklistTemplate,
  DocumentComparison,
  EscalationRule,
  ProcessGroup,
  ProcessInstance,
  ProcessTemplate,
  Project,
  ProjectActivityEntry,
  ProjectType,
  QualificationType,
  Role,
  System,
  Team,
  User,
} from '../types/process'

export interface OrganizationRow {
  id: string
  name: string
  join_code: string
  created_at: string
}

export interface Organization {
  id: string
  name: string
  joinCode: string
}

export function mapOrganizationFromDb(row: OrganizationRow): Organization {
  return { id: row.id, name: row.name, joinCode: row.join_code }
}

export interface RoleRow {
  id: string
  organization_id: string
  name: string
  description: string | null
  color: string
  hourly_rate: number | null
  permissions: Role['permissions']
}

export function mapRoleFromDb(row: RoleRow): Role {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    color: row.color,
    hourlyRate: row.hourly_rate ?? undefined,
    permissions: row.permissions,
  }
}

export function mapRoleToDb(role: Partial<Role>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (organizationId !== undefined) out.organization_id = organizationId
  if (role.name !== undefined) out.name = role.name
  if (role.description !== undefined) out.description = role.description ?? null
  if (role.color !== undefined) out.color = role.color
  if (role.hourlyRate !== undefined) out.hourly_rate = role.hourlyRate ?? null
  if (role.permissions !== undefined) out.permissions = role.permissions
  return out
}

export interface TeamRow {
  id: string
  organization_id: string
  name: string
  description: string | null
  color: string
  lead_user_id: string | null
}

export function mapTeamFromDb(row: TeamRow): Team {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    color: row.color,
    leadUserId: row.lead_user_id ?? undefined,
  }
}

export function mapTeamToDb(team: Partial<Team>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (organizationId !== undefined) out.organization_id = organizationId
  if (team.name !== undefined) out.name = team.name
  if (team.description !== undefined) out.description = team.description ?? null
  if (team.color !== undefined) out.color = team.color
  if (team.leadUserId !== undefined) out.lead_user_id = team.leadUserId ?? null
  return out
}

export interface ProfileRow {
  id: string
  organization_id: string
  name: string
  email: string | null
  is_admin: boolean
  permission_overrides: User['permissionOverrides'] | null
  team_id: string | null
  absences: User['absences'] | null
  qualifications: User['qualifications'] | null
}

export interface UserRoleRow {
  user_id: string
  role_id: string
}

export function mapUserFromDb(row: ProfileRow, userRoleRows: UserRoleRow[]): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email ?? undefined,
    roleIds: userRoleRows.filter((ur) => ur.user_id === row.id).map((ur) => ur.role_id),
    isAdmin: row.is_admin || undefined,
    permissionOverrides: row.permission_overrides ?? undefined,
    teamId: row.team_id ?? undefined,
    absences: row.absences ?? undefined,
    qualifications: row.qualifications ?? undefined,
  }
}

/** Nur die profiles-Spalten - roleIds laufen separat über user_roles (siehe syncUserRoles). */
export function mapUserToDb(user: Partial<User>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (user.name !== undefined) out.name = user.name
  if (user.email !== undefined) out.email = user.email ?? null
  if (user.isAdmin !== undefined) out.is_admin = user.isAdmin ?? false
  if (user.permissionOverrides !== undefined) out.permission_overrides = user.permissionOverrides ?? null
  if (user.teamId !== undefined) out.team_id = user.teamId ?? null
  if (user.absences !== undefined) out.absences = user.absences ?? null
  if (user.qualifications !== undefined) out.qualifications = user.qualifications ?? null
  return out
}

// --- Phase 2: Kontakte, Checklisten-Bibliothek, Prozessvorlagen ---------------------------

export interface ContactRow {
  id: string
  organization_id: string
  name: string
  kind: Contact['kind']
  company: string | null
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  first_name: string | null
  last_name: string | null
  salutation: string | null
  title: string | null
  mobile: string | null
  fax: string | null
  website: string | null
  postal_code: string | null
  city: string | null
  street: string | null
  industry: string | null
  priority: string | null
}

export function mapContactFromDb(row: ContactRow): Contact {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    company: row.company ?? undefined,
    email: row.email ?? undefined,
    phone: row.phone ?? undefined,
    address: row.address ?? undefined,
    notes: row.notes ?? undefined,
    firstName: row.first_name ?? undefined,
    lastName: row.last_name ?? undefined,
    salutation: row.salutation ?? undefined,
    title: row.title ?? undefined,
    mobile: row.mobile ?? undefined,
    fax: row.fax ?? undefined,
    website: row.website ?? undefined,
    postalCode: row.postal_code ?? undefined,
    city: row.city ?? undefined,
    street: row.street ?? undefined,
    industry: row.industry ?? undefined,
    priority: row.priority ?? undefined,
  }
}

export function mapContactToDb(contact: Partial<Contact>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  // Nur bei Insert gesetzt (addContact erzeugt die ID clientseitig für den synchronen
  // Rückgabewert) - Updates patchen per .eq('id', ...) und führen `id` nie im Patch mit.
  if (contact.id !== undefined) out.id = contact.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (contact.name !== undefined) out.name = contact.name
  if (contact.kind !== undefined) out.kind = contact.kind
  if (contact.company !== undefined) out.company = contact.company ?? null
  if (contact.email !== undefined) out.email = contact.email ?? null
  if (contact.phone !== undefined) out.phone = contact.phone ?? null
  if (contact.address !== undefined) out.address = contact.address ?? null
  if (contact.notes !== undefined) out.notes = contact.notes ?? null
  if (contact.firstName !== undefined) out.first_name = contact.firstName ?? null
  if (contact.lastName !== undefined) out.last_name = contact.lastName ?? null
  if (contact.salutation !== undefined) out.salutation = contact.salutation ?? null
  if (contact.title !== undefined) out.title = contact.title ?? null
  if (contact.mobile !== undefined) out.mobile = contact.mobile ?? null
  if (contact.fax !== undefined) out.fax = contact.fax ?? null
  if (contact.website !== undefined) out.website = contact.website ?? null
  if (contact.postalCode !== undefined) out.postal_code = contact.postalCode ?? null
  if (contact.city !== undefined) out.city = contact.city ?? null
  if (contact.street !== undefined) out.street = contact.street ?? null
  if (contact.industry !== undefined) out.industry = contact.industry ?? null
  if (contact.priority !== undefined) out.priority = contact.priority ?? null
  return out
}

export interface AdHocTaskRow {
  id: string
  organization_id: string
  title: string
  description: string | null
  assigned_user_id: string | null
  due_at: string | null
  priority: AdHocTask['priority'] | null
  status: AdHocTask['status']
  created_by_user_id: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
}

export function mapAdHocTaskFromDb(row: AdHocTaskRow): AdHocTask {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    assignedUserId: row.assigned_user_id ?? undefined,
    dueAt: row.due_at ?? undefined,
    priority: row.priority ?? undefined,
    status: row.status,
    createdByUserId: row.created_by_user_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at ?? undefined,
  }
}

export function mapAdHocTaskToDb(task: Partial<AdHocTask>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  // `in` statt `!== undefined`: `completedAt` muss beim Wiedereröffnen einer erledigten
  // Aufgabe gezielt auf `undefined` gesetzt werden können (löscht die Spalte), nicht nur
  // weggelassen werden - ein `!== undefined`-Filter würde diesen Fall stillschweigend ignorieren.
  if (task.id !== undefined) out.id = task.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (task.title !== undefined) out.title = task.title
  if ('description' in task) out.description = task.description ?? null
  if ('assignedUserId' in task) out.assigned_user_id = task.assignedUserId ?? null
  if ('dueAt' in task) out.due_at = task.dueAt ?? null
  if ('priority' in task) out.priority = task.priority ?? null
  if (task.status !== undefined) out.status = task.status
  if ('createdByUserId' in task) out.created_by_user_id = task.createdByUserId ?? null
  if (task.createdAt !== undefined) out.created_at = task.createdAt
  if (task.updatedAt !== undefined) out.updated_at = task.updatedAt
  if ('completedAt' in task) out.completed_at = task.completedAt ?? null
  return out
}

export interface ChecklistTemplateRow {
  id: string
  organization_id: string
  name: string
  items: ChecklistTemplate['items']
  version: number
  updated_at: string
}

export function mapChecklistTemplateFromDb(row: ChecklistTemplateRow): ChecklistTemplate {
  return { id: row.id, name: row.name, items: row.items, version: row.version, updatedAt: row.updated_at }
}

export function mapChecklistTemplateToDb(
  checklist: Partial<ChecklistTemplate>,
  organizationId?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (checklist.id !== undefined) out.id = checklist.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (checklist.name !== undefined) out.name = checklist.name
  if (checklist.items !== undefined) out.items = checklist.items
  if (checklist.version !== undefined) out.version = checklist.version
  if (checklist.updatedAt !== undefined) out.updated_at = checklist.updatedAt
  return out
}

export interface ProcessTemplateRow {
  id: string
  organization_id: string
  name: string
  category: string
  description: string | null
  status: ProcessTemplate['status']
  version: number
  template_version: string | null
  based_on_template_id: string | null
  based_on_template_version: string | null
  main_role_id: string | null
  deputy_role_id: string | null
  priority: ProcessTemplate['priority'] | null
  recurrence: ProcessTemplate['recurrence'] | null
  review_findings: ProcessTemplate['reviewFindings'] | null
  risks: ProcessTemplate['risks'] | null
  version_history: ProcessTemplate['versionHistory'] | null
  read_acknowledgments: ProcessTemplate['readAcknowledgments'] | null
  suggestions: ProcessTemplate['suggestions'] | null
  nodes: ProcessTemplate['nodes']
  edges: ProcessTemplate['edges']
  source_prompt: string | null
  created_by_user_id: string | null
  process_group_id: string | null
  created_at: string
  updated_at: string
}

export function mapProcessTemplateFromDb(row: ProcessTemplateRow): ProcessTemplate {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    description: row.description ?? undefined,
    status: row.status,
    version: row.version,
    templateVersion: row.template_version ?? undefined,
    basedOnTemplateId: row.based_on_template_id ?? undefined,
    basedOnTemplateVersion: row.based_on_template_version ?? undefined,
    mainRoleId: row.main_role_id ?? undefined,
    deputyRoleId: row.deputy_role_id ?? undefined,
    priority: row.priority ?? undefined,
    recurrence: row.recurrence ?? undefined,
    reviewFindings: row.review_findings ?? undefined,
    risks: row.risks ?? undefined,
    versionHistory: row.version_history ?? undefined,
    readAcknowledgments: row.read_acknowledgments ?? undefined,
    suggestions: row.suggestions ?? undefined,
    nodes: row.nodes,
    edges: row.edges,
    sourcePrompt: row.source_prompt ?? undefined,
    createdByUserId: row.created_by_user_id ?? undefined,
    processGroupId: row.process_group_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Nur belegte Felder - alle Aufrufer schicken Teil-Patches, siehe patchTemplate in useAppStore.tsx. */
export function mapProcessTemplateToDb(
  t: Partial<ProcessTemplate>,
  organizationId?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (t.id !== undefined) out.id = t.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (t.name !== undefined) out.name = t.name
  if (t.category !== undefined) out.category = t.category
  if (t.description !== undefined) out.description = t.description ?? null
  if (t.status !== undefined) out.status = t.status
  if (t.version !== undefined) out.version = t.version
  if (t.templateVersion !== undefined) out.template_version = t.templateVersion ?? null
  if (t.basedOnTemplateId !== undefined) out.based_on_template_id = t.basedOnTemplateId ?? null
  if (t.basedOnTemplateVersion !== undefined) out.based_on_template_version = t.basedOnTemplateVersion ?? null
  if (t.mainRoleId !== undefined) out.main_role_id = t.mainRoleId ?? null
  if (t.deputyRoleId !== undefined) out.deputy_role_id = t.deputyRoleId ?? null
  if (t.priority !== undefined) out.priority = t.priority ?? null
  if (t.recurrence !== undefined) out.recurrence = t.recurrence ?? null
  if (t.reviewFindings !== undefined) out.review_findings = t.reviewFindings ?? null
  if (t.risks !== undefined) out.risks = t.risks ?? null
  if (t.versionHistory !== undefined) out.version_history = t.versionHistory ?? null
  if (t.readAcknowledgments !== undefined) out.read_acknowledgments = t.readAcknowledgments ?? null
  if (t.suggestions !== undefined) out.suggestions = t.suggestions ?? null
  if (t.nodes !== undefined) out.nodes = t.nodes
  if (t.edges !== undefined) out.edges = t.edges
  if (t.sourcePrompt !== undefined) out.source_prompt = t.sourcePrompt ?? null
  if (t.createdByUserId !== undefined) out.created_by_user_id = t.createdByUserId ?? null
  if (t.processGroupId !== undefined) out.process_group_id = t.processGroupId ?? null
  if (t.updatedAt !== undefined) out.updated_at = t.updatedAt
  return out
}

// --- Phase 3: Prozessinstanzen ------------------------------------------------------------

export interface ProcessInstanceRow {
  id: string
  organization_id: string
  template_id: string | null
  snapshot: ProcessInstance['snapshot']
  title: string
  status: ProcessInstance['status']
  started_at: string
  finished_at: string | null
  steps: ProcessInstance['steps']
  planned_start: string | null
  planned_end: string | null
  involved_role_ids: ProcessInstance['involvedRoleIds'] | null
  participants: ProcessInstance['participants'] | null
  folder_note: string | null
  files: ProcessInstance['files'] | null
  project_id: string | null
  phase_id: string | null
}

export function mapProcessInstanceFromDb(row: ProcessInstanceRow): ProcessInstance {
  return {
    id: row.id,
    templateId: row.template_id ?? '',
    snapshot: row.snapshot,
    title: row.title,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at ?? undefined,
    steps: row.steps,
    plannedStart: row.planned_start ?? undefined,
    plannedEnd: row.planned_end ?? undefined,
    involvedRoleIds: row.involved_role_ids ?? undefined,
    participants: row.participants ?? undefined,
    folderNote: row.folder_note ?? undefined,
    files: row.files ?? undefined,
    projectId: row.project_id ?? undefined,
    phaseId: row.phase_id ?? undefined,
  }
}

/** patchInstance/mapInstance (useAppStore.tsx) übergeben immer die vollständige, von den
 * Engine-Funktionen berechnete Instanz - deshalb hier keine Partial-Feld-für-Feld-Prüfung wie
 * bei den anderen mapXToDb, sondern ein direkter Vollabgleich. */
export function mapProcessInstanceToDb(instance: ProcessInstance, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: instance.id,
    template_id: instance.templateId || null,
    snapshot: instance.snapshot,
    title: instance.title,
    status: instance.status,
    started_at: instance.startedAt,
    finished_at: instance.finishedAt ?? null,
    steps: instance.steps,
    planned_start: instance.plannedStart ?? null,
    planned_end: instance.plannedEnd ?? null,
    involved_role_ids: instance.involvedRoleIds ?? null,
    participants: instance.participants ?? null,
    folder_note: instance.folderNote ?? null,
    files: instance.files ?? null,
    project_id: instance.projectId ?? null,
    phase_id: instance.phaseId ?? null,
  }
  if (organizationId !== undefined) out.organization_id = organizationId
  return out
}

// --- Phase 4: Projekte, Aktivität, Benachrichtigungen, Regeln, Dokumentenvergleiche -------

export interface ProjectRow {
  id: string
  organization_id: string
  title: string
  status: Project['status']
  customer_contact_id: string | null
  folder_note: string | null
  project_type_id: string | null
  phases: Project['phases']
  files: Project['files'] | null
  documents: Project['documents'] | null
  external_grants: Project['externalGrants'] | null
  risks: Project['risks'] | null
  lessons_learned: Project['lessonsLearned'] | null
  created_at: string
  updated_at: string
}

export function mapProjectFromDb(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    customerContactId: row.customer_contact_id ?? undefined,
    folderNote: row.folder_note ?? undefined,
    projectTypeId: row.project_type_id ?? undefined,
    phases: row.phases,
    files: row.files ?? undefined,
    documents: row.documents ?? undefined,
    externalGrants: row.external_grants ?? undefined,
    risks: row.risks ?? undefined,
    lessonsLearned: row.lessons_learned ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** patchProject (useAppStore.tsx) übergibt immer das vollständige, lokal bereits berechnete Projekt. */
export function mapProjectToDb(project: Project, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: project.id,
    title: project.title,
    status: project.status,
    customer_contact_id: project.customerContactId ?? null,
    folder_note: project.folderNote ?? null,
    project_type_id: project.projectTypeId ?? null,
    phases: project.phases,
    files: project.files ?? null,
    documents: project.documents ?? null,
    external_grants: project.externalGrants ?? null,
    risks: project.risks ?? null,
    lessons_learned: project.lessonsLearned ?? null,
    updated_at: project.updatedAt,
  }
  if (organizationId !== undefined) out.organization_id = organizationId
  return out
}

export interface ProjectActivityRow {
  id: string
  organization_id: string
  project_id: string
  at: string
  user_id: string | null
  contact_id: string | null
  kind: ProjectActivityEntry['kind']
  visibility: ProjectActivityEntry['visibility']
  text: string
  instance_id: string | null
  node_id: string | null
  change_reason: string | null
  requires_approval: boolean | null
  approved_by_user_id: string | null
}

export function mapActivityFromDb(row: ProjectActivityRow): ProjectActivityEntry {
  return {
    id: row.id,
    projectId: row.project_id,
    at: row.at,
    userId: row.user_id ?? undefined,
    contactId: row.contact_id ?? undefined,
    kind: row.kind,
    visibility: row.visibility,
    text: row.text,
    instanceId: row.instance_id ?? undefined,
    nodeId: row.node_id ?? undefined,
    changeReason: row.change_reason ?? undefined,
    requiresApproval: row.requires_approval ?? undefined,
    approvedByUserId: row.approved_by_user_id ?? undefined,
  }
}

export function mapActivityToDb(entry: ProjectActivityEntry, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: entry.id,
    project_id: entry.projectId,
    at: entry.at,
    user_id: entry.userId ?? null,
    contact_id: entry.contactId ?? null,
    kind: entry.kind,
    visibility: entry.visibility,
    text: entry.text,
    instance_id: entry.instanceId ?? null,
    node_id: entry.nodeId ?? null,
    change_reason: entry.changeReason ?? null,
    requires_approval: entry.requiresApproval ?? null,
    approved_by_user_id: entry.approvedByUserId ?? null,
  }
  if (organizationId !== undefined) out.organization_id = organizationId
  return out
}

export interface NotificationRow {
  id: string
  organization_id: string
  instance_id: string
  node_id: string | null
  role_id: string | null
  user_id: string | null
  trigger: AppNotification['trigger']
  text: string
  created_at: string
  read: boolean
}

export function mapNotificationFromDb(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    instanceId: row.instance_id,
    nodeId: row.node_id ?? undefined,
    roleId: row.role_id ?? undefined,
    userId: row.user_id ?? undefined,
    trigger: row.trigger,
    text: row.text,
    createdAt: row.created_at,
    read: row.read,
  }
}

export function mapNotificationToDb(n: AppNotification, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: n.id,
    instance_id: n.instanceId,
    node_id: n.nodeId ?? null,
    role_id: n.roleId ?? null,
    user_id: n.userId ?? null,
    trigger: n.trigger,
    text: n.text,
    created_at: n.createdAt,
    read: n.read,
  }
  if (organizationId !== undefined) out.organization_id = organizationId
  return out
}

export interface EscalationRuleRow {
  id: string
  organization_id: string
  category: EscalationRule['category']
  name: string
  active: boolean
  termin_stages: EscalationRule['terminStages'] | null
  zeit_schwelle_percent: number | null
  wiederholungen_schwelle: number | null
}

export function mapEscalationRuleFromDb(row: EscalationRuleRow): EscalationRule {
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    active: row.active,
    terminStages: row.termin_stages ?? undefined,
    zeitSchwellePercent: row.zeit_schwelle_percent ?? undefined,
    wiederholungenSchwelle: row.wiederholungen_schwelle ?? undefined,
  }
}

export function mapEscalationRuleToDb(rule: Partial<EscalationRule>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (organizationId !== undefined) out.organization_id = organizationId
  if (rule.category !== undefined) out.category = rule.category
  if (rule.name !== undefined) out.name = rule.name
  if (rule.active !== undefined) out.active = rule.active
  if (rule.terminStages !== undefined) out.termin_stages = rule.terminStages ?? null
  if (rule.zeitSchwellePercent !== undefined) out.zeit_schwelle_percent = rule.zeitSchwellePercent ?? null
  if (rule.wiederholungenSchwelle !== undefined) out.wiederholungen_schwelle = rule.wiederholungenSchwelle ?? null
  return out
}

export interface AutomationRuleRow {
  id: string
  organization_id: string
  name: string
  active: boolean
  trigger: AutomationRule['trigger']
  conditions: AutomationRule['conditions']
  actions: AutomationRule['actions']
  created_at: string
}

export function mapAutomationRuleFromDb(row: AutomationRuleRow): AutomationRule {
  return {
    id: row.id,
    name: row.name,
    active: row.active,
    trigger: row.trigger,
    conditions: row.conditions,
    actions: row.actions,
    createdAt: row.created_at,
  }
}

export function mapAutomationRuleToDb(rule: Partial<AutomationRule>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (organizationId !== undefined) out.organization_id = organizationId
  if (rule.name !== undefined) out.name = rule.name
  if (rule.active !== undefined) out.active = rule.active
  if (rule.trigger !== undefined) out.trigger = rule.trigger
  if (rule.conditions !== undefined) out.conditions = rule.conditions
  if (rule.actions !== undefined) out.actions = rule.actions
  if (rule.createdAt !== undefined) out.created_at = rule.createdAt
  return out
}

export interface DocumentComparisonRow {
  id: string
  organization_id: string
  document_id: string
  version_a_id: string
  version_b_id: string
  created_at: string
  summary: string
  changes: DocumentComparison['changes']
}

export function mapDocumentComparisonFromDb(row: DocumentComparisonRow): DocumentComparison {
  return {
    id: row.id,
    documentId: row.document_id,
    versionAId: row.version_a_id,
    versionBId: row.version_b_id,
    createdAt: row.created_at,
    summary: row.summary,
    changes: row.changes,
  }
}

export function mapDocumentComparisonToDb(c: DocumentComparison, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: c.id,
    document_id: c.documentId,
    version_a_id: c.versionAId,
    version_b_id: c.versionBId,
    created_at: c.createdAt,
    summary: c.summary,
    changes: c.changes,
  }
  if (organizationId !== undefined) out.organization_id = organizationId
  return out
}

export interface SystemRow {
  id: string
  organization_id: string
  name: string
  kind: System['kind']
  settings: System['settings'] | null
}

export function mapSystemFromDb(row: SystemRow): System {
  return { id: row.id, name: row.name, kind: row.kind, settings: row.settings ?? undefined }
}

export function mapSystemToDb(system: Partial<System>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (system.id !== undefined) out.id = system.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (system.name !== undefined) out.name = system.name
  if (system.kind !== undefined) out.kind = system.kind
  if ('settings' in system) out.settings = system.settings ?? null
  return out
}

export interface QualificationTypeRow {
  id: string
  organization_id: string
  name: string
  category: QualificationType['category']
  description: string | null
}

export function mapQualificationTypeFromDb(row: QualificationTypeRow): QualificationType {
  return { id: row.id, name: row.name, category: row.category, description: row.description ?? undefined }
}

export function mapQualificationTypeToDb(
  type: Partial<QualificationType>,
  organizationId?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (organizationId !== undefined) out.organization_id = organizationId
  if (type.name !== undefined) out.name = type.name
  if (type.category !== undefined) out.category = type.category
  if (type.description !== undefined) out.description = type.description ?? null
  return out
}

export interface ProcessGroupRow {
  id: string
  organization_id: string
  name: string
  description: string | null
  sort_order: number
}

export function mapProcessGroupFromDb(row: ProcessGroupRow): ProcessGroup {
  return { id: row.id, name: row.name, description: row.description ?? undefined, order: row.sort_order }
}

export function mapProcessGroupToDb(group: Partial<ProcessGroup>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (group.id !== undefined) out.id = group.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (group.name !== undefined) out.name = group.name
  if (group.description !== undefined) out.description = group.description ?? null
  if (group.order !== undefined) out.sort_order = group.order
  return out
}

export interface ProjectTypeRow {
  id: string
  organization_id: string
  name: string
  description: string | null
  default_phases: ProjectType['defaultPhases']
  default_template_ids: ProjectType['defaultTemplateIds'] | null
  default_process_group_ids: ProjectType['defaultProcessGroupIds'] | null
}

export function mapProjectTypeFromDb(row: ProjectTypeRow): ProjectType {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    defaultPhases: row.default_phases ?? [],
    defaultTemplateIds: row.default_template_ids ?? undefined,
    defaultProcessGroupIds: row.default_process_group_ids ?? undefined,
  }
}

export function mapProjectTypeToDb(type: Partial<ProjectType>, organizationId?: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (type.id !== undefined) out.id = type.id
  if (organizationId !== undefined) out.organization_id = organizationId
  if (type.name !== undefined) out.name = type.name
  if (type.description !== undefined) out.description = type.description ?? null
  if (type.defaultPhases !== undefined) out.default_phases = type.defaultPhases
  if (type.defaultTemplateIds !== undefined) out.default_template_ids = type.defaultTemplateIds ?? null
  if (type.defaultProcessGroupIds !== undefined) out.default_process_group_ids = type.defaultProcessGroupIds ?? null
  return out
}
