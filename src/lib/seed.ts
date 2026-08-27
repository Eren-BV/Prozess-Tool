import type {
  AppData,
  AutomationRule,
  ChecklistItem,
  ChecklistTemplate,
  Contact,
  Duration,
  EscalationRule,
  NodeKind,
  NotifyRule,
  Permissions,
  ProcessEdge,
  ProcessNode,
  ProcessTemplate,
  QualificationType,
  Role,
  System,
  Team,
  User,
  UserQualification,
} from '../types/process'
import { autoLayout } from './layout'
import { BASE_PERMISSIONS, FULL_PERMISSIONS } from './permissions'

/**
 * Startinhalte der Demo: Rollen, ein Ausschnitt der Prozessbibliothek (Konzept §15)
 * und zwei bereits laufende Projekte, damit das Tool nicht leer startet.
 */

/** Kurzform, damit die Rollenliste unten lesbar bleibt - startet immer von der restriktiven Basis. */
const perm = (overrides: Partial<Permissions>): Permissions => ({ ...BASE_PERMISSIONS, ...overrides })

const ROLES: Role[] = [
  {
    id: 'rolle-gf',
    name: 'Geschäftsführer',
    color: '#f97316',
    description: 'Gesamtverantwortung, Freigaben ab Schwellenwert',
    permissions: FULL_PERMISSIONS,
  },
  {
    id: 'rolle-vertrieb',
    name: 'Vertrieb',
    color: '#3b82f6',
    description: 'Angebote, Kundenkontakt, Abschluss',
    permissions: perm({
      modulProzesse: true,
      modulProjekte: true,
      prozesseStarten: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'alle',
    }),
  },
  {
    id: 'rolle-innendienst',
    name: 'Innendienst',
    color: '#06b6d4',
    description: 'Erfassung, Terminierung, Rückfragen',
    permissions: perm({
      modulProzesse: true,
      modulProjekte: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'eingeschraenkt',
    }),
  },
  {
    id: 'rolle-kalkulator',
    name: 'Kalkulator',
    color: '#8b5cf6',
    description: 'Massen, Preise, Nachunternehmerangebote',
    permissions: perm({
      modulProzesse: true,
      modulProjekte: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'eingeschraenkt',
    }),
  },
  {
    // Beispiel-Rolle aus dem Konzept: Projekte/Aufgaben/Prozesse ansehen, aber nicht
    // verändern; Kontakte eingeschränkt; keine Auswertungen, keine Benutzerverwaltung.
    id: 'rolle-bauleiter',
    name: 'Bauleiter',
    color: '#22c55e',
    description: 'Baustellenverantwortung vor Ort',
    permissions: perm({
      modulProzesse: true,
      modulProjekte: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'eingeschraenkt',
    }),
  },
  {
    id: 'rolle-projektleiter',
    name: 'Projektleiter',
    color: '#14b8a6',
    description: 'Termine, Kosten, Qualität im Projekt',
    permissions: perm({
      modulProzesse: true,
      modulProjekte: true,
      modulChecklisten: true,
      projekteSichtbarkeit: 'alle',
      prozesseBearbeiten: true,
      prozesseStarten: true,
      fremdeAufgabenSehen: true,
      dateienHochladen: true,
      dateienAendern: true,
      kontakteSichtbarkeit: 'alle',
      checklistenBearbeiten: true,
      datenExportieren: true,
      auswertungenSehen: true,
    }),
  },
  {
    id: 'rolle-einkauf',
    name: 'Einkauf',
    color: '#eab308',
    description: 'Material, Lieferanten, Bestellungen',
    permissions: perm({
      modulProjekte: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'alle',
    }),
  },
  {
    id: 'rolle-buchhaltung',
    name: 'Buchhaltung',
    color: '#ec4899',
    description: 'Rechnungen, Zahlungen, DATEV',
    permissions: perm({
      modulProjekte: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'alle',
      datenExportieren: true,
    }),
  },
  {
    id: 'rolle-monteur',
    name: 'Monteur',
    color: '#64748b',
    description: 'Ausführung auf der Baustelle',
    permissions: perm({
      modulProjekte: true,
      dateienHochladen: true,
    }),
  },
  {
    id: 'rolle-personal',
    name: 'Personal',
    color: '#a855f7',
    description: 'Bewerbungen, Verträge, Onboarding',
    permissions: perm({
      modulProjekte: true,
      modulChecklisten: true,
      modulRollenBenutzer: true,
      dateienHochladen: true,
      kontakteSichtbarkeit: 'eingeschraenkt',
      benutzerverwaltung: true,
      checklistenBearbeiten: true,
    }),
  },
]

const SYSTEMS: System[] = ['CRM', 'Outlook', 'ERP', 'Excel', 'DATEV', 'WhatsApp', 'Telefon', 'Baustellensoftware', 'BuildVision'].map(
  (name, i) => ({ id: `system-seed-${i}`, name, kind: 'sonstiges' }),
)

