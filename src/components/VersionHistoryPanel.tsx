import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { ImprovementSuggestion, ProcessTemplate, SuggestionStatus } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { formatDateTime } from '../lib/format'
import { acknowledgmentProgress, hasAcknowledged } from '../lib/templateAudience'
import { diffTemplateVersions, nodeLabel } from '../lib/versionDiff'
import type { DiffStatus, NodeDiffEntry } from '../lib/versionDiff'
import { computeEffectivenessByVersion } from '../lib/effectiveness'
import { isAutomaticKind } from '../lib/nodeKinds'
import { Badge, Button, Card, Select, Textarea } from './ui'

const SUGGESTION_STATUS_LABEL: Record<SuggestionStatus, string> = {
  offen: 'Offen',
  angenommen: 'Angenommen',
  abgelehnt: 'Abgelehnt',
  umgesetzt: 'Umgesetzt',
}

const SUGGESTION_STATUS_STYLE: Record<SuggestionStatus, string> = {
  offen: 'bg-surface-3 text-ink-faint',
  angenommen: 'bg-brand/15 text-brand',
  abgelehnt: 'bg-red-500/15 text-red-600 dark:text-red-300',
  umgesetzt: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
}

const DIFF_STYLE: Record<DiffStatus, string> = {
  hinzugefuegt: 'border-l-emerald-500 bg-emerald-500/[0.06]',
  entfernt: 'border-l-red-500 bg-red-500/[0.06]',
  geaendert: 'border-l-amber-500 bg-amber-500/[0.06]',
  unveraendert: 'border-l-line-soft',
}

const DIFF_BADGE: Record<DiffStatus, string> = {
  hinzugefuegt: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  entfernt: 'bg-red-500/15 text-red-600 dark:text-red-300',
  geaendert: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  unveraendert: 'bg-surface-3 text-ink-faint',
}

const DIFF_LABEL: Record<DiffStatus, string> = {
  hinzugefuegt: 'Neu',
  entfernt: 'Entfernt',
  geaendert: 'Geändert',
  unveraendert: 'Unverändert',
}

interface ComparePoint {
  id: string
  label: string
  date: string
  nodes: ProcessTemplate['nodes']
  edges: ProcessTemplate['edges']
}

