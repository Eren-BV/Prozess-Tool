import { useState } from 'react'
import clsx from 'clsx'
import type { NodeKind, ProcessTemplate, RecurrenceKind, TemplateStatus } from '../types/process'
import { NODE_KINDS, PALETTE_ORDER } from '../lib/nodeKinds'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { applyKindChange, createNode } from '../lib/nodeFactory'
import { autoLayout } from '../lib/layout'
import { PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { GraphCanvas } from './GraphCanvas'
import { quickInsertPosition } from '../lib/quickAdd'
import type { Side } from '../lib/quickAdd'
import { TextView } from './TextView'
import { Inspector } from './Inspector'
import { AiPanel } from './AiPanel'
import { RiskPanel } from './RiskPanel'
import { VersionHistoryPanel } from './VersionHistoryPanel'
import { SimulationPanel } from './SimulationPanel'
import { Button, EmptyState, Field, Input, Select, Textarea } from './ui'

const RECURRENCE_LABEL: Record<RecurrenceKind, string> = {
  einmalig: 'Einmalig',
  taeglich: 'Täglich',
  woechentlich: 'Wöchentlich',
  monatlich: 'Monatlich',
  jaehrlich: 'Jährlich',
  benutzerdefiniert: 'Benutzerdefiniert',
}

/** Prozess-Metadaten, die nicht an einem einzelnen Schritt hängen (Konzept "Prioritäten", "Vertretung", "Wiederkehrende Prozesse"). */
function ProcessSettings({ template, readOnly }: { template: ProcessTemplate; readOnly: boolean }) {
  const store = useAppStore()
  const { roles } = store.data
  const update = (patch: Partial<ProcessTemplate>) => store.updateTemplate(template.id, patch)
  const recurrenceKind = template.recurrence?.kind ?? 'einmalig'

  return (
    <fieldset disabled={readOnly} className="space-y-3 rounded-lg border border-line bg-surface-2 p-3 text-xs disabled:opacity-70">
      <p className="font-medium text-ink">Prozesseinstellungen</p>
      <Field label="Priorität">
        <Select
          value={template.priority ?? 'normal'}
          onChange={(e) => update({ priority: e.target.value as ProcessTemplate['priority'] })}
          className="py-1 text-xs"
        >
          {PRIORITY_ORDER.map((p) => (
            <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
          ))}
        </Select>
      </Field>
      <Field label="Vertretungsrolle" hint="Übernimmt, wenn der Verantwortliche abwesend ist.">
        <Select value={template.deputyRoleId ?? ''} onChange={(e) => update({ deputyRoleId: e.target.value || undefined })} className="py-1 text-xs">
          <option value="">— keine —</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </Select>
      </Field>
      <Field label="Wiederkehrend">
        <Select
          value={recurrenceKind}
          onChange={(e) => {
            const kind = e.target.value as RecurrenceKind
            update({ recurrence: kind === 'einmalig' ? undefined : { kind, intervalDays: template.recurrence?.intervalDays } })
          }}
          className="py-1 text-xs"
        >
          {(Object.keys(RECURRENCE_LABEL) as RecurrenceKind[]).map((k) => (
            <option key={k} value={k}>{RECURRENCE_LABEL[k]}</option>
          ))}
        </Select>
      </Field>
      {recurrenceKind === 'benutzerdefiniert' && (
        <Field label="Intervall (Tage)">
          <Input
            type="number"
            min={1}
            value={template.recurrence?.intervalDays ?? 30}
            onChange={(e) => update({ recurrence: { kind: 'benutzerdefiniert', intervalDays: Number(e.target.value) } })}
            className="py-1 text-xs"
          />
        </Field>
      )}
      <Field label="Versionsbezeichnung" hint='z.B. "1.0" - getrennt vom internen Zähler.'>
        <Input
          value={template.templateVersion ?? ''}
          onChange={(e) => update({ templateVersion: e.target.value || undefined })}
          placeholder="1.0"
          className="py-1 text-xs"
        />
      </Field>
    </fieldset>
  )
}

/** Grundsätzliche Risiken dieses Prozesses (Konzept "Risikomanagement") - unabhängig von einem konkreten Projekt. */
function ProcessRisks({ template, readOnly }: { template: ProcessTemplate; readOnly: boolean }) {
  const store = useAppStore()
  return (
    <div className="rounded-lg border border-line bg-surface-2 p-3">
      <p className="mb-2.5 text-xs font-medium text-ink">Risiken dieses Prozesses</p>
      <RiskPanel
        risks={template.risks ?? []}
        roles={store.data.roles}
        readOnly={readOnly}
        onAdd={(risk) => store.addTemplateRisk(template.id, risk)}
        onUpdate={(riskId, patch) => store.updateTemplateRisk(template.id, riskId, patch)}
        onDelete={(riskId) => store.deleteTemplateRisk(template.id, riskId)}
      />
    </div>
  )
}

type Tab = 'grafik' | 'text' | 'versionen' | 'simulation'
type SidePanel = 'inspector' | 'ki'

const STATUS_LABEL: Record<TemplateStatus, string> = {
  entwurf: 'Entwurf',
  pruefung: 'In Prüfung',
  aktiv: 'Freigegeben',
  archiviert: 'Archiviert',
}

export function ProcessEditor({
  templateId,
  onBack,
  onStart,
  onOpenTemplate,
}: {
  templateId: string
  onBack: () => void
  onStart: (templateId: string) => void
  onOpenTemplate?: (templateId: string) => void
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const readOnly = !can.prozesseBearbeiten
  const template = store.data.templates.find((t) => t.id === templateId)

  const [tab, setTab] = useState<Tab>('grafik')
  const [panel, setPanel] = useState<SidePanel>('inspector')
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([])
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | undefined>()
  const [changeNote, setChangeNote] = useState('')

  if (!template) {
    return (
      <div className="p-8">
        <EmptyState
          title="Prozess nicht gefunden"
          detail="Die Vorlage wurde gelöscht oder ist nicht mehr verfügbar."
          action={<Button onClick={onBack}>Zur Übersicht</Button>}
        />
      </div>
    )
  }

  const selectedNode = selectedNodeIds.length === 1 ? template.nodes.find((n) => n.id === selectedNodeIds[0]) : undefined

  const deleteSelection = () => {
    if (selectedEdgeId) {
      store.deleteEdge(template.id, selectedEdgeId)
      setSelectedEdgeId(undefined)
    } else if (selectedNodeIds.length > 0) {
      selectedNodeIds.forEach((id) => store.deleteNode(template.id, id))
      setSelectedNodeIds([])
    }
  }

  const focusNode = (id: string) => {
    setSelectedNodeIds([id])
    setPanel('inspector')
  }

  const toggleNodeSelection = (id: string) => {
    setSelectedNodeIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleQuickInsert = (fromNodeId: string, kind: NodeKind, side: Side) => {
    const fromNode = template.nodes.find((n) => n.id === fromNodeId)
    if (!fromNode) return
    const meta = NODE_KINDS[kind]
    const node = createNode(kind, quickInsertPosition(fromNode, side, meta.width, meta.height))
    store.addNode(template.id, node)
    store.addEdge(template.id, fromNodeId, node.id)
    focusNode(node.id)
  }

  const handleQuickTypeChange = (nodeId: string, kind: NodeKind) => {
    const node = template.nodes.find((n) => n.id === nodeId)
    if (!node) return
    store.updateNode(template.id, nodeId, applyKindChange(node, kind))
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
        <Button variant="ghost" className="px-2 py-1.5" onClick={onBack} title="Zurück zur Übersicht">
          ←
        </Button>

        <fieldset disabled={readOnly} className="flex min-w-0 flex-1 items-center gap-3 disabled:opacity-70">
          <div className="min-w-0 flex-1">
            <input
              value={template.name}
              onChange={(e) => store.updateTemplate(template.id, { name: e.target.value })}
              className="w-full min-w-0 bg-transparent text-base font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
            />
            <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-faint">
              <input
                value={template.category}
                onChange={(e) => store.updateTemplate(template.id, { category: e.target.value })}
                className="w-32 bg-transparent outline-none focus:text-brand disabled:cursor-not-allowed"
                placeholder="Kategorie"
              />
              <span>·</span>
              <span>{template.nodes.length} Schritte</span>
              <span>·</span>
              <span>Version {template.templateVersion ?? template.version}</span>
              {template.basedOnTemplateId && <span>· Basis: v{template.basedOnTemplateVersion ?? '?'}</span>}
            </div>
          </div>

          <Select
            value={template.status}
            onChange={(e) => store.updateTemplate(template.id, { status: e.target.value as TemplateStatus })}
            className="w-32 shrink-0 py-1.5 text-xs"
          >
            {(Object.keys(STATUS_LABEL) as TemplateStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </fieldset>
        {readOnly && (
          <span className="shrink-0 rounded-md bg-surface-3 px-2 py-1 text-[11px] font-medium text-ink-faint">
            Nur ansehen
          </span>
        )}

        <div className="flex rounded-lg bg-surface-2 p-0.5">
          {(['grafik', 'text', 'versionen', 'simulation'] as Tab[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={clsx(
                'rounded-md px-3 py-1.5 text-xs font-medium transition',
                tab === item ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
              )}
            >
              {item === 'grafik' ? 'Grafik' : item === 'text' ? 'Text' : item === 'versionen' ? 'Versionen' : 'Simulation'}
            </button>
          ))}
        </div>

        {can.prozesseBearbeiten && onOpenTemplate && (
          <Button
            className="shrink-0 px-2.5 py-1.5 text-xs"
            title="Legt eine neue Entwurfs-Vorlage an, die Herkunft bleibt sichtbar"
            onClick={() => {
              const newId = store.createTemplateFromVersion(template.id)
              if (newId) onOpenTemplate(newId)
            }}
          >
            Neue Vorlage auf Basis dieser Version
          </Button>
        )}
        {can.prozesseStarten && template.status === 'aktiv' && (
          <Button variant="primary" onClick={() => onStart(template.id)}>
            Prozess starten
          </Button>
        )}
      </header>

      {(template.status === 'entwurf' || template.status === 'pruefung') && can.prozesseBearbeiten && (
        <div className="border-b border-line bg-surface-2 px-5 py-3">
          {template.status === 'entwurf' ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-ink-soft">
                Dieser Prozess ist noch im Entwurf - vor der Freigabe prüft die KI auf typische Lücken (Konzept „KI-Prüfung vor Freigabe").
              </p>
              <Button variant="primary" className="shrink-0 px-2.5 py-1 text-xs" onClick={() => store.submitTemplateForReview(template.id)}>
                Zur Prüfung einreichen
              </Button>
            </div>
          ) : (
            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-xs font-medium text-ink">
                  KI-Prüfung: {template.reviewFindings?.length ?? 0} Auffälligkeit(en)
                </p>
                <div className="flex shrink-0 gap-2">
                  <Button className="px-2.5 py-1 text-xs" onClick={() => store.submitTemplateForReview(template.id)}>
                    Erneut prüfen
                  </Button>
                  <Button
                    variant="primary"
                    className="px-2.5 py-1 text-xs"
                    onClick={() => {
                      store.approveTemplate(template.id, changeNote)
                      setChangeNote('')
                    }}
                  >
                    Freigabe erteilen
                  </Button>
                </div>
              </div>
              {(template.reviewFindings?.length ?? 0) === 0 ? (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">Keine Auffälligkeiten gefunden.</p>
              ) : (
                <ul className="mb-3 space-y-1">
                  {template.reviewFindings!.map((f) => (
                    <li
                      key={f.id}
                      className={clsx('text-xs', f.severity === 'warnung' ? 'text-amber-600 dark:text-amber-300' : 'text-ink-faint')}
                    >
                      {f.severity === 'warnung' ? '⚠' : 'ℹ'} {f.text}
                    </li>
                  ))}
                </ul>
              )}
              <Field label="Was hat sich geändert? (sichtbar in der Lesebestätigung)">
                <Textarea
                  rows={2}
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="z.B. Schritt „Genehmigungen prüfen” um Checkliste ergänzt"
                  className="text-xs"
                />
              </Field>
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {tab === 'grafik' && !readOnly && <Palette templateId={template.id} onAdd={(id) => focusNode(id)} />}

        <main className="min-w-0 flex-1 overflow-auto">
          {tab === 'grafik' ? (
            <GraphCanvas
              template={template}
              roles={store.data.roles}
              selectedNodeIds={selectedNodeIds}
              selectedEdgeId={selectedEdgeId}
              onSelectNodes={(ids) => {
                setSelectedNodeIds(ids)
                if (ids.length > 0) setPanel('inspector')
              }}
              onToggleNodeSelection={toggleNodeSelection}
              onSelectEdge={setSelectedEdgeId}
              onMoveNode={(id, position) => store.updateNode(template.id, id, { position })}
              onRenameNode={(id, name) => store.updateNode(template.id, id, { name })}
              onQuickTypeChange={handleQuickTypeChange}
              onQuickInsert={handleQuickInsert}
              onConnect={(from, to) => store.addEdge(template.id, from, to)}
              onReconnectEdge={(edgeId, end, nodeId) => store.reassignEdgeEndpoint(template.id, edgeId, end, nodeId)}
              onRenameEdge={(edgeId, label) => store.updateEdge(template.id, edgeId, { label })}
              onDropKind={(kind, position) => {
                const node = createNode(kind, position)
                store.addNode(template.id, node)
                focusNode(node.id)
              }}
              onDeleteSelection={deleteSelection}
              onAutoLayout={() => store.layoutTemplate(template.id)}
              readOnly={readOnly}
            />
          ) : tab === 'text' ? (
            <fieldset disabled={readOnly}>
              <TextView
                template={template}
                roles={store.data.roles}
                systems={store.data.systems}
                selectedNodeId={selectedNodeIds.length === 1 ? selectedNodeIds[0] : undefined}
                onSelectNode={focusNode}
              />
            </fieldset>
          ) : tab === 'versionen' ? (
            <div className="mx-auto max-w-3xl p-6">
              <VersionHistoryPanel template={template} />
            </div>
          ) : (
            <div className="mx-auto max-w-3xl p-6">
              <SimulationPanel template={template} />
            </div>
          )}
        </main>

        {tab !== 'versionen' && tab !== 'simulation' && (
        <aside className="flex w-[340px] shrink-0 flex-col border-l border-line bg-surface">
          {!readOnly && (
            <div className="flex border-b border-line">
              {(['inspector', 'ki'] as SidePanel[]).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setPanel(item)}
                  className={clsx(
                    'flex-1 px-3 py-2.5 text-xs font-medium transition',
                    panel === item
                      ? 'border-b-2 border-brand text-ink'
                      : 'border-b-2 border-transparent text-ink-faint hover:text-ink',
                  )}
                >
                  {item === 'inspector' ? 'Schritt' : 'KI-Assistent'}
                </button>
              ))}
            </div>
          )}

          <div className="min-h-0 flex-1">
            {panel === 'ki' && !readOnly ? (
              <AiPanel template={template} onFocusNode={focusNode} />
            ) : selectedNode ? (
              <fieldset disabled={readOnly} className="h-full">
                <Inspector
                  template={template}
                  node={selectedNode}
                  onClose={() => setSelectedNodeIds([])}
                />
              </fieldset>
            ) : selectedNodeIds.length > 1 ? (
              <div className="space-y-3 p-4">
                <p className="text-sm font-medium">{selectedNodeIds.length} Bausteine ausgewählt</p>
                {!readOnly && (
                  <p className="text-xs leading-relaxed text-ink-soft">
                    Gemeinsam verschieben: einen der markierten Bausteine ziehen. Entf löscht alle
                    ausgewählten Bausteine auf einmal.
                  </p>
                )}
                <Button variant="ghost" className="w-full" onClick={() => setSelectedNodeIds([])}>
                  Auswahl aufheben
                </Button>
                {!readOnly && (
                  <Button variant="danger" className="w-full" onClick={deleteSelection}>
                    Ausgewählte löschen
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3 p-4">
                <p className="text-sm font-medium">Kein Schritt ausgewählt</p>
                <p className="text-xs leading-relaxed text-ink-soft">
                  {readOnly
                    ? 'Klicken Sie im Bild oder in der Textansicht auf einen Schritt, um Details anzusehen.'
                    : 'Klicken Sie im Bild oder in der Textansicht auf einen Schritt, um Verantwortlichen, System, Beschreibung, Checkliste und Soll-Zeit zu bearbeiten.'}
                </p>

                <ProcessSettings template={template} readOnly={readOnly} />

                <ProcessRisks template={template} readOnly={readOnly} />

                {!readOnly && (
                  <>
                    <div className="rounded-lg border border-line bg-surface-2 p-3 text-xs leading-relaxed text-ink-soft">
                      <p className="mb-1.5 font-medium text-ink">Kurz erklärt</p>
                      <ul className="space-y-1 text-ink-faint">
                        <li>Baustein aus der linken Leiste ziehen oder anklicken</li>
                        <li>Baustein auswählen → Plus-Punkte am Rand fügen verbundene Schritte ein</li>
                        <li>Doppelklick auf einen Baustein oder eine Kantenbeschriftung → umbenennen</li>
                        <li>Blauer Punkt am unteren Rand → zum nächsten Schritt ziehen</li>
                        <li>Rahmen aufziehen oder Shift-Klick → mehrere Bausteine wählen</li>
                        <li>Mausrad zoomt, Rechtsklick+Ziehen verschiebt die Fläche</li>
                        <li>Entf löscht die Auswahl</li>
                      </ul>
                    </div>
                    <Button
                      className="w-full"
                      onClick={() => store.replaceGraph(template.id, autoLayout(template), template.edges)}
                    >
                      Schritte automatisch anordnen
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        </aside>
        )}
      </div>
    </div>
  )
}

/** Bausteinpalette - per Drag & Drop auf die Arbeitsfläche. */
function Palette({ templateId, onAdd }: { templateId: string; onAdd: (nodeId: string) => void }) {
  const store = useAppStore()

  return (
    <aside className="w-[168px] shrink-0 space-y-1.5 overflow-y-auto border-r border-line bg-surface p-3">
      <p className="mb-2 text-[11px] font-medium tracking-wide text-ink-faint uppercase">Bausteine</p>
      {PALETTE_ORDER.map((kind) => {
        const meta = NODE_KINDS[kind]
        return (
          <button
            key={kind}
            type="button"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-node-kind', kind)
              e.dataTransfer.effectAllowed = 'copy'
            }}
            onClick={() => {
              // Klick als Alternative zum Ziehen - landet mittig auf der Fläche.
              const node = createNode(kind as NodeKind, { x: 360, y: 240 })
              store.addNode(templateId, node)
              onAdd(node.id)
            }}
            title={meta.hint}
            className="flex w-full cursor-grab items-center gap-2.5 rounded-lg border border-line bg-surface-2 px-2.5 py-2 text-left text-xs transition hover:border-line-soft active:cursor-grabbing"
          >
            <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: meta.color }} />
            <span className="truncate">{meta.label}</span>
          </button>
        )
      })}
      <p className="pt-2 text-[11px] leading-relaxed text-ink-faint">
        Ziehen oder klicken, um einen Baustein hinzuzufügen.
      </p>
    </aside>
  )
}

export { STATUS_LABEL }
