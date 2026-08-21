import type { Attachment, AttachmentKind } from '../types/process'
import { createId } from './id'

/**
 * Anhänge an Prozessschritten.
 *
 * Nur Bilder unterhalb von IMAGE_PREVIEW_LIMIT bekommen eine echte Bild-Vorschau
 * (als data:-URL im Datenmodell, landet also in localStorage). Für PDF/Excel/Word und
 * größere Bilder wird nur Name/Größe gehalten - das ist eine bewusste Grenze dieser
 * Version (siehe README): localStorage fasst pro Origin nur wenige MB, eine echte
 * Dateiablage braucht einen Server. Der Schritt bleibt trotzdem nützlich als Referenz
 * ("welches Dokument gehört hierher"), auch ohne die Datei selbst zu speichern.
 */
const IMAGE_PREVIEW_LIMIT = 400_000

export const ATTACHMENT_LABEL: Record<AttachmentKind, string> = {
  bild: 'Bild',
  pdf: 'PDF',
  excel: 'Excel',
  word: 'Word',
}

/** Kurzform für kompakte Badges, ähnlich einem Dateityp-Icon. */
export const ATTACHMENT_SHORT: Record<AttachmentKind, string> = {
  bild: 'IMG',
  pdf: 'PDF',
  excel: 'XLS',
  word: 'DOC',
}

export const ATTACHMENT_COLOR: Record<AttachmentKind, string> = {
  bild: '#a855f7',
  pdf: '#ef4444',
  excel: '#22c55e',
  word: '#3b82f6',
}

export function classifyFile(file: File): AttachmentKind {
  const name = file.name.toLowerCase()
  if (file.type.startsWith('image/')) return 'bild'
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf'
  if (/\.(xlsx?|csv)$/.test(name)) return 'excel'
  if (/\.(docx?|rtf)$/.test(name)) return 'word'
  // Unbekannte Endung: als Dokument-Referenz behandeln statt die Datei abzulehnen.
  return 'pdf'
}

function readImagePreview(file: File): Promise<string | undefined> {
  if (!file.type.startsWith('image/') || file.size > IMAGE_PREVIEW_LIMIT) return Promise.resolve(undefined)
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined)
    reader.onerror = () => resolve(undefined)
    reader.readAsDataURL(file)
  })
}

export async function fileToAttachment(file: File): Promise<Attachment> {
  const kind = classifyFile(file)
  const dataUrl = await readImagePreview(file)
  return { id: createId('att'), name: file.name, kind, size: file.size, dataUrl }
}

/**
 * Für Projektdokumente, die direkt im System bearbeitet werden sollen (Konzept "Dokumente
 * direkt bearbeiten"): anders als `fileToAttachment` wird IMMER der echte Inhalt gelesen,
 * unabhängig von Typ/Größe - Bearbeiten ist ohne die tatsächlichen Bytes nicht möglich.
 * Deckelung, weil das Ganze in localStorage landet (siehe Modulkommentar oben).
 */
const DOCUMENT_CONTENT_LIMIT = 8_000_000

/** Wandelt das Ergebnis eines Editors (Canvas-Export, generiertes docx/xlsx) in eine neue Version um. */
export function blobToAttachment(blob: Blob, name: string, kind: AttachmentKind): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve({ id: createId('att'), name, kind, size: blob.size, dataUrl: reader.result })
        : reject(new Error('Datei konnte nicht gelesen werden.'))
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'))
    reader.readAsDataURL(blob)
  })
}

export async function fileToAttachmentWithContent(file: File): Promise<Attachment> {
  if (file.size > DOCUMENT_CONTENT_LIMIT) {
    throw new Error(`Datei ist zu groß zum Bearbeiten (max. ${formatFileSize(DOCUMENT_CONTENT_LIMIT)}).`)
  }
  const kind = classifyFile(file)
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Datei konnte nicht gelesen werden.')))
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'))
    reader.readAsDataURL(file)
  })
  return { id: createId('att'), name: file.name, kind, size: file.size, dataUrl }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
