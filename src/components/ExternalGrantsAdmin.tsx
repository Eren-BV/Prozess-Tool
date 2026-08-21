import { useState } from 'react'
import { useAppStore } from '../hooks/useAppStore'
import { EXTERNAL_ROLE_LABEL } from '../lib/externalAccess'
import { formatDate } from '../lib/format'
import { Badge, EmptyState, Input } from './ui'

/**
 * Globale Verwaltung aller externen Zugänge über alle Projekte hinweg (Konzept "Externe
 * Freigaben" - Verwaltungstabelle). Die Freigabe selbst entsteht weiterhin je Projekt
 * (ProjectDetail → Extern), hier geht es um den Überblick und schnelles Eingreifen.
 */
export function ExternalGrantsAdmin({ onOpenProject }: { onOpenProject: (projectId: string) => void }) {
  const store = useAppStore()
  const rows = store.data.projects.flatMap((project) =>
    (project.externalGrants ?? []).map((grant) => ({ project, grant })),
  )

  return (
    <div>
      <p className="mb-4 text-xs leading-relaxed text-ink-soft">
        Jede Freigabe eines Kontakts für ein Projekt an einem Ort - Rechte ändern, pausieren, entziehen oder verlängern.
      </p>
      {rows.length === 0 ? (
        <EmptyState title="Noch keine externen Zugänge" detail='Freigaben entstehen im jeweiligen Projekt unter „Extern".' />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[720px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
                <th className="px-3 py-2">Person</th>
                <th className="px-3 py-2">Projekt</th>
                <th className="px-3 py-2">Rolle</th>
                <th className="px-3 py-2">Rechte</th>
                <th className="px-3 py-2">Gültig bis</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ project, grant }) => (
                <GrantRow key={grant.id} project={project} grant={grant} onOpenProject={onOpenProject} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function GrantRow({
  project,
  grant,
  onOpenProject,
}: {
  project: ReturnType<typeof useAppStore>['data']['projects'][number]
  grant: NonNullable<ReturnType<typeof useAppStore>['data']['projects'][number]['externalGrants']>[number]
  onOpenProject: (projectId: string) => void
}) {
  const store = useAppStore()
  const contact = store.data.contacts.find((c) => c.id === grant.contactId)
  const activeCount = Object.values(grant.permissions).filter(Boolean).length
  const status = grant.status ?? 'aktiv'
  const [editingUntil, setEditingUntil] = useState(false)

  return (
    <tr className="border-b border-line-soft">
      <td className="px-3 py-2 font-medium">{contact?.name ?? 'Unbekannt'}</td>
      <td className="px-3 py-2">
        <button type="button" onClick={() => onOpenProject(project.id)} className="text-brand hover:underline">
          {project.title}
        </button>
      </td>
      <td className="px-3 py-2 text-ink-soft">{EXTERNAL_ROLE_LABEL[grant.externalRole]}</td>
      <td className="px-3 py-2 text-ink-soft">{activeCount} aktiv</td>
      <td className="px-3 py-2 text-ink-soft">
        {editingUntil ? (
          <Input
            type="date"
            value={grant.validUntil?.slice(0, 10) ?? ''}
            onChange={(e) => store.updateExternalGrant(project.id, grant.id, { validUntil: e.target.value || undefined })}
            onBlur={() => setEditingUntil(false)}
            autoFocus
            className="w-32 py-1 text-xs"
          />
        ) : (
          <button type="button" onClick={() => setEditingUntil(true)} className="hover:underline">
            {grant.validUntil ? formatDate(grant.validUntil) : 'Unbegrenzt'}
          </button>
        )}
      </td>
      <td className="px-3 py-2">
        <Badge className={status === 'aktiv' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-surface-3 text-ink-faint'}>
          {status === 'aktiv' ? 'Aktiv' : 'Pausiert'}
        </Badge>
      </td>
      <td className="px-3 py-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onOpenProject(project.id)} className="text-[11px] text-ink-faint hover:text-ink">
            Rechte ändern
          </button>
          <button
            type="button"
            onClick={() => store.updateExternalGrant(project.id, grant.id, { status: status === 'aktiv' ? 'pausiert' : 'aktiv' })}
            className="text-[11px] text-ink-faint hover:text-ink"
          >
            {status === 'aktiv' ? 'Pausieren' : 'Fortsetzen'}
          </button>
          <button
            type="button"
            onClick={() => store.revokeExternalGrant(project.id, grant.id)}
            className="text-[11px] text-ink-faint hover:text-red-600 dark:hover:text-red-400"
          >
            Entziehen
          </button>
        </div>
      </td>
    </tr>
  )
}
