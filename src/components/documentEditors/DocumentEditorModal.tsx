import { useEffect } from 'react'
import type { Attachment, ProjectDocument } from '../../types/process'
import { ImageAnnotator } from './ImageAnnotator'
import { PdfAnnotator } from './PdfAnnotator'
import { WordEditor } from './WordEditor'
import { ExcelEditor } from './ExcelEditor'

export interface DocumentEditorProps {
  document: ProjectDocument
  onSave: (file: Attachment, note?: string) => void
  onCancel: () => void
}

/**
 * Routet auf den passenden Editor je Dateityp (Konzept "Dokumente direkt bearbeiten").
 * Jeder Editor arbeitet auf der neuesten Version und liefert beim Speichern eine neue
 * Version zurück - das Original bleibt unverändert erhalten (Konzept: nie überschreiben).
 */
export function DocumentEditorModal({ document, onClose, onSave }: { document: ProjectDocument; onClose: () => void; onSave: (file: Attachment, note?: string) => void }) {
  const latest = document.versions[document.versions.length - 1]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!latest) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative flex h-[94vh] w-[96vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
          <div>
            <h2 className="text-sm font-semibold">{document.name}</h2>
            <p className="text-[11px] text-ink-faint">Bearbeitung erzeugt eine neue Version ({latest.label} ist die Grundlage) - das Original bleibt erhalten.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink">
            ✕
          </button>
        </header>
        <div className="min-h-0 flex-1">
          {document.kind === 'bild' && <ImageAnnotator document={document} onSave={onSave} onCancel={onClose} />}
          {document.kind === 'pdf' && <PdfAnnotator document={document} onSave={onSave} onCancel={onClose} />}
          {document.kind === 'word' && <WordEditor document={document} onSave={onSave} onCancel={onClose} />}
          {document.kind === 'excel' && <ExcelEditor document={document} onSave={onSave} onCancel={onClose} />}
        </div>
      </div>
    </div>
  )
}
