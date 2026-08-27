import { useState } from 'react'
import type { ProcessGroup } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { Button, Card, Field, Input, SectionTitle, Textarea } from './ui'

/**
 * Prozessgruppen (Konzept "Prozessgruppen"): übergeordnete Gliederung der Prozessbibliothek mit
 * eigener Reihenfolge - Grundlage für die "Big Picture"-Ansicht in Projekten und für die
 * Standardprozesse einer Projektart.
 */
export function ProcessGroupManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')
  const groups = [...store.data.processGroups].sort((a, b) => a.order - b.order)

  const usageOf = (group: ProcessGroup) => store.data.templates.filter((t) => t.processGroupId === group.id).length

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addProcessGroup(clean)
    setName('')
  }

  const move = (group: ProcessGroup, direction: -1 | 1) => {
    const index = groups.findIndex((g) => g.id === group.id)
    const neighbor = groups[index + direction]
    if (!neighbor) return
    store.updateProcessGroup(group.id, { order: neighbor.order })
    store.updateProcessGroup(neighbor.id, { order: group.order })
  }

  return (
    <div>
      <p className="mb-4 text-sm text-ink-soft">
        Reihenfolge der Gruppen bestimmt das "Big Picture" bei großen Projekten - welche Gruppe von Prozessen nach
        welcher kommt.
      </p>

      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neue Prozessgruppe</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Planung"
            />
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      {groups.length === 0 ? (
        <p className="text-sm text-ink-faint">Noch keine Prozessgruppen angelegt.</p>
      ) : (
        <div className="space-y-3">
          {groups.map((group, i) => (
            <ProcessGroupCard
              key={group.id}
              group={group}
              usage={usageOf(group)}
              canMoveUp={i > 0}
              canMoveDown={i < groups.length - 1}
              onMoveUp={() => move(group, -1)}
              onMoveDown={() => move(group, 1)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ProcessGroupCard({
  group,
  usage,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: {
  group: ProcessGroup
  usage: number
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="disabled:opacity-70">
        <div className="mb-3 flex items-center gap-2.5">
          <div className="flex shrink-0 flex-col">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={!canMoveUp}
              className="text-ink-faint transition hover:text-ink disabled:pointer-events-none disabled:opacity-30"
              title="Nach oben"
            >
              ▲
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={!canMoveDown}
              className="text-ink-faint transition hover:text-ink disabled:pointer-events-none disabled:opacity-30"
              title="Nach unten"
            >
              ▼
            </button>
          </div>
          <input
            value={group.name}
            onChange={(e) => store.updateProcessGroup(group.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
          />
          <span className="shrink-0 text-[11px] text-ink-faint">{usage}×</span>
        </div>

        <Field label="Beschreibung">
          <Textarea
            rows={2}
            value={group.description ?? ''}
            onChange={(e) => store.updateProcessGroup(group.id, { description: e.target.value || undefined })}
            className="text-xs"
          />
        </Field>
      </fieldset>

      {can.endgueltigLoeschen && can.benutzerverwaltung && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">
                {usage > 0 ? `${usage} Vorlage(n) zugeordnet. Wirklich löschen?` : 'Wirklich löschen?'}
              </span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                  Nein
                </Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteProcessGroup(group.id)}>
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
              Prozessgruppe löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
