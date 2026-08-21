import { useEffect, useState } from 'react'
import type { Attachment } from '../../types/process'
import { createId } from '../../lib/id'
import { Button, Input } from '../ui'
import type { DocumentEditorProps } from './DocumentEditorModal'

const DEFAULT_ROWS = 10
const DEFAULT_COLS = 8

/**
 * Excel direkt bearbeiten (Konzept "Dokumente direkt bearbeiten"). Werte-Grid statt voller
 * Tabellenkalkulation - Formeln/Formatierung eines bestehenden Sheets werden beim Einlesen
 * auf ihren aktuellen Wert reduziert. Import/Export läuft über SheetJS, also echte, in Excel
 * wieder öffenbare .xlsx-Dateien, keine Simulation.
 */
export function ExcelEditor({ document, onSave, onCancel }: DocumentEditorProps) {
  const latest = document.versions[document.versions.length - 1]
  const [grid, setGrid] = useState<string[][] | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!latest.file.dataUrl) {
        setGrid(blankGrid())
        return
      }
      try {
        const XLSX = await import('xlsx')
        const wb = XLSX.read(stripDataUrl(latest.file.dataUrl), { type: 'base64' })
        const sheet = wb.Sheets[wb.SheetNames[0]]
        const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' }) as unknown as (string | number)[][]
        if (cancelled) return
        const normalized = rows.map((r) => r.map((c) => String(c ?? '')))
        const width = Math.max(DEFAULT_COLS, ...normalized.map((r) => r.length))
        const padded = normalized.map((r) => [...r, ...Array(width - r.length).fill('')])
        setGrid(padded.length > 0 ? padded : blankGrid())
      } catch {
        if (!cancelled) setGrid(blankGrid())
      }
    })()
    return () => {
      cancelled = true
    }
  }, [latest.file.dataUrl])

  const setCell = (r: number, c: number, value: string) => {
    setGrid((prev) => {
      if (!prev) return prev
      const next = prev.map((row) => [...row])
      next[r][c] = value
      return next
    })
  }

  const addRow = () => setGrid((prev) => (prev ? [...prev, Array(prev[0]?.length ?? DEFAULT_COLS).fill('')] : prev))
  const addCol = () => setGrid((prev) => (prev ? prev.map((row) => [...row, '']) : prev))
  const removeRow = () => setGrid((prev) => (prev && prev.length > 1 ? prev.slice(0, -1) : prev))
  const removeCol = () => setGrid((prev) => (prev && (prev[0]?.length ?? 0) > 1 ? prev.map((row) => row.slice(0, -1)) : prev))

  const save = async () => {
    if (!grid) return
    setBusy(true)
    try {
      const XLSX = await import('xlsx')
      const ws = XLSX.utils.aoa_to_sheet(grid)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Tabelle1')
      const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
      const name = /\.xlsx$/i.test(latest.file.name) ? latest.file.name : `${latest.file.name.replace(/\.[^.]+$/, '')}.xlsx`
      const att: Attachment = {
        id: createId('att'),
        name,
        kind: 'excel',
        size: Math.round(base64.length * 0.75),
        dataUrl: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${base64}`,
      }
      onSave(att, note.trim() || undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
        <Button className="px-2.5 py-1 text-xs" onClick={addRow}>+ Zeile</Button>
        <Button className="px-2.5 py-1 text-xs" onClick={removeRow}>− Zeile</Button>
        <Button className="px-2.5 py-1 text-xs" onClick={addCol}>+ Spalte</Button>
        <Button className="px-2.5 py-1 text-xs" onClick={removeCol}>− Spalte</Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {!grid ? (
          <p className="text-xs text-ink-faint">Tabelle wird geladen …</p>
        ) : (
          <table className="border-collapse text-xs">
            <tbody>
              {grid.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className="border border-line-soft p-0">
                      <input
                        value={cell}
                        onChange={(e) => setCell(r, c, e.target.value)}
                        className="h-7 w-24 bg-transparent px-1.5 text-xs outline-none focus:bg-surface-2"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex items-center gap-3 border-t border-line px-4 py-3">
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Änderungsnotiz (optional) …" className="flex-1 text-xs" />
        <Button onClick={onCancel}>Abbrechen</Button>
        <Button variant="primary" disabled={busy || !grid} onClick={save}>{busy ? 'Speichert …' : 'Als neue Version speichern'}</Button>
      </div>
    </div>
  )
}

function blankGrid(): string[][] {
  return Array.from({ length: DEFAULT_ROWS }, () => Array(DEFAULT_COLS).fill(''))
}

function stripDataUrl(dataUrl: string): string {
  const idx = dataUrl.indexOf(',')
  return idx === -1 ? dataUrl : dataUrl.slice(idx + 1)
}
