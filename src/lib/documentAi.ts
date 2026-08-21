import type { DocumentVersion } from '../types/process'

/**
 * Simulierter Dokumentenvergleich (Konzept "Dokumenten-KI"). Es gibt in diesem
 * rein clientseitigen Projekt keine echte PDF-Text-Extraktion und keine LLM-Anbindung -
 * das hier ist der dokumentierte Austauschpunkt, an dem später ein echter Dienst
 * (PDF-Engine + Sprachmodell) die Positionen a/b tatsächlich einlesen und vergleichen
 * würde. Die Ausgabe ist deshalb bewusst als Demo gekennzeichnet, nicht als echte Analyse.
 */
export function compareDocumentVersions(
  versionA: DocumentVersion,
  versionB: DocumentVersion,
): { summary: string; changes: string[] } {
  const changes: string[] = []
  const sizeDelta = versionB.file.size - versionA.file.size
  const sizeDeltaKb = Math.round(Math.abs(sizeDelta) / 1024)

  if (sizeDelta !== 0) {
    changes.push(
      sizeDelta > 0
        ? `Datei ist um ca. ${sizeDeltaKb} KB gewachsen — deutet auf neue oder erweiterte Inhalte hin.`
        : `Datei ist um ca. ${sizeDeltaKb} KB kleiner geworden — deutet auf entfernte Inhalte hin.`,
    )
  }
  if (versionA.file.name !== versionB.file.name) {
    changes.push(`Dateiname geändert: „${versionA.file.name}" → „${versionB.file.name}"`)
  }
  changes.push(`Version „${versionA.label}" vom ${formatDate(versionA.createdAt)} mit „${versionB.label}" vom ${formatDate(versionB.createdAt)} verglichen.`)
  if (versionB.note) {
    changes.push(`Änderungsnotiz zu „${versionB.label}": ${versionB.note}`)
  }

  return {
    summary: `Demo-Vergleich (simuliert - keine echte Dokumentenanalyse): ${changes.length} Auffälligkeit(en) zwischen „${versionA.label}" und „${versionB.label}".`,
    changes,
  }
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('de-DE')
}
