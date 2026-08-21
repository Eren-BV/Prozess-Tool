import { useMemo } from 'react'
import type { ExternalGrant, ProcessInstance, Project } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { computeInstanceView } from '../lib/engine/runtime'
import { isAutomaticKind } from '../lib/nodeKinds'
import { computeVisibleNodeIds, EXTERNAL_ROLE_LABEL } from '../lib/externalAccess'
import { formatDate, formatRelative } from '../lib/format'
import { ATTACHMENT_COLOR, ATTACHMENT_SHORT } from '../lib/attachments'
import { Badge, Button } from './ui'

/**
 * Zeigt, was ein externer Kontakt mit diesem Zugang tatsächlich sieht - bewusst als
 * eigenständige, vereinfachte Ansicht statt der internen Oberfläche (Konzept "Eigene
 * externe Projektansicht"). Ohne echte Einmal-/Zeitlink-Infrastruktur ist dies eine
 * Admin-Vorschau; die spätere echte externe Session würde denselben Datenausschnitt zeigen.
 */
export function ExternalPreview({
  project,
  grant,
  instances,
  onClose,
}: {
  project: Project
  grant: ExternalGrant
  instances: ProcessInstance[]
  onClose: () => void
}) {
  const store = useAppStore()
  const contact = store.data.contacts.find((c) => c.id === grant.contactId)

  const visibleSteps = useMemo(() => {
    return instances.flatMap((instance) => {
      const visibleIds = computeVisibleNodeIds(instance.snapshot, grant)
      const view = computeInstanceView(instance)
      return [...visibleIds]
        .map((id) => view.byNodeId.get(id))
        .filter((s): s is NonNullable<typeof s> => s !== undefined)
        .filter((s) => !isAutomaticKind(s.node.kind))
        .map((step) => ({ instance, step }))
    })
  }, [instances, grant])

  const openTasks = visibleSteps.filter(({ step }) => step.status === 'aktiv')

  const currentPhase = [...project.phases]
    .sort((a, b) => b.order - a.order)
    .find((phase) => instances.some((i) => i.phaseId === phase.id))

  const documents = grant.permissions.dokumenteAnsehen
    ? (project.documents ?? []).filter((d) => d.visibility !== 'intern')
    : []

  const activity = store.data.activity
    .filter((a) => a.projectId === project.id && a.visibility !== 'intern')
    .filter((a) => grant.permissions.alleNachrichtenSehen || a.contactId === grant.contactId || !a.contactId)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl">
        <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3.5">
          <div>
            <p className="text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
              Vorschau: externe Ansicht für {contact?.name ?? 'Kontakt'} ({EXTERNAL_ROLE_LABEL[grant.externalRole]})
            </p>
            <h2 className="text-sm font-semibold">{project.title}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink">
            ✕
          </button>
        </header>

        {grant.status === 'pausiert' ? (
          <div className="p-5">
            <p className="rounded-lg bg-amber-500/10 px-3 py-3 text-xs text-amber-700 dark:text-amber-300">
              Dieser Zugang ist aktuell pausiert - {contact?.name ?? 'die Person'} sieht derzeit nichts von diesem Projekt.
            </p>
          </div>
        ) : (
        <div className="space-y-5 p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-line bg-surface-2 p-3.5">
              <p className="text-2xl font-semibold tabular-nums">{openTasks.length}</p>
              <p className="mt-0.5 text-xs text-ink-soft">Was Sie aktuell erledigen müssen</p>
            </div>
            <div className="rounded-xl border border-line bg-surface-2 p-3.5">
              <p className="text-sm font-medium text-brand">{currentPhase?.name ?? '—'}</p>
              <p className="mt-0.5 text-xs text-ink-soft">Ihre Projektphase</p>
            </div>
          </div>

          <section>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">Prozessschritte</h3>
            {visibleSteps.length === 0 ? (
              <p className="text-xs text-ink-faint">Für Sie aktuell keine Schritte freigegeben.</p>
            ) : (
              <div className="space-y-1.5">
                {visibleSteps.map(({ instance, step }) => (
                  <div key={`${instance.id}-${step.node.id}`} className="rounded-lg border border-line-soft bg-surface p-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{step.node.name}</span>
                      <Badge className={step.status === 'aktiv' ? 'bg-brand/15 text-brand' : 'bg-surface-3 text-ink-faint'}>
                        {step.status === 'aktiv' ? 'Ihre Aufgabe' : step.status === 'erledigt' ? 'Erledigt' : 'Wartet'}
                      </Badge>
                    </div>
                    {step.node.description && <p className="mt-1 text-ink-faint">{step.node.description}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>

          {grant.permissions.dokumenteAnsehen && (
            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">Dokumente</h3>
              {documents.length === 0 ? (
                <p className="text-xs text-ink-faint">Keine für Sie freigegebenen Dokumente.</p>
              ) : (
                <ul className="space-y-1.5">
                  {documents.map((doc) => {
                    const latest = doc.versions[doc.versions.length - 1]
                    return (
                      <li key={doc.id} className="flex items-center gap-2 rounded-lg border border-line-soft bg-surface p-2.5 text-xs">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded text-[8px] font-bold text-white" style={{ backgroundColor: ATTACHMENT_COLOR[doc.kind] }}>
                          {ATTACHMENT_SHORT[doc.kind]}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{doc.name}</span>
                        {latest && <span className="shrink-0 text-ink-faint">{formatRelative(latest.createdAt)}</span>}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )}

          <section>
            <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">Nachrichten &amp; Projektaktivität</h3>
            {activity.length === 0 ? (
              <p className="text-xs text-ink-faint">Noch keine für Sie sichtbare Aktivität.</p>
            ) : (
              <ul className="space-y-1.5">
                {activity.slice(0, 10).map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-line-soft bg-surface p-2.5 text-xs">
                    <p className="text-[11px] text-ink-faint">{formatDate(entry.at)}</p>
                    <p className="mt-0.5">{entry.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="rounded-lg bg-surface-2 p-3 text-[11px] leading-relaxed text-ink-faint">
            Diese Person sieht weder Mitarbeiterzeiten noch Unternehmenskennzahlen noch interne Kommentare -
            nur den hier gezeigten Ausschnitt (Konzept "interne und externe Informationen trennen").
          </p>

          <Button onClick={onClose}>Vorschau schließen</Button>
        </div>
        )}
      </div>
    </div>
  )
}
