import { useState } from 'react'
import type { Team } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { computeCapacityByTeam } from '../lib/capacity'
import { Button, Card, Field, Input, Select, SectionTitle } from './ui'

const PALETTE = ['#22c55e', '#06b6d4', '#f97316', '#8b5cf6', '#3b82f6', '#ec4899', '#14b8a6', '#eab308', '#64748b']

/** Teams/Abteilungen (Konzept "Teams/Abteilungen") - Organisationsebene über die fachliche Rolle hinaus, mit eigener Kapazitätssicht. */
export function TeamManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addTeam({ name: clean, color: PALETTE[store.data.teams.length % PALETTE.length] })
    setName('')
  }

  return (
    <div>
      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neues Team</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Baustellenteam Süd"
            />
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      {store.data.teams.length === 0 ? (
        <p className="text-sm text-ink-faint">Noch keine Teams angelegt - Benutzer bleiben ohne Team einfach ungruppiert.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {store.data.teams.map((team) => (
            <TeamCard key={team.id} team={team} />
          ))}
        </div>
      )}
    </div>
  )
}

function TeamCard({ team }: { team: Team }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)
  const members = store.data.users.filter((u) => u.teamId === team.id)
  const capacity = computeCapacityByTeam(store.data, team)
  const openTotal = capacity.reduce((sum, c) => sum + c.openCount, 0)
  const overdueTotal = capacity.reduce((sum, c) => sum + c.overdueCount, 0)

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="disabled:opacity-70">
        <div className="mb-3 flex items-center gap-2.5">
          <input
            type="color"
            value={team.color}
            onChange={(e) => store.updateTeam(team.id, { color: e.target.value })}
            className="size-7 shrink-0 cursor-pointer rounded-md border border-line bg-transparent disabled:cursor-not-allowed"
            title="Farbe des Teams"
          />
          <input
            value={team.name}
            onChange={(e) => store.updateTeam(team.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
          />
          <span className="shrink-0 text-[11px] text-ink-faint">{members.length} Mitgl.</span>
        </div>

        <div className="space-y-2.5">
          <Field label="Beschreibung">
            <Input
              value={team.description ?? ''}
              onChange={(e) => store.updateTeam(team.id, { description: e.target.value || undefined })}
              placeholder="Wofür ist dieses Team zuständig?"
              className="py-1.5 text-xs"
            />
          </Field>
          <Field label="Teamleitung">
            <Select
              value={team.leadUserId ?? ''}
              onChange={(e) => store.updateTeam(team.id, { leadUserId: e.target.value || undefined })}
              className="py-1 text-xs"
            >
              <option value="">— keine —</option>
              {members.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </Select>
          </Field>
          <div>
            <span className="mb-1 block text-xs font-medium tracking-wide text-ink-faint uppercase">Mitglieder</span>
            {members.length === 0 ? (
              <p className="text-xs text-ink-faint">Niemandem zugewiesen — siehe Rollen &amp; Benutzer.</p>
            ) : (
              <p className="text-xs text-ink-soft">{members.map((u) => u.name).join(', ')}</p>
            )}
          </div>
          {members.length > 0 && (
            <p className="text-[11px] text-ink-faint">
              {openTotal} offene Aufgabe(n) im Team{overdueTotal > 0 && <span className="text-red-600 dark:text-red-400"> · {overdueTotal} überfällig</span>}
            </p>
          )}
        </div>
      </fieldset>

      {can.endgueltigLoeschen && can.benutzerverwaltung && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">
                {members.length > 0 ? `${members.length} Mitglieder verlieren die Team-Zuordnung. Wirklich löschen?` : 'Wirklich löschen?'}
              </span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                  Nein
                </Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteTeam(team.id)}>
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
              Team löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