/** Organisationsebene über die fachliche Rolle hinaus (Konzept "Teams/Abteilungen") - mit eigener Kapazitätssicht. */
const TEAMS: Team[] = [
  { id: 'team-baustelle-nord', name: 'Baustellenteam Nord', color: '#22c55e', description: 'Ausführung vor Ort', leadUserId: 'user-mueller' },
  { id: 'team-verwaltung', name: 'Innendienst & Verwaltung', color: '#06b6d4', description: 'Büro, Einkauf, Buchhaltung', leadUserId: 'user-krueger' },
]

/** Qualifikationskatalog (Konzept "Qualifikationsmanagement") - global gepflegt, damit Nachweis und Anforderung dieselbe Qualifikation referenzieren. */
const QUALIFICATION_TYPES: QualificationType[] = [
  { id: 'qual-kranschein', name: 'Kranschein', category: 'fuehrerschein' },
  { id: 'qual-erste-hilfe', name: 'Erste-Hilfe-Kurs', category: 'zertifikat', description: 'Auffrischung alle 2 Jahre empfohlen.' },
  { id: 'qual-scc', name: 'SCC-Zertifikat Arbeitssicherheit', category: 'zertifikat' },
  { id: 'qual-staplerschein', name: 'Staplerschein', category: 'fuehrerschein' },
]

const daysFromNow = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString()

const qualification = (typeId: string, obtainedDaysAgo: number, expiresInDays?: number): UserQualification => ({
  id: `${typeId}-${obtainedDaysAgo}`,
  qualificationTypeId: typeId,
  obtainedAt: daysFromNow(-obtainedDaysAgo),
  expiresAt: expiresInDays === undefined ? undefined : daysFromNow(expiresInDays),
})

/** Ein Mensch je Rolle - deckt sich mit den Beispielen im Konzept (Thomas Müller/Bauleiter, Anna Schmidt/Innendienst). */
const USERS: User[] = [
  { id: 'user-bauer', name: 'Michael Bauer', email: 'bauer@es-wohnbau.de', roleIds: ['rolle-gf'], isAdmin: true },
  { id: 'user-hoffmann', name: 'Julia Hoffmann', email: 'hoffmann@es-wohnbau.de', roleIds: ['rolle-vertrieb'] },
  {
    id: 'user-schmidt',
    name: 'Anna Schmidt',
    email: 'schmidt@es-wohnbau.de',
    roleIds: ['rolle-innendienst'],
    teamId: 'team-verwaltung',
  },
  { id: 'user-vogel', name: 'Elena Vogel', email: 'vogel@es-wohnbau.de', roleIds: ['rolle-kalkulator'] },
  {
    id: 'user-mueller',
    name: 'Thomas Müller',
    email: 'mueller@es-wohnbau.de',
    roleIds: ['rolle-bauleiter'],
    teamId: 'team-baustelle-nord',
    // Kranschein läuft bald ab - zeigt die Warnung in Auswertungen/Qualifikationsmatrix.
    qualifications: [qualification('qual-kranschein', 720, 18), qualification('qual-erste-hilfe', 200, 530)],
  },
  { id: 'user-krueger', name: 'Sabine Krüger', email: 'krueger@es-wohnbau.de', roleIds: ['rolle-projektleiter'], teamId: 'team-verwaltung' },
  { id: 'user-keller', name: 'Nina Keller', email: 'keller@es-wohnbau.de', roleIds: ['rolle-einkauf'], teamId: 'team-verwaltung' },
  { id: 'user-lang', name: 'Peter Lang', email: 'lang@es-wohnbau.de', roleIds: ['rolle-buchhaltung'], teamId: 'team-verwaltung' },
  {
    id: 'user-weiss',
    name: 'Jonas Weiß',
    email: 'weiss@es-wohnbau.de',
    roleIds: ['rolle-monteur'],
    teamId: 'team-baustelle-nord',
    // Staplerschein ist bereits abgelaufen - zeigt den "abgelaufen"-Zustand.
    qualifications: [qualification('qual-staplerschein', 900, -14), qualification('qual-erste-hilfe', 100, 600)],
  },
  { id: 'user-wagner', name: 'Lisa Wagner', email: 'wagner@es-wohnbau.de', roleIds: ['rolle-personal'] },
]

/** Externe Beteiligte - Kunden, Nachunternehmer, Planer (Konzept "Kontakte"). */
const CONTACTS: Contact[] = [
  {
    id: 'kontakt-mueller',
    name: 'Max Müller',
    kind: 'kunde',
    email: 'max.mueller@web.de',
    phone: '0171 2345678',
    address: 'Ahornweg 4, 82031 Grünwald',
  },
  {
    id: 'kontakt-weber',
    name: 'Weber Bauhof GmbH',
    kind: 'kunde',
    company: 'Weber Bauhof GmbH',
    email: 'info@weber-bauhof.de',
    phone: '089 445566',
  },
  {
    id: 'kontakt-kerstner',
    name: 'Kerstner Architekten',
    kind: 'architekt',
    company: 'Kerstner Architekten PartG',
    email: 'kontakt@kerstner-architekten.de',
    phone: '089 778899',
  },
  {
    id: 'kontakt-reuter',
    name: 'Ingenieurbüro Reuter',
    kind: 'planer',
    company: 'Reuter Statik & Tragwerksplanung',
    email: 'buero@reuter-statik.de',
  },
  {
    id: 'kontakt-fischer-elektro',
    name: 'Fischer Elektrotechnik',
    kind: 'nachunternehmer',
    company: 'Fischer Elektrotechnik GmbH',
    email: 'auftrag@fischer-elektro.de',
    phone: '089 112233',
  },
  {
    id: 'kontakt-stahl-baustoffe',
    name: 'Stahl & Söhne Baustoffe',
    kind: 'lieferant',
    company: 'Stahl & Söhne Baustoffhandel',
    email: 'verkauf@stahl-baustoffe.de',
  },
  {
    id: 'kontakt-nowak',
    name: 'Sanitär Nowak',
    kind: 'nachunternehmer',
    company: 'Nowak Sanitär & Heizung',
    email: 'info@sanitaer-nowak.de',
  },
]

