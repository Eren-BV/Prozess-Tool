import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import type { ActivityVisibility, ExternalRoleLabel, ProjectActivityEntry } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { ACTIVITY_LABEL, PROJEKTAKTE_GROUPS } from '../lib/activity'
import { EXTERNAL_PERMISSION_LABELS } from '../lib/permissions'
import { EXTERNAL_ROLE_LABEL, computeVisibleNodeIds } from '../lib/externalAccess'
import { formatDate, formatRelative } from '../lib/format'
import { ATTACHMENT_COLOR, ATTACHMENT_SHORT, formatFileSize } from '../lib/attachments'
import { fileToAttachmentWithContent } from '../lib/attachments'
import { computeProjectCost, formatEuro } from '../lib/cost'
import { isCriticalRisk } from '../lib/risk'
import { RiskPanel } from './RiskPanel'
import { DocumentEditorModal } from './documentEditors/DocumentEditorModal'
import type { InstanceStatus } from '../types/process'
import { ExternalPreview } from './ExternalPreview'
import { MicButton } from './MicButton'
import { Badge, Button, Card, EmptyState, Field, Input, ProgressBar, RoleBadge, Select, Textarea } from './ui'

export const INSTANCE_STATUS_LABEL: Record<InstanceStatus, string> = {
  geplant: 'Geplant',
  aktiv: 'Aktiv',
  pausiert: 'Pausiert',
  abgeschlossen: 'Abgeschlossen',
  abgebrochen: 'Abgebrochen',
}

const EXTERNAL_ROLES: ExternalRoleLabel[] = [
  'kunde', 'architekt', 'statiker', 'lieferant', 'nachunternehmer', 'fachplaner', 'gutachter', 'sonstiger_partner',
]

/** Digitale Projektakte + Phasenhierarchie + Aktivitäten-Zeitstrahl (Konzept "Projektakte", "Projektphasen"). */
export function ProjectDetail({
  projectId,
  onBack,
  onOpenInstance,
}: {
  projectId: string
  onBack: () => void
  onOpenInstance: (instanceId: string) => void
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const project = store.data.projects.find((p) => p.id === projectId)
  const [tab, setTab] = useState<'phasen' | 'akte' | 'dokumente' | 'kosten' | 'extern'>('phasen')

  if (!project) {
    return (
      <div className="p-8">
        <EmptyState title="Projekt nicht gefunden" detail="Dieses Projekt wurde gelöscht." action={<Button onClick={onBack}>Zurück</Button>} />
      </div>
    )
  }

  const instances = store.data.instances.filter((i) => i.projectId === projectId)
  const customer = store.data.contacts.find((c) => c.id === project.customerContactId)
  const phases = [...project.phases].sort((a, b) => a.order - b.order)
  const activity = store.data.activity.filter((a) => a.projectId === projectId)

  const TABS: { key: typeof tab; label: string }[] = [
    { key: 'phasen', label: 'Phasen & Prozesse' },
    { key: 'akte', label: 'Projektakte' },
    { key: 'dokumente', label: 'Dokumente' },
    { key: 'kosten', label: 'Kosten & Risiken' },
    { key: 'extern', label: 'Extern' },
  ]

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <Button variant="ghost" className="px-2 py-1.5" onClick={onBack}>←</Button>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">{project.title}</h1>
            <p className="mt-0.5 text-xs text-ink-faint">
              {customer && <>Kunde: {customer.name} · </>}
              {instances.length} Prozess(e) · {phases.length} Phase(n)
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {can.prozesseBearbeiten ? (
            <Select
              value={project.status}
              onChange={(e) => store.updateProjectContainer(project.id, { status: e.target.value as InstanceStatus })}
              className="w-36 py-1 text-xs"
            >
              {(Object.keys(INSTANCE_STATUS_LABEL) as InstanceStatus[]).map((s) => (
                <option key={s} value={s}>{INSTANCE_STATUS_LABEL[s]}</option>
              ))}
            </Select>
          ) : (
            <Badge className="bg-brand/15 text-brand">{INSTANCE_STATUS_LABEL[project.status]}</Badge>
          )}
          {can.endgueltigLoeschen && <DeleteProjectControl projectId={project.id} instanceCount={instances.length} onDeleted={onBack} />}
        </div>
      </header>

      <div className="mb-5 flex rounded-lg bg-surface-2 p-0.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={clsx(
              'rounded-md px-3 py-1.5 text-xs font-medium transition',
              tab === t.key ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'phasen' && (
        <PhasesTab project={project} instances={instances} onOpenInstance={onOpenInstance} canEdit={can.prozesseBearbeiten} />
      )}
      {tab === 'akte' && (
        <div className="space-y-5">
          {project.status === 'abgeschlossen' && <LessonsLearnedCard project={project} canEdit={can.prozesseBearbeiten} />}
          <ActivityTab projectId={projectId} entries={activity} canComment={can.modulProjekte} canChange={can.prozesseBearbeiten} canApproveChange={can.benutzerverwaltung} />
        </div>
      )}
      {tab === 'dokumente' && <DocumentsTab projectId={projectId} canEdit={can.dateienAendern} canUpload={can.dateienHochladen} />}
      {tab === 'kosten' && <CostRiskTab project={project} instances={instances} canEdit={can.prozesseBearbeiten} />}
      {tab === 'extern' && <ExternalTab projectId={projectId} instances={instances} canEdit={can.benutzerverwaltung} />}
    </div>
  )
}

