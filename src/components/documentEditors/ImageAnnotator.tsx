import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '../../types/process'
import { blobToAttachment } from '../../lib/attachments'
import { Button, Input, Select } from '../ui'
import type { DocumentEditorProps } from './DocumentEditorModal'

type Tool = 'stift' | 'marker' | 'rechteck' | 'pfeil' | 'text'

const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#111827', '#ffffff']
const WIDTHS: Record<'duenn' | 'mittel' | 'dick', number> = { duenn: 2, mittel: 5, dick: 10 }

/** Bilder markieren, beschriften, Pfeile/Formen einfügen (Konzept "Dokumente direkt bearbeiten"). */
export function ImageAnnotator({ document, onSave, onCancel }: DocumentEditorProps) {
  const latest = document.versions[document.versions.length - 1]
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const undoStack = useRef<ImageData[]>([])
  const drawing = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)

  const [tool, setTool] = useState<Tool>('stift')
  const [color, setColor] = useState('#ef4444')
  const [width, setWidth] = useState<'duenn' | 'mittel' | 'dick'>('mittel')
  const [ready, setReady] = useState(false)
  const [textInput, setTextInput] = useState<{ x: number; y: number } | null>(null)
  const [textValue, setTextValue] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !latest.file.dataUrl) return
    const img = new Image()
    img.onload = () => {
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const preview = previewRef.current!
      preview.width = img.naturalWidth
      preview.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      setReady(true)
    }
    img.src = latest.file.dataUrl
  }, [latest.file.dataUrl])

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY }
  }

  const pushUndo = () => {
    const ctx = canvasRef.current!.getContext('2d')!
    undoStack.current.push(ctx.getImageData(0, 0, canvasRef.current!.width, canvasRef.current!.height))
    if (undoStack.current.length > 20) undoStack.current.shift()
  }

  const undo = () => {
    const snapshot = undoStack.current.pop()
    if (!snapshot) return
    canvasRef.current!.getContext('2d')!.putImageData(snapshot, 0, 0)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pos(e)
    if (tool === 'text') {
      setTextInput(p)
      return
    }
    pushUndo()
    drawing.current = true
    start.current = p
    if (tool === 'stift' || tool === 'marker') {
      const ctx = canvasRef.current!.getContext('2d')!
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !start.current) return
    const p = pos(e)
    if (tool === 'stift' || tool === 'marker') {
      const ctx = canvasRef.current!.getContext('2d')!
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
      if (tool === 'rechteck') {
        ctx.strokeRect(start.current.x, start.current.y, p.x - start.current.x, p.y - start.current.y)
      } else if (tool === 'pfeil') {
        drawArrow(ctx, start.current.x, start.current.y, p.x, p.y)
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !start.current) return
    if (tool === 'rechteck' || tool === 'pfeil') {
      const p = pos(e)
      const ctx = canvasRef.current!.getContext('2d')!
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
      const ctx = canvasRef.current!.getContext('2d')!
      ctx.fillStyle = color
      ctx.font = `${WIDTHS[width] * 6 + 12}px sans-serif`
      ctx.fillText(textValue.trim(), textInput.x, textInput.y)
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
        const canvas = canvasRef.current!
        const ctx = canvas.getContext('2d')!
        const targetW = Math.min(canvas.width * 0.35, img.naturalWidth)
        const targetH = targetW * (img.naturalHeight / img.naturalWidth)
        ctx.drawImage(img, (canvas.width - targetW) / 2, (canvas.height - targetH) / 2, targetW, targetH)
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  }

  const save = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    setBusy(true)
    canvas.toBlob(async (blob) => {
      if (!blob) {
        setBusy(false)
        return
      }
      const att: Attachment = await blobToAttachment(blob, latest.file.name, 'bild')
      onSave(att, note.trim() || undefined)
      setBusy(false)
    }, 'image/png')
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <ToolButton active={tool === 'stift'} onClick={() => setTool('stift')}>Stift</ToolButton>
        <ToolButton active={tool === 'marker'} onClick={() => setTool('marker')}>Marker</ToolButton>
        <ToolButton active={tool === 'rechteck'} onClick={() => setTool('rechteck')}>Rechteck</ToolButton>
        <ToolButton active={tool === 'pfeil'} onClick={() => setTool('pfeil')}>Pfeil</ToolButton>
        <ToolButton active={tool === 'text'} onClick={() => setTool('text')}>Text</ToolButton>
        <input type="file" accept="image/*" ref={imageInputRef} className="hidden" onChange={(e) => e.target.files?.[0] && insertImage(e.target.files[0])} />
        <Button className="px-2.5 py-1 text-xs" onClick={() => imageInputRef.current?.click()}>Bild einfügen</Button>
        <div className="flex items-center gap-1">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className="size-5 rounded-full border border-line-soft"
              style={{ backgroundColor: c, outline: color === c ? '2px solid var(--color-brand, #14b8a6)' : undefined }}
            />
          ))}
        </div>
        <Select value={width} onChange={(e) => setWidth(e.target.value as typeof width)} className="w-24 py-1 text-xs">
          <option value="duenn">Dünn</option>
          <option value="mittel">Mittel</option>
          <option value="dick">Dick</option>
        </Select>
        <Button className="px-2.5 py-1 text-xs" onClick={undo}>Rückgängig</Button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-auto bg-surface-2 p-4">
        {!ready && <p className="text-xs text-ink-faint">Bild wird geladen …</p>}
        <div className="relative mx-auto w-fit">
          <canvas ref={canvasRef} className="max-w-full rounded-lg border border-line shadow" style={{ touchAction: 'none' }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp} />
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

      <div className="flex items-center gap-3 border-t border-line px-4 py-3">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Änderungsnotiz (optional) …" className="flex-1 text-xs" />
        <Button onClick={onCancel}>Abbrechen</Button>
        <Button variant="primary" disabled={busy} onClick={save}>{busy ? 'Speichert …' : 'Als neue Version speichern'}</Button>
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
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${active ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:bg-surface-2 hover:text-ink'}`}
    >
      {children}
    </button>
  )
}