/** Versionshistorie, grafischer Vergleich und Lesebestätigung (Konzept "Versionshistorie", "Lesebestätigung"). */
export function VersionHistoryPanel({ template }: { template: ProcessTemplate }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const currentUserId = store.data.currentUserId
  const currentUser = store.data.users.find((u) => u.id === currentUserId)

  const points = useMemo<ComparePoint[]>(() => {
    const history = [...(template.versionHistory ?? [])].sort((a, b) => a.version - b.version)
    const latest = history[history.length - 1]
    const liveDiffers =
      !latest || JSON.stringify([latest.nodes, latest.edges]) !== JSON.stringify([template.nodes, template.edges])
    const list: ComparePoint[] = history.map((h) => ({
      id: h.id,
      label: h.templateVersion ?? `Version ${h.version}`,
      date: h.publishedAt,
      nodes: h.nodes,
      edges: h.edges,
    }))
    if (liveDiffers) {
      list.push({ id: 'current', label: 'Aktueller Stand (unveröffentlicht)', date: template.updatedAt, nodes: template.nodes, edges: template.edges })
    }
    return list
  }, [template])

  const [compareA, setCompareA] = useState<string | undefined>(undefined)
  const [compareB, setCompareB] = useState<string | undefined>(undefined)

  const resolvedA = compareA ?? points[points.length - 2]?.id ?? points[0]?.id
  const resolvedB = compareB ?? points[points.length - 1]?.id

  const pointA = points.find((p) => p.id === resolvedA)
  const pointB = points.find((p) => p.id === resolvedB)
  const diff = useMemo(
    () => (pointA && pointB ? diffTemplateVersions(pointA, pointB, store.data.roles) : undefined),
    [pointA, pointB, store.data.roles],
  )

  const progress = acknowledgmentProgress(template, store.data.users)
  const showAckBanner = currentUser && template.status === 'aktiv' && !hasAcknowledged(template, currentUserId) && progress.pending.some((u) => u.id === currentUserId)
  const latestChangeNote = [...(template.versionHistory ?? [])].sort((a, b) => b.version - a.version)[0]?.changeNote

  return (
    <div className="space-y-5">
      {showAckBanner && (
        <Card className="border-brand/40 bg-brand/[0.06]">
          <p className="text-sm font-medium text-ink">Diese Vorlage wurde aktualisiert</p>
          {latestChangeNote && <p className="mt-1 text-xs leading-relaxed text-ink-soft">{latestChangeNote}</p>}
          <Button variant="primary" className="mt-3 px-2.5 py-1.5 text-xs" onClick={() => store.acknowledgeTemplateVersion(template.id)}>
            Gelesen und verstanden
          </Button>
        </Card>
      )}

      {(can.prozesseBearbeiten || can.benutzerverwaltung) && progress.confirmed.length + progress.pending.length > 0 && (
        <Card>
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Lesebestätigung</p>
            <Badge className={progress.pending.length > 0 ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'}>
              {progress.confirmed.length} von {progress.confirmed.length + progress.pending.length} bestätigt
            </Badge>
          </div>
          {progress.pending.length > 0 && (
            <p className="text-xs text-ink-soft">
              Ausstehend: {progress.pending.map((u) => u.name).join(', ')}
            </p>
          )}
        </Card>
      )}

      <Card>
        <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Versionshistorie</p>
        {points.length === 0 ? (
          <p className="text-xs text-ink-faint">Noch keine Freigabe - die Historie beginnt mit der ersten Freigabe dieser Vorlage.</p>
        ) : (
          <ul className="space-y-1.5">
            {[...points].reverse().map((p) => {
              const snapshot = template.versionHistory?.find((h) => h.id === p.id)
              const publisher = store.data.users.find((u) => u.id === snapshot?.publishedByUserId)
              return (
                <li key={p.id} className="rounded-lg bg-surface-2 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink">{p.label}</span>
                    <span className="text-ink-faint">{formatDateTime(p.date)}</span>
                  </div>
                  {snapshot?.changeNote && <p className="mt-1 text-ink-soft">{snapshot.changeNote}</p>}
                  {publisher && <p className="mt-1 text-[11px] text-ink-faint">Freigegeben von {publisher.name}</p>}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {points.length >= 2 && (
        <Card>
          <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Grafischer Vergleich</p>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
            <Select value={resolvedA} onChange={(e) => setCompareA(e.target.value)} className="py-1 text-xs">
              {points.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </Select>
            <span className="text-ink-faint">→</span>
            <Select value={resolvedB} onChange={(e) => setCompareB(e.target.value)} className="py-1 text-xs">
              {points.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </Select>
          </div>
          {diff && <DiffView diff={diff} />}
        </Card>
      )}

      <EffectivenessCard templateId={template.id} />

      <SuggestionsCard template={template} />
    </div>
  )
}

function EffectivenessCard({ templateId }: { templateId: string }) {
  const store = useAppStore()
  const rows = useMemo(
    () => computeEffectivenessByVersion(store.data.instances, templateId),
    [store.data.instances, templateId],
  )

  if (rows.length === 0) return null

  return (
    <Card>
      <p className="mb-1 text-xs font-semibold tracking-wide text-ink-faint uppercase">Wirksamkeit je Version</p>
      <p className="mb-3 text-[11px] text-ink-faint">
        Soll-Ist-Abweichung und Termintreue der Fälle, die unter der jeweiligen Version liefen - zeigt, ob eine Änderung tatsächlich geholfen hat.
      </p>
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[440px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
              <th className="px-3 py-2">Version</th>
              <th className="px-3 py-2">Fälle</th>
              <th className="px-3 py-2">Abgeschlossene Schritte</th>
              <th className="px-3 py-2">Ø Abweichung</th>
              <th className="px-3 py-2">Termintreue</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.version} className="border-b border-line-soft">
                <td className="px-3 py-2 font-medium">{row.templateVersion ?? `v${row.version}`}</td>
                <td className="px-3 py-2 tabular-nums text-ink-soft">{row.instanceCount}</td>
                <td className="px-3 py-2 tabular-nums text-ink-soft">{row.completedStepCount}</td>
                <td className="px-3 py-2 tabular-nums">
                  {row.avgDeviationPct === undefined ? (
                    <span className="text-ink-faint">—</span>
                  ) : (
                    <span className={clsx('font-medium', row.avgDeviationPct > 15 ? 'text-red-600 dark:text-red-400' : row.avgDeviationPct < -5 ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink-soft')}>
                      {row.avgDeviationPct > 0 ? '+' : ''}{Math.round(row.avgDeviationPct)}%
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 tabular-nums text-ink-soft">{Math.round(row.onTimeRate * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function SuggestionsCard({ template }: { template: ProcessTemplate }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [text, setText] = useState('')
  const [nodeId, setNodeId] = useState('')
  const suggestions = [...(template.suggestions ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const relevantNodes = template.nodes.filter((n) => !isAutomaticKind(n.kind) && n.kind !== 'start' && n.kind !== 'ende')

  const add = () => {
    const clean = text.trim()
    if (!clean) return
    store.addSuggestion(template.id, { text: clean, nodeId: nodeId || undefined, createdByUserId: store.data.currentUserId })
    setText('')
    setNodeId('')
  }

  return (
    <Card>
      <p className="mb-3 text-xs font-semibold tracking-wide text-ink-faint uppercase">Verbesserungsvorschläge</p>

      {can.modulProzesse && (
        <div className="mb-4 space-y-2 rounded-lg border border-line bg-surface-2 p-3">
          <Textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Was könnte an diesem Prozess besser laufen?"
            className="py-1.5 text-xs"
          />
          <div className="flex items-center gap-2">
            <Select value={nodeId} onChange={(e) => setNodeId(e.target.value)} className="flex-1 py-1 text-xs">
              <option value="">Betrifft den ganzen Prozess</option>
              {relevantNodes.map((n) => (
                <option key={n.id} value={n.id}>Betrifft: {n.name}</option>
              ))}
            </Select>
            <Button variant="primary" className="shrink-0 px-2.5 py-1.5 text-xs" onClick={add} disabled={!text.trim()}>
              Vorschlagen
            </Button>
          </div>
        </div>
      )}

      {suggestions.length === 0 ? (
        <p className="text-xs text-ink-faint">Noch keine Verbesserungsvorschläge.</p>
      ) : (
        <ul className="space-y-2">
          {suggestions.map((s) => (
            <SuggestionRow key={s.id} templateId={template.id} suggestion={s} nodeName={template.nodes.find((n) => n.id === s.nodeId)?.name} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function SuggestionRow({
  templateId,
  suggestion,
  nodeName,
}: {
  templateId: string
  suggestion: ImprovementSuggestion
  nodeName?: string
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const author = store.data.users.find((u) => u.id === suggestion.createdByUserId)

  return (
    <li className="rounded-lg bg-surface-2 px-3 py-2 text-xs">
      <div className="flex items-start justify-between gap-2">
        <p className="text-ink">{suggestion.text}</p>
        <Badge className={clsx('shrink-0', SUGGESTION_STATUS_STYLE[suggestion.status])}>{SUGGESTION_STATUS_LABEL[suggestion.status]}</Badge>
      </div>
      <p className="mt-1 text-[11px] text-ink-faint">
        {nodeName ? `Betrifft: ${nodeName}` : 'Betrifft den ganzen Prozess'}
        {author && ` · von ${author.name}`}
      </p>
      {suggestion.response && <p className="mt-1.5 text-ink-soft">{suggestion.response}</p>}
      {can.prozesseBearbeiten && suggestion.status === 'offen' && (
        <div className="mt-2 flex gap-1.5">
          <Button className="px-2 py-1 text-[11px]" onClick={() => store.updateSuggestion(templateId, suggestion.id, { status: 'angenommen' })}>
            Annehmen
          </Button>
          <Button className="px-2 py-1 text-[11px]" onClick={() => store.updateSuggestion(templateId, suggestion.id, { status: 'abgelehnt' })}>
            Ablehnen
          </Button>
        </div>
      )}
      {can.prozesseBearbeiten && suggestion.status === 'angenommen' && (
        <div className="mt-2">
          <Button className="px-2 py-1 text-[11px]" onClick={() => store.updateSuggestion(templateId, suggestion.id, { status: 'umgesetzt' })}>
            Als umgesetzt markieren
          </Button>
        </div>
      )}
    </li>
  )
}

function DiffView({ diff }: { diff: ReturnType<typeof diffTemplateVersions> }) {
  const relevant = diff.nodes.filter((n) => n.status !== 'unveraendert')
  const addedEdges = diff.edges.filter((e) => e.status === 'hinzugefuegt').length
  const removedEdges = diff.edges.filter((e) => e.status === 'entfernt').length

  if (relevant.length === 0 && addedEdges === 0 && removedEdges === 0) {
    return <p className="text-xs text-ink-faint">Keine Unterschiede zwischen diesen Ständen.</p>
  }

  return (
    <div className="space-y-2">
      {relevant.map((entry) => (
        <NodeDiffCard key={entry.nodeId} entry={entry} />
      ))}
      {(addedEdges > 0 || removedEdges > 0) && (
        <p className="text-[11px] text-ink-faint">
          Verbindungen: {addedEdges > 0 && `${addedEdges} neu`}
          {addedEdges > 0 && removedEdges > 0 && ' · '}
          {removedEdges > 0 && `${removedEdges} entfernt`}
        </p>
      )}
    </div>
  )
}

function NodeDiffCard({ entry }: { entry: NodeDiffEntry }) {
  const node = entry.after ?? entry.before
  return (
    <div className={clsx('rounded-lg border-l-4 bg-surface-2 px-3 py-2 text-xs', DIFF_STYLE[entry.status])}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink">{node?.name ?? nodeLabel(node)}</span>
        <Badge className={DIFF_BADGE[entry.status]}>{DIFF_LABEL[entry.status]}</Badge>
      </div>
      {entry.changes.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {entry.changes.map((c) => (
            <li key={c.label} className="text-ink-soft">
              <span className="font-medium text-ink-faint">{c.label}:</span> {c.before} → {c.after}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