/**
 * Checklisten-Bibliothek: dieselben Punkte, die bislang nur lokal in einzelnen
 * Prozessschritten steckten, jetzt zentral - Schritte verweisen künftig hierher
 * (Konzept "Checklisten-Bibliothek").
 */
const CHECKLIST_TEMPLATES: ChecklistTemplate[] = [
  {
    id: 'checkliste-baustellenstart',
    name: 'Baustellenstart',
    version: 1,
    updatedAt: new Date().toISOString(),
    items: [
      { id: 'ct-bs-1', label: 'Sicherheitsunterweisung durchgeführt', required: true },
      { id: 'ct-bs-2', label: 'Zufahrt und Lagerplatz geklärt', required: true },
      { id: 'ct-bs-3', label: 'Ansprechpartner Kunde bekannt', required: true },
      { id: 'ct-bs-4', label: 'Baustrom und Wasser verfügbar', required: true },
    ],
  },
  {
    id: 'checkliste-abnahme',
    name: 'Abnahme',
    version: 1,
    updatedAt: new Date().toISOString(),
    items: [
      { id: 'ct-ab-1', label: 'Restleistungen notiert', required: true },
      { id: 'ct-ab-2', label: 'Protokoll unterschrieben', required: true },
      { id: 'ct-ab-3', label: 'Fotos abgelegt', required: false },
    ],
  },
  {
    id: 'checkliste-onboarding',
    name: 'Mitarbeiter-Onboarding',
    version: 1,
    updatedAt: new Date().toISOString(),
    items: [
      { id: 'ct-on-1', label: 'Arbeitskleidung bestellt', required: true },
      { id: 'ct-on-2', label: 'Werkzeug zugewiesen', required: true },
      { id: 'ct-on-3', label: 'Zugänge eingerichtet', required: true },
      { id: 'ct-on-4', label: 'Pate benannt', required: false },
    ],
  },
  {
    id: 'checkliste-rechnungspruefung',
    name: 'Rechnungsprüfung',
    version: 1,
    updatedAt: new Date().toISOString(),
    items: [
      { id: 'ct-rp-1', label: 'Bestellung vorhanden', required: true },
      { id: 'ct-rp-2', label: 'Lieferschein abgeglichen', required: true },
      { id: 'ct-rp-3', label: 'Preis entspricht Vereinbarung', required: true },
    ],
  },
  {
    id: 'checkliste-arbeitssicherheit',
    name: 'Arbeitssicherheit',
    version: 1,
    updatedAt: new Date().toISOString(),
    items: [
      { id: 'ct-as-1', label: 'Schutzausrüstung vorhanden', required: true },
      { id: 'ct-as-2', label: 'Baustelle abgesichert', required: true },
      { id: 'ct-as-3', label: 'Erste-Hilfe-Material geprüft', required: false },
    ],
  },
]

// --- kleiner Builder, damit die Vorlagen unten lesbar bleiben --------------------

interface NodeSpec {
  role?: string
  area?: string
  system?: string
  description?: string
  checklist?: [string, boolean][]
  duration?: Duration
  condition?: string
  notify?: NotifyRule[]
  wait?: ProcessNode['wait']
  requiredQualificationTypeIds?: string[]
}

class Builder {
  nodes: ProcessNode[] = []
  edges: ProcessEdge[] = []
  private seq = 0
  private prefix: string

  constructor(prefix: string) {
    this.prefix = prefix
  }

  add(key: string, kind: NodeKind, name: string, spec: NodeSpec = {}): string {
    const id = `${this.prefix}-${key}`
    const checklist: ChecklistItem[] = (spec.checklist ?? []).map(([label, required], i) => ({
      id: `${id}-c${i}`,
      label,
      required,
    }))
    this.nodes.push({
      id,
      kind,
      name,
      description: spec.description,
      roleId: spec.role,
      area: spec.area,
      system: spec.system,
      checklist,
      duration: spec.duration,
      notify: spec.notify ?? [],
      condition: spec.condition,
      wait: spec.wait,
      requiredQualificationTypeIds: spec.requiredQualificationTypeIds,
      position: { x: 0, y: 0 },
    })
    return id
  }

  link(from: string, to: string, label?: string): void {
    this.edges.push({ id: `${this.prefix}-e${this.seq++}`, from, to, label })
  }
}

