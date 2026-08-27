/**
 * Einmaliges, eigenständiges Skript - NICHT Teil der Anwendung selbst.
 *
 * Befüllt die Organisation des angemeldeten Kontos mit erfundenen, aber realistischen
 * Demo-Daten (Rollen, Teams, Kontakte, Checklisten, Systeme, Prozessgruppen, Projektarten,
 * eine vollständige Prozessbibliothek mit Grafik, sowie drei Bauvorhaben in unterschiedlichen
 * Baufortschritten) - gedacht für Vorführzwecke/Video, nicht für den produktiven Betrieb.
 *
 * Ausführen:
 *   npx tsx scripts/seed-demo-data.ts
 *
 * Fragt E-Mail und Passwort interaktiv im Terminal ab (maskierte Eingabe) - beides bleibt
 * lokal, geht nur direkt an Supabase, nie an Claude.
 *
 * Verwendet ausschließlich echte, bereits vorhandene Bausteine der Anwendung
 * (lib/seed.ts als Rohmaterial, lib/engine/runtime.ts für realistische Instanz-Zustände,
 * lib/supabaseMappers.ts für den DB-Zeilen-Zuschnitt) - keine Parallel-Logik.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createInterface } from 'node:readline/promises'
import { readFileSync } from 'node:fs'
import { createSeedData } from '../src/lib/seed'
import { createInstance, completeStep } from '../src/lib/engine/runtime'
import {
  mapRoleToDb,
  mapTeamToDb,
  mapContactToDb,
  mapChecklistTemplateToDb,
  mapProcessTemplateToDb,
  mapProcessInstanceToDb,
  mapProjectToDb,
  mapEscalationRuleToDb,
  mapAutomationRuleToDb,
  mapSystemToDb,
  mapQualificationTypeToDb,
  mapProcessGroupToDb,
  mapProjectTypeToDb,
  mapAdHocTaskToDb,
} from '../src/lib/supabaseMappers'
import type {
  AdHocTask,
  AutomationRule,
  ChecklistTemplate,
  Contact,
  EscalationRule,
  Project,
  ProcessGroup,
  ProcessInstance,
  ProcessTemplate,
  ProjectType,
  ProjectTypeDefaultPhase,
  QualificationType,
  Role,
  System,
  Team,
} from '../src/types/process'

const DAY_MS = 86_400_000
const daysAgo = (d: number) => new Date(Date.now() - d * DAY_MS).toISOString()

// --- .env.local lesen (kein zusätzliches dotenv-Paket nötig) ---------------------
function readEnvLocal(): Record<string, string> {
  const content = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  const out: Record<string, string> = {}
  for (const line of content.split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) out[m[1]] = m[2].trim()
  }
  return out
}

// --- Maskierte Passwort-Eingabe (Rohmodus, kein Paket nötig) ---------------------
async function promptPassword(query: string): Promise<string> {
  process.stdout.write(query)
  if (!process.stdin.isTTY) {
    // Fallback ohne echtes Terminal (z.B. Pipe) - Eingabe bleibt sichtbar.
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question('')
    rl.close()
    return answer
  }
  return new Promise((resolve) => {
    const stdin = process.stdin
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    const onData = (char: string) => {
      if (char === '\n' || char === '\r' || char === '') {
        stdin.setRawMode(false)
        stdin.pause()
        stdin.removeListener('data', onData)
        process.stdout.write('\n')
        resolve(value)
        return
      }
      if (char === '') process.exit(1) // Ctrl+C
      if (char === '' || char === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1)
          process.stdout.write('\b \b')
        }
        return
      }
      value += char
      process.stdout.write('*')
    }
    stdin.on('data', onData)
  })
}

async function insertOrThrow(supabase: SupabaseClient, table: string, rows: Record<string, unknown>[]): Promise<void> {
  if (rows.length === 0) return
  const { error } = await supabase.from(table).insert(rows)
  if (error) throw new Error(`Einfügen in "${table}" fehlgeschlagen: ${error.message}`)
  console.log(`  ✓ ${rows.length} Zeile(n) in "${table}" angelegt.`)
}

// Namen/Titel sind über den gesamten Datensatz eindeutig fiktiv (siehe unten) - macht das
// Skript sicher erneut ausführbar (räumt einen vorherigen, ggf. abgebrochenen Lauf zuerst aus)
// statt bei jedem erneuten Start Dubletten anzuhäufen. Reihenfolge: abhängige Zeilen zuerst,
// referenzierte Tabellen zuletzt - sonst blockt dieselbe Fremdschlüsselprüfung, die vorhin den
// eigentlichen Fehler auslöste, auch das Aufräumen.
async function cleanupPreviousRun(supabase: SupabaseClient, organizationId: string): Promise<void> {
  const byField = async (table: string, field: string, values: string[]) => {
    const { error } = await supabase.from(table).delete().eq('organization_id', organizationId).in(field, values)
    if (error) throw new Error(`Aufräumen von "${table}" fehlgeschlagen: ${error.message}`)
  }
  const byName = (table: string, names: string[]) => byField(table, 'name', names)
  const byTitle = (table: string, titles: string[]) => byField(table, 'title', titles)

  await byTitle('ad_hoc_tasks', [
    'Firmenfahrzeug TÜV-Termin vereinbaren',
    'Neue Baustellenschilder bestellen',
    'Betriebsweihnachtsfeier organisieren',
  ])
  await byName('automation_rules', [
    'Geschäftsführer-Freigaben dokumentieren',
    'Bauleiter bei Baustellenstart informieren',
    'Projekt abschließen nach Mängel-Abnahme',
  ])
  await byName('escalation_rules', ['Überfällige Aufgaben', 'Soll-Zeit-Überschreitung'])
  await byTitle('process_instances', ['Anfrage Müller', 'Baustelle Müller', 'Angebot Weber Bauhof', 'Mängel Fischer Elektro'])
  await byTitle('projects', ['Sanierung Müller, Ahornweg 4', 'Neubau Weber Bauhof', 'Mängelbeseitigung Fischer Elektro'])
  await byName('process_templates', [
    'Neue Kundenanfrage bearbeiten',
    'Angebot erstellen',
    'Baustelle starten',
    'Eingangsrechnung prüfen',
    'Mitarbeiter einstellen',
    'Mängel bearbeiten',
  ])
  await byName('project_types', ['Sanierung', 'Neubau'])
  await byName('process_groups', ['Vertrieb', 'Projektabwicklung', 'Verwaltung', 'Personal'])
  await byName('checklist_templates', ['Baustellenstart', 'Abnahme', 'Mitarbeiter-Onboarding', 'Rechnungsprüfung', 'Arbeitssicherheit'])
  await byName('contacts', [
    'Max Müller',
    'Weber Bauhof GmbH',
    'Kerstner Architekten',
    'Ingenieurbüro Reuter',
    'Fischer Elektrotechnik',
    'Stahl & Söhne Baustoffe',
    'Sanitär Nowak',
  ])
  await byName('systems', ['CRM', 'Outlook', 'ERP', 'Excel', 'DATEV', 'WhatsApp', 'Telefon', 'Baustellensoftware', 'BuildVision'])
  await byName('qualification_types', ['Kranschein', 'Erste-Hilfe-Kurs', 'SCC-Zertifikat Arbeitssicherheit', 'Staplerschein'])
  await byName('teams', ['Baustellenteam Nord', 'Innendienst & Verwaltung'])
  await byName('roles', [
    'Geschäftsführer',
    'Vertrieb',
    'Innendienst',
    'Kalkulator',
    'Bauleiter',
    'Projektleiter',
    'Einkauf',
    'Buchhaltung',
    'Monteur',
    'Personal',
  ])
}

// Jede organisationsweite Inhaltstabelle außer `organizations`/`profiles`/`user_roles` selbst -
// Identität und Mitgliedschaft bleiben unangetastet, nur Inhalte. `Projekt-Dokumente` sind keine
// eigene Tabelle (liegen als JSONB in `projects.documents`/`process_instances.files`, siehe
// CLAUDE.md "Ablage-Pfad / document handling") - mit den beiden Zeilen ohnehin mit weg.
const ALL_CONTENT_TABLES = [
  'process_instances',
  'projects',
  'project_activity',
  'notifications',
  'ad_hoc_tasks',
  'document_comparisons',
  'process_templates',
  'checklist_templates',
  'automation_rules',
  'escalation_rules',
  'project_types',
  'process_groups',
  'contacts',
  'systems',
  'qualification_types',
  'teams',
  'roles',
]

/**
 * Löscht wirklich ALLES an Inhalten dieser Organisation - nicht nur die Demo-Testdaten von
 * `cleanupPreviousRun`, sondern auch alles, was der Nutzer selbst im Tool angelegt hat (eigene
 * Prozesse, Bauvorhaben samt Dokumenten, Kontakte, Rollen, Teams, Aufgaben, Systeme, ...).
 * Unwiderruflich - wird in `main()` nur nach zusätzlicher, expliziter Bestätigung aufgerufen.
 */
