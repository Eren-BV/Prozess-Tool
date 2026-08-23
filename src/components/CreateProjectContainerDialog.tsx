import { useState } from 'react'
import { useAppStore } from '../hooks/useAppStore'
import { Modal } from './Modal'
import { Button, Field, Input } from './ui'
import { ContactPicker } from './CreateProjectDialog'

/**
 * Bauvorhaben anlegen - bewusst getrennt von `CreateProjectDialog` ("Projekt anlegen" dort
 * meint einen Prozess aus einer Vorlage starten). Hier entsteht die Klammer (`Project`), die
 * mehrere solcher Prozesse zu einem Kundenvorhaben bündelt - siehe `ProjectDetail`.
 */
export function CreateProjectContainerDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (projectId: string) => void
}) {
  const store = useAppStore()
  const [title, setTitle] = useState('')
  const [customerContactId, setCustomerContactId] = useState('')
  const [folderNote, setFolderNote] = useState('')

  const create = () => {
    const clean = title.trim()
    if (!clean) return
    const id = store.createProjectContainer(clean, customerContactId || undefined, folderNote.trim() || undefined)
    onCreated(id)
    onClose()
  }

  return (
    <Modal title="Neues Bauvorhaben" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Titel" hint="Woran erkennen Sie dieses Bauvorhaben später wieder?">
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
            placeholder="z.B. Müller – Neubau Einfamilienhaus"
          />
        </Field>

        <Field label="Kunde">
          <ContactPicker kind="kunde" value={customerContactId} onChange={setCustomerContactId} />
        </Field>

        <Field
          label="Ablage-Pfad"
          hint="Verweis/Erinnerung, keine echte Ordner-Überwachung - Dokumente werden im Tab „Dokumente“ hochgeladen."
        >
          <Input
            value={folderNote}
            onChange={(e) => setFolderNote(e.target.value)}
            placeholder="z.B. Server\\Projekte\\2026\\Müller_Neubau"
          />
        </Field>

        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={create} disabled={!title.trim()}>
            Anlegen
          </Button>
        </div>
      </div>
    </Modal>
  )
}