function build(
  id: string,
  name: string,
  category: string,
  description: string,
  mainRoleId: string,
  daysAgo: number,
  make: (b: Builder) => void,
): ProcessTemplate {
  const b = new Builder(id)
  make(b)
  const updatedAt = new Date(Date.now() - daysAgo * 86_400_000).toISOString()
  const template: ProcessTemplate = {
    id,
    name,
    category,
    description,
    status: 'aktiv',
    version: 1,
    mainRoleId,
    nodes: b.nodes,
    edges: b.edges,
    createdAt: updatedAt,
    updatedAt,
  }
  // Seed-Vorlagen bringen keine Koordinaten mit - Layout einmalig berechnen.
  return { ...template, nodes: autoLayout(template) }
}

const min = (value: number): Duration => ({ value, unit: 'min' })
const std = (value: number): Duration => ({ value, unit: 'std' })
const tage = (value: number): Duration => ({ value, unit: 'tage' })

// --- Vorlagen -------------------------------------------------------------------

const kundenanfrage = build(
  'tpl-anfrage',
  'Neue Kundenanfrage bearbeiten',
  'Vertrieb',
  'Von der eingehenden Anfrage über die Qualifizierung bis zum Termin oder zur Absage.',
  'rolle-vertrieb',
  2,
  (b) => {
    const start = b.add('start', 'start', 'Anfrage eingegangen', { area: 'Vertrieb', system: 'CRM' })
    const pruefen = b.add('pruefen', 'aufgabe', 'Anfrage prüfen', {
      role: 'rolle-innendienst',
      area: 'Vertrieb',
      system: 'CRM',
      description: 'Neue Kundenanfrage auf Vollständigkeit prüfen und im CRM erfassen.',
      duration: min(15),
      checklist: [
        ['Kontaktdaten vorhanden', true],
        ['Leistungsart angegeben', true],
        ['Standort vorhanden', true],
        ['Projektzeitraum vorhanden', false],
      ],
      notify: [{ roleId: 'rolle-vertrieb', trigger: 'abschluss' }],
    })
    const qualifiziert = b.add('qualifiziert', 'entscheidung', 'Kunde qualifiziert?', {
      role: 'rolle-vertrieb',
      area: 'Vertrieb',
      system: 'CRM',
      condition: 'Passt die Anfrage zu Leistungsspektrum, Region und Budget?',
      description: 'Entscheiden, ob die Anfrage weiterverfolgt wird.',
      duration: min(20),
    })
    const termin = b.add('termin', 'aufgabe', 'Termin vereinbaren', {
      role: 'rolle-vertrieb',
      area: 'Vertrieb',
      system: 'Outlook',
      description: 'Vor-Ort-Termin mit dem Kunden abstimmen und im Kalender eintragen.',
      duration: min(30),
    })
    const bestaetigung = b.add('bestaetigung', 'dokument', 'Terminbestätigung senden', {
      role: 'rolle-innendienst',
      area: 'Vertrieb',
      system: 'Outlook',
      description: 'Schriftliche Bestätigung mit Termin, Ansprechpartner und Anfahrt versenden.',
      duration: min(10),
    })
    const absage = b.add('absage', 'dokument', 'Absage senden', {
      role: 'rolle-innendienst',
      area: 'Vertrieb',
      system: 'Outlook',
      description: 'Freundliche Absage mit Begründung versenden und im CRM vermerken.',
      duration: min(10),
    })
    const gewonnen = b.add('ende-termin', 'ende', 'Termin steht')
    const verloren = b.add('ende-absage', 'ende', 'Anfrage abgelehnt')

    b.link(start, pruefen)
    b.link(pruefen, qualifiziert)
    b.link(qualifiziert, termin, 'JA')
    b.link(qualifiziert, absage, 'NEIN')
    b.link(termin, bestaetigung)
    b.link(bestaetigung, gewonnen)
    b.link(absage, verloren)
  },
)