async function fullReset(supabase: SupabaseClient, organizationId: string): Promise<void> {
  for (const table of ALL_CONTENT_TABLES) {
    const { error } = await supabase.from(table).delete().eq('organization_id', organizationId)
    if (error) throw new Error(`Vollständiges Löschen von "${table}" fehlgeschlagen: ${error.message}`)
    console.log(`  ✓ "${table}" geleert.`)
  }
}

/** Verteilt Aktivierungs-/Abschlusszeitpunkte über die letzten `totalDays` Tage, statt alles
 * auf denselben Sekundenbruchteil (das Skript läuft synchron) - nur fürs Aussehen in der Demo. */
function spreadTimestamps(instance: ProcessInstance, totalDays: number): ProcessInstance {
  const order = instance.snapshot.nodes.map((n) => n.id).filter((id) => instance.steps.find((s) => s.nodeId === id)?.activatedAt)
  const n = order.length
  const steps = instance.steps.map((s) => {
    if (!s.activatedAt) return s
    const idx = order.indexOf(s.nodeId)
    const daysBack = n > 1 ? totalDays * (1 - idx / (n - 1)) : totalDays
    const activatedAt = daysAgo(daysBack)
    const dueAt = s.dueAt
      ? new Date(new Date(activatedAt).getTime() + (new Date(s.dueAt).getTime() - new Date(s.activatedAt).getTime())).toISOString()
      : s.dueAt
    const completedAt = s.completedAt ? daysAgo(Math.max(0, daysBack - 0.3)) : s.completedAt
    return { ...s, activatedAt, dueAt, completedAt }
  })
  const finishedAt = instance.finishedAt ? daysAgo(Math.max(0, totalDays * 0.1)) : instance.finishedAt
  return { ...instance, startedAt: daysAgo(totalDays), steps, finishedAt }
}

