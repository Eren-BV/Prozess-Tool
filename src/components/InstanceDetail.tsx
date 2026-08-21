import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import type { DelayReason, InstanceStatus, ProcessInstance, ProcessNode, StepState } from '../types/process'
import { computeInstanceView, openRequiredItems } from '../lib/engine/runtime'
import type { StepView } from '../lib/engine/runtime'
import { outgoingEdges, topologicalOrder } from '../lib/graph'
import { formatDate, formatDateTime, formatDuration, formatRelative } from '../lib/format'
import { NODE_KINDS } from '../lib/nodeKinds'
import { ATTACHMENT_COLOR, ATTACHMENT_SHORT, formatFileSize } from '../lib/attachments'
import { DELAY_REASON_LABEL } from '../lib/analytics'
import { effectivePriority, PRIORITY_COLOR, PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { resolveEffectiveRole } from '../lib/deputy'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { canSeeProject } from '../lib/permissions'
import { GraphCanvas } from './GraphCanvas'
import { Badge, Button, EmptyState, ProgressBar, RoleBadge, Select, StatusBadge, Textarea } from './ui'

type Tab = 'schritte' | 'grafik' | 'dateien'

const STATUS_BADGE: Record<InstanceStatus, { label: string; className: string }> = {
  geplant: { label: 'Geplant', className: 'bg-surface-3 text-ink-soft' },
  aktiv: { label: 'Aktiv', className: 'bg-brand/15 text-brand' },
  pausiert: { label: 'Pausiert', className: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  abgeschlossen: { label: 'Abgeschlossen', className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  abgebrochen: { label: 'Abgebrochen', className: 'bg-surface-3 text-ink-faint' },
}

/** Laufender Prozess: aktueller Stand, offene Aufgaben, Verlauf (Konzept §8/§9). */
export function InstanceDetail({
  instanceId,
  onBack,
  onOpenProject,
}: {
  instanceId: string
  onBack: () => void
  onOpenProject?: (projectId: string) => void
}) {
  const store = useAppStore()
  const { can, currentUser } = usePermissions()
  const instance = store.data.instances.find((i) => i.id === instanceId)
  const [tab, setTab] = useState<Tab>('schritte')

  const view = useMemo(() => (instance ? computeInstanceView(instance) : null), [instance])

  if (!instance || !view) {
    return (
      <div className="p-8">
        <EmptyState
          title="Prozess nicht gefunden"
          detail="Dieser laufende Prozess wurde gelöscht."
          action={<Button onClick={onBack}>Zurück</Button>}
        />
      </div>
    )
  }

  if (!canSeeProject(instance, currentUser, can)) {
    return (
      <div className="p-8">
        <EmptyState
          title="Kein Zugriff"
          detail="Sie sind für dieses Projekt nicht freigegeben."
          action={<Button onClick={onBack}>Zurück</Button>}
        />
      </div>
    )
  }

  const ordered = topologicalOrder(instance.snapshot)
    .map((node) => view.byNodeId.get(node.id))
    .filter((s): s is StepView => s !== undefined)

  const statusByNode = new Map(
    view.steps.map((s) => [s.node.id, { status: s.status, overdue: s.overdue }]),
  )

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <Button variant="ghost" className="px-2 py-1.5" onClick={onBack}>
              ←
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold">{instance.title}</h1>
              {instance.projectId && onOpenProject && (
                <button
                  type="button"
                  onClick={() => onOpenProject(instance.projectId!)}
                  className="mt-0.5 text-[11px] text-brand hover:underline"
                >
                  ↗ Projektakte öffnen
                </button>
              )}
              <p className="mt-0.5 text-xs text-ink-faint">
                Vorlage: {instance.snapshot.name}
                {instance.plannedStart && <> · Beginn {formatDate(instance.plannedStart)}</>}
                {instance.plannedEnd && <> · Ende {formatDate(instance.plannedEnd)}</>}
                {instance.status !== 'geplant' && <> · angelegt {formatRelative(instance.startedAt)}</>}
              </p>
              {(instance.participants?.length ?? 0) > 0 && (
                <p className="mt-0.5 truncate text-xs text-ink-faint">
                  {instance.participants!
                    .map((p) => {
                      const contact = store.data.contacts.find((c) => c.id === p.contactId)
                      return contact ? `${p.label}: ${contact.name}` : undefined
                    })
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-surface-2 p-0.5">
              {(['schritte', 'grafik', 'dateien'] as Tab[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setTab(item)}
                  className={clsx(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition',
                    tab === item ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
                  )}
                >
                  {item === 'schritte' ? 'Schritte' : item === 'grafik' ? 'Grafik' : 'Dateien'}
                  {item === 'dateien' && (instance.files?.length ?? 0) > 0 && (
                    <span className="ml-1.5 text-ink-faint">{instance.files!.length}</span>
                  )}
                </button>
              ))}
            </div>
            {instance.status === 'geplant' && (
              <Button variant="primary" onClick={() => store.activateProject(instance.id)}>
                Projekt starten
              </Button>
            )}
            {instance.status === 'aktiv' && (
              <Button onClick={() => store.pauseProject(instance.id)}>Pausieren</Button>
            )}
            {instance.status === 'pausiert' && (
              <Button variant="primary" onClick={() => store.resumeProject(instance.id)}>
                Fortsetzen
              </Button>
            )}
            {(instance.status === 'aktiv' || instance.status === 'pausiert' || instance.status === 'geplant') && (
              <Button variant="danger" onClick={() => store.cancelInstance(instance.id)}>
                Abbrechen
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4">
          <div className="min-w-[200px] flex-1">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-ink-soft">
                {instance.status === 'geplant'
                  ? 'Noch nicht gestartet'
                  : `${view.doneCount} von ${view.relevantCount} Schritten erledigt`}
              </span>
              <span className="tabular-nums text-ink-faint">{Math.round(view.progress * 100)}%</span>
            </div>
            <ProgressBar value={view.progress} />
          </div>
          <div className="flex gap-2">
            <Badge className={STATUS_BADGE[instance.status].className}>{STATUS_BADGE[instance.status].label}</Badge>
            {view.active.length > 0 && (
              <Badge className="bg-brand/15 text-brand">{view.active.length} offen</Badge>
            )}
            {view.overdue.length > 0 && (
              <Badge className="bg-red-500/15 text-red-600 dark:text-red-300">{view.overdue.length} überfällig</Badge>
            )}
          </div>
        </div>
      </header>

      {tab === 'grafik' ? (
        <div className="min-h-0 flex-1">
          <GraphCanvas
            template={instance.snapshot}
            roles={store.data.roles}
            statusByNode={statusByNode}
            readOnly
          />
        </div>
      ) : tab === 'dateien' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ProjectFiles instance={instance} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl space-y-2 p-6">
            {ordered.map((step) => (
              <StepCard key={step.node.id} instance={instance} step={step} />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function StepCard({ instance, step }: { instance: ProcessInstance; step: StepView }) {
  const store = useAppStore()
  const { node, state, status, overdue, atRisk } = step
  const priority = effectivePriority(node, instance.snapshot)
  const meta = NODE_KINDS[node.kind]
  const { roleId: effectiveRoleId, viaDeputy } = resolveEffectiveRole(node, instance.snapshot, store.data.users)
  const role = store.data.roles.find((r) => r.id === effectiveRoleId)
  const branches = outgoingEdges(instance.snapshot, node.id)
  const missing = openRequiredItems(node, state)
  const isDecision = node.kind === 'entscheidung'
  const locked = instance.status !== 'aktiv'
  // Bei deutlicher Überschreitung fragt das System nach dem Grund - nicht um die Person
  // zu bewerten, sondern damit später sichtbar wird, WARUM Prozesse hängen (Konzept §15).
  const [delayReason, setDelayReason] = useState<DelayReason | ''>('')
  const canFinish = missing.length === 0 && (!overdue || delayReason !== '')

  return (
    <article
      className={clsx(
        'rounded-xl border bg-surface transition',
        overdue
          ? 'border-red-500/40'
          : atRisk
            ? 'border-amber-500/40'
            : status === 'aktiv'
              ? 'border-brand/40'
              : 'border-line',
        (status === 'uebersprungen' || status === 'offen') && 'opacity-60',
      )}
    >
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <Badge color={meta.color}>{meta.label}</Badge>
        <span
          className={clsx(
            'min-w-0 flex-1 truncate text-sm font-semibold',
            status === 'erledigt' && 'text-ink-soft',
            status === 'uebersprungen' && 'text-ink-faint line-through',
          )}
        >
          {node.name}
        </span>
        {status === 'aktiv' && !locked ? (
          <Select
            value={node.priority ?? ''}
            onChange={(e) => store.setSnapshotNodePriority(instance.id, node.id, (e.target.value || undefined) as typeof node.priority)}
            className="w-28 shrink-0 py-1 text-[11px]"
            title="Aufgaben-Priorität für diesen laufenden Fall"
          >
            <option value="">{PRIORITY_LABEL[priority]} (Standard)</option>
            {PRIORITY_ORDER.filter((p) => p !== priority).map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
            ))}
          </Select>
        ) : (
          (priority === 'kritisch' || priority === 'hoch') && (
            <Badge className={PRIORITY_COLOR[priority]}>{PRIORITY_LABEL[priority]}</Badge>
          )
        )}
        {atRisk && <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-300">Gefährdet</Badge>}
        <StatusBadge status={status} overdue={overdue} />
      </div>

      {node.description && status !== 'uebersprungen' && (
        <p className="px-4 pb-2 text-xs leading-relaxed text-ink-soft">{node.description}</p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 pb-3 text-[11px] text-ink-faint">
        {node.kind !== 'start' && node.kind !== 'ende' && <RoleBadge role={role} />}
        {viaDeputy && <span className="rounded-md bg-blue-500/15 px-1.5 py-0.5 text-blue-600 dark:text-blue-300">Vertretung</span>}
        {node.system && <span>System: {node.system}</span>}
        {node.duration && <span>Soll: {formatDuration(node.duration)}</span>}
        {state.dueAt && status === 'aktiv' && (
          <span className={overdue ? 'font-medium text-red-600 dark:text-red-400' : undefined}>
            Fällig {formatRelative(state.dueAt)}
          </span>
        )}
        {state.completedAt && <span>Erledigt {formatDateTime(state.completedAt)}</span>}
        {(state.workSeconds || state.workStartedAt) && <span>Ist: {formatWorkSeconds(state.workSeconds ?? 0)}</span>}
      </div>

      {status === 'aktiv' && !locked && node.kind !== 'entscheidung' && node.kind !== 'warten' && (
        <div className="px-4 pb-3">
          <WorkTimer instance={instance} node={node} state={state} />
        </div>
      )}

      {step.waitingFor.length > 0 && (
        <p className="mx-4 mb-3 rounded-lg bg-surface-2 px-3 py-2 text-[11px] text-ink-soft">
          Wartet auf: {step.waitingFor.map((n) => n.name).join(', ')}
        </p>
      )}

      {/* Checkliste ist nur im aktiven Schritt bedienbar - vorher wäre sie irreführend. */}
      {node.checklist.length > 0 && status !== 'uebersprungen' && (
        <ul className="space-y-1 px-4 pb-3">
          {node.checklist.map((item) => {
            const checked = state.checked.includes(item.id)
            return (
              <li key={item.id}>
                <label
                  className={clsx(
                    'flex items-center gap-2 text-xs',
                    status === 'aktiv' && !locked ? 'cursor-pointer text-ink-soft' : 'text-ink-faint',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={status !== 'aktiv' || locked}
                    onChange={() => store.toggleCheck(instance.id, node.id, item.id)}
                    className="size-3.5 accent-teal-400"
                  />
                  <span className={clsx(checked && 'line-through')}>{item.label}</span>
                  {!item.required && <span className="text-ink-faint">(optional)</span>}
                </label>
              </li>
            )
          })}
        </ul>
      )}

      {status === 'aktiv' && !locked && (
        <div className="border-t border-line-soft px-4 py-3">
          {isDecision ? (
            <div>
              <p className="mb-2 text-xs text-ink-soft">
                {node.condition || 'Welcher Weg wird genommen?'}
              </p>
              <div className="flex flex-wrap gap-2">
                {branches.map((edge) => {
                  const target = instance.snapshot.nodes.find((n) => n.id === edge.to)
                  return (
                    <Button
                      key={edge.id}
                      variant="primary"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => store.finishStep(instance.id, node.id, edge.id)}
                    >
                      {edge.label || target?.name || 'Weiter'}
                    </Button>
                  )
                })}
                {branches.length === 0 && (
                  <p className="text-xs text-red-600 dark:text-red-300">
                    Diese Entscheidung hat keine Wege — der Prozess kann nicht fortgesetzt werden.
                  </p>
                )}
              </div>
            </div>
          ) : node.kind === 'warten' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-soft">
                {node.wait?.kind === 'ereignis'
                  ? `Wartet auf: ${node.wait.event || 'externes Ereignis'}`
                  : `Wartezeit läuft${state.dueAt ? ` – frei ${formatRelative(state.dueAt)}` : ''}`}
              </p>
              <Button className="px-3 py-1.5 text-xs" onClick={() => store.finishStep(instance.id, node.id)}>
                Ist eingetreten
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <CompletionFulfillment instance={instance} node={node} state={state} />
              {overdue && (
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium tracking-wide text-ink-faint uppercase">
                    Warum hat es länger gedauert?
                  </span>
                  <Select
                    value={delayReason}
                    onChange={(e) => setDelayReason(e.target.value as DelayReason | '')}
                    className="py-1.5 text-xs"
                  >
                    <option value="">— Grund wählen —</option>
                    {(Object.keys(DELAY_REASON_LABEL) as DelayReason[]).map((r) => (
                      <option key={r} value={r}>
                        {DELAY_REASON_LABEL[r]}
                      </option>
                    ))}
                  </Select>
                </label>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                {missing.length > 0 ? (
                  <p className="text-xs text-amber-600 dark:text-amber-300">
                    Offene Pflichtpunkte: {missing.join(', ')}
                  </p>
                ) : overdue && !delayReason ? (
                  <p className="text-xs text-amber-600 dark:text-amber-300">Bitte einen Grund wählen.</p>
                ) : (
                  <span className="text-xs text-ink-faint">Bereit zum Abschließen</span>
                )}
                <Button
                  variant="primary"
                  className="px-3 py-1.5 text-xs"
                  disabled={!canFinish}
                  onClick={() => store.finishStep(instance.id, node.id, undefined, delayReason || undefined)}
                >
                  Erledigt
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {status === 'erledigt' && !locked && node.kind !== 'start' && (
        <div className="border-t border-line-soft px-4 py-2">
          <button
            type="button"
            className="text-[11px] text-ink-faint transition hover:text-ink"
            onClick={() => store.undoStep(instance.id, node.id)}
          >
            Wieder öffnen
          </button>
        </div>
      )}
    </article>
  )
}

/**
 * Nachweise für die Abschlussbedingungen eines Schrittes (Konzept "Pflichtnachweis").
 * Läuft parallel zur Checkliste, aber getrennt: Dateien, Freigabe und Kommentar sind
 * Ausführungs-Nachweise, keine Vorlagen-Anhänge - deshalb liegen sie auf `StepState`,
 * nicht auf `ProcessNode.attachments`.
 */
function CompletionFulfillment({ instance, node, state }: { instance: ProcessInstance; node: ProcessNode; state: StepState }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const inputRef = useRef<HTMLInputElement>(null)
  const requirements = node.completionRequirements ?? []
  // Ein Dokument-Baustein bietet die Dateiverknüpfung immer an - auch ohne formale
  // Abschlussbedingung ist "vorhandene Projektdatei auswählen" die naheliegende Aktion.
  const needsFile =
    node.kind === 'dokument' || requirements.some((r) => r.kind === 'dokument' || r.kind === 'foto' || r.kind === 'fotos')
  if (requirements.length === 0 && !needsFile) return null

  const approval = requirements.find((r) => r.kind === 'freigabe')
  const needsComment = requirements.some((r) => r.kind === 'kommentar')

  const uploads = state.uploads ?? []
  const linkedFiles = (state.linkedFileIds ?? [])
    .map((id) => instance.files?.find((f) => f.id === id))
    .filter((f): f is NonNullable<typeof f> => Boolean(f))
  const availableProjectFiles = (instance.files ?? []).filter((f) => !state.linkedFileIds?.includes(f.id))
  const approverRole = store.data.roles.find((r) => r.id === approval?.approverRoleId)

  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface-2 p-3">
      <p className="text-[11px] font-medium tracking-wide text-ink-faint uppercase">Nachweise</p>

      {needsFile && (
        <div>
          {(uploads.length > 0 || linkedFiles.length > 0) && (
            <ul className="mb-2 space-y-1.5">
              {uploads.map((att) => (
                <li key={att.id} className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5">
                  {att.dataUrl ? (
                    <img src={att.dataUrl} alt="" className="size-6 shrink-0 rounded object-cover" />
                  ) : (
                    <span
                      className="flex size-6 shrink-0 items-center justify-center rounded text-[8px] font-bold text-white"
                      style={{ backgroundColor: ATTACHMENT_COLOR[att.kind] }}
                    >
                      {ATTACHMENT_SHORT[att.kind]}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-xs text-ink">{att.name}</span>
                  <span className="shrink-0 text-[10px] text-ink-faint">{formatFileSize(att.size)}</span>
                  {can.dateienLoeschen && (
                    <button
                      type="button"
                      className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => store.removeStepUpload(instance.id, node.id, att.id)}
                    >
                      ✕
                    </button>
                  )}
                </li>
              ))}
              {linkedFiles.map((file) => (
                <li key={file.id} className="flex items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5">
                  <span
                    className="flex size-6 shrink-0 items-center justify-center rounded text-[8px] font-bold text-white"
                    style={{ backgroundColor: ATTACHMENT_COLOR[file.kind] }}
                  >
                    {ATTACHMENT_SHORT[file.kind]}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-ink">{file.name}</span>
                  <span className="shrink-0 text-[10px] text-brand">aus Projektdateien</span>
                  {can.dateienAendern && (
                    <button
                      type="button"
                      className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => store.unlinkStepFile(instance.id, node.id, file.id)}
                    >
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.xls,.xlsx,.csv,.doc,.docx,.rtf"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void store.addStepUpload(instance.id, node.id, e.target.files)
                e.target.value = ''
              }}
            />
            {can.dateienHochladen && (
              <Button className="px-2.5 py-1 text-xs" onClick={() => inputRef.current?.click()}>
                Datei hochladen
              </Button>
            )}
            {can.dateienAendern && availableProjectFiles.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) store.linkStepFile(instance.id, node.id, e.target.value)
                }}
                className="rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink-soft outline-none"
              >
                <option value="">Aus Projektdateien wählen …</option>
                {availableProjectFiles.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {approval && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-ink-soft">Freigabe durch {approverRole?.name ?? 'zuständige Rolle'}</span>
          {state.approvedByRoleId ? (
            <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">Freigegeben</Badge>
          ) : (
            <Button
              className="px-2.5 py-1 text-xs"
              onClick={() => approval.approverRoleId && store.approveStep(instance.id, node.id, approval.approverRoleId)}
            >
              Freigeben
            </Button>
          )}
        </div>
      )}

      {needsComment && (
        <Textarea
          value={state.comment ?? ''}
          onChange={(e) => store.setStepComment(instance.id, node.id, e.target.value)}
          placeholder="Kommentar …"
          rows={2}
          className="text-xs"
        />
      )}
    </div>
  )
}

/**
 * Projektdateien (Konzept "Projektdateien"): liegen am Projekt, nicht am Schritt - ein
 * Schritt verweist per `linkStepFile` darauf, statt die Datei zu duplizieren. Für die
 * Grenze bei echtem Dateisystem-/Cloudzugriff siehe README.
 */
function ProjectFiles({ instance }: { instance: ProcessInstance }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const files = instance.files ?? []

  const usageOf = (fileId: string) =>
    instance.steps.filter((s) => s.linkedFileIds?.includes(fileId)).map((s) => instance.snapshot.nodes.find((n) => n.id === s.nodeId)?.name).filter((n): n is string => Boolean(n))

  return (
    <div className="mx-auto max-w-3xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">Projektdateien</h2>
          {instance.folderNote && (
            <p className="mt-0.5 text-xs text-ink-faint">Ablage: {instance.folderNote}</p>
          )}
        </div>
        {can.dateienHochladen && (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/*,.pdf,.xls,.xlsx,.csv,.doc,.docx,.rtf"
              className="hidden"
              onChange={async (e) => {
                if (!e.target.files) return
                setBusy(true)
                await store.addProjectFiles(instance.id, e.target.files)
                setBusy(false)
                e.target.value = ''
              }}
            />
            <Button variant="primary" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? 'Wird hochgeladen …' : 'Datei hochladen'}
            </Button>
          </>
        )}
      </div>

      {files.length === 0 ? (
        <EmptyState
          title="Noch keine Projektdateien"
          detail="Hochgeladene Dateien lassen sich anschließend direkt aus jedem Dokument- oder Nachweis-Schritt verlinken, statt sie mehrfach abzulegen."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {files.map((file) => {
            const usedIn = usageOf(file.id)
            return (
              <div key={file.id} className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3.5">
                {file.dataUrl ? (
                  <img src={file.dataUrl} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span
                    className="flex size-10 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white"
                    style={{ backgroundColor: ATTACHMENT_COLOR[file.kind] }}
                  >
                    {ATTACHMENT_SHORT[file.kind]}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-ink-faint">
                    {formatFileSize(file.size)} · {formatRelative(file.uploadedAt)}
                  </p>
                  {usedIn.length > 0 && (
                    <p className="mt-1 truncate text-[11px] text-brand">Verlinkt in: {usedIn.join(', ')}</p>
                  )}
                </div>
                {can.dateienLoeschen && (
                  <button
                    type="button"
                    onClick={() => store.removeProjectFile(instance.id, file.id)}
                    className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                    title="Datei entfernen"
                  >
                    ✕
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function formatWorkSeconds(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} Min.`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} Std.` : `${hours} Std. ${rest} Min.`
}

/**
 * Start/Stop-Zeiterfassung (Konzept §12): getrennt von der Durchlaufzeit (Freischalten
 * bis Abschluss), weil eine Aufgabe tagelang offen liegen kann, während jemand nur auf
 * den Kunden wartet - erst diese Trennung macht den Soll-Ist-Vergleich fair (Konzept §14).
 */
function WorkTimer({ instance, node, state }: { instance: ProcessInstance; node: ProcessNode; state: StepState }) {
  const store = useAppStore()
  // `now` lebt in State statt Date.now() direkt im Render aufzurufen (unrein - würde bei
  // jedem Rerender ein anderes Ergebnis liefern) - aktualisiert wird nur im Effekt-Tick.
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!state.workStartedAt) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [state.workStartedAt])

  const liveSeconds = state.workStartedAt
    ? (state.workSeconds ?? 0) + Math.max(0, (now - new Date(state.workStartedAt).getTime()) / 1000)
    : (state.workSeconds ?? 0)

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
      <span className="text-ink-soft">
        {state.workStartedAt ? (
          <>
            Zeit läuft: <span className="font-medium tabular-nums text-ink">{formatWorkSeconds(liveSeconds)}</span>
          </>
        ) : (
          <>Bearbeitungszeit erfassen{(state.workSeconds ?? 0) > 0 && ` (bisher ${formatWorkSeconds(state.workSeconds ?? 0)})`}</>
        )}
      </span>
      {state.workStartedAt ? (
        <Button className="px-2.5 py-1 text-xs" onClick={() => store.stopWork(instance.id, node.id)}>
          Stopp
        </Button>
      ) : (
        <Button className="px-2.5 py-1 text-xs" onClick={() => store.startWork(instance.id, node.id)}>
          Start
        </Button>
      )}
    </div>
  )
}
