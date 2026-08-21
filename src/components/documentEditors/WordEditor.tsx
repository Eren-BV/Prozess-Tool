import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '../../types/process'
import { blobToAttachment } from '../../lib/attachments'
import { Button, Input } from '../ui'
import type { DocumentEditorProps } from './DocumentEditorModal'

/**
 * Word direkt bearbeiten (Konzept "Dokumente direkt bearbeiten"). Ein bestehendes .docx
 * wird beim Öffnen über mammoth in editierbares HTML umgewandelt; beim Speichern baut ein
 * kleiner DOM-Walker daraus echte docx-Absätze (Überschriften, Fett/Kursiv/Unterstrichen,
 * Aufzählungen) über die `docx`-Bibliothek - kein Rundtrip-Format wie .doc/.rtf oder stark
 * verschachtelte Layouts, aber echte, weiterverwendbare Word-Dateien statt einer Simulation.
 */
export function WordEditor({ document, onSave, onCancel }: DocumentEditorProps) {
  const latest = document.versions[document.versions.length - 1]
  const editorRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(true)
  const [loadNote, setLoadNote] = useState<string | null>(null)
  const [initialHtml, setInitialHtml] = useState('<p></p>')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!latest.file.dataUrl || !/\.docx$/i.test(latest.file.name)) {
        setLoadNote(latest.file.dataUrl ? 'Dieses Dateiformat kann nicht als Text geladen werden - starten Sie mit leerem Inhalt.' : null)
        setLoading(false)
        return
      }
      try {
        const bytes = base64ToUint8Array(stripDataUrl(latest.file.dataUrl))
        const mammoth = await import('mammoth/mammoth.browser.js')
        const result = await mammoth.convertToHtml({ arrayBuffer: bytes.buffer as ArrayBuffer })
        if (cancelled) return
        setInitialHtml(result.value || '<p></p>')
      } catch {
        if (!cancelled) setLoadNote('Der vorhandene Inhalt konnte nicht gelesen werden - starten Sie mit leerem Inhalt.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [latest.file.dataUrl, latest.file.name])

  // Der Editor-Div existiert erst NACH `loading`, deshalb den Inhalt in einem eigenen
  // Effekt setzen statt direkt im Ladevorgang - dort wäre `editorRef.current` noch null.
  useEffect(() => {
    if (!loading && editorRef.current) editorRef.current.innerHTML = initialHtml
  }, [loading, initialHtml])

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus()
    window.document.execCommand(command, false, value)
  }

  const save = async () => {
    setBusy(true)
    try {
      const html = editorRef.current?.innerHTML ?? ''
      const docx = await import('docx')
      const { Document, Packer, Paragraph } = docx
      const paragraphs = htmlToDocxParagraphs(html, docx)
      const doc = new Document({ sections: [{ children: paragraphs.length > 0 ? paragraphs : [new Paragraph({})] }] })
      const blob = await Packer.toBlob(doc)
      const name = /\.docx$/i.test(latest.file.name) ? latest.file.name : `${latest.file.name.replace(/\.[^.]+$/, '')}.docx`
      const att: Attachment = await blobToAttachment(blob, name, 'word')
      onSave(att, note.trim() || undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2.5">
        <ToolButton onClick={() => exec('bold')}><b>F</b></ToolButton>
        <ToolButton onClick={() => exec('italic')}><i>K</i></ToolButton>
        <ToolButton onClick={() => exec('underline')}><u>U</u></ToolButton>
        <ToolButton onClick={() => exec('formatBlock', '<h1>')}>H1</ToolButton>
        <ToolButton onClick={() => exec('formatBlock', '<h2>')}>H2</ToolButton>
        <ToolButton onClick={() => exec('formatBlock', '<p>')}>Text</ToolButton>
        <ToolButton onClick={() => exec('insertUnorderedList')}>Liste</ToolButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-surface-2 p-6">
        {loading ? (
          <p className="text-xs text-ink-faint">Dokument wird geladen …</p>
        ) : (
          <div className="mx-auto max-w-3xl rounded-xl border border-line bg-surface p-8 shadow">
            {loadNote && <p className="mb-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{loadNote}</p>}
            <div ref={editorRef} contentEditable suppressContentEditableWarning className="prose-sm min-h-[50vh] text-sm leading-relaxed text-ink outline-none [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_p]:mb-2" />
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 border-t border-line px-4 py-3">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Änderungsnotiz (optional) …" className="flex-1 text-xs" />
        <Button onClick={onCancel}>Abbrechen</Button>
        <Button variant="primary" disabled={busy || loading} onClick={save}>{busy ? 'Speichert …' : 'Als neue Version speichern'}</Button>
      </div>
    </div>
  )
}

function ToolButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onClick} className="min-w-8 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-faint transition hover:bg-surface-2 hover:text-ink">
      {children}
    </button>
  )
}

type DocxModule = typeof import('docx')

/** DOM-Walker statt vollem HTML-Parser - deckt die im Editor angebotenen Formate ab. */
function htmlToDocxParagraphs(html: string, docx: DocxModule) {
  const { Paragraph, TextRun, HeadingLevel } = docx
  const container = window.document.createElement('div')
  container.innerHTML = html
  const paragraphs: InstanceType<typeof Paragraph>[] = []

  const runsFromInline = (node: Node, bold = false, italics = false, underline = false): InstanceType<typeof TextRun>[] => {
    const runs: InstanceType<typeof TextRun>[] = []
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? ''
        if (text) runs.push(new TextRun({ text, bold, italics, underline: underline ? {} : undefined }))
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement
        const tag = el.tagName.toLowerCase()
        if (tag === 'br') {
          runs.push(new TextRun({ text: '', break: 1 }))
        } else {
          runs.push(
            ...runsFromInline(el, bold || tag === 'b' || tag === 'strong', italics || tag === 'i' || tag === 'em', underline || tag === 'u'),
          )
        }
      }
    })
    return runs
  }

  container.childNodes.forEach((node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) {
      if (node.textContent?.trim()) paragraphs.push(new Paragraph({ children: [new TextRun(node.textContent)] }))
      return
    }
    const el = node as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'h1') paragraphs.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: runsFromInline(el) }))
    else if (tag === 'h2') paragraphs.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: runsFromInline(el) }))
    else if (tag === 'h3') paragraphs.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: runsFromInline(el) }))
    else if (tag === 'ul' || tag === 'ol') {
      el.querySelectorAll(':scope > li').forEach((li) => {
        paragraphs.push(new Paragraph({ bullet: { level: 0 }, children: runsFromInline(li) }))
      })
    } else {
      paragraphs.push(new Paragraph({ children: runsFromInline(el) }))
    }
  })

  return paragraphs
}

function stripDataUrl(dataUrl: string): string {
  const idx = dataUrl.indexOf(',')
  return idx === -1 ? dataUrl : dataUrl.slice(idx + 1)
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