const angebot = build(
  'tpl-angebot',
  'Angebot erstellen',
  'Vertrieb',
  'Aufmaß, Kalkulation, Freigabe und Nachfassen bis zur Kundenentscheidung.',
  'rolle-vertrieb',
  5,
  (b) => {
    const start = b.add('start', 'start', 'Termin durchgeführt', { area: 'Vertrieb' })
    const aufmass = b.add('aufmass', 'dokument', 'Aufmaß erstellen', {
      role: 'rolle-bauleiter',
      area: 'Vertrieb',
      system: 'Baustellensoftware',
      description: 'Massen vor Ort aufnehmen, fotografieren und digital hinterlegen.',
      duration: std(2),
      checklist: [
        ['Räume vermessen', true],
        ['Fotos abgelegt', true],
        ['Besonderheiten notiert', false],
      ],
    })
    const kalkulation = b.add('kalkulation', 'aufgabe', 'Angebot kalkulieren', {
      role: 'rolle-kalkulator',
      area: 'Vertrieb',
      system: 'ERP',
      description: 'Material, Lohn und Nachunternehmerleistungen kalkulieren.',
      duration: std(4),
    })
    const nuAnfrage = b.add('nu', 'aufgabe', 'Nachunternehmer anfragen', {
      role: 'rolle-einkauf',
      area: 'Einkauf',
      system: 'Outlook',
      description: 'Preise für Fremdleistungen einholen und in die Kalkulation geben.',
      duration: std(3),
    })
    const budget = b.add('budget', 'entscheidung', 'Auftragswert über 50.000 €?', {
      role: 'rolle-kalkulator',
      area: 'Vertrieb',
      condition: 'Liegt die Angebotssumme über der Freigabegrenze von 50.000 €?',
      duration: min(10),
    })
    const freigabe = b.add('freigabe', 'aufgabe', 'Freigabe Geschäftsführung', {
      role: 'rolle-gf',
      area: 'Vertrieb',
      system: 'BuildVision',
      description: 'Kalkulation und Konditionen prüfen und freigeben.',
      duration: std(1),
      notify: [{ roleId: 'rolle-vertrieb', trigger: 'abschluss' }],
    })
    const dokument = b.add('dokument', 'dokument', 'Angebot schreiben', {
      role: 'rolle-vertrieb',
      area: 'Vertrieb',
      system: 'ERP',
      description: 'Angebot aus der Kalkulation erzeugen, Texte prüfen und versenden.',
      duration: std(1),
      checklist: [
        ['Leistungsbeschreibung vollständig', true],
        ['Zahlungsbedingungen geprüft', true],
        ['Gültigkeitsdatum gesetzt', true],
      ],
    })
    const warten = b.add('warten', 'warten', 'Auf Kundenrückmeldung warten', {
      area: 'Vertrieb',
      wait: { kind: 'dauer', duration: tage(7) },
      description: 'Sieben Tage Reaktionszeit abwarten, danach aktiv nachfassen.',
    })
    const nachfassen = b.add('nachfassen', 'aufgabe', 'Angebot nachfassen', {
      role: 'rolle-vertrieb',
      area: 'Vertrieb',
      system: 'Telefon',
      description: 'Kunden anrufen, offene Fragen klären und Entscheidung erfragen.',
      duration: min(30),
    })
    const entscheidung = b.add('angenommen', 'entscheidung', 'Angebot angenommen?', {
      role: 'rolle-vertrieb',
      area: 'Vertrieb',
      condition: 'Hat der Kunde beauftragt?',
      duration: min(10),
    })
    const auftrag = b.add('auftrag', 'benachrichtigung', 'Projektleitung informieren', {
      role: 'rolle-vertrieb',
      area: 'Projektabwicklung',
      description: 'Auftragseingang an die Projektleitung übergeben.',
      notify: [
        { roleId: 'rolle-projektleiter', trigger: 'start' },
        { roleId: 'rolle-gf', trigger: 'start' },
      ],
    })
    const gewonnen = b.add('ende-gewonnen', 'ende', 'Auftrag gewonnen')
    const verloren = b.add('ende-verloren', 'ende', 'Auftrag verloren')

    b.link(start, aufmass)
    b.link(aufmass, kalkulation)
    b.link(aufmass, nuAnfrage)
    // Zusammenführung: kalkuliert wird erst final, wenn auch die NU-Preise da sind.
    b.link(kalkulation, budget)
    b.link(nuAnfrage, budget)
    b.link(budget, freigabe, 'JA')
    b.link(budget, dokument, 'NEIN')
    b.link(freigabe, dokument)
    b.link(dokument, warten)
    b.link(warten, nachfassen)
    b.link(nachfassen, entscheidung)
    b.link(entscheidung, auftrag, 'JA')
    b.link(entscheidung, verloren, 'NEIN')
    b.link(auftrag, gewonnen)
  },
)

