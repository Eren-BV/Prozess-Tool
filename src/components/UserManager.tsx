import { useState } from 'react'
import clsx from 'clsx'
import type { User } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { formatDate } from '../lib/format'
import { QUALIFICATION_CATEGORY_LABEL, qualificationStatus } from '../lib/qualifications'
import { Badge, Button, Card, Field, Input, Select, SectionTitle } from './ui'

const QUALIFICATION_STATUS_STYLE = {
  gueltig: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  laeuft_ab: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  abgelaufen: 'bg-red-500/15 text-red-600 dark:text-red-300',
  fehlt: 'bg-surface-3 text-ink-faint',
} as const

/**
 * Benutzerverwaltung (Konzept §6 "Rollen + Benutzer").
 *
 * Bewusst getrennt von den Rollen: eine Rolle ist die fachliche Zuständigkeit in der
 * Prozessvorlage, ein Benutzer ist die reale Person mit einer oder mehreren Rollen. Wird
 * ein Projekt gestartet, weiß das System dadurch: "Verantwortlich: Bauleiter" bedeutet für
 * dieses Projekt konkret Thomas Müller - er sieht die Aufgabe in "Meine Aufgaben".
 */
export function UserManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addUser({ name: clean, roleIds: [] })
    setName('')
  }

  return (
    <div>
      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neuer Benutzer</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="Name der Person"
            />
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {store.data.users.map((user) => (
          <UserCard key={user.id} user={user} />
        ))}
      </div>
    </div>
  )
}

function UserCard({ user }: { user: User }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)
  const isCurrent = store.data.currentUserId === user.id

  const toggleRole = (roleId: string) => {
    const next = user.roleIds.includes(roleId)
      ? user.roleIds.filter((r) => r !== roleId)
      : [...user.roleIds, roleId]
    store.updateUser(user.id, { roleIds: next })
  }

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="disabled:opacity-70">
        <div className="mb-3 flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-3 text-xs font-semibold text-ink-soft">
            {initials(user.name)}
          </span>
          <input
            value={user.name}
            onChange={(e) => store.updateUser(user.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
          />
          {isCurrent && <span className="shrink-0 rounded-md bg-brand/15 px-1.5 py-0.5 text-[10px] font-medium text-brand">Ich</span>}
          {user.isAdmin && <Badge className="shrink-0 bg-amber-500/15 text-amber-600 dark:text-amber-300">Admin</Badge>}
        </div>

        <Field label="E-Mail">
          <Input
            value={user.email ?? ''}
            onChange={(e) => store.updateUser(user.id, { email: e.target.value || undefined })}
            placeholder="name@firma.de"
            className="py-1.5 text-xs"
          />
        </Field>

        <div className="mt-2.5">
          <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">Rollen</span>
          <div className="flex flex-wrap gap-1.5">
            {store.data.roles.map((role) => {
              const active = user.roleIds.includes(role.id)
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => toggleRole(role.id)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium transition',
                    active ? '' : 'bg-surface-3 text-ink-faint hover:text-ink-soft',
                  )}
                  style={active ? { backgroundColor: `${role.color}22`, color: role.color } : undefined}
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: active ? role.color : 'var(--color-ink-faint)' }}
                  />
                  {role.name}
                </button>
              )
            })}
          </div>
        </div>

        <Field label="Team">
          <Select
            value={user.teamId ?? ''}
            onChange={(e) => store.updateUser(user.id, { teamId: e.target.value || undefined })}
            className="mt-2.5 py-1.5 text-xs"
          >
            <option value="">— kein Team —</option>
            {store.data.teams.map((team) => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </Select>
        </Field>

        <QualificationEditor user={user} />

        <AbsenceEditor user={user} />

        <label className="mt-3 flex cursor-pointer items-center gap-2 border-t border-line-soft pt-3 text-xs">
          <input
            type="checkbox"
            checked={Boolean(user.isAdmin)}
            onChange={(e) => store.updateUser(user.id, { isAdmin: e.target.checked })}
            className="size-3.5 accent-amber-500"
          />
          <span>
            <span className="font-medium text-ink">Administrator</span>
            <span className="ml-1.5 text-ink-faint">— hat immer Vollzugriff, unabhängig von Rollen-Rechten.</span>
          </span>
        </label>
      </fieldset>

      <div className="mt-3 flex items-center justify-between border-t border-line-soft pt-2.5">
        {!isCurrent && (
          <button
            type="button"
            onClick={() => store.setCurrentUser(user.id)}
            className="text-[11px] text-ink-faint transition hover:text-ink"
          >
            Als {user.name.split(' ')[0]} anmelden
          </button>
        )}
        {can.endgueltigLoeschen &&
          (confirming ? (
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                Nein
              </Button>
              <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteUser(user.id)}>
                Löschen
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="ml-auto text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
            >
              Benutzer löschen
            </button>
          ))}
      </div>
    </Card>
  )
}

