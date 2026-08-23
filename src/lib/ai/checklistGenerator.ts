import type { ChecklistTemplate } from '../../types/process'
import { STEP_PATTERNS } from './knowledge'
import { capitalize, splitIntoClauses } from './generator'

/**
 * Erzeugt aus einer Freitextbeschreibung eine Checkliste - derselbe Austauschpunkt-Gedanke
 * wie bei `generateProcess` (siehe dort): regelbasiert, vollständig im Browser, für die
 * Produktivversion hier später ein Aufruf an die Claude-API statt der Regeln unten.
 *
 * Erst wird versucht, das Thema einem bekannten `STEP_PATTERNS`-Eintrag mit hinterlegter
 * Checkliste zuzuordnen (dieselbe Wissensbasis wie beim Prozessgenerator) - passt keiner,
 * wird der Text stattdessen direkt in einzelne Prüfpunkte zerlegt.
 */

export interface GeneratedChecklist {
  name: string
  items: string[]
  notes: string[]
  /** Gesetzt, wenn bereits eine gleichnamige Checkliste in der Bibliothek existiert. */
  similarChecklistId?: string
}

function deriveChecklistName(prompt: string): string {
  const firstClause = splitIntoClauses(prompt)[0]?.text ?? prompt
  const words = firstClause.trim().split(/\s+/).filter(Boolean).slice(0, 5)
  return words.length > 0 ? capitalize(words.join(' ').replace(/[,:.]$/, '')) : 'Neue Checkliste'
}

/** Mehrzeilige Eingabe (Nutzer hat schon eine Liste getippt) respektiert die eigene Zeilenteilung. */
function splitIntoItems(prompt: string): string[] {
  const lines = prompt
    .split('\n')
    .map((line) => line.replace(/^[\s•\-*\d.)]+/, '').trim())
    .filter((line) => line.length > 2)
  if (lines.length > 1) return lines.map(capitalize)
  return splitIntoClauses(prompt)
    .map((c) => capitalize(c.text))
    .filter(Boolean)
}

/** Ground Truth statt Dublette - gleiches Prinzip wie `findSimilarTemplate` im Prozessgenerator. */
function findSimilarChecklist(name: string, checklists: ChecklistTemplate[]): ChecklistTemplate | undefined {
  return checklists.find((c) => c.name.toLowerCase() === name.toLowerCase())
}

export function generateChecklist(prompt: string, existingChecklists: ChecklistTemplate[] = []): GeneratedChecklist {
  const notes: string[] = []

  const pattern = STEP_PATTERNS.find((p) => p.checklist && p.checklist.length > 0 && p.match.test(prompt))

  let name: string
  let items: string[]
  if (pattern?.checklist) {
    name = pattern.name
    items = pattern.checklist
    notes.push(`„${pattern.name}" erkannt - Punkte aus dem Fachwissen übernommen.`)
  } else {
    name = deriveChecklistName(prompt)
    items = splitIntoItems(prompt)
    notes.push('Text in einzelne Prüfpunkte zerlegt.')
  }

  const similar = findSimilarChecklist(name, existingChecklists)
  if (similar) {
    notes.push(`In der Bibliothek existiert bereits eine Checkliste „${similar.name}" - eventuell reicht deren Verwendung statt einer neuen.`)
  }
  notes.push(`${items.length} Punkte erzeugt.`)

  return { name, items, notes, similarChecklistId: similar?.id }
}
