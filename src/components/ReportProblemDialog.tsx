import { useState } from 'react'
import type { Priority } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { MicButton } from './MicButton'
import { Button, Field, Input, Select, Textarea } from './ui'

/**
 * "Problem melden" (Konzept "Mängel/Probleme"): erzeugt automatisch eine Aufgabe, indem die
 * vorhandene "Mängel bearbeiten"-Vorlage instanziiert und dem Projekt zugeordnet wird -
 * keine parallele Datenstruktur, sondern Wiederverwendung des bestehenden Mechanismus.
 */
export function ReportProblemDialog({
  projectId,
  phaseId,
  onClose,
  onCreated,
}: {
  projectId: string
  phaseId?: string
  onClose: () => void
  onCreated: (instanceId: string) => void
}) {
  const store = useAppStore()
  const [description, setDescription] = useState('')
  const [roleId, setRoleId] = useState('')
  const [priority, setPriority] = useState<Priority>('hoch')
  const [dueDate, setDueDate] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  const templateExists = store.data.templates.some((t) => t.id === 'tpl-maengel' || /mangel|mängel/i.test(t.name))

  const submit = async () => {
    if (!description.trim()) return
    setBusy(true)
    const instanceId = await store.reportProblem(projectId, phaseId, {
      description: description.trim(),
      roleId: roleId || undefined,
      priority,
      dueDate: dueDate || undefined,
      photo: photo || undefined,
    })
    setBusy(false)
    if (instanceId) onCreated(instanceId)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl">
        <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3.5">
          <h2 className="text-sm font-semibold">Problem melden</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-5">
          {!templateExists && (
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Keine „Mängel bearbeiten"-Vorlage in der Bibliothek gefunden.
            </p>
          )}
          <Field label="Beschreibung">
            <div className="relative">
              <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Was ist das Problem?" />
              <MicButton
                onResult={(t) => setDescription((d) => (d ? `${d} ${t}` : t))}
                className="absolute right-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink"
              />
            </div>
          </Field>
          <div>
            <label className="mb-1 flex items-center gap-2 text-xs font-medium text-ink-soft">
              Foto
              <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="text-xs" />
            </label>
          </div>
          <Field label="Verantwortliche Rolle">
            <Select value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              <option value="">— nicht festgelegt —</option>
              {store.data.roles.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priorität">
              <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITY_ORDER.map((p) => (
                  <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Frist">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button onClick={onClose}>Abbrechen</Button>
            <Button variant="primary" disabled={!templateExists || !description.trim() || busy} onClick={submit}>
              {busy ? 'Wird gemeldet …' : 'Problem melden'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