/**
 * `store.deleteProjectContainer` existierte bereits vollständig (löst verknüpfte Prozesse -
 * bleiben als eigenständige, nur nicht mehr zugeordnete Instanzen erhalten, statt gelöscht zu
 * werden - und entfernt nur das Bauvorhaben selbst), hatte aber keine einzige Aufrufstelle in
 * der Oberfläche - genau wie `createProjectContainer` vor Paket 6e.
 */
function DeleteProjectControl({
  projectId,
  instanceCount,
  onDeleted,
}: {
  projectId: string
  instanceCount: number
  onDeleted: () => void
}) {
  const store = useAppStore()
  const [confirming, setConfirming] = useState(false)

  if (!confirming) {
    return (
      <Button
        variant="ghost"
        className="px-2.5 py-1.5 text-xs text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
        onClick={() => setConfirming(true)}
      >
        Löschen
      </Button>
    )
  }
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] text-ink-soft">
        {instanceCount > 0 ? `${instanceCount} Prozess(e) werden nur entkoppelt, nicht gelöscht.` : 'Wirklich löschen?'}
      </span>
      <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
        Nein
      </Button>
      <Button
        variant="danger"
        className="px-2 py-1 text-xs"
        onClick={() => {
          store.deleteProjectContainer(projectId)
          onDeleted()
        }}
      >
        Löschen
      </Button>
    </div>
  )
}

/** Rückblick bei Projektabschluss (Konzept "Lessons Learned") - bewusst dreigeteilt statt einem Freitextfeld. */
function LessonsLearnedCard({
  project,
  canEdit,
}: {
  project: ReturnType<typeof useAppStore>['data']['projects'][number]
  canEdit: boolean
}) {
  const store = useAppStore()
  const lessons = project.lessonsLearned ?? {}

  const update = (patch: Partial<NonNullable<typeof project.lessonsLearned>>) => {
    store.updateProjectContainer(project.id, {
      lessonsLearned: { ...lessons, ...patch, createdByUserId: lessons.createdByUserId ?? store.data.currentUserId },
    })
  }

  return (
    <Card className="border-brand/30 bg-brand/[0.04]">
      <p className="mb-1 text-xs font-semibold tracking-wide text-ink-faint uppercase">Lessons Learned</p>
      <p className="mb-3 text-[11px] text-ink-faint">
        Projekt abgeschlossen - der Rückblick hilft, dieselben Fehler beim nächsten Mal zu vermeiden.
      </p>
      <fieldset disabled={!canEdit} className="space-y-3 disabled:opacity-70">
        <Field label="Was lief gut?">
          <Textarea rows={2} value={lessons.positives ?? ''} onChange={(e) => update({ positives: e.target.value || undefined })} className="text-xs" />
        </Field>
        <Field label="Was lief nicht gut?">
          <Textarea rows={2} value={lessons.negatives ?? ''} onChange={(e) => update({ negatives: e.target.value || undefined })} className="text-xs" />
        </Field>
        <Field label="Maßnahmen für nächstes Mal">
          <Textarea rows={2} value={lessons.actionItems ?? ''} onChange={(e) => update({ actionItems: e.target.value || undefined })} className="text-xs" />
        </Field>
      </fieldset>
    </Card>
  )
}

function CostRiskTab({
  project,
  instances,
  canEdit,
}: {
  project: ReturnType<typeof useAppStore>['data']['projects'][number]
  instances: ReturnType<typeof useAppStore>['data']['instances']
  canEdit: boolean
}) {
  const store = useAppStore()
  const cost = computeProjectCost(project, instances, store.data.roles)
  const risks = project.risks ?? []
  const criticalCount = risks.filter(isCriticalRisk).length

  return (
    <div className="space-y-5">
      <Card>
        <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Prozesskosten</p>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-[11px] text-ink-faint">Geplant</p>
            <p className="text-lg font-semibold">{formatEuro(cost.planned)}</p>
          </div>
          <div>
            <p className="text-[11px] text-ink-faint">Ist</p>
            <p className="text-lg font-semibold">{formatEuro(cost.actual)}</p>
          </div>
          <div>
            <p className="text-[11px] text-ink-faint">Verzögerungskosten</p>
            <p className={clsx('text-lg font-semibold', cost.delayCost > 0 && 'text-red-600 dark:text-red-300')}>
              {formatEuro(cost.delayCost)}
            </p>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
          Berechnet aus Stundensatz je Rolle × Soll-/Ist-Zeit je Schritt, zzgl. Fixkosten. Rollen ohne Stundensatz gehen mit 0 € ein.
        </p>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Projektrisiken</p>
          {criticalCount > 0 && <Badge className="bg-red-500/15 text-red-600 dark:text-red-300">{criticalCount} kritisch</Badge>}
        </div>
        <RiskPanel
          risks={risks}
          roles={store.data.roles}
          readOnly={!canEdit}
          onAdd={(risk) => store.addProjectRisk(project.id, risk)}
          onUpdate={(riskId, patch) => store.updateProjectRisk(project.id, riskId, patch)}
          onDelete={(riskId) => store.deleteProjectRisk(project.id, riskId)}
        />
      </Card>
    </div>
  )
}