async function main() {
  const env = readEnvLocal()
  const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY)

  console.log('BuildVision Prozesse - Demo-Daten einfügen\n')
  const rlLogin = createInterface({ input: process.stdin, output: process.stdout })
  const email = await rlLogin.question('E-Mail: ')
  rlLogin.close()
  const password = await promptPassword('Passwort: ')

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password })
  if (authError || !authData.session || !authData.user) {
    console.error('Anmeldung fehlgeschlagen:', authError?.message)
    process.exit(1)
  }
  console.log(`Angemeldet als ${authData.user.email}.\n`)

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, organization_id')
    .eq('id', authData.user.id)
    .single()
  if (profileError || !profile) {
    console.error('Profil nicht gefunden:', profileError?.message)
    process.exit(1)
  }
  const organizationId = profile.organization_id as string
  const currentUserId = profile.id as string

  const { data: org } = await supabase.from('organizations').select('name').eq('id', organizationId).single()
  const orgName = (org?.name as string | undefined) ?? organizationId
  const { count } = await supabase
    .from('process_templates')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', organizationId)
  console.log(`Organisation: "${orgName}" (${count ?? 0} bestehende Prozessvorlage(n)).`)

  const rlScope = createInterface({ input: process.stdin, output: process.stdout })
  const scopeAnswer = await rlScope.question(
    '\nVor dem Einfügen der Demo-Daten:\n' +
      '  [1] Nur Demo-Testdaten eines vorherigen Laufs aufräumen, dann Demo-Daten einfügen (Standard)\n' +
      '  [2] Zusätzlich ALLES ANDERE in dieser Organisation unwiderruflich löschen (eigene Prozesse,\n' +
      '      Bauvorhaben samt Dokumenten, Kontakte, Rollen, Teams, Aufgaben, Systeme, ...)\n' +
      '  [3] Abbrechen, nichts verändern\n' +
      'Wahl [1/2/3, Enter = 1]: ',
  )
  rlScope.close()
  const scope = scopeAnswer.trim() || '1'
  if (scope === '3') {
    console.log('Abgebrochen - nichts wurde verändert.')
    return
  }
  if (scope === '2') {
    const rlConfirm = createInterface({ input: process.stdin, output: process.stdout })
    const typed = await rlConfirm.question(
      `\nWirklich ALLES in "${orgName}" unwiderruflich löschen? Zum Bestätigen den Organisationsnamen exakt eintippen: `,
    )
    rlConfirm.close()
    if (typed.trim() !== orgName) {
      console.log('Name stimmte nicht überein - abgebrochen, nichts wurde verändert.')
      return
    }
    console.log('\nLösche ALLE bestehenden Inhalte dieser Organisation ...')
    await fullReset(supabase, organizationId)
  }

  console.log('\nRäume einen ggf. vorherigen (auch abgebrochenen) Demo-Lauf auf ...')
  await cleanupPreviousRun(supabase, organizationId)

  console.log('Baue Demo-Datensatz auf ...')
  const seed = createSeedData()

  // --- IDs auf echte UUIDs ummappen (lib/seed.ts stammt aus der Zeit vor Supabase,
  // seine Ids sind lesbare Strings, keine UUIDs - die Spalten verlangen aber uuid). ---
  const roleMap = new Map(seed.roles.map((r) => [r.id, crypto.randomUUID()]))
  const roles: Role[] = seed.roles.map((r) => ({ ...r, id: roleMap.get(r.id)! }))

  const teams: Team[] = seed.teams.map((t) => ({ ...t, id: crypto.randomUUID(), leadUserId: undefined }))

  const qualMap = new Map(seed.qualificationTypes.map((q) => [q.id, crypto.randomUUID()]))
  const qualificationTypes: QualificationType[] = seed.qualificationTypes.map((q) => ({ ...q, id: qualMap.get(q.id)! }))

  const contacts: Contact[] = seed.contacts.map((c) => ({ ...c, id: crypto.randomUUID() }))
  // Zwei Kontakte um die neuen Adress-Import-Felder ergänzen (Konzept "Adressen-Import").
  const mueller = contacts.find((c) => c.name === 'Max Müller')
  if (mueller) Object.assign(mueller, { salutation: 'Herr', firstName: 'Max', lastName: 'Müller', street: 'Ahornweg 4', postalCode: '82031', city: 'Grünwald' })
  const weber = contacts.find((c) => c.name === 'Weber Bauhof GmbH')
  if (weber) Object.assign(weber, { street: 'Industriestraße 12', postalCode: '80331', city: 'München', website: 'www.weber-bauhof.de' })

  const checklistMap = new Map(seed.checklistTemplates.map((c) => [c.id, crypto.randomUUID()]))
  const checklistTemplates: ChecklistTemplate[] = seed.checklistTemplates.map((c) => ({ ...c, id: checklistMap.get(c.id)! }))

  const systems: System[] = seed.systems.map((s) => ({ ...s, id: crypto.randomUUID() }))
  const outlookSys = systems.find((s) => s.name === 'Outlook')
  if (outlookSys) Object.assign(outlookSys, { kind: 'mail', settings: { host: 'smtp.office365.com', port: '587', username: email } })
  const erpSys = systems.find((s) => s.name === 'ERP')
  if (erpSys) Object.assign(erpSys, { kind: 'api', settings: { apiEndpoint: 'https://erp.example-bau.de/api/v1' } })

  // Prozessgruppen aus den bestehenden Vorlagen-Kategorien ableiten (Konzept "Prozessgruppen").
  const categories = [...new Set(seed.templates.map((t) => t.category))]
  const processGroups: ProcessGroup[] = categories.map((name, i) => ({ id: crypto.randomUUID(), name, order: i }))
  const groupIdByCategory = new Map(processGroups.map((g) => [g.name, g.id]))

  const templateMap = new Map(seed.templates.map((t) => [t.id, crypto.randomUUID()]))
  interface Remapped {
    template: ProcessTemplate
    nodeMap: Map<string, string>
  }
  const remapped = new Map<string, Remapped>()
  for (const t of seed.templates) {
    const nodeMap = new Map(t.nodes.map((n) => [n.id, crypto.randomUUID()]))
    const nodes = t.nodes.map((n) => ({
      ...n,
      id: nodeMap.get(n.id)!,
      roleId: n.roleId ? roleMap.get(n.roleId) : undefined,
      checklistTemplateId: n.checklistTemplateId ? checklistMap.get(n.checklistTemplateId) : undefined,
      requiredQualificationTypeIds: n.requiredQualificationTypeIds?.map((id) => qualMap.get(id) ?? id),
      completionRequirements: n.completionRequirements?.map((r) =>
        r.kind === 'freigabe' && r.approverRoleId ? { ...r, approverRoleId: roleMap.get(r.approverRoleId) ?? r.approverRoleId } : r,
      ),
    }))
    const edges = t.edges.map((e) => ({ ...e, id: crypto.randomUUID(), from: nodeMap.get(e.from)!, to: nodeMap.get(e.to)! }))
    const template: ProcessTemplate = {
      ...t,
      id: templateMap.get(t.id)!,
      mainRoleId: t.mainRoleId ? roleMap.get(t.mainRoleId) : undefined,
      nodes,
      edges,
      processGroupId: groupIdByCategory.get(t.category),
      createdByUserId: currentUserId,
    }
    remapped.set(t.id, { template, nodeMap })
  }
  // Zeigt das neue Prompt-Feld (Konzept "Prozess-Übersicht & Prompt-Feld") an einer Vorlage.
  const angebotTpl = remapped.get('tpl-angebot')!.template
  angebotTpl.sourcePrompt =
    'Prozess für die Angebotserstellung: Aufmaß nehmen, kalkulieren, bei einem Auftragswert über 50.000 € Freigabe der Geschäftsführung einholen, Angebot verschicken und nach einer Woche telefonisch nachfassen.'

  const templates = [...remapped.values()].map((r) => r.template)

  const automationRules: AutomationRule[] = seed.automationRules.map((r) => ({
    ...r,
    id: crypto.randomUUID(),
    conditions: r.conditions.map((c) => ({
      ...c,
      value: c.field === 'rolle' ? (roleMap.get(c.value) ?? c.value) : c.field === 'vorlage' ? (templateMap.get(c.value) ?? c.value) : c.value,
    })),
    actions: r.actions.map((a) => ({ ...a, roleId: a.roleId ? roleMap.get(a.roleId) : undefined })),
  }))
  // Neue Projektstatus-Regel (Konzept "Projektstatus-Automatisierung"): Abnahmeprotokoll bei
  // einem Mangel abgeschlossen -> Projekt gilt als abgeschlossen, genau das Nutzer-Beispiel
  // ("Schlussrechnung bezahlt -> Status abgeschlossen") auf den vorhandenen Mängel-Prozess übertragen.
  const maengelRemap = remapped.get('tpl-maengel')!
  const abnahmeNodeId = maengelRemap.nodeMap.get('tpl-maengel-abnahme')!
  automationRules.push({
    id: crypto.randomUUID(),
    name: 'Projekt abschließen nach Mängel-Abnahme',
    active: true,
    trigger: 'schritt_abgeschlossen',
    conditions: [{ field: 'schritt', value: abnahmeNodeId, templateId: maengelRemap.template.id }],
    actions: [{ kind: 'projekt_status_setzen', projectStatus: 'abgeschlossen' }],
    createdAt: daysAgo(5),
  })

  const escalationRules: EscalationRule[] = seed.escalationRules.map((r) => ({ ...r, id: crypto.randomUUID() }))

  const vertriebGroupId = groupIdByCategory.get('Vertrieb')
  const projektabwicklungGroupId = groupIdByCategory.get('Projektabwicklung')
  const sanierungPhases: ProjectTypeDefaultPhase[] = [
    { name: 'Planung', order: 0 },
    { name: 'Ausführung', order: 1 },
    { name: 'Abnahme', order: 2 },
  ]
  const neubauPhases: ProjectTypeDefaultPhase[] = [
    { name: 'Planung', order: 0 },
    { name: 'Rohbau', order: 1 },
    { name: 'Ausbau', order: 2 },
    { name: 'Übergabe', order: 3 },
  ]
  const projectTypes: ProjectType[] = [
    {
      id: crypto.randomUUID(),
      name: 'Sanierung',
      description: 'Renovierung/Sanierung bestehender Bausubstanz.',
      defaultPhases: sanierungPhases,
      defaultProcessGroupIds: projektabwicklungGroupId ? [projektabwicklungGroupId] : undefined,
    },
    {
      id: crypto.randomUUID(),
      name: 'Neubau',
      description: 'Neubauprojekt von der Planung bis zur Übergabe.',
      defaultPhases: neubauPhases,
      defaultTemplateIds: vertriebGroupId ? [angebotTpl.id] : undefined,
    },
  ]

  // --- Bauvorhaben + laufende Prozesse - über die echte Engine gebaut (lib/engine/runtime.ts),
  // nicht per Hand zusammengesetzt, damit der Zustand garantiert konsistent ist. ---
  function complete(instance: ProcessInstance, templateOldId: string, ...keys: string[]): ProcessInstance {
    const nodeMap = remapped.get(templateOldId)!.nodeMap
    let current = instance
    for (const key of keys) {
      const nodeId = nodeMap.get(`${templateOldId}-${key}`)
      if (!nodeId) throw new Error(`Unbekannter Schritt "${key}" in ${templateOldId}`)
      current = completeStep(current, nodeId, roles).instance
    }
    return current
  }

  const anfrageTpl = remapped.get('tpl-anfrage')!.template
  const baustelleTpl = remapped.get('tpl-baustelle')!.template
  const maengelTpl = maengelRemap.template

  // Bauvorhaben 1: Sanierung Müller - eine abgeschlossene Anfrage, eine laufende Baustelle.
  const inst1a = spreadTimestamps(
    complete(createInstance(anfrageTpl, { title: 'Anfrage Müller' }, roles, true).instance, 'tpl-anfrage', 'pruefen', 'qualifiziert', 'termin', 'bestaetigung'),
    6,
  )
  const inst1b = spreadTimestamps(
    complete(createInstance(baustelleTpl, { title: 'Baustelle Müller' }, roles, true).instance, 'tpl-baustelle', 'uebernahme', 'personal', 'genehmigung'),
    3,
  )
  const project1: Project = {
    id: crypto.randomUUID(),
    title: 'Sanierung Müller, Ahornweg 4',
    status: 'aktiv',
    customerContactId: mueller?.id,
    projectTypeId: projectTypes[0].id,
    folderNote: 'Server\\Projekte\\2026\\Mueller_Sanierung',
    phases: sanierungPhases.map((p) => ({ id: crypto.randomUUID(), name: p.name, order: p.order })),
    files: [],
    documents: [],
    externalGrants: [],
    createdAt: daysAgo(6),
    updatedAt: daysAgo(0.1),
  }

  // Bauvorhaben 2: Neubau Weber Bauhof - Angebot raus, wartet auf Rückmeldung.
  const inst2 = spreadTimestamps(
    complete(createInstance(angebotTpl, { title: 'Angebot Weber Bauhof' }, roles, true).instance, 'tpl-angebot', 'aufmass', 'kalkulation', 'nu', 'budget', 'freigabe', 'dokument'),
    2,
  )
  const project2: Project = {
    id: crypto.randomUUID(),
    title: 'Neubau Weber Bauhof',
    status: 'aktiv',
    customerContactId: weber?.id,
    projectTypeId: projectTypes[1].id,
    folderNote: 'Server\\Projekte\\2026\\Weber_Neubau',
    phases: neubauPhases.map((p) => ({ id: crypto.randomUUID(), name: p.name, order: p.order })),
    files: [],
    documents: [],
    externalGrants: [],
    createdAt: daysAgo(2),
    updatedAt: daysAgo(0.1),
  }

  // Bauvorhaben 3: abgeschlossene Mängelbeseitigung - zeigt die neue Projektstatus-Regel
  // (das Statusfeld selbst wird hier direkt gesetzt, die Regel greift live bei künftigen Fällen).
  const fischerElektro = contacts.find((c) => c.name === 'Fischer Elektrotechnik')
  const inst3 = spreadTimestamps(
    complete(createInstance(maengelTpl, { title: 'Mängel Fischer Elektro' }, roles, true).instance, 'tpl-maengel', 'aufnehmen', 'bewerten', 'beheben', 'abnahme'),
    10,
  )
  const project3: Project = {
    id: crypto.randomUUID(),
    title: 'Mängelbeseitigung Fischer Elektro',
    status: 'abgeschlossen',
    customerContactId: fischerElektro?.id,
    folderNote: 'Server\\Projekte\\2026\\Fischer_Maengel',
    phases: [],
    files: [],
    documents: [],
    externalGrants: [],
    createdAt: daysAgo(10),
    updatedAt: daysAgo(1),
  }

  const instances: ProcessInstance[] = [
    { ...inst1a, projectId: project1.id },
    { ...inst1b, projectId: project1.id },
    { ...inst2, projectId: project2.id },
    { ...inst3, projectId: project3.id },
  ]
  const projects: Project[] = [project1, project2, project3]

  const adHocTasks: AdHocTask[] = [
    {
      id: crypto.randomUUID(),
      title: 'Firmenfahrzeug TÜV-Termin vereinbaren',
      priority: 'normal',
      status: 'offen',
      createdByUserId: currentUserId,
      createdAt: daysAgo(4),
      updatedAt: daysAgo(4),
    },
    {
      id: crypto.randomUUID(),
      title: 'Neue Baustellenschilder bestellen',
      priority: 'niedrig',
      status: 'offen',
      createdByUserId: currentUserId,
      createdAt: daysAgo(2),
      updatedAt: daysAgo(2),
    },
    {
      id: crypto.randomUUID(),
      title: 'Betriebsweihnachtsfeier organisieren',
      description: 'Location und Termin klären, Einladungen verschicken.',
      priority: 'niedrig',
      status: 'offen',
      createdByUserId: currentUserId,
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1),
    },
  ]

  // `mapRoleToDb`/`mapTeamToDb`/`mapQualificationTypeToDb`/`mapEscalationRuleToDb`/
  // `mapAutomationRuleToDb` schreiben `id` bewusst nicht mit (die normalen App-Aktionen für
  // diese fünf Entitäten brauchen anders als bei Kontakten/Vorlagen/Checklisten/Systemen keine
  // synchron zurückgegebene ID, siehe `useAppStore.tsx`) - hier aber unverzichtbar, sonst
  // vergibt Postgres eigene Ids und jeder Querverweis (z.B. `process_templates.main_role_id`)
  // lief zuvor ins Leere (per Fremdschlüsselfehler beim ersten Testlauf aufgefallen). Postgres
  // akzeptiert einen explizit mitgegebenen Wert für eine Spalte mit `default gen_random_uuid()`
  // anstandslos - der Default greift nur, wenn kein Wert übergeben wird.
  console.log('\nSchreibe nach Supabase ...')
  await insertOrThrow(supabase, 'roles', roles.map((r) => ({ ...mapRoleToDb(r, organizationId), id: r.id })))
  await insertOrThrow(supabase, 'teams', teams.map((t) => ({ ...mapTeamToDb(t, organizationId), id: t.id })))
  await insertOrThrow(
    supabase,
    'qualification_types',
    qualificationTypes.map((q) => ({ ...mapQualificationTypeToDb(q, organizationId), id: q.id })),
  )
  await insertOrThrow(supabase, 'contacts', contacts.map((c) => mapContactToDb(c, organizationId)))
  await insertOrThrow(supabase, 'checklist_templates', checklistTemplates.map((c) => mapChecklistTemplateToDb(c, organizationId)))
  await insertOrThrow(supabase, 'systems', systems.map((s) => mapSystemToDb(s, organizationId)))
  await insertOrThrow(supabase, 'process_groups', processGroups.map((g) => mapProcessGroupToDb(g, organizationId)))
  await insertOrThrow(supabase, 'process_templates', templates.map((t) => mapProcessTemplateToDb(t, organizationId)))
  await insertOrThrow(supabase, 'project_types', projectTypes.map((p) => mapProjectTypeToDb(p, organizationId)))
  await insertOrThrow(
    supabase,
    'escalation_rules',
    escalationRules.map((r) => ({ ...mapEscalationRuleToDb(r, organizationId), id: r.id })),
  )
  await insertOrThrow(
    supabase,
    'automation_rules',
    automationRules.map((r) => ({ ...mapAutomationRuleToDb(r, organizationId), id: r.id })),
  )
  await insertOrThrow(supabase, 'projects', projects.map((p) => mapProjectToDb(p, organizationId)))
  await insertOrThrow(supabase, 'process_instances', instances.map((i) => mapProcessInstanceToDb(i, organizationId)))
  await insertOrThrow(supabase, 'ad_hoc_tasks', adHocTasks.map((t) => mapAdHocTaskToDb(t, organizationId)))

  console.log('\nFertig. Die Organisation hat jetzt:')
  console.log(`  ${roles.length} Rollen, ${teams.length} Teams, ${contacts.length} Kontakte`)
  console.log(`  ${templates.length} Prozessvorlagen in ${processGroups.length} Prozessgruppen`)
  console.log(`  ${projectTypes.length} Projektarten, ${projects.length} Bauvorhaben mit ${instances.length} laufenden/abgeschlossenen Prozessen`)
  console.log(`  ${adHocTasks.length} eigenständige Aufgaben`)
  console.log('\nJetzt einfach in der App anmelden und ansehen.')
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nFehler:', err instanceof Error ? err.message : err)
    process.exit(1)
  })
