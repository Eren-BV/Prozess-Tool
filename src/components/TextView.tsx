import clsx from 'clsx'
import type { Duration, DurationUnit, ProcessNode, ProcessTemplate, Role } from '../types/process'
import { NODE_KINDS } from '../lib/nodeKinds'
import { incomingEdges, outgoingEdges, topologicalOrder } from '../lib/graph'
import { useAppStore } from '../hooks/useAppStore'
import { Badge } from './ui'

const CELL_INPUT =
  'w-full min-w-0 rounded border border-transparent bg-transparent px-1.5 py-1 text-xs text-ink outline-none transition hover:border-line-soft focus:border-brand focus:bg-surface-2'

/**
 * Textbasierte Bearbeitung als Tabelle (Konzept §3.2, §7 der Editor-Anpassungen).
 *
 * Wie die Kartenansicht zuvor: keine Kopie des Prozesses, sondern eine zweite
 * Darstellung derselben Vorlage. Reihenfolge, Vorgänger und Nachfolger werden aus den
 * Kanten abgeleitet, jede Zelle schreibt über denselben Store wie die Grafik - eine
 * Änderung hier ist damit sofort auch im Bild sichtbar (Konzept §14).
 */
export function TextView({
  template,
  roles,
  systems,
  selectedNodeId,
  onSelectNode,
}: {
  template: ProcessTemplate
  roles: Role[]
  systems: string[]
  selectedNodeId?: string
  onSelectNode: (id: string) => void
}) {
  const ordered = topologicalOrder(template)

  return (
    <div className="p-6">
      <p className="mb-3 text-sm text-ink-soft">
        Dieselben Daten wie im Bild. Jede Änderung hier ist sofort auch in der grafischen Ansicht sichtbar.
      </p>

      <datalist id="systeme-text">
        {systems.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="bereiche-text">
        {['Vertrieb', 'Einkauf', 'Bauleitung', 'Buchhaltung', 'Personal', 'Projektabwicklung'].map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[1500px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-line bg-surface-2 text-left text-[10px] font-semibold tracking-wide text-ink-faint uppercase">
              <Th className="w-9">Nr.</Th>
              <Th className="w-32">Typ</Th>
              <Th className="w-48">Titel</Th>
              <Th className="w-36">Verantwortlicher</Th>
              <Th className="w-28">Bereich</Th>
              <Th className="w-28">System</Th>
              <Th className="w-64">Beschreibung / Bedingung</Th>
              <Th className="w-24">Soll-Zeit</Th>
              <Th className="w-40">Vorgänger</Th>
              <Th className="w-48">Nachfolger</Th>
              <Th className="w-24">Benachr.</Th>
              <Th className="w-32">Checkliste</Th>
              <Th className="w-20">Anhänge</Th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((node, index) => (
              <Row
                key={node.id}
                template={template}
                node={node}
                roles={roles}
                index={index}
                selected={node.id === selectedNodeId}
                onSelect={() => onSelectNode(node.id)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) {
  return <th className={clsx('px-3 py-2', className)}>{children}</th>
}

function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={clsx('border-b border-line-soft px-1.5 py-1 align-top', className)}>{children}</td>
}

function Row({
  template,
  node,
  roles,
  index,
  selected,
  onSelect,
}: {
  template: ProcessTemplate
  node: ProcessNode
  roles: Role[]
  index: number
  selected: boolean
  onSelect: () => void
}) {
  const store = useAppStore()
  const meta = NODE_KINDS[node.kind]
  const update = (patch: Partial<ProcessNode>) => store.updateNode(template.id, node.id, patch)

  const predecessors = incomingEdges(template, node.id)
    .map((e) => template.nodes.find((n) => n.id === e.from)?.name)
    .filter((n): n is string => Boolean(n))
  const successorEdges = outgoingEdges(template, node.id)
  const isTerminal = node.kind === 'start' || node.kind === 'ende'
  const requiredCount = node.checklist.filter((c) => c.required).length
  const attachmentCount = node.attachments?.length ?? 0

  return (
    <tr
      onClick={onSelect}
      className={clsx(
        'cursor-pointer border-l-2 transition',
        selected ? 'border-l-brand bg-brand/5' : 'border-l-transparent hover:bg-surface-2',
      )}
    >
      <Td className="pt-2 text-ink-faint tabular-nums">{index + 1}</Td>

      <Td>
        <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
          <span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: meta.color }} />
          <select
            value={node.kind}
            onChange={(e) => store.updateNode(template.id, node.id, { kind: e.target.value as ProcessNode['kind'] })}
            className={clsx(CELL_INPUT, 'px-1')}
          >
            {Object.values(NODE_KINDS).map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
      </Td>

      <Td>
        <input
          value={node.name}
          onChange={(e) => update({ name: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          className={clsx(CELL_INPUT, 'font-medium')}
        />
      </Td>

      <Td>
        {isTerminal ? (
          <Dash />
        ) : (
          <select
            value={node.roleId ?? ''}
            onChange={(e) => update({ roleId: e.target.value || undefined })}
            onClick={(e) => e.stopPropagation()}
            className={clsx(CELL_INPUT, !node.roleId && 'text-red-600 dark:text-red-400')}
          >
            <option value="">— offen —</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
      </Td>

      <Td>
        {isTerminal ? (
          <Dash />
        ) : (
          <input
            value={node.area ?? ''}
            onChange={(e) => update({ area: e.target.value || undefined })}
            onClick={(e) => e.stopPropagation()}
            placeholder="—"
            list="bereiche-text"
            className={CELL_INPUT}
          />
        )}
      </Td>

      <Td>
        {isTerminal ? (
          <Dash />
        ) : (
          <input
            value={node.system ?? ''}
            onChange={(e) => update({ system: e.target.value || undefined })}
            onBlur={(e) => e.target.value && store.addSystem(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            placeholder="—"
            list="systeme-text"
            className={CELL_INPUT}
          />
        )}
      </Td>

      <Td>
        {node.kind === 'entscheidung' ? (
          <input
            value={node.condition ?? ''}
            onChange={(e) => update({ condition: e.target.value })}
            onClick={(e) => e.stopPropagation()}
            placeholder="Woran wird entschieden?"
            className={CELL_INPUT}
          />
        ) : isTerminal ? (
          <Dash />
        ) : (
          <input
            value={node.description ?? ''}
            onChange={(e) => update({ description: e.target.value || undefined })}
            onClick={(e) => e.stopPropagation()}
            placeholder="Was genau ist zu tun?"
            className={CELL_INPUT}
          />
        )}
      </Td>

      <Td>
        {isTerminal ? <Dash /> : <DurationCell value={node.duration} onChange={(duration) => update({ duration })} />}
      </Td>

      <Td className="pt-2 text-ink-soft">
        {predecessors.length > 0 ? predecessors.join(', ') : <Dash />}
      </Td>

      <Td className="pt-2 text-ink-soft">
        {successorEdges.length > 0 ? (
          successorEdges
            .map((e) => {
              const name = template.nodes.find((n) => n.id === e.to)?.name ?? '?'
              return e.label ? `${e.label} → ${name}` : name
            })
            .join(' · ')
        ) : (
          <Dash />
        )}
      </Td>

      <Td className="pt-2">
        {node.notify.length > 0 ? (
          <Badge className="bg-pink-500/15 text-pink-600 dark:text-pink-300">{node.notify.length}</Badge>
        ) : (
          <Dash />
        )}
      </Td>

      <Td className="pt-2">
        {node.checklist.length > 0 ? (
          <Badge className="bg-teal-500/15 text-teal-600 dark:text-teal-300">
            {node.checklist.length}
            {requiredCount > 0 && ` (${requiredCount} Pflicht)`}
          </Badge>
        ) : (
          <Dash />
        )}
      </Td>

      <Td className="pt-2">
        {attachmentCount > 0 ? (
          <Badge className="bg-purple-500/15 text-purple-600 dark:text-purple-300">{attachmentCount}</Badge>
        ) : (
          <Dash />
        )}
      </Td>
    </tr>
  )
}

function Dash() {
  return <span className="text-ink-faint">—</span>
}

const UNIT_SHORT: Record<DurationUnit, string> = { min: 'Min', std: 'Std', tage: 'Tg', wochen: 'Wo' }

function DurationCell({ value, onChange }: { value: Duration | undefined; onChange: (d: Duration | undefined) => void }) {
  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <input
        type="number"
        min={0}
        value={value?.value ?? ''}
        onChange={(e) => {
          const num = Number(e.target.value)
          if (!e.target.value || num <= 0) return onChange(undefined)
          onChange({ value: num, unit: value?.unit ?? 'min' })
        }}
        placeholder="—"
        className={clsx(CELL_INPUT, 'w-12 text-right tabular-nums')}
      />
      <select
        value={value?.unit ?? 'min'}
        onChange={(e) => value && onChange({ ...value, unit: e.target.value as DurationUnit })}
        disabled={!value}
        className={clsx(CELL_INPUT, 'w-14 px-1 text-ink-faint disabled:opacity-40')}
      >
        {(Object.keys(UNIT_SHORT) as DurationUnit[]).map((unit) => (
          <option key={unit} value={unit}>
            {UNIT_SHORT[unit]}
          </option>
        ))}
      </select>
    </div>
  )
}