function PhasesTab({
  project,
  instances,
  onOpenInstance,
  canEdit,
}: {
  project: ReturnType<typeof useAppStore>['data']['projects'][number]
  instances: ReturnType<typeof useAppStore>['data']['instances']
  onOpenInstance: (id: string) => void
  canEdit: boolean
}) {
  const store = useAppStore()
  const [newPhase, setNewPhase] = useState('')
  const [linkInstanceId, setLinkInstanceId] = useState('')
  const phases = [...project.phases].sort((a, b) => a.order - b.order)
  const unassigned = instances.filter((i) => !i.phaseId)
  const linkable = store.data.instances.filter((i) => !i.projectId)

  return (
    <div className="space-y-4">
      <ProcessGroupOverview instances={instances} onOpenInstance={onOpenInstance} />

      {canEdit && linkable.length > 0 && (
        <Card>
          <h3 className="mb-2 text-sm font-semibold text-ink-soft">Bestehenden Prozess verknüpfen</h3>
          <p className="mb-2 text-xs text-ink-faint">
            Ein laufender oder geplanter Prozess ohne Bauvorhaben - z.B. weil er vor dessen Anlage gestartet wurde.
          </p>
          <div className="flex gap-2">
            <Select value={linkInstanceId} onChange={(e) => setLinkInstanceId(e.target.value)} className="min-w-0 flex-1">
              <option value="">Prozess wählen …</option>
              {linkable.map((i) => (
                <option key={i.id} value={i.id}>{i.title}</option>
              ))}
            </Select>
            <Button
              variant="primary"
              className="shrink-0"
              disabled={!linkInstanceId}
              onClick={() => {
                store.assignInstanceToPhase(linkInstanceId, project.id, undefined)
                setLinkInstanceId('')
              }}
            >
              Verknüpfen
            </Button>
          </div>
        </Card>
      )}

      {phases.length === 0 && (
        <EmptyState title="Noch keine Phasen" detail='Legen Sie unten die erste Projektphase an, z.B. „Planung" oder „Rohbau".' />
      )}
      {phases.map((phase) => {
        const phaseInstances = instances.filter((i) => i.phaseId === phase.id)
        return (
          <Card key={phase.id}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{phase.name}</h3>
              {canEdit && (
                <button
                  type="button"
                  className="text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                  onClick={() => store.deletePhase(project.id, phase.id)}
                >
                  Phase löschen
                </button>
              )}
            </div>
            {phaseInstances.length === 0 ? (
              <p className="text-xs text-ink-faint">Noch kein Prozess dieser Phase zugeordnet.</p>
            ) : (
              <ul className="space-y-1.5">
                {phaseInstances.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      onClick={() => onOpenInstance(i.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-left text-xs transition hover:bg-surface-3"
                    >
                      <span className="truncate">{i.snapshot.name}</span>
                      <Badge className="bg-surface-3 text-ink-faint">{INSTANCE_STATUS_LABEL[i.status]}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )
      })}

      {unassigned.length > 0 && (
        <Card>
          <h3 className="mb-2 text-sm font-semibold text-ink-soft">Noch keiner Phase zugeordnet</h3>
          <ul className="space-y-1.5">
            {unassigned.map((i) => (
              <li key={i.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenInstance(i.id)}
                  className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-2 text-left text-xs transition hover:bg-surface-3"
                >
                  {i.snapshot.name}
                </button>
                {canEdit && phases.length > 0 && (
                  <Select
                    value=""
                    onChange={(e) => e.target.value && store.assignInstanceToPhase(i.id, project.id, e.target.value)}
                    className="w-40 py-1.5 text-xs"
                  >
                    <option value="">Phase zuordnen …</option>
                    {phases.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </Select>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {canEdit && (
        <Card>
          <div className="flex gap-2">
            <Input
              value={newPhase}
              onChange={(e) => setNewPhase(e.target.value)}
              placeholder='Neue Phase, z.B. „Rohbau"'
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newPhase.trim()) { store.addPhase(project.id, newPhase.trim()); setNewPhase('') }
              }}
            />
            <Button
              variant="primary"
              className="shrink-0"
              disabled={!newPhase.trim()}
              onClick={() => { store.addPhase(project.id, newPhase.trim()); setNewPhase('') }}
            >
              Phase hinzufügen
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

/**
 * "Big Picture" bei großen Projekten (Konzept "Prozessgruppen"): eine geordnete Leiste statt
 * eines neuen Grafik-Elements - bewusst der erste, einfach gehaltene Schritt. Zugehörigkeit
 * liest aus `instance.snapshot.processGroupId`, nicht der aktuell-live-Vorlage - eine laufende
 * Instanz bleibt in ihrer ursprünglichen Gruppe, auch wenn sich die Vorlagenzuordnung später
 * ändert (Konzept "Vorlage/Instanz strikt getrennt").
 */
function ProcessGroupOverview({
  instances,
  onOpenInstance,
}: {
  instances: ReturnType<typeof useAppStore>['data']['instances']
  onOpenInstance: (id: string) => void
}) {
  const store = useAppStore()
  const [openGroupId, setOpenGroupId] = useState<string | null>(null)
  const groups = [...store.data.processGroups].sort((a, b) => a.order - b.order)
  if (groups.length === 0) return null

  const byGroup = (groupId: string) => instances.filter((i) => i.snapshot.processGroupId === groupId)
  const withoutGroup = instances.filter((i) => !i.snapshot.processGroupId)
  const openInstances = openGroupId === 'ohne' ? withoutGroup : openGroupId ? byGroup(openGroupId) : []

  return (
    <Card>
      <h3 className="mb-2 text-sm font-semibold text-ink-soft">Prozessgruppen im Überblick</h3>
      <div className="flex flex-wrap gap-2">
        {groups.map((g) => {
          const groupInstances = byGroup(g.id)
          const done = groupInstances.filter((i) => i.status === 'abgeschlossen').length
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setOpenGroupId((cur) => (cur === g.id ? null : g.id))}
              className={clsx(
                'min-w-[140px] rounded-lg border px-3 py-2 text-left transition',
                openGroupId === g.id ? 'border-brand bg-brand/5' : 'border-line-soft hover:border-line',
              )}
            >
              <p className="truncate text-xs font-medium">{g.name}</p>
              <p className="mt-0.5 mb-1.5 text-[11px] text-ink-faint">
                {groupInstances.length === 0 ? 'Keine Prozesse' : `${done}/${groupInstances.length} abgeschlossen`}
              </p>
              {groupInstances.length > 0 && <ProgressBar value={done / groupInstances.length} />}
            </button>
          )
        })}
        {withoutGroup.length > 0 && (
          <button
            type="button"
            onClick={() => setOpenGroupId((cur) => (cur === 'ohne' ? null : 'ohne'))}
            className={clsx(
              'min-w-[140px] rounded-lg border px-3 py-2 text-left transition',
              openGroupId === 'ohne' ? 'border-brand bg-brand/5' : 'border-line-soft hover:border-line',
            )}
          >
            <p className="truncate text-xs font-medium text-ink-faint">Ohne Gruppe</p>
            <p className="mt-0.5 text-[11px] text-ink-faint">{withoutGroup.length} Prozess(e)</p>
          </button>
        )}
      </div>

      {openGroupId && (
        <ul className="mt-3 space-y-1.5 border-t border-line-soft pt-3">
          {openInstances.length === 0 ? (
            <p className="text-xs text-ink-faint">Noch kein Prozess dieser Gruppe zugeordnet.</p>
          ) : (
            openInstances.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => onOpenInstance(i.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-left text-xs transition hover:bg-surface-3"
                >
                  <span className="truncate">{i.snapshot.name}</span>
                  <Badge className="bg-surface-3 text-ink-faint">{INSTANCE_STATUS_LABEL[i.status]}</Badge>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </Card>
  )
}

function ActivityTab({
  projectId,
  entries,
  canComment,
  canChange,
  canApproveChange,
}: {
  projectId: string
  entries: ProjectActivityEntry[]
  canComment: boolean
  canChange: boolean
  canApproveChange: boolean
}) {
  const store = useAppStore()
  const [mode, setMode] = useState<'zeitstrahl' | 'nach_typ'>('zeitstrahl')
  const [draft, setDraft] = useState('')
  const [visibility, setVisibility] = useState<ActivityVisibility>('intern')
  const [changeOpen, setChangeOpen] = useState(false)
  const [changeText, setChangeText] = useState('')
  const [changeReason, setChangeReason] = useState('')
  const [changeNeedsApproval, setChangeNeedsApproval] = useState(false)
  const sorted = useMemo(() => [...entries].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()), [entries])

  const submit = () => {
    const clean = draft.trim()
    if (!clean) return
    store.addComment(projectId, clean, visibility)
    setDraft('')
  }

  const submitChange = () => {
    if (!changeText.trim()) return
    store.addChange(projectId, changeText.trim(), changeReason.trim(), changeNeedsApproval)
    setChangeText('')
    setChangeReason('')
    setChangeNeedsApproval(false)
    setChangeOpen(false)
  }

  return (
    <div className="space-y-4">
      {canComment && (
        <Card>
          <div className="relative mb-2">
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Kommentar hinzufügen …" rows={2} className="text-xs" />
            <MicButton onResult={(t) => setDraft((d) => (d ? `${d} ${t}` : t))} className="absolute right-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <Select value={visibility} onChange={(e) => setVisibility(e.target.value as ActivityVisibility)} className="w-56 py-1.5 text-xs">
              <option value="intern">Nur intern sichtbar</option>
              <option value="alle">Für alle Projektbeteiligten (auch extern)</option>
            </Select>
            <Button variant="primary" className="px-3 py-1.5 text-xs" disabled={!draft.trim()} onClick={submit}>Kommentar speichern</Button>
          </div>
        </Card>
      )}

      {canChange && (
        <Card>
          {!changeOpen ? (
            <button type="button" onClick={() => setChangeOpen(true)} className="text-xs text-brand hover:underline">
              + Änderung dokumentieren
            </button>
          ) : (
            <div className="space-y-2">
              <Field label="Was wurde geändert?">
                <Textarea rows={2} value={changeText} onChange={(e) => setChangeText(e.target.value)} className="text-xs" />
              </Field>
              <Field label="Warum?">
                <Textarea rows={2} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} className="text-xs" />
              </Field>
              <label className="flex items-center gap-1.5 text-xs text-ink-soft">
                <input type="checkbox" checked={changeNeedsApproval} onChange={(e) => setChangeNeedsApproval(e.target.checked)} className="size-3.5 accent-teal-400" />
                Freigabe erforderlich
              </label>
              <div className="flex justify-end gap-2">
                <Button className="px-2.5 py-1 text-xs" onClick={() => setChangeOpen(false)}>Abbrechen</Button>
                <Button variant="primary" className="px-2.5 py-1 text-xs" disabled={!changeText.trim()} onClick={submitChange}>Speichern</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <div className="flex rounded-lg bg-surface-2 p-0.5 w-fit">
        <button type="button" onClick={() => setMode('zeitstrahl')} className={clsx('rounded-md px-3 py-1.5 text-xs font-medium transition', mode === 'zeitstrahl' ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink')}>Zeitstrahl</button>
        <button type="button" onClick={() => setMode('nach_typ')} className={clsx('rounded-md px-3 py-1.5 text-xs font-medium transition', mode === 'nach_typ' ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink')}>Nach Typ</button>
      </div>

      {entries.length === 0 ? (
        <EmptyState title="Noch keine Aktivität" detail="Sobald Schritte abgeschlossen, Dateien hinzugefügt oder Kommentare geschrieben werden, erscheinen sie hier." />
      ) : mode === 'zeitstrahl' ? (
        <ul className="space-y-1.5">
          {sorted.map((entry) => <ActivityRow key={entry.id} entry={entry} canApproveChange={canApproveChange} />)}
        </ul>
      ) : (
        <div className="space-y-5">
          {PROJEKTAKTE_GROUPS.map((group) => {
            const groupEntries = sorted.filter((e) => group.kinds.includes(e.kind))
            if (groupEntries.length === 0) return null
            return (
              <div key={group.title}>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-ink-faint uppercase">{group.title}</h3>
                <ul className="space-y-1.5">
                  {groupEntries.map((entry) => <ActivityRow key={entry.id} entry={entry} showType canApproveChange={canApproveChange} />)}
                </ul>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function ActivityRow({ entry, showType, canApproveChange }: { entry: ProjectActivityEntry; showType?: boolean; canApproveChange?: boolean }) {
  const store = useAppStore()
  const user = store.data.users.find((u) => u.id === entry.userId)
  const contact = store.data.contacts.find((c) => c.id === entry.contactId)
  const responsible = user?.name ?? contact?.name ?? 'System'
  const approver = store.data.users.find((u) => u.id === entry.approvedByUserId)
  return (
    <li className="rounded-lg border border-line-soft bg-surface px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-faint">
        <span>{formatDate(entry.at)}</span>
        <span>·</span>
        <span>{new Date(entry.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
        <span>·</span>
        <span>{responsible}</span>
        {showType && (
          <>
            <span>·</span>
            <span>{ACTIVITY_LABEL[entry.kind]}</span>
          </>
        )}
        {entry.visibility !== 'intern' && (
          <Badge className="bg-brand/15 text-brand">extern sichtbar</Badge>
        )}
      </div>
      <p className="mt-1 text-ink-soft">{entry.text}</p>
      {entry.kind === 'aenderung' && (
        <div className="mt-1.5 space-y-1 border-t border-line-soft pt-1.5">
          {entry.changeReason && <p className="text-ink-faint">Warum: {entry.changeReason}</p>}
          {entry.requiresApproval && (
            entry.approvedByUserId ? (
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">Freigegeben durch {approver?.name ?? 'System'}</Badge>
            ) : canApproveChange ? (
              <button
                type="button"
                onClick={() => store.approveChange(entry.projectId, entry.id)}
                className="rounded-md bg-brand px-2 py-1 text-[11px] font-medium text-white transition hover:opacity-90"
              >
                Freigeben
              </button>
            ) : (
              <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-300">Freigabe ausstehend</Badge>
            )
          )}
        </div>
      )}
    </li>
  )
}

// Löschen ganzer Dokumente wird bewusst nicht angeboten - das Original darf nie
// verschwinden, nur neue Versionen kommen hinzu (Konzept "nie einfach überschreiben").
function DocumentsTab({
  projectId,
  canEdit,
  canUpload,
}: {
  projectId: string
  canEdit: boolean
  canUpload: boolean
}) {
  const store = useAppStore()
  const project = store.data.projects.find((p) => p.id === projectId)
  const inputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const [newDocBusy, setNewDocBusy] = useState(false)
  const [newFolderBusy, setNewFolderBusy] = useState(false)
  const [compareFor, setCompareFor] = useState<string | null>(null)
  const [editingDocId, setEditingDocId] = useState<string | null>(null)

  // webkitdirectory ist nicht Teil von Reacts InputHTMLAttributes-Typen - imperativ gesetzt,
  // damit der native Ordner-Auswahl-Dialog statt der einzelnen Dateiauswahl öffnet.
  useEffect(() => {
    folderInputRef.current?.setAttribute('webkitdirectory', '')
  }, [])

  if (!project) return null
  const documents = project.documents ?? []
  const editingDoc = documents.find((d) => d.id === editingDocId)

  return (
    <div className="space-y-4">
      <Card>
        <fieldset disabled={!canEdit} className="disabled:opacity-70">
          <Field label="Ablage-Pfad" hint="Verweis/Erinnerung, keine echte Ordner-Überwachung.">
            <div className="flex gap-2">
              <Input
                value={project.folderNote ?? ''}
                onChange={(e) => store.updateProjectContainer(project.id, { folderNote: e.target.value || undefined })}
                placeholder="z.B. Server\\Projekte\\2026\\Müller_Neubau"
              />
              {canUpload && (
                <Button
                  className="shrink-0 px-3"
                  title="Ordner auswählen und alle Dateien importieren"
                  disabled={newFolderBusy}
                  onClick={() => folderInputRef.current?.click()}
                >
                  {newFolderBusy ? '…' : '⋯'}
                </Button>
              )}
            </div>
          </Field>
        </fieldset>
      </Card>

      {canUpload && (
        <Card>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.xls,.xlsx,.csv,.doc,.docx,.rtf"
            className="hidden"
            onChange={async (e) => {
              if (!e.target.files) return
              setNewDocBusy(true)
              for (const file of [...e.target.files]) {
                try {
                  const att = await fileToAttachmentWithContent(file)
                  store.addProjectDocument(projectId, file.name, { ...att, uploadedAt: new Date().toISOString() }, 'intern')
                } catch (err) {
                  alert(err instanceof Error ? err.message : 'Datei konnte nicht hochgeladen werden.')
                }
              }
              setNewDocBusy(false)
              e.target.value = ''
            }}
          />
          {/* Einmaliger Import (Konzept "Ordner-Import"): liefert alle Dateien des gewählten Ordners
              zurück, jede läuft über dieselbe Pipeline wie ein manueller Upload - landet in derselben
              einen Dokumentenliste, kein separater "aus Ordner"-Status. Keine dauerhafte Überwachung -
              erneut auslösen durch nochmaliges Klicken. */}
          <input
            ref={folderInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={async (e) => {
              if (!e.target.files || e.target.files.length === 0) return
              setNewFolderBusy(true)
              const skipped: string[] = []
              let imported = 0
              for (const file of [...e.target.files]) {
                try {
                  const att = await fileToAttachmentWithContent(file)
                  store.addProjectDocument(projectId, file.webkitRelativePath || file.name, { ...att, uploadedAt: new Date().toISOString() }, 'intern')
                  imported++
                } catch {
                  skipped.push(file.webkitRelativePath || file.name)
                }
              }
              setNewFolderBusy(false)
              e.target.value = ''
              if (skipped.length > 0) {
                alert(`${imported} von ${imported + skipped.length} Dateien importiert, ${skipped.length} übersprungen (zu groß): ${skipped.join(', ')}`)
              }
            }}
          />
          <Button variant="primary" disabled={newDocBusy} onClick={() => inputRef.current?.click()}>
            {newDocBusy ? 'Wird hochgeladen …' : 'Dokument hochladen'}
          </Button>
        </Card>
      )}

      {documents.length === 0 ? (
        <EmptyState title="Noch keine Dokumente" detail="Angebote, Pläne oder Verträge landen hier - mit Versionsverlauf statt Überschreiben." />
      ) : (
        documents.map((doc) => (
          <Card key={doc.id}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{doc.name}</h3>
              <Badge className="bg-surface-3 text-ink-faint">{doc.versions.length} Version(en)</Badge>
            </div>
            <ul className="space-y-1.5">
              {doc.versions.map((v) => (
                <li key={v.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded text-[8px] font-bold text-white"
                    style={{ backgroundColor: ATTACHMENT_COLOR[v.file.kind] }}
                  >
                    {ATTACHMENT_SHORT[v.file.kind]}
                  </span>
                  <span className="shrink-0 font-medium">{v.label}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-faint">{v.file.name} · {formatFileSize(v.file.size)}</span>
                  <span className="shrink-0 text-ink-faint">{formatRelative(v.createdAt)}</span>
                </li>
              ))}
            </ul>
            {canEdit && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" className="px-2.5 py-1 text-xs" onClick={() => setEditingDocId(doc.id)}>
                  Bearbeiten
                </Button>
                <input
                  type="file"
                  className="hidden"
                  id={`newver-${doc.id}`}
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    try {
                      const att = await fileToAttachmentWithContent(file)
                      const label = doc.versions.length === 0 ? 'v1' : `v${doc.versions.length + 1}`
                      store.addDocumentVersion(projectId, doc.id, label, { ...att, uploadedAt: new Date().toISOString() })
                    } catch (err) {
                      alert(err instanceof Error ? err.message : 'Datei konnte nicht hochgeladen werden.')
                    }
                    e.target.value = ''
                  }}
                />
                <label htmlFor={`newver-${doc.id}`}>
                  <span className="cursor-pointer rounded-lg border border-line px-2.5 py-1 text-xs text-ink-soft transition hover:bg-surface-2">Neue Version hochladen</span>
                </label>
                {doc.versions.length >= 2 && (
                  <Button className="px-2.5 py-1 text-xs" onClick={() => setCompareFor(compareFor === doc.id ? null : doc.id)}>
                    Vergleichen
                  </Button>
                )}
              </div>
            )}
            {compareFor === doc.id && <CompareForm projectId={projectId} documentId={doc.id} versions={doc.versions} />}
            {(store.data.documentComparisons ?? [])
              .filter((c) => c.documentId === doc.id)
              .slice(0, 3)
              .map((c) => (
                <div key={c.id} className="mt-2 rounded-lg border border-line-soft bg-surface-2 p-2.5 text-xs">
                  <p className="mb-1 font-medium text-ink-soft">{c.summary}</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-ink-faint">
                    {c.changes.map((ch, i) => <li key={i}>{ch}</li>)}
                  </ul>
                </div>
              ))}
          </Card>
        ))
      )}

      {editingDoc && (
        <DocumentEditorModal
          document={editingDoc}
          onClose={() => setEditingDocId(null)}
          onSave={(file, note) => {
            const label = editingDoc.versions.length === 0 ? 'v1' : `v${editingDoc.versions.length + 1}`
            store.addDocumentVersion(projectId, editingDoc.id, label, { ...file, uploadedAt: new Date().toISOString() }, note)
            setEditingDocId(null)
          }}
        />
      )}
    </div>
  )
}

function CompareForm({ projectId, documentId, versions }: { projectId: string; documentId: string; versions: { id: string; label: string }[] }) {
  const store = useAppStore()
  const [a, setA] = useState(versions[versions.length - 2]?.id ?? '')
  const [b, setB] = useState(versions[versions.length - 1]?.id ?? '')
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line-soft p-2.5">
      <Select value={a} onChange={(e) => setA(e.target.value)} className="w-32 py-1 text-xs">
        {versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </Select>
      <span className="text-xs text-ink-faint">vs.</span>
      <Select value={b} onChange={(e) => setB(e.target.value)} className="w-32 py-1 text-xs">
        {versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
      </Select>
      <Button
        variant="primary"
        className="px-2.5 py-1 text-xs"
        disabled={!a || !b || a === b}
        onClick={() => store.compareDocumentVersions(projectId, documentId, a, b)}
      >
        KI-Vergleich (Demo)
      </Button>
    </div>
  )
}

function ExternalTab({
  projectId,
  instances,
  canEdit,
}: {
  projectId: string
  instances: ReturnType<typeof useAppStore>['data']['instances']
  canEdit: boolean
}) {
  const store = useAppStore()
  const project = store.data.projects.find((p) => p.id === projectId)
  const [showForm, setShowForm] = useState(false)
  const [contactId, setContactId] = useState('')
  const [role, setRole] = useState<ExternalRoleLabel>('kunde')
  const [emailOpenFor, setEmailOpenFor] = useState<string | null>(null)
  const [previewGrantId, setPreviewGrantId] = useState<string | null>(null)

  if (!project) return null
  const grants = project.externalGrants ?? []
  const previewGrant = grants.find((g) => g.id === previewGrantId)

  const roleIds = new Set(
    instances.flatMap((i) => [...(i.involvedRoleIds ?? []), ...i.snapshot.nodes.map((n) => n.roleId).filter((id): id is string => Boolean(id))]),
  )
  const involvedRoles = store.data.roles.filter((r) => roleIds.has(r.id))
  const contributorIds = new Set(
    instances.flatMap((i) => i.steps.map((s) => s.completedByUserId).filter((id): id is string => Boolean(id))),
  )
  const contributors = store.data.users.filter((u) => contributorIds.has(u.id))

  return (
    <div className="space-y-4">
      {(involvedRoles.length > 0 || contributors.length > 0) && (
        <Card>
          <h3 className="mb-2 text-sm font-semibold text-ink-soft">Intern beteiligt</h3>
          <p className="mb-3 text-[11px] text-ink-faint">
            Aus den verknüpften Prozessen abgeleitet - Rollen, die dort mitwirken, und Personen, die bereits einen
            Schritt abgeschlossen haben.
          </p>
          {involvedRoles.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {involvedRoles.map((r) => <RoleBadge key={r.id} role={r} />)}
            </div>
          )}
          {contributors.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {contributors.map((u) => (
                <Badge key={u.id} className="bg-surface-3 text-ink-soft">{u.name}</Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      {canEdit && (
        <Card>
          {!showForm ? (
            <Button variant="primary" onClick={() => setShowForm(true)}>Extern freigeben</Button>
          ) : (
            <div className="space-y-2.5">
              <Field label="Kontakt">
                <Select value={contactId} onChange={(e) => setContactId(e.target.value)}>
                  <option value="">— wählen —</option>
                  {store.data.contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Externe Rolle im Projekt">
                <Select value={role} onChange={(e) => setRole(e.target.value as ExternalRoleLabel)}>
                  {EXTERNAL_ROLES.map((r) => <option key={r} value={r}>{EXTERNAL_ROLE_LABEL[r]}</option>)}
                </Select>
              </Field>
              <div className="flex gap-2">
                <Button
                  variant="primary"
                  disabled={!contactId}
                  onClick={() => {
                    store.grantExternalAccess(projectId, contactId, role)
                    setShowForm(false)
                    setContactId('')
                  }}
                >
                  Freigeben
                </Button>
                <Button onClick={() => setShowForm(false)}>Abbrechen</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {grants.length === 0 ? (
        <EmptyState title="Noch niemand extern freigegeben" detail="Kunden, Architekten oder Nachunternehmer sehen erst nach einer Freigabe einen Ausschnitt dieses Projekts." />
      ) : (
        grants.map((grant) => {
          const contact = store.data.contacts.find((c) => c.id === grant.contactId)
          const visibleCount = instances.reduce((sum, i) => sum + computeVisibleNodeIds(i.snapshot, grant).size, 0)
          const activeCount = Object.values(grant.permissions).filter(Boolean).length
          return (
            <Card key={grant.id}>
              <div className="mb-2 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">{contact?.name ?? 'Unbekannter Kontakt'}</h3>
                  <p className="text-[11px] text-ink-faint">{EXTERNAL_ROLE_LABEL[grant.externalRole]} · {visibleCount} sichtbare Schritte · {activeCount} Rechte aktiv</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="text-[11px] text-ink-faint hover:text-ink" onClick={() => setPreviewGrantId(grant.id)}>Vorschau</button>
                  {canEdit && (
                    <>
                      <button type="button" className="text-[11px] text-ink-faint hover:text-ink" onClick={() => setEmailOpenFor(emailOpenFor === grant.id ? null : grant.id)}>E-Mail</button>
                      <button type="button" className="text-[11px] text-ink-faint hover:text-red-600 dark:hover:text-red-400" onClick={() => store.revokeExternalGrant(projectId, grant.id)}>Zugang entziehen</button>
                    </>
                  )}
                </div>
              </div>
              {canEdit && (
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                  {EXTERNAL_PERMISSION_LABELS.map(({ key, label }) => (
                    <label key={key} className="flex items-center gap-1.5 text-[11px] text-ink-soft">
                      <input
                        type="checkbox"
                        checked={grant.permissions[key]}
                        onChange={(e) =>
                          store.updateExternalGrant(projectId, grant.id, {
                            permissions: { ...grant.permissions, [key]: e.target.checked },
                          })
                        }
                        className="size-3 accent-teal-400"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              )}
              {emailOpenFor === grant.id && <EmailForm projectId={projectId} contactId={grant.contactId} onSent={() => setEmailOpenFor(null)} />}
            </Card>
          )
        })
      )}

      {previewGrant && (
        <ExternalPreview project={project} grant={previewGrant} instances={instances} onClose={() => setPreviewGrantId(null)} />
      )}
    </div>
  )
}

function EmailForm({ projectId, contactId, onSent }: { projectId: string; contactId: string; onSent: () => void }) {
  const store = useAppStore()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-line-soft p-2.5">
      <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Betreff" className="text-xs" />
      <div className="relative">
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Nachricht …" rows={3} className="text-xs" />
        <MicButton onResult={(t) => setBody((d) => (d ? `${d} ${t}` : t))} className="absolute right-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink" />
      </div>
      <p className="text-[10px] text-ink-faint">Simuliert (Demo) - kein echter Mailversand. Erscheint in der Projektakte und beim Kontakt.</p>
      <Button
        variant="primary"
        className="px-2.5 py-1 text-xs"
        disabled={!subject.trim() && !body.trim()}
        onClick={() => {
          store.sendProjectEmail(projectId, contactId, subject.trim(), body.trim())
          setSubject('')
          setBody('')
          onSent()
        }}
      >
        Senden
      </Button>
    </div>
  )
}