const baustelle = build(
  'tpl-baustelle',
  'Baustelle starten',
  'Projektabwicklung',
  'Arbeitsvorbereitung mit parallelen Strängen bis zum tatsächlichen Baubeginn.',
  'rolle-projektleiter',
  1,
  (b) => {
    const start = b.add('start', 'start', 'Auftrag erteilt', { area: 'Projektabwicklung' })
    const uebernahme = b.add('uebernahme', 'aufgabe', 'Auftrag übernehmen', {
      role: 'rolle-projektleiter',
      area: 'Projektabwicklung',
      system: 'ERP',
      description: 'Auftrag anlegen, Kalkulation übernehmen und Projektordner aufsetzen.',
      duration: std(2),
    })
    const material = b.add('material', 'aufgabe', 'Material bestellen', {
      role: 'rolle-einkauf',
      area: 'Einkauf',
      system: 'ERP',
      description: 'Material nach Stückliste bestellen und Liefertermin sichern.',
      duration: std(3),
    })
    const personal = b.add('personal', 'aufgabe', 'Kolonne einplanen', {
      role: 'rolle-bauleiter',
      area: 'Bauleitung',
      system: 'Baustellensoftware',
      description: 'Monteure und Geräte für den Ausführungszeitraum einplanen.',
      duration: std(1),
      requiredQualificationTypeIds: ['qual-erste-hilfe'],
    })
    const genehmigung = b.add('genehmigung', 'dokument', 'Genehmigungen prüfen', {
      role: 'rolle-projektleiter',
      area: 'Projektabwicklung',
      description: 'Baugenehmigung, Halteverbot und Anmeldungen prüfen.',
      duration: std(2),
      checklist: [
        ['Baugenehmigung liegt vor', true],
        ['Halteverbot beantragt', false],
        ['Anmeldung Bauamt erfolgt', false],
      ],
    })
    const lieferung = b.add('lieferung', 'warten', 'Auf Materiallieferung warten', {
      area: 'Einkauf',
      wait: { kind: 'ereignis', event: 'Material auf der Baustelle angeliefert' },
      description: 'Baubeginn erst nach bestätigter Anlieferung.',
    })
    const einweisung = b.add('einweisung', 'checkliste', 'Baustelleneinweisung', {
      role: 'rolle-bauleiter',
      area: 'Bauleitung',
      description: 'Alle Punkte müssen vor dem ersten Arbeitstag abgehakt sein.',
      duration: std(1),
      checklist: [
        ['Sicherheitsunterweisung durchgeführt', true],
        ['Zufahrt und Lagerplatz geklärt', true],
        ['Ansprechpartner Kunde bekannt', true],
        ['Baustrom und Wasser verfügbar', true],
      ],
    })
    const info = b.add('info', 'benachrichtigung', 'Kunde über Baubeginn informieren', {
      role: 'rolle-innendienst',
      area: 'Projektabwicklung',
      notify: [{ roleId: 'rolle-projektleiter', trigger: 'start' }],
    })
    const ende = b.add('ende', 'ende', 'Baustelle läuft')

    b.link(start, uebernahme)
    // Drei Stränge laufen parallel an.
    b.link(uebernahme, material)
    b.link(uebernahme, personal)
    b.link(uebernahme, genehmigung)
    b.link(material, lieferung)
    // Zusammenführung: die Einweisung startet erst, wenn alle drei Stränge fertig sind.
    b.link(lieferung, einweisung)
    b.link(personal, einweisung)
    b.link(genehmigung, einweisung)
    b.link(einweisung, info)
    b.link(info, ende)
  },
)

const rechnung = build(
  'tpl-rechnung',
  'Eingangsrechnung prüfen',
  'Verwaltung',
  'Sachliche und rechnerische Prüfung bis zur Freigabe für die Zahlung.',
  'rolle-buchhaltung',
  9,
  (b) => {
    const start = b.add('start', 'start', 'Rechnung eingegangen', { area: 'Buchhaltung', system: 'Outlook' })
    const erfassen = b.add('erfassen', 'aufgabe', 'Rechnung erfassen', {
      role: 'rolle-buchhaltung',
      area: 'Buchhaltung',
      system: 'DATEV',
      description: 'Rechnung digitalisieren, Lieferant und Projekt zuordnen.',
      duration: min(15),
    })
    const sachlich = b.add('sachlich', 'aufgabe', 'Sachlich prüfen', {
      role: 'rolle-projektleiter',
      area: 'Projektabwicklung',
      system: 'ERP',
      description: 'Leistung, Menge und Preis gegen Bestellung und Lieferschein prüfen.',
      duration: min(30),
      checklist: [
        ['Bestellung vorhanden', true],
        ['Lieferschein abgeglichen', true],
        ['Preis entspricht Vereinbarung', true],
      ],
    })
    const korrekt = b.add('korrekt', 'entscheidung', 'Rechnung korrekt?', {
      role: 'rolle-buchhaltung',
      area: 'Buchhaltung',
      condition: 'Stimmen Leistung, Menge und Betrag?',
      duration: min(10),
    })
    const klaeren = b.add('klaeren', 'aufgabe', 'Differenz mit Lieferant klären', {
      role: 'rolle-einkauf',
      area: 'Einkauf',
      system: 'Telefon',
      description: 'Abweichung klären und Gutschrift oder korrigierte Rechnung anfordern.',
      duration: std(1),
    })
    const freigeben = b.add('freigeben', 'aufgabe', 'Zur Zahlung freigeben', {
      role: 'rolle-buchhaltung',
      area: 'Buchhaltung',
      system: 'DATEV',
      description: 'Skontofrist prüfen und Zahlung terminieren.',
      duration: min(15),
      notify: [{ roleId: 'rolle-gf', trigger: 'abschluss' }],
    })
    const ende = b.add('ende', 'ende', 'Rechnung freigegeben')

    b.link(start, erfassen)
    b.link(erfassen, sachlich)
    b.link(sachlich, korrekt)
    b.link(korrekt, freigeben, 'JA')
    b.link(korrekt, klaeren, 'NEIN')
    // Rücksprung: nach der Klärung wird erneut geprüft.
    b.link(klaeren, korrekt)
    b.link(freigeben, ende)
  },
)

