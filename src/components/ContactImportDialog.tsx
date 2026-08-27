import { useState } from 'react'
import type { ContactKind } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { CONTACT_KIND_LABEL } from '../lib/contacts'
import {
  buildContactsFromMapping,
  CONTACT_FIELD_LABEL,
  CONTACT_FIELD_ORDER,
  guessMapping,
  parseContactFile,
  type ContactField,
  type ParsedTable,
} from '../lib/contactImport'
import { Button, Select } from './ui'

const PREVIEW_ROWS = 5
const IGNORE = '__ignore__'

/**
 * Adressen-Import aus CSV/Excel (Konzept "Adressen-Import"). Zwei Schritte: Datei wählen, dann
 * Spaltenzuordnung prüfen/korrigieren mit Live-Vorschau - keine Pflichtfelder, der Import läuft
 * unabhängig davon, wie viele Spalten erkannt/zugeordnet wurden.
 */
export function ContactImportDialog({ onClose }: { onClose: () => void }) {
  const store = useAppStore()
  const [table, setTable] = useState<ParsedTable | null>(null)
  const [mapping, setMapping] = useState<(ContactField | undefined)[]>([])
  const [defaultKind, setDefaultKind] = useState<ContactKind>('sonstige')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleFile = async (file: File) => {
    setBusy(true)
    setError(null)
    try {
      const parsed = await parseContactFile(file)
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setError('Keine Daten in der Datei gefunden.')
        return
      }
      setTable(parsed)
      setMapping(guessMapping(parsed.headers))
    } catch {
      setError('Datei konnte nicht gelesen werden. Unterstützt werden .csv, .xlsx und .xls.')
    } finally {
      setBusy(false)
    }
  }

  const contacts = table ? buildContactsFromMapping(table, mapping, defaultKind) : []

  const doImport = () => {
    if (contacts.length === 0) return
    store.importContacts(contacts)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl">
        <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3.5">
          <h2 className="text-sm font-semibold">Adressen importieren</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink">
            ✕
          </button>
        </header>

        <div className="space-y-4 p-5">
          {!table ? (
            <div>
              <p className="mb-3 text-sm text-ink-soft">
                CSV- oder Excel-Datei wählen. Die Spalten werden im nächsten Schritt automatisch erkannt und lassen
                sich vor dem Import noch korrigieren - es gibt keine Pflichtfelder.
              </p>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void handleFile(file)
                }}
                className="block w-full text-sm text-ink-soft file:mr-3 file:rounded-lg file:border-0 file:bg-brand file:px-3 file:py-2 file:text-xs file:font-medium file:text-white hover:file:opacity-90"
              />
              {busy && <p className="mt-2 text-xs text-ink-faint">Datei wird gelesen …</p>}
              {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-soft">
                  {table.rows.length} Zeile(n) gefunden, {contacts.length} werden importiert.
                </p>
                <label className="flex items-center gap-2 text-xs text-ink-soft">
                  Art für alle importierten Kontakte
                  <Select value={defaultKind} onChange={(e) => setDefaultKind(e.target.value as ContactKind)} className="w-auto py-1 text-xs">
                    {(Object.keys(CONTACT_KIND_LABEL) as ContactKind[]).map((k) => (
                      <option key={k} value={k}>
                        {CONTACT_KIND_LABEL[k]}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>

              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-surface-2">
                      {table.headers.map((header, i) => (
                        <th key={i} className="min-w-[140px] border-b border-line p-2 text-left align-top font-medium">
                          <div className="mb-1 truncate text-ink-faint" title={header}>
                            {header || `Spalte ${i + 1}`}
                          </div>
                          <Select
                            value={mapping[i] ?? IGNORE}
                            onChange={(e) => {
                              const value = e.target.value
                              setMapping((prev) => {
                                const next = [...prev]
                                next[i] = value === IGNORE ? undefined : (value as ContactField)
                                return next
                              })
                            }}
                            className="py-1 text-xs font-normal"
                          >
                            <option value={IGNORE}>Ignorieren</option>
                            {CONTACT_FIELD_ORDER.map((field) => (
                              <option key={field} value={field}>
                                {CONTACT_FIELD_LABEL[field]}
                              </option>
                            ))}
                          </Select>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.slice(0, PREVIEW_ROWS).map((row, ri) => (
                      <tr key={ri} className="border-b border-line-soft last:border-0">
                        {row.map((cell, ci) => (
                          <td key={ci} className="truncate p-2 text-ink-soft" title={cell}>
                            {cell || '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {table.rows.length > PREVIEW_ROWS && (
                <p className="text-[11px] text-ink-faint">
                  … und {table.rows.length - PREVIEW_ROWS} weitere Zeile(n), nicht einzeln angezeigt.
                </p>
              )}

              <div className="flex justify-end gap-2 border-t border-line-soft pt-3">
                <Button variant="ghost" onClick={() => { setTable(null); setError(null) }}>
                  Andere Datei
                </Button>
                <Button variant="primary" onClick={doImport} disabled={contacts.length === 0}>
                  {contacts.length} Kontakt(e) importieren
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
