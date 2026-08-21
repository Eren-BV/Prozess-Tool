import { useState } from 'react'
import clsx from 'clsx'
import type { QualificationCategory, QualificationType } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { QUALIFICATION_CATEGORY_LABEL, userQualificationStatus } from '../lib/qualifications'
import { Badge, Button, Card, Input, Select, SectionTitle } from './ui'

const STATUS_LABEL: Record<ReturnType<typeof userQualificationStatus>, string> = {
  gueltig: 'Gültig',
  laeuft_ab: 'Läuft ab',
  abgelaufen: 'Abgelaufen',
  fehlt: '—',
}

const STATUS_STYLE: Record<ReturnType<typeof userQualificationStatus>, string> = {
  gueltig: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  laeuft_ab: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  abgelaufen: 'bg-red-500/15 text-red-600 dark:text-red-300',
  fehlt: 'bg-surface-3 text-ink-faint',
}

/**
 * Qualifikationskatalog + Qualifikationsmatrix (Konzept "Qualifikationsmanagement").
 * Die einzelnen Nachweise pro Person werden bei „Rollen & Benutzer → Benutzer" gepflegt -
 * hier steht der globale Katalog und die zusammenfassende Matrix, wer was (noch) hat.
 */
export function QualificationManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')
  const [category, setCategory] = useState<QualificationCategory>('zertifikat')

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addQualificationType({ name: clean, category })
    setName('')
  }

  return (
    <div>
      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neue Qualifikation</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Kranschein"
              className="flex-1"
            />
            <Select value={category} onChange={(e) => setCategory(e.target.value as QualificationCategory)} className="w-40 shrink-0">
              {(Object.keys(QUALIFICATION_CATEGORY_LABEL) as QualificationCategory[]).map((c) => (
                <option key={c} value={c}>{QUALIFICATION_CATEGORY_LABEL[c]}</option>
              ))}
            </Select>
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      {store.data.qualificationTypes.length === 0 ? (
        <p className="text-sm text-ink-faint">Noch keine Qualifikationen im Katalog.</p>
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2">
            {store.data.qualificationTypes.map((type) => (
              <QualificationTypeCard key={type.id} type={type} />
            ))}
          </div>

          <SectionTitle>Qualifikationsmatrix</SectionTitle>
          <QualificationMatrix />
        </>
      )}
    </div>
  )
}

function QualificationTypeCard({ type }: { type: QualificationType }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)
  const holderCount = store.data.users.filter((u) => (u.qualifications ?? []).some((q) => q.qualificationTypeId === type.id)).length

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="disabled:opacity-70">
        <div className="mb-2.5 flex items-center gap-2.5">
          <input
            value={type.name}
            onChange={(e) => store.updateQualificationType(type.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
          />
          <span className="shrink-0 text-[11px] text-ink-faint">{holderCount}×</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select
            value={type.category}
            onChange={(e) => store.updateQualificationType(type.id, { category: e.target.value as QualificationCategory })}
            className="py-1 text-xs"
          >
            {(Object.keys(QUALIFICATION_CATEGORY_LABEL) as QualificationCategory[]).map((c) => (
              <option key={c} value={c}>{QUALIFICATION_CATEGORY_LABEL[c]}</option>
            ))}
          </Select>
          <Input
            value={type.description ?? ''}
            onChange={(e) => store.updateQualificationType(type.id, { description: e.target.value || undefined })}
            placeholder="Hinweis (optional)"
            className="py-1 text-xs"
          />
        </div>
      </fieldset>
      {can.endgueltigLoeschen && can.benutzerverwaltung && (
        <div className="mt-2.5 border-t border-line-soft pt-2">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">
                {holderCount > 0 ? `${holderCount} Nachweise betroffen. Wirklich löschen?` : 'Wirklich löschen?'}
              </span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>Nein</Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteQualificationType(type.id)}>Löschen</Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400">
              Qualifikation löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

function QualificationMatrix() {
  const store = useAppStore()
  const { users, qualificationTypes } = store.data

  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full min-w-[560px] border-collapse text-xs">
        <thead>
          <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
            <th className="px-3 py-2">Person</th>
            {qualificationTypes.map((type) => (
              <th key={type.id} className="px-3 py-2">{type.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id} className="border-b border-line-soft">
              <td className="px-3 py-2 font-medium">{user.name}</td>
              {qualificationTypes.map((type) => {
                const status = userQualificationStatus(user, type.id)
                return (
                  <td key={type.id} className="px-3 py-2">
                    <Badge className={clsx(STATUS_STYLE[status])}>{STATUS_LABEL[status]}</Badge>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