const einstellung = build(
  'tpl-personal',
  'Mitarbeiter einstellen',
  'Personal',
  'Von der Bewerbung über das Gespräch bis zum ersten Arbeitstag.',
  'rolle-personal',
  14,
  (b) => {
    const start = b.add('start', 'start', 'Bewerbung eingegangen', { area: 'Personal', system: 'Outlook' })
    const sichten = b.add('sichten', 'aufgabe', 'Bewerbung sichten', {
      role: 'rolle-personal',
      area: 'Personal',
      system: 'Excel',
      description: 'Unterlagen auf Qualifikation und Vollständigkeit prüfen.',
      duration: min(20),
    })
    const passend = b.add('passend', 'entscheidung', 'Profil passend?', {
      role: 'rolle-personal',
      area: 'Personal',
      condition: 'Passen Qualifikation und Verfügbarkeit zur offenen Stelle?',
      duration: min(15),
    })
    const gespraech = b.add('gespraech', 'aufgabe', 'Gespräch führen', {
      role: 'rolle-gf',
      area: 'Personal',
      description: 'Vorstellungsgespräch führen und Eindruck dokumentieren.',
      duration: std(1),
    })
    const absage = b.add('absage', 'dokument', 'Absage versenden', {
      role: 'rolle-personal',
      area: 'Personal',
      system: 'Outlook',
      duration: min(10),
    })
    const vertrag = b.add('vertrag', 'dokument', 'Arbeitsvertrag erstellen', {
      role: 'rolle-personal',
      area: 'Personal',
      system: 'DATEV',
      description: 'Vertrag erstellen, prüfen lassen und zur Unterschrift versenden.',
      duration: std(2),
    })
    const rueckmeldung = b.add('rueckmeldung', 'warten', 'Auf unterschriebenen Vertrag warten', {
      area: 'Personal',
      wait: { kind: 'ereignis', event: 'Unterschriebener Vertrag liegt vor' },
    })
    const onboarding = b.add('onboarding', 'checkliste', 'Onboarding vorbereiten', {
      role: 'rolle-personal',
      area: 'Personal',
      duration: std(3),
      checklist: [
        ['Arbeitskleidung bestellt', true],
        ['Werkzeug zugewiesen', true],
        ['Zugänge eingerichtet', true],
        ['Pate benannt', false],
      ],
      notify: [{ roleId: 'rolle-bauleiter', trigger: 'abschluss' }],
    })
    const eingestellt = b.add('ende-ja', 'ende', 'Mitarbeiter eingestellt')
    const abgelehnt = b.add('ende-nein', 'ende', 'Bewerbung abgelehnt')

    b.link(start, sichten)
    b.link(sichten, passend)
    b.link(passend, gespraech, 'JA')
    b.link(passend, absage, 'NEIN')
    b.link(gespraech, vertrag)
    b.link(vertrag, rueckmeldung)
    b.link(rueckmeldung, onboarding)
    b.link(onboarding, eingestellt)
    b.link(absage, abgelehnt)
  },
)

const maengel = build(
  'tpl-maengel',
  'Mängel bearbeiten',
  'Projektabwicklung',
  'Mängelmeldung aufnehmen, bewerten, beheben und Abnahme dokumentieren.',
  'rolle-bauleiter',
  21,
  (b) => {
    const start = b.add('start', 'start', 'Mangel gemeldet', { area: 'Projektabwicklung' })
    const aufnehmen = b.add('aufnehmen', 'aufgabe', 'Mangel aufnehmen', {
      role: 'rolle-innendienst',
      area: 'Projektabwicklung',
      system: 'Baustellensoftware',
      description: 'Meldung mit Fotos, Ort und Beschreibung erfassen.',
      duration: min(20),
    })
    const bewerten = b.add('bewerten', 'entscheidung', 'Mangel berechtigt?', {
      role: 'rolle-bauleiter',
      area: 'Bauleitung',
      condition: 'Liegt ein von uns verursachter Mangel vor?',
      duration: min(30),
    })
    const beheben = b.add('beheben', 'aufgabe', 'Mangel beheben', {
      role: 'rolle-monteur',
      area: 'Bauleitung',
      description: 'Nacharbeit ausführen und Ergebnis fotografisch dokumentieren.',
      duration: tage(1),
    })
    const ablehnen = b.add('ablehnen', 'dokument', 'Ablehnung begründen', {
      role: 'rolle-bauleiter',
      area: 'Bauleitung',
      system: 'Outlook',
      duration: min(30),
    })
    const abnahme = b.add('abnahme', 'dokument', 'Abnahmeprotokoll erstellen', {
      role: 'rolle-bauleiter',
      area: 'Bauleitung',
      description: 'Behebung mit dem Kunden abnehmen und protokollieren.',
      duration: std(1),
      notify: [{ roleId: 'rolle-projektleiter', trigger: 'abschluss' }],
    })
    const ende = b.add('ende', 'ende', 'Mangel erledigt')
    const endeAbgelehnt = b.add('ende-abgelehnt', 'ende', 'Mangel abgelehnt')

    b.link(start, aufnehmen)
    b.link(aufnehmen, bewerten)
    b.link(bewerten, beheben, 'JA')
    b.link(bewerten, ablehnen, 'NEIN')
    b.link(beheben, abnahme)
    b.link(abnahme, ende)
    b.link(ablehnen, endeAbgelehnt)
  },
)

export const SEED_TEMPLATES: ProcessTemplate[] = [
  kundenanfrage,
  angebot,
  baustelle,
  rechnung,
  einstellung,
  maengel,
]

