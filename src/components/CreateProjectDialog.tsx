import { useState } from 'react'
import type { Contact, ContactKind, ExternalParticipant, ProcessTemplate } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { startNodes, successors } from '../lib/graph'
import { CONTACT_KIND_LABEL } from '../lib/contacts'
import { Modal } from './Modal'
import { Button, Field, Input, RoleBadge, Select } from './ui'

/**
 * Projekt anlegen (Konzept §3).
 *
 * Aus einer Vorlage wird ein eigener Projektraum: Name, Termine, Kunde, beteiligte
 * Rollen, externe Beteiligte, Ablagehinweis. "Nur anlegen" legt das Projekt im Status
 * Geplant an - die Engine rührt nichts an, bis es explizit gestartet wird
 * (`activateProject`). Das ist der Unterschied zu einem sofortigen Start.
 */
export function CreateProjectDialog({
  template,
  onClose,
  onCreated,
}: {
  template: ProcessTemplate
  onClose: () => void
  onCreated: (instanceId: string) => void
}) {
  const store = useAppStore()
  const [title, setTitle] = useState('')
  const [plannedStart, setPlannedStart] = useState('')
  const [plannedEnd, setPlannedEnd] = useState('')
  const [customerContactId, setCustomerContactId] = useState('')
  const [participants, setParticipants] = useState<ExternalParticipant[]>([])
  const [folderNote, setFolderNote] = useState('')
  const [activateNow, setActivateNow] = useState(true)

  const usedRoleIds = Array.from(new Set(template.nodes.map((n) => n.roleId).filter((id): id is string => Boolean(id))))
  const [involvedRoleIds, setInvolvedRoleIds] = useState<string[]>(usedRoleIds)

  const firstSteps = startNodes(template).flatMap((start) => successors(template, start.id))

  const toggleRole = (roleId: string) => {
    setInvolvedRoleIds((prev) => (prev.includes(roleId) ? prev.filter((r) => r !== roleId) : [...prev, roleId]))
  }

  const addParticipantRow = () => setParticipants((prev) => [...prev, { contactId: '', label: '' }])
  const updateParticipant = (index: number, patch: Partial<ExternalParticipant>) =>
    setParticipants((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  const removeParticipant = (index: number) => setParticipants((prev) => prev.filter((_, i) => i !== index))

  const create = () => {
    const clean = title.trim() || `${template.name} – ${new Date().toLocaleDateString('de-DE')}`
    const allParticipants: ExternalParticipant[] = [
      ...(customerContactId ? [{ contactId: customerContactId, label: 'Kunde' }] : []),
      ...participants.filter((p) => p.contactId && p.label.trim()),
    ]
    const id = store.createProject(
      template.id,
      {
        title: clean,
        plannedStart: plannedStart ? new Date(plannedStart).toISOString() : undefined,
        plannedEnd: plannedEnd ? new Date(plannedEnd).toISOString() : undefined,
        involvedRoleIds,
        participants: allParticipants,
        folderNote: folderNote.trim() || undefined,
      },
      activateNow,
    )
    if (id) onCreated(id)
  }

  return (
    <Modal title="Projekt anlegen" onClose={onClose} wide>
      <div className="space-y-4">
        <div className="rounded-lg border border-line bg-surface-2 p-3">
          <p className="text-xs text-ink-faint">Prozessvorlage</p>
          <p className="text-sm font-semibold">{template.name}</p>
        </div>

        <Field label="Projektname" hint="Woran erkennen Sie dieses Projekt später wieder?">
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="z.B. Projekt Müller – Neubau Einfamilienhaus"
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Projektbeginn">
            <Input type="date" value={plannedStart} onChange={(e) => setPlannedStart(e.target.value)} />
          </Field>
          <Field label="Geplantes Projektende">
            <Input type="date" value={plannedEnd} onChange={(e) => setPlannedEnd(e.target.value)} />
          </Field>
        </div>

        <Field label="Kunde">
          <ContactPicker kind="kunde" value={customerContactId} onChange={setCustomerContactId} />
        </Field>

        <div>
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">
            Beteiligte interne Rollen
          </span>
          <div className="flex flex-wrap gap-1.5">
            {store.data.roles.map((role) => {
              const active = involvedRoleIds.includes(role.id)
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => toggleRole(role.id)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium transition"
                  style={active ? { backgroundColor: `${role.color}22`, color: role.color } : { color: 'var(--color-ink-faint)' }}
                >
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: active ? role.color : 'var(--color-ink-faint)' }} />
                  {role.name}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium tracking-wide text-ink-faint uppercase">Externe Beteiligte</span>
            <button type="button" onClick={addParticipantRow} className="text-xs text-brand hover:underline">
              + Hinzufügen
            </button>
          </div>
          {participants.length === 0 ? (
            <p className="text-xs text-ink-faint">z.B. Architekt, Statiker, Elektriker.</p>
          ) : (
            <div className="space-y-2">
              {participants.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={p.label}
                    onChange={(e) => updateParticipant(i, { label: e.target.value })}
                    placeholder="Rolle, z.B. Architekt"
                    className="w-36 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <ContactPicker value={p.contactId} onChange={(id) => updateParticipant(i, { contactId: id })} />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeParticipant(i)}
                    className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <Field label="Projektordner" hint="Verweis auf die Ablage - siehe README zur Grenze bei echtem Dateisystemzugriff.">
          <Input
            value={folderNote}
            onChange={(e) => setFolderNote(e.target.value)}
            placeholder="z.B. Server\\Projekte\\2026\\Müller_Neubau"
          />
        </Field>

        {firstSteps.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">
              {activateNow ? 'Startet sofort' : 'Startet nach Aktivierung'}
            </p>
            <ul className="space-y-1.5">
              {firstSteps.map((node) => (
                <li key={node.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
                  <span className="truncate">{node.name}</span>
                  <RoleBadge role={store.data.roles.find((r) => r.id === node.roleId)} />
                </li>
              ))}
            </ul>
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-xs">
          <input
            type="checkbox"
            checked={activateNow}
            onChange={(e) => setActivateNow(e.target.checked)}
            className="size-3.5 accent-brand"
          />
          <span>
            <span className="font-medium text-ink">Sofort starten</span>
            <span className="block text-ink-faint">
              {activateNow
                ? 'Erste Schritte werden sofort aktiv, Zuständige bekommen ihre Aufgabe.'
                : 'Projekt wird nur angelegt (Status „Geplant") - Sie starten es später selbst.'}
            </span>
          </span>
        </label>

        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={create}>
            {activateNow ? 'Anlegen und starten' : 'Anlegen'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function ContactPicker({
  kind,
  value,
  onChange,
}: {
  kind?: ContactKind
  value: string
  onChange: (id: string) => void
}) {
  const store = useAppStore()
  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')

  const options = store.data.contacts.filter((c) => !kind || c.kind === kind)

  if (creating) {
    return (
      <div className="flex gap-2">
        <Input
          autoFocus
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          placeholder="Name"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !draftName.trim()) return
            const id = store.addContact({ name: draftName.trim(), kind: kind ?? 'sonstige' })
            onChange(id)
            setCreating(false)
            setDraftName('')
          }}
        />
        <Button
          className="shrink-0 px-3"
          disabled={!draftName.trim()}
          onClick={() => {
            const id = store.addContact({ name: draftName.trim(), kind: kind ?? 'sonstige' })
            onChange(id)
            setCreating(false)
            setDraftName('')
          }}
        >
          Anlegen
        </Button>
      </div>
    )
  }

  return (
    <Select
      value={value}
      onChange={(e) => (e.target.value === '__new' ? setCreating(true) : onChange(e.target.value))}
    >
      <option value="">— keiner —</option>
      {options.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {!kind ? ` (${CONTACT_KIND_LABEL[c.kind]})` : ''}
        </option>
      ))}
      <option value="__new">+ Neuer Kontakt …</option>
    </Select>
  )
}

export type { Contact }
