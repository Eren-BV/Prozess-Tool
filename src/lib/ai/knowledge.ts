import type { Duration, NodeKind } from '../../types/process'

/**
 * Fachwissen des Assistenten für Bau und Handwerk.
 *
 * Das ist bewusst das Herzstück und nicht der Textparser: erkannt wird eine Tätigkeit,
 * ergänzt werden Verantwortlicher, System, Soll-Zeit und Checkliste. Genau diese
 * Anreicherung macht aus einer Aufzählung einen benutzbaren Prozess (Konzept §11).
 */
export interface StepPattern {
  /** Stichwörter, die diese Tätigkeit erkennen. */
  match: RegExp
  name: string
  kind?: NodeKind
  role?: string
  area?: string
  system?: string
  description?: string
  duration?: Duration
  checklist?: string[]
}

const m = (value: number, unit: Duration['unit']): Duration => ({ value, unit })

export const STEP_PATTERNS: StepPattern[] = [
  {
    match: /anfrage.*(prüf|erfass|bearbeit|sicht)|(prüf|erfass).*anfrage|eingangsprüfung/i,
    name: 'Anfrage prüfen',
    role: 'Innendienst',
    area: 'Vertrieb',
    system: 'CRM',
    description: 'Neue Kundenanfrage auf Vollständigkeit prüfen und im CRM erfassen.',
    duration: m(15, 'min'),
    checklist: ['Kontaktdaten vorhanden', 'Leistungsart angegeben', 'Standort vorhanden'],
  },
  {
    match: /termin.*(vereinbar|abstimm|mach|bekomm|verg)|vor-ort-termin|besichtigung/i,
    name: 'Termin vereinbaren',
    role: 'Vertrieb',
    area: 'Vertrieb',
    system: 'Outlook',
    description: 'Vor-Ort-Termin mit dem Kunden abstimmen und im Kalender eintragen.',
    duration: m(30, 'min'),
  },
  {
    match: /absage|absagen|ablehn/i,
    name: 'Absage senden',
    kind: 'dokument',
    role: 'Innendienst',
    area: 'Vertrieb',
    system: 'Outlook',
    description: 'Freundliche Absage mit kurzer Begründung versenden und im CRM vermerken.',
    duration: m(10, 'min'),
  },
  {
    match: /aufmaß|aufmass|vermess|massen aufnehm/i,
    name: 'Aufmaß erstellen',
    kind: 'dokument',
    role: 'Bauleiter',
    area: 'Vertrieb',
    system: 'Baustellensoftware',
    description: 'Massen vor Ort aufnehmen, fotografieren und digital hinterlegen.',
    duration: m(2, 'std'),
    checklist: ['Räume vermessen', 'Fotos abgelegt', 'Besonderheiten notiert'],
  },
  {
    match: /kalkul|preis.*ermittel|kosten.*ermittel/i,
    name: 'Angebot kalkulieren',
    role: 'Kalkulator',
    area: 'Vertrieb',
    system: 'ERP',
    description: 'Material, Lohn und Nachunternehmerleistungen kalkulieren.',
    duration: m(4, 'std'),
  },
  {
    match: /angebot.*(erstell|schreib|erzeug|versend|rausschick|abgeb)|angebotserstellung/i,
    name: 'Angebot erstellen',
    kind: 'dokument',
    role: 'Vertrieb',
    area: 'Vertrieb',
    system: 'ERP',
    description: 'Angebot aus der Kalkulation erzeugen, Texte prüfen und versenden.',
    duration: m(1, 'std'),
    checklist: ['Leistungsbeschreibung vollständig', 'Zahlungsbedingungen geprüft', 'Gültigkeitsdatum gesetzt'],
  },
  {
    match: /nachfass|nachhak|erinner.*kunde|nachtelefon/i,
    name: 'Angebot nachfassen',
    role: 'Vertrieb',
    area: 'Vertrieb',
    system: 'Telefon',
    description: 'Kunden anrufen, offene Fragen klären und Entscheidung erfragen.',
    duration: m(30, 'min'),
  },
  {
    // "freigegeben" ist frei+gegeben und wird von /freigeb/ nicht erfasst - deshalb
    // beide Formen explizit.
    match: /freigabe|freigeb|freigegeben|zur zahlung frei|genehmig.*(intern|leitung)|abzeichn/i,
    name: 'Freigabe einholen',
    role: 'Geschäftsführer',
    area: 'Vertrieb',
    system: 'BuildVision',
    description: 'Kalkulation und Konditionen prüfen und freigeben.',
    duration: m(1, 'std'),
  },
  {
    // Bewusst ohne das bloße Wort "Einkauf": das ist eine Rolle, keine Tätigkeit -
    // sonst wird aus "der Einkauf klärt mit dem Lieferanten" eine Materialbestellung.
    match: /material.*(bestell|beschaff|ordern)|bestellung.*material|einkaufen|beschaffung/i,
    name: 'Material bestellen',
    role: 'Einkauf',
    area: 'Einkauf',
    system: 'ERP',
    description: 'Material nach Stückliste bestellen und Liefertermin sichern.',
    duration: m(3, 'std'),
  },
  {
    match: /auftrag.*(übernehm|anleg|vorbereit|erfass)|arbeitsvorbereitung/i,
    name: 'Auftrag übernehmen',
    role: 'Projektleiter',
    area: 'Projektabwicklung',
    system: 'ERP',
    description: 'Auftrag anlegen, Kalkulation übernehmen und Projektordner aufsetzen.',
    duration: m(2, 'std'),
  },
  {
    match: /kolonne|monteure.*einplan|personal.*einplan|team.*einplan|disposition/i,
    name: 'Kolonne einplanen',
    role: 'Bauleiter',
    area: 'Bauleitung',
    system: 'Baustellensoftware',
    description: 'Monteure und Geräte für den Ausführungszeitraum einplanen.',
    duration: m(1, 'std'),
  },
  {
    match: /baustelle.*(start|beginn|einricht)|baubeginn|einweisung/i,
    name: 'Baustelleneinweisung',
    kind: 'checkliste',
    role: 'Bauleiter',
    area: 'Bauleitung',
    description: 'Alle Punkte müssen vor dem ersten Arbeitstag abgehakt sein.',
    duration: m(1, 'std'),
    checklist: [
      'Sicherheitsunterweisung durchgeführt',
      'Zufahrt und Lagerplatz geklärt',
      'Ansprechpartner Kunde bekannt',
      'Baustrom und Wasser verfügbar',
    ],
  },
  {
    match: /abnahme|abgenommen|übergabe.*kunde/i,
    name: 'Abnahmeprotokoll erstellen',
    kind: 'dokument',
    role: 'Bauleiter',
    area: 'Bauleitung',
    description: 'Leistung mit dem Kunden abnehmen und protokollieren.',
    duration: m(1, 'std'),
    checklist: ['Restleistungen notiert', 'Protokoll unterschrieben', 'Fotos abgelegt'],
  },
  {
    match: /mangel|mängel|reklamation|beanstand/i,
    name: 'Mangel aufnehmen',
    role: 'Innendienst',
    area: 'Projektabwicklung',
    system: 'Baustellensoftware',
    description: 'Meldung mit Fotos, Ort und Beschreibung erfassen.',
    duration: m(20, 'min'),
  },
  {
    // Vor dem Prüf-Muster, damit "erfasst die Rechnung" nicht ebenfalls als
    // "Rechnung prüfen" gelesen wird - das wären zwei gleichnamige Schritte.
    match: /rechnung.*(erfass|digitalisier|einles)|(erfass|bucht).*rechnung/i,
    name: 'Rechnung erfassen',
    role: 'Buchhaltung',
    area: 'Buchhaltung',
    system: 'DATEV',
    description: 'Rechnung digitalisieren, Lieferant und Projekt zuordnen.',
    duration: m(15, 'min'),
  },
  {
    match: /rechnung.*(prüf|kontrollier)|eingangsrechnung/i,
    name: 'Rechnung prüfen',
    role: 'Buchhaltung',
    area: 'Buchhaltung',
    system: 'DATEV',
    description: 'Leistung, Menge und Preis gegen Bestellung und Lieferschein prüfen.',
    duration: m(30, 'min'),
    checklist: ['Bestellung vorhanden', 'Lieferschein abgeglichen', 'Preis entspricht Vereinbarung'],
  },
  {
    match: /(abweichung|differenz|unstimmigkeit|reklamation).*(klär|besprech)|klär.*(lieferant|nachunternehmer)/i,
    name: 'Differenz mit Lieferant klären',
    role: 'Einkauf',
    area: 'Einkauf',
    system: 'Telefon',
    description: 'Abweichung klären und Gutschrift oder korrigierte Rechnung anfordern.',
    duration: m(1, 'std'),
  },
  {
    match: /rechnung.*(stell|schreib|erstell)|rechnungsstellung|fakturier/i,
    name: 'Rechnung erstellen',
    kind: 'dokument',
    role: 'Buchhaltung',
    area: 'Buchhaltung',
    system: 'DATEV',
    description: 'Rechnung aus Aufmaß und Auftrag erstellen und versenden.',
    duration: m(45, 'min'),
  },
  {
    match: /bewerbung.*(sicht|prüf|bearbeit)|bewerber/i,
    name: 'Bewerbung sichten',
    role: 'Personal',
    area: 'Personal',
    system: 'Excel',
    description: 'Unterlagen auf Qualifikation und Vollständigkeit prüfen.',
    duration: m(20, 'min'),
  },
  {
    match: /vorstellungsgespräch|gespräch.*führ|interview/i,
    name: 'Gespräch führen',
    role: 'Geschäftsführer',
    area: 'Personal',
    description: 'Vorstellungsgespräch führen und Eindruck dokumentieren.',
    duration: m(1, 'std'),
  },
  {
    match: /vertrag.*(erstell|aufsetz|schreib)|arbeitsvertrag/i,
    name: 'Vertrag erstellen',
    kind: 'dokument',
    role: 'Personal',
    area: 'Personal',
    system: 'DATEV',
    description: 'Vertrag erstellen, prüfen lassen und zur Unterschrift versenden.',
    duration: m(2, 'std'),
  },
  {
    match: /onboarding|einarbeit|erster arbeitstag/i,
    name: 'Onboarding vorbereiten',
    kind: 'checkliste',
    role: 'Personal',
    area: 'Personal',
    duration: m(3, 'std'),
    checklist: ['Arbeitskleidung bestellt', 'Werkzeug zugewiesen', 'Zugänge eingerichtet', 'Pate benannt'],
  },
  {
    match: /dokumentier|foto.*ableg|protokoll.*erstell/i,
    name: 'Ergebnis dokumentieren',
    kind: 'dokument',
    area: 'Projektabwicklung',
    system: 'Baustellensoftware',
    duration: m(30, 'min'),
  },
]