/** Verknüpft Schritte, die inhaltlich zu einer Bibliotheks-Checkliste passen, damit. */
function linkChecklistTemplates(templates: ProcessTemplate[]): ProcessTemplate[] {
  const linkByNodeId: Record<string, string> = {
    'tpl-baustelle-einweisung': 'checkliste-baustellenstart',
    'tpl-maengel-abnahme': 'checkliste-abnahme',
    'tpl-personal-onboarding': 'checkliste-onboarding',
    'tpl-rechnung-sachlich': 'checkliste-rechnungspruefung',
  }
  const libById = new Map(CHECKLIST_TEMPLATES.map((c) => [c.id, c]))
  return templates.map((t) => ({
    ...t,
    nodes: t.nodes.map((n) => {
      const libId = linkByNodeId[n.id]
      const lib = libId ? libById.get(libId) : undefined
      if (!lib) return n
      return { ...n, checklistTemplateId: lib.id, checklistTemplateVersion: lib.version }
    }),
  }))
}

/** Ein Beispiel-Pflichtnachweis, damit die Funktion in der Demo sichtbar ist. */
function attachCompletionRequirements(templates: ProcessTemplate[]): ProcessTemplate[] {
  const requirementsByNodeId: Record<string, ProcessNode['completionRequirements']> = {
    // "Abdichtung fertig? Erst mit mindestens 3 Fotos." - das Konzept-Beispiel wörtlich umgesetzt.
    'tpl-maengel-abnahme': [{ id: 'req-maengel-fotos', kind: 'fotos', minCount: 3 }],
    'tpl-baustelle-einweisung': [{ id: 'req-baustelle-freigabe', kind: 'freigabe', approverRoleId: 'rolle-projektleiter' }],
  }
  return templates.map((t) => ({
    ...t,
    nodes: t.nodes.map((n) => {
      const requirements = requirementsByNodeId[n.id]
      return requirements ? { ...n, completionRequirements: requirements } : n
    }),
  }))
}

/**
 * Rückwärtsplanung am Konzept-Beispiel: "Fenster bestellen, 8 Wochen vor Einbau" wird
 * hier zur Materialbestellung vor Baustart.
 */
function attachSchedule(templates: ProcessTemplate[]): ProcessTemplate[] {
  const scheduleByNodeId: Record<string, Pick<ProcessNode, 'scheduleAnchor' | 'leadTime'>> = {
    'tpl-baustelle-material': { scheduleAnchor: 'projektstart', leadTime: { value: 8, unit: 'wochen' } },
  }
  return templates.map((t) => ({
    ...t,
    nodes: t.nodes.map((n) => {
      const schedule = scheduleByNodeId[n.id]
      return schedule ? { ...n, ...schedule } : n
    }),
  }))
}

const ESCALATION_RULES: EscalationRule[] = [
  {
    id: 'esk-termin',
    category: 'termin',
    name: 'Überfällige Aufgaben',
    active: true,
    terminStages: [
      { stage: 'mitarbeiter', afterDays: 0 },
      { stage: 'projektleiter', afterDays: 3 },
      { stage: 'geschaeftsfuehrer', afterDays: 7 },
    ],
  },
  {
    id: 'esk-zeit',
    category: 'zeit',
    name: 'Soll-Zeit-Überschreitung',
    active: true,
    zeitSchwellePercent: 50,
    wiederholungenSchwelle: 3,
  },
]

/** Zwei Beispielregeln, damit das Wenn-Dann-Regelwerk in der Demo sichtbar aktiv ist (Konzept "Wenn-Dann-Regelwerk"). */
const AUTOMATION_RULES: AutomationRule[] = [
  {
    id: 'auto-gf-freigabe',
    name: 'Geschäftsführer-Freigaben dokumentieren',
    active: true,
    trigger: 'schritt_abgeschlossen',
    conditions: [{ field: 'rolle', value: 'rolle-gf' }],
    actions: [{ kind: 'aktivitaet_eintragen', text: 'Freigabe durch Geschäftsführung abgeschlossen.' }],
    createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
  },
  {
    id: 'auto-baustelle-start',
    name: 'Bauleiter bei Baustellenstart informieren',
    active: true,
    trigger: 'prozess_gestartet',
    conditions: [{ field: 'vorlage', value: 'tpl-baustelle' }],
    actions: [{ kind: 'benachrichtigen', roleId: 'rolle-bauleiter', text: 'Ein neues Bauvorhaben wurde gestartet - Kolonne rechtzeitig einplanen.' }],
    createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
  },
]

export function createSeedData(): AppData {
  return {
    roles: ROLES,
    users: USERS,
    teams: TEAMS,
    qualificationTypes: QUALIFICATION_TYPES,
    contacts: CONTACTS,
    templates: attachSchedule(attachCompletionRequirements(linkChecklistTemplates(SEED_TEMPLATES))),
    instances: [],
    checklistTemplates: CHECKLIST_TEMPLATES,
    notifications: [],
    systems: SYSTEMS,
    projects: [],
    activity: [],
    documentComparisons: [],
    escalationRules: ESCALATION_RULES,
    automationRules: AUTOMATION_RULES,
    adHocTasks: [],
    processGroups: [],
    projectTypes: [],
  }
}
