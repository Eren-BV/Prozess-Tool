import { useState } from 'react'
import clsx from 'clsx'
import type { ProjectType } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { Button, Card, Field, Input, SectionTitle, Textarea } from './ui'

/**
 * Projektarten (Konzept "Projektarten"): frei definierbarer Standard je Art von Bauvorhaben -
 * Standard-Phasen und Prozesse/Prozessgruppen, die beim Anlegen eines Projekts dieser Art
 * automatisch mitgestartet werden (siehe `createProjectContainer` in `useAppStore.tsx`).
 */
export function ProjectTypeManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addProjectType(clean)
    setName('')
  }

  return (
    <div>
      <p className="mb-4 text-sm text-ink-soft">
        Beim Anlegen eines Projekts dieser Art werden die Standard-Phasen übernommen und die ausgewählten Prozesse/
        Prozessgruppen automatisch gestartet.
      </p>

      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neue Projektart</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Neubau Einfamilienhaus"
            />
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      {store.data.projectTypes.length === 0 ? (
        <p className="text-sm text-ink-faint">Noch keine Projektarten angelegt.</p>
      ) : (
        <div className="space-y-4">
          {store.data.projectTypes.map((type) => (
            <ProjectTypeCard key={type.id} type={type} />
          ))}
        </div>
      )}
    </div>
  )
}

function ProjectTypeCard({ type }: { type: ProjectType }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)
  const [newPhase, setNewPhase] = useState('')
  const phases = [...type.defaultPhases].sort((a, b) => a.order - b.order)

  const addPhase = () => {
    const clean = newPhase.trim()
    if (!clean) return
    store.updateProjectType(type.id, { defaultPhases: [...type.defaultPhases, { name: clean, order: type.defaultPhases.length }] })
    setNewPhase('')
  }
  const removePhase = (index: number) => {
    store.updateProjectType(type.id, { defaultPhases: phases.filter((_, i) => i !== index).map((p, i) => ({ ...p, order: i })) })
  }
  const movePhase = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= phases.length) return
    const next = [...phases]
    ;[next[index], next[target]] = [next[target], next[index]]
    store.updateProjectType(type.id, { defaultPhases: next.map((p, i) => ({ ...p, order: i })) })
  }

  const toggleTemplate = (templateId: string) => {
    const current = type.defaultTemplateIds ?? []
    store.updateProjectType(type.id, {
      defaultTemplateIds: current.includes(templateId) ? current.filter((id) => id !== templateId) : [...current, templateId],
    })
  }
  const toggleGroup = (groupId: string) => {
    const current = type.defaultProcessGroupIds ?? []
    store.updateProjectType(type.id, {
      defaultProcessGroupIds: current.includes(groupId) ? current.filter((id) => id !== groupId) : [...current, groupId],
    })
  }

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="space-y-3 disabled:opacity-70">
        <input
          value={type.name}
          onChange={(e) => store.updateProjectType(type.id, { name: e.target.value })}
          className="w-full min-w-0 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
        />
        <Field label="Beschreibung">
          <Textarea
            rows={2}
            value={type.description ?? ''}
            onChange={(e) => store.updateProjectType(type.id, { description: e.target.value || undefined })}
            className="text-xs"
          />
        </Field>

        <div>
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">Standard-Phasen</span>
          {phases.length === 0 ? (
            <p className="mb-2 text-xs text-ink-faint">Noch keine Phasen - das Projekt startet ohne vorbelegte Phasen.</p>
          ) : (
            <ul className="mb-2 space-y-1">
              {phases.map((phase, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
                  <span className="min-w-0 flex-1 truncate">{phase.name}</span>
                  <button
                    type="button"
                    onClick={() => movePhase(i, -1)}
                    disabled={i === 0}
                    className="text-ink-faint transition hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    onClick={() => movePhase(i, 1)}
                    disabled={i === phases.length - 1}
                    className="text-ink-faint transition hover:text-ink disabled:pointer-events-none disabled:opacity-30"
                  >
                    ▼
                  </button>
                  <button type="button" onClick={() => removePhase(i)} className="text-ink-faint transition hover:text-red-600 dark:hover:text-red-400">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              value={newPhase}
              onChange={(e) => setNewPhase(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addPhase()}
              placeholder='z.B. „Rohbau"'
              className="py-1.5 text-xs"
            />
            <Button className="shrink-0 px-2.5 py-1.5 text-xs" onClick={addPhase} disabled={!newPhase.trim()}>
              + Phase
            </Button>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">
            Prozessgruppen, die automatisch starten
          </span>
          {store.data.processGroups.length === 0 ? (
            <p className="text-xs text-ink-faint">Noch keine Prozessgruppen angelegt.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {store.data.processGroups.map((g) => {
                const active = (type.defaultProcessGroupIds ?? []).includes(g.id)
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGroup(g.id)}
                    className={clsx(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition',
                      active ? 'bg-brand/15 text-brand' : 'bg-surface-2 text-ink-faint hover:text-ink',
                    )}
                  >
                    {g.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">
            Einzelne Vorlagen, die automatisch starten
          </span>
          {store.data.templates.length === 0 ? (
            <p className="text-xs text-ink-faint">Noch keine Prozessvorlagen vorhanden.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {store.data.templates.map((t) => {
                const active = (type.defaultTemplateIds ?? []).includes(t.id)
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTemplate(t.id)}
                    className={clsx(
                      'rounded-lg px-2.5 py-1 text-xs font-medium transition',
                      active ? 'bg-brand/15 text-brand' : 'bg-surface-2 text-ink-faint hover:text-ink',
                    )}
                  >
                    {t.name}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </fieldset>

      {can.endgueltigLoeschen && can.benutzerverwaltung && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">Wirklich löschen?</span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                  Nein
                </Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteProjectType(type.id)}>
                  Löschen
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
            >
              Projektart löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