/** Rollen-Stichwörter aus dem Freitext. */
export const ROLE_HINTS: [RegExp, string][] = [
  [/innendienst|büro|sekretariat/i, 'Innendienst'],
  [/vertrieb|verkauf|außendienst/i, 'Vertrieb'],
  [/kalkulator|kalkulation/i, 'Kalkulator'],
  [/bauleiter|bauleitung|polier/i, 'Bauleiter'],
  [/projektleiter|projektleitung/i, 'Projektleiter'],
  [/einkauf|einkäufer|beschaffung/i, 'Einkauf'],
  [/buchhaltung|buchhalter|rechnungswesen/i, 'Buchhaltung'],
  [/geschäftsführ|chef|inhaber|leitung/i, 'Geschäftsführer'],
  [/monteur|handwerker|gesell|kolonne/i, 'Monteur'],
  [/personal|hr|personalabteilung/i, 'Personal'],
]

/** System-Stichwörter aus dem Freitext. */
export const SYSTEM_HINTS: [RegExp, string][] = [
  [/\bcrm\b/i, 'CRM'],
  [/outlook|e-?mail|mail\b/i, 'Outlook'],
  [/\berp\b/i, 'ERP'],
  [/excel|tabelle/i, 'Excel'],
  [/datev/i, 'DATEV'],
  [/whatsapp/i, 'WhatsApp'],
  [/telefon|anruf|telefonisch/i, 'Telefon'],
  [/baustellensoftware|bauapp/i, 'Baustellensoftware'],
  [/buildvision/i, 'BuildVision'],
  [/website|webseite|homepage|kontaktformular/i, 'CRM'],
]

/**
 * Tätigkeiten, die sich häufig automatisieren lassen - Grundlage für
 * „Automatisierungspotenzial finden" (Konzept §13).
 */
export const AUTOMATION_HINTS: [RegExp, string][] = [
  [/excel|tabelle|liste pflegen/i, 'Excel-Handarbeit lässt sich meist durch ein Feld im ERP/CRM ersetzen.'],
  [/whatsapp/i, 'WhatsApp ist nicht dokumentenecht - besser über das System mit Protokoll.'],
  [/erfass|eintrag|übertrag|abtipp/i, 'Doppelte Datenerfassung: Übernahme aus dem Vorsystem prüfen.'],
  [/erinner|nachfass|nachhak/i, 'Erinnerungen kann das System automatisch auslösen.'],
  [/versend|verschick|weiterleit/i, 'Versand lässt sich als automatische Benachrichtigung abbilden.'],
  [/telefon|anruf/i, 'Telefonische Abstimmung hinterlässt keine Spur - Ergebnis im System festhalten.'],
]