/** Konzept "Qualifikationsmanagement": welche Nachweise diese Person hat, mit Ablaufdatum. */
function QualificationEditor({ user }: { user: User }) {
  const store = useAppStore()
  const { qualificationTypes } = store.data
  const [typeId, setTypeId] = useState(qualificationTypes[0]?.id ?? '')
  const [expiresAt, setExpiresAt] = useState('')
  const entries = user.qualifications ?? []

  const add = () => {
    if (!typeId) return
    store.addUserQualification(user.id, {
      qualificationTypeId: typeId,
      obtainedAt: new Date().toISOString(),
      expiresAt: expiresAt || undefined,
    })
    setExpiresAt('')
  }

  if (qualificationTypes.length === 0) return null

  return (
    <div className="mt-3 border-t border-line-soft pt-3">
      <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">Qualifikationen</span>
      {entries.length > 0 && (
        <ul className="mb-2 space-y-1">
          {entries.map((entry) => {
            const type = qualificationTypes.find((t) => t.id === entry.qualificationTypeId)
            const status = qualificationStatus(entry)
            return (
              <li key={entry.id} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2 py-1 text-[11px]">
                <span className="min-w-0 truncate text-ink-soft">
                  {type?.name ?? 'Unbekannt'}
                  {entry.expiresAt && <span className="text-ink-faint"> · bis {formatDate(entry.expiresAt)}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Badge className={clsx('shrink-0', QUALIFICATION_STATUS_STYLE[status])}>
                    {status === 'gueltig' ? 'Gültig' : status === 'laeuft_ab' ? 'Läuft ab' : status === 'abgelaufen' ? 'Abgelaufen' : '—'}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => store.deleteUserQualification(user.id, entry.id)}
                    className="text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                  >
                    ✕
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Select value={typeId} onChange={(e) => setTypeId(e.target.value)} className="min-w-[9rem] flex-1 py-1 text-[11px]">
          {qualificationTypes.map((t) => (
            <option key={t.id} value={t.id}>{t.name} ({QUALIFICATION_CATEGORY_LABEL[t.category]})</option>
          ))}
        </Select>
        <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} title="Gültig bis (optional)" className="py-1 text-[11px]" />
        <Button className="shrink-0 px-2 py-1 text-[11px]" disabled={!typeId} onClick={add}>+</Button>
      </div>
    </div>
  )
}

/** Konzept "Vertretung": Abwesenheitszeiträume, während derer neue Zuweisungen an die Vertretungsrolle gehen. */
function AbsenceEditor({ user }: { user: User }) {
  const store = useAppStore()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const absences = user.absences ?? []

  const add = () => {
    if (!from || !to) return
    store.updateUser(user.id, { absences: [...absences, { from, to }] })
    setFrom('')
    setTo('')
  }

  const remove = (index: number) => {
    store.updateUser(user.id, { absences: absences.filter((_, i) => i !== index) })
  }

  return (
    <div className="mt-3 border-t border-line-soft pt-3">
      <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">Abwesenheit</span>
      {absences.length > 0 && (
        <ul className="mb-2 space-y-1">
          {absences.map((a, i) => (
            <li key={i} className="flex items-center justify-between rounded-lg bg-surface-2 px-2 py-1 text-[11px] text-ink-soft">
              <span>{formatDate(a.from)} – {formatDate(a.to)}</span>
              <button type="button" onClick={() => remove(i)} className="text-ink-faint transition hover:text-red-600 dark:hover:text-red-400">
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-1.5">
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="py-1 text-[11px]" />
        <span className="text-ink-faint">bis</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="py-1 text-[11px]" />
        <Button className="shrink-0 px-2 py-1 text-[11px]" disabled={!from || !to} onClick={add}>+</Button>
      </div>
    </div>
  )
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('')
}
