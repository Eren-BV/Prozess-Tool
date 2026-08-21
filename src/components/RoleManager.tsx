import { useState } from 'react'
import type { Role } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { BASE_PERMISSIONS } from '../lib/permissions'
import { Button, Card, Field, Input, SectionTitle } from './ui'

const PALETTE = ['#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#64748b', '#8b5cf6', '#06b6d4']

/** Rollenverwaltung (Konzept §6). Wer die Rolle im Alltag ausfüllt, steht in Rollen & Benutzer. */
export function RoleManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')

  const usageOf = (roleId: string) =>
    store.data.templates.reduce(
      (sum, t) => sum + t.nodes.filter((n) => n.roleId === roleId).length,
      0,
    )
  const usersOf = (roleId: string) => store.data.users.filter((u) => u.roleIds.includes(roleId))

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addRole({
      name: clean,
      color: PALETTE[store.data.roles.length % PALETTE.length],
      permissions: BASE_PERMISSIONS,
    })
    setName('')
  }

  return (
    <div>
      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neue Rolle</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Poliere"
            />
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {store.data.roles.map((role) => (
          <RoleCard key={role.id} role={role} usage={usageOf(role.id)} users={usersOf(role.id)} />
        ))}
      </div>
    </div>
  )
}

function RoleCard({
  role,
  usage,
  users,
}: {
  role: Role
  usage: number
  users: { id: string; name: string }[]
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="disabled:opacity-70">
        <div className="mb-3 flex items-center gap-2.5">
          <input
            type="color"
            value={role.color}
            onChange={(e) => store.updateRole(role.id, { color: e.target.value })}
            className="size-7 shrink-0 cursor-pointer rounded-md border border-line bg-transparent disabled:cursor-not-allowed"
            title="Farbe der Rolle"
          />
          <input
            value={role.name}
            onChange={(e) => store.updateRole(role.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
          />
          <span className="shrink-0 text-[11px] text-ink-faint">{usage}×</span>
        </div>

        <div className="space-y-2.5">
          <Field label="Aufgabenbereich">
            <Input
              value={role.description ?? ''}
              onChange={(e) => store.updateRole(role.id, { description: e.target.value || undefined })}
              placeholder="Wofür ist diese Rolle zuständig?"
              className="py-1.5 text-xs"
            />
          </Field>
          <Field label="Kosten/Stunde (€)">
            <Input
              type="number"
              min={0}
              step={1}
              value={role.hourlyRate ?? ''}
              onChange={(e) =>
                store.updateRole(role.id, { hourlyRate: e.target.value === '' ? undefined : Number(e.target.value) })
              }
              placeholder="z.B. 45"
              className="py-1.5 text-xs"
            />
          </Field>
          <div>
            <span className="mb-1 block text-xs font-medium tracking-wide text-ink-faint uppercase">
              Besetzt durch
            </span>
            {users.length === 0 ? (
              <p className="text-xs text-ink-faint">Niemandem zugewiesen — siehe Rollen & Benutzer.</p>
            ) : (
              <p className="text-xs text-ink-soft">{users.map((u) => u.name).join(', ')}</p>
            )}
          </div>
        </div>
      </fieldset>

      {can.endgueltigLoeschen && can.benutzerverwaltung && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">
                {usage > 0 ? `In ${usage} Schritten zugewiesen. Wirklich löschen?` : 'Wirklich löschen?'}
              </span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                  Nein
                </Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteRole(role.id)}>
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
              Rolle löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
