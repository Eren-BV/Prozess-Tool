import { useState } from 'react'
import { useAppStore } from '../hooks/useAppStore'
import { ReportProblemDialog } from './ReportProblemDialog'
import { Modal } from './Modal'
import { Button, Field, Select } from './ui'

/**
 * Einstiegspunkt für "Problem melden" aus der globalen Navigation (Konzept "Problem melden
 * global") - `ReportProblemDialog.tsx` selbst bleibt unverändert und braucht weiterhin eine
 * `projectId`, die hier zunächst abgefragt wird, bevor der eigentliche Dialog erscheint.
 */
export function ReportProblemLauncher({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (instanceId: string) => void
}) {
  const store = useAppStore()
  const [projectId, setProjectId] = useState('')

  if (projectId) {
    return <ReportProblemDialog projectId={projectId} onClose={onClose} onCreated={onCreated} />
  }

  const projects = [...store.data.projects].sort((a, b) => a.title.localeCompare(b.title, 'de'))

  return (
    <Modal title="Problem melden" onClose={onClose}>
      <div className="space-y-4">
        {projects.length === 0 ? (
          <p className="text-xs text-ink-faint">Noch kein Bauvorhaben angelegt.</p>
        ) : (
          <Field label="Bauvorhaben">
            <Select autoFocus value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">Bauvorhaben wählen …</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Abbrechen</Button>
        </div>
      </div>
    </Modal>
  )
}
