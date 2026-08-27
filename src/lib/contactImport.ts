import type { Contact } from '../types/process'

/**
 * Adressen-Import aus CSV/Excel (Konzept "Adressen-Import"). Reine Zuordnungs-/Baulogik hier,
 * getrennt von `ContactImportDialog.tsx`, damit beide - Vorschau und tatsächlicher Import -
 * garantiert dieselbe Funktion durchlaufen und nie auseinanderlaufen können.
 */
export type ContactField = Exclude<keyof Contact, 'id' | 'kind'>

export const CONTACT_FIELD_LABEL: Record<ContactField, string> = {
  name: 'Name',
  salutation: 'Anrede',
  title: 'Titel',
  firstName: 'Vorname',
  lastName: 'Nachname',
  company: 'Firma',
  email: 'E-Mail',
  phone: 'Telefon',
  mobile: 'Mobil',
  fax: 'Fax',
  website: 'Website',
  street: 'Straße',
  postalCode: 'PLZ',
  city: 'Ort',
  address: 'Anschrift (frei)',
  industry: 'Branche',
  priority: 'Priorität',
  notes: 'Notizen',
}

export const CONTACT_FIELD_ORDER: ContactField[] = [
  'salutation',
  'title',
  'firstName',
  'lastName',
  'name',
  'company',
  'email',
  'phone',
  'mobile',
  'fax',
  'website',
  'street',
  'postalCode',
  'city',
  'address',
  'industry',
  'priority',
  'notes',
]

// Reihenfolge relevant: spezifischere Muster vor allgemeineren (z.B. "PLZ" vor "Ort"), damit
// keine falsche frühere Regel greift. Bewusst eng/verankert bei Feldern, die es doppelt geben
// kann (z.B. "Vorname"/"Vorname 2" in typischen Exporten) - "Vorname 2" bleibt so unzugeordnet
// statt versehentlich dieselbe Spalte wie "Vorname" zu belegen.
const FIELD_HINTS: [ContactField, RegExp][] = [
  ['email', /^e?-?mail$/i],
  ['website', /website|homepage|^url$/i],
  ['postalCode', /^plz$|postleitzahl/i],
  ['street', /stra(ß|ss)e/i],
  ['mobile', /mobil|handy/i],
  ['fax', /^fax/i],
  ['phone', /telefon|^tel\.?$/i],
  ['salutation', /^anrede$/i],
  ['title', /^titel$/i],
  ['firstName', /^vorname$/i],
  ['lastName', /^nachname$/i],
  ['industry', /branche/i],
  ['priority', /priorit/i],
  ['company', /^firma$|unternehmen/i],
  ['notes', /notiz|bemerkung/i],
  ['city', /^ort$|^stadt$/i],
  ['address', /^adresse$|anschrift/i],
  ['name', /^name$/i],
]

export function guessFieldForHeader(header: string): ContactField | undefined {
  const clean = header.trim()
  return FIELD_HINTS.find(([, re]) => re.test(clean))?.[0]
}

/** Erste Zuordnung beim Öffnen der Vorschau - jedes Feld wird höchstens einer Spalte zugeordnet (erste Spalte gewinnt), Rest bleibt "Ignorieren" zur manuellen Korrektur. */
export function guessMapping(headers: string[]): (ContactField | undefined)[] {
  const used = new Set<ContactField>()
  return headers.map((header) => {
    const guess = guessFieldForHeader(header)
    if (!guess || used.has(guess)) return undefined
    used.add(guess)
    return guess
  })
}

export interface ParsedTable {
  headers: string[]
  rows: string[][]
}

export async function parseContactFile(file: File): Promise<ParsedTable> {
  const XLSX = await import('xlsx')
  const isCsv = file.name.toLowerCase().endsWith('.csv')
  // `raw: true` verhindert, dass rein numerisch aussehender Text (Telefonnummern,
  // Postleitzahlen mit führender Null) beim Einlesen in eine Zahl umgewandelt und dabei die
  // führende Null verloren geht - betrifft vor allem CSV, wo jede Zelle reiner, ungetypter
  // Text ist (bei echten .xlsx-Dateien trägt jede Zelle ohnehin schon einen echten Zelltyp).
  const wb = isCsv
    ? XLSX.read(await file.text(), { type: 'string', raw: true })
    : XLSX.read(await file.arrayBuffer(), { type: 'array', raw: true })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  if (!sheet) return { headers: [], rows: [] }
  const raw = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1, defval: '' }) as unknown as (string | number)[][]
  const [headerRow, ...dataRows] = raw
  const headers = (headerRow ?? []).map((h) => String(h ?? '').trim())
  const rows = dataRows
    .filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
    .map((r) => headers.map((_, i) => String(r[i] ?? '').trim()))
  return { headers, rows }
}

/**
 * Baut aus den geparsten Rohzeilen + der aktuellen Spalten-Zuordnung Kontakt-Entwürfe. Keine
 * Pflichtfelder (Nutzer-Vorgabe) - selbst eine Zeile mit nur einer gefüllten Spalte wird
 * importiert; nur vollständig leere Zeilen fallen raus. `name` ist im Typ nicht optional,
 * daher eine Rückfallkette (Vorname+Nachname → Firma → E-Mail → Telefon → Platzhalter).
 */
export function buildContactsFromMapping(
  table: ParsedTable,
  mapping: (ContactField | undefined)[],
  defaultKind: Contact['kind'],
): Omit<Contact, 'id'>[] {
  return table.rows
    .map((row, i) => {
      const values: Partial<Record<ContactField, string>> = {}
      row.forEach((cell, ci) => {
        const field = mapping[ci]
        if (field && cell) values[field] = cell
      })
      if (Object.keys(values).length === 0) return undefined
      const composedName = [values.firstName, values.lastName].filter(Boolean).join(' ').trim()
      const name = values.name || composedName || values.company || values.email || values.phone || `Kontakt ${i + 1}`
      return { ...values, name, kind: defaultKind } satisfies Omit<Contact, 'id'>
    })
    .filter((c): c is Omit<Contact, 'id'> => c !== undefined)
}
