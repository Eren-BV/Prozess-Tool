import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '../../types/process'
import { blobToAttachment } from '../../lib/attachments'
import { pdfjsLib } from '../../lib/pdfSetup'
import { Button, Input, Select } from '../ui'
import type { DocumentEditorProps } from './DocumentEditorModal'

type Tool = 'stift' | 'marker' | 'rechteck' | 'pfeil' | 'text' | 'kommentar'

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#111827']
const WIDTHS: Record<'duenn' | 'mittel' | 'dick', number> = { duenn: 2, mittel: 5, dick: 10 }

/**
 * PDF: Text markieren (Freihand-Marker statt echter Textlayer-Selektion - siehe README-
 * Grenze), schreiben, zeichnen, Kommentare, Bilder einfügen, Seiten ergänzen. Annotationen
 * liegen als transparente Überlagerung je Seite, werden beim Speichern per pdf-lib fest in
 * eine neue PDF-Datei eingebrannt - das Original bleibt als frühere Version erhalten.
 */
export function PdfAnnotator({ document, onSave, onCancel }: DocumentEditorProps) {
  const latest = document.versions[document.versions.length - 1]
  const [pdfDoc, setPdfDoc] = useState<Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']> | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [extraPages, setExtraPages] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const backdropRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const overlaysRef = useRef<Map<number, string>>(new Map())
  const drawing = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const undoStack = useRef<ImageData[]>([])
  const commentCounter = useRef(0)

  const [tool, setTool] = useState<Tool>('stift')
  const [color, setColor] = useState('#ef4444')
  const [width, setWidth] = useState<'duenn' | 'mittel' | 'dick'>('mittel')
  const [textInput, setTextInput] = useState<{ x: number; y: number } | null>(null)
  const [textValue, setTextValue] = useState('')
  const [comments, setComments] = useState<{ page: number; text: string }[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const totalPages = numPages + extraPages

  useEffect(() => {
    let cancelled = false
    if (!latest.file.dataUrl) {
      setError('Für dieses Dokument liegt kein Inhalt vor.')
      setLoading(false)
      return
    }
    ;(async () => {
      try {
        const bytes = base64ToUint8Array(stripDataUrl(latest.file.dataUrl!))
        const doc = await pdfjsLib.getDocument({ data: bytes }).promise
        if (cancelled) return
        setPdfDoc(doc)
        setNumPages(doc.numPages)
      } catch {
        if (!cancelled) setError('PDF konnte nicht gelesen werden.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [latest.file.dataUrl])

  useEffect(() => {
    if (!backdropRef.current || !overlayRef.current) return
    let cancelled = false
    ;(async () => {
      const backdrop = backdropRef.current!
      const overlay = overlayRef.current!
      const ctx = backdrop.getContext('2d')!

      if (pdfDoc && page <= numPages) {
        const pdfPage = await pdfDoc.getPage(page)
        const viewport = pdfPage.getViewport({ scale: 1.5 })
        if (cancelled) return
        backdrop.width = viewport.width
        backdrop.height = viewport.height
        await pdfPage.render({ canvasContext: ctx, viewport }).promise
      } else if (backdrop.width > 0) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, backdrop.width, backdrop.height)
      }

      overlay.width = backdrop.width
      overlay.height = backdrop.height
      if (previewRef.current) {
        previewRef.current.width = backdrop.width
        previewRef.current.height = backdrop.height
      }
      const octx = overlay.getContext('2d')!
      octx.clearRect(0, 0, overlay.width, overlay.height)
      const saved = overlaysRef.current.get(page)
      if (saved) {
        const img = new Image()
        img.onload = () => octx.drawImage(img, 0, 0)
        img.src = saved
      }
      undoStack.current = []
    })()
    return () => {
      cancelled = true
    }
  }, [pdfDoc, page, numPages])

  const goToPage = (next: number) => {
    if (overlayRef.current) overlaysRef.current.set(page, overlayRef.current.toDataURL('image/png'))
    setPage(Math.min(Math.max(next, 1), totalPages))
  }

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY }
  }

  const pushUndo = () => {
    const ctx = overlayRef.current!.getContext('2d')!
    undoStack.current.push(ctx.getImageData(0, 0, overlayRef.current!.width, overlayRef.current!.height))
    if (undoStack.current.length > 20) undoStack.current.shift()
  }

  const undo = () => {
    const snapshot = undoStack.current.pop()
    if (!snapshot) return
    overlayRef.current!.getContext('2d')!.putImageData(snapshot, 0, 0)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pos(e)
    if (tool === 'text' || tool === 'kommentar') {
      setTextInput(p)
      return
    }
    pushUndo()
    drawing.current = true
    start.current = p
    if (tool === 'stift' || tool === 'marker') {
      const ctx = overlayRef.current!.getContext('2d')!
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !start.current) return
    const p = pos(e)
    if (tool === 'stift' || tool === 'marker') {
      const ctx = overlayRef.current!.getContext('2d')!
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = color
      ctx.globalAlpha = tool === 'marker' ? 0.35 : 1
      ctx.lineWidth = tool === 'marker' ? WIDTHS[width] * 3 : WIDTHS[width]
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
      ctx.globalAlpha = 1
    } else {
      const preview = previewRef.current!
      const ctx = preview.getContext('2d')!
      ctx.clearRect(0, 0, preview.width, preview.height)
      ctx.strokeStyle = color
      ctx.lineWidth = WIDTHS[width]
      if (tool === 'rechteck') ctx.strokeRect(start.current.x, start.current.y, p.x - start.current.x, p.y - start.current.y)
      else if (tool === 'pfeil') drawArrow(ctx, start.current.x, start.current.y, p.x, p.y)
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !start.current) return
    if (tool === 'rechteck' || tool === 'pfeil') {
      const p = pos(e)
      const ctx = overlayRef.current!.getContext('2d')!
      ctx.strokeStyle = color
      ctx.lineWidth = WIDTHS[width]
      if (tool === 'rechteck') ctx.strokeRect(start.current.x, start.current.y, p.x - start.current.x, p.y - start.current.y)
      else drawArrow(ctx, start.current.x, start.current.y, p.x, p.y)
      previewRef.current!.getContext('2d')!.clearRect(0, 0, previewRef.current!.width, previewRef.current!.height)
    }
    drawing.current = false
    start.current = null
  }

  const commitText = () => {
    if (textInput && textValue.trim()) {
      pushUndo()
      const ctx = overlayRef.current!.getContext('2d')!
      if (tool === 'kommentar') {
        commentCounter.current += 1
        const n = commentCounter.current
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(textInput.x, textInput.y, 11, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 13px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(String(n), textInput.x, textInput.y + 1)
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        setComments((prev) => [...prev, { page, text: `${n}: ${textValue.trim()}` }])
      } else {
        ctx.fillStyle = color
        ctx.font = `${WIDTHS[width] * 6 + 12}px sans-serif`
        ctx.fillText(textValue.trim(), textInput.x, textInput.y)
      }
    }
    setTextInput(null)
    setTextValue('')
  }

  const insertImage = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        pushUndo()
        const overlay = overlayRef.current!
        const ctx = overlay.getContext('2d')!
        const targetW = Math.min(overlay.width * 0.35, img.naturalWidth)
        const targetH = targetW * (img.naturalHeight / img.naturalWidth)
        ctx.drawImage(img, (overlay.width - targetW) / 2, (overlay.height - targetH) / 2, targetW, targetH)
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  }

  const addBlankPage = () => {
    if (overlayRef.current) overlaysRef.current.set(page, overlayRef.current.toDataURL('image/png'))
    setExtraPages((n) => n + 1)
    setPage(totalPages + 1)
  }

  const save = async () => {
    if (!latest.file.dataUrl) return
    setBusy(true)
    try {
      if (overlayRef.current) overlaysRef.current.set(page, overlayRef.current.toDataURL('image/png'))
      const { PDFDocument } = await import('pdf-lib')
      const pdfDocLib = await PDFDocument.load(stripDataUrl(latest.file.dataUrl))
      if (extraPages > 0) {
        const size = pdfDocLib.getPage(0).getSize()
        for (let i = 0; i < extraPages; i++) pdfDocLib.addPage([size.width, size.height])
      }
      const pages = pdfDocLib.getPages()
      for (let i = 0; i < pages.length; i++) {
        const overlayDataUrl = overlaysRef.current.get(i + 1)
        if (!overlayDataUrl) continue
        const pngBytes = base64ToUint8Array(stripDataUrl(overlayDataUrl))
        const pngImage = await pdfDocLib.embedPng(pngBytes)
        const { width: w, height: h } = pages[i].getSize()
        pages[i].drawImage(pngImage, { x: 0, y: 0, width: w, height: h })
      }
      const bytes = await pdfDocLib.save()
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
      const att: Attachment = await blobToAttachment(blob, latest.file.name, 'pdf')
      onSave(att, note.trim() || undefined)
    } catch {
      setError('Speichern fehlgeschlagen.')
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-ink-soft">{error}</p>
        <Button onClick={onCancel}>Schließen</Button>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <ToolButton active={tool === 'stift'} onClick={() => setTool('stift')}>Stift</ToolButton>
        <ToolButton active={tool === 'marker'} onClick={() => setTool('marker')}>Marker (Text markieren)</ToolButton>
        <ToolButton active={tool === 'rechteck'} onClick={() => setTool('rechteck')}>Rechteck</ToolButton>
        <ToolButton active={tool === 'pfeil'} onClick={() => setTool('pfeil')}>Pfeil</ToolButton>
        <ToolButton active={tool === 'text'} onClick={() => setTool('text')}>Text</ToolButton>
        <ToolButton active={tool === 'kommentar'} onClick={() => setTool('kommentar')}>Kommentar</ToolButton>
        <input type="file" accept="image/*" ref={imageInputRef} className="hidden" onChange={(e) => e.target.files?.[0] && insertImage(e.target.files[0])} />
        <Button className="px-2.5 py-1 text-xs" onClick={() => imageInputRef.current?.click()}>Bild einfügen</Button>
        <Button className="px-2.5 py-1 text-xs" onClick={addBlankPage}>+ Seite</Button>
        <div className="flex items-center gap-1">
          {COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} className="size-5 rounded-full border border-line-soft" style={{ backgroundColor: c, outline: color === c ? '2px solid var(--color-brand, #14b8a6)' : undefined }} />
          ))}
        </div>
        <Select value={width} onChange={(e) => setWidth(e.target.value as typeof width)} className="w-24 py-1 text-xs">
          <option value="duenn">Dünn</option>
          <option value="mittel">Mittel</option>
          <option value="dick">Dick</option>
        </Select>
        <Button className="px-2.5 py-1 text-xs" onClick={undo}>Rückgängig</Button>
        <div className="ml-auto flex items-center gap-2 text-xs text-ink-soft">
          <Button className="px-2 py-1 text-xs" onClick={() => goToPage(page - 1)}>‹</Button>
          Seite {page} / {totalPages || '…'}
          <Button className="px-2 py-1 text-xs" onClick={() => goToPage(page + 1)}>›</Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 flex-1 overflow-auto bg-surface-2 p-4">
          {loading && <p className="text-xs text-ink-faint">PDF wird geladen …</p>}
          <div className="relative mx-auto w-fit">
            <canvas ref={backdropRef} className="max-w-full rounded-lg border border-line shadow" />
            <canvas
              ref={overlayRef}
              className="absolute left-0 top-0 max-w-full"
              style={{ touchAction: 'none' }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
            />
            <canvas ref={previewRef} className="pointer-events-none absolute left-0 top-0 max-w-full" />
            {textInput && (
              <input
                autoFocus
                value={textValue}
                onChange={(e) => setTextValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && commitText()}
                onBlur={commitText}
                className="absolute rounded border border-brand bg-surface px-1 py-0.5 text-xs outline-none"
                style={{ left: textInput.x, top: textInput.y - 12 }}
              />
            )}
          </div>
        </div>
        {comments.length > 0 && (
          <div className="w-56 shrink-0 overflow-y-auto border-l border-line p-3">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-ink-faint uppercase">Kommentare</p>
            <ul className="space-y-1.5">
              {comments.map((c, i) => (
                <li key={i} className="rounded-lg bg-surface-2 p-2 text-[11px] text-ink-soft">Seite {c.page} · {c.text}</li>
              ))}
            </ul>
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

function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  const headLen = 14
  const angle = Math.atan2(y2 - y1, x2 - x1)
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6))
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6))
  ctx.stroke()
}

function ToolButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${active ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:bg-surface-2 hover:text-ink'}`}>
      {children}
    </button>
  )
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
