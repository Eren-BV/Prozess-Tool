import { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import type { NodeKind, ProcessEdge, ProcessNode, ProcessTemplate, RecurrenceKind, TemplateStatus } from '../types/process'
import { NODE_KINDS, PALETTE_ORDER } from '../lib/nodeKinds'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { applyKindChange, createNode } from '../lib/nodeFactory'
import { autoLayout } from '../lib/layout'
import { PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { GraphCanvas } from './GraphCanvas'
import { quickInsertPosition } from '../lib/quickAdd'
import type { Side } from '../lib/quickAdd'
import { outgoingEdges } from '../lib/graph'
import { TextView } from './TextView'
import { Inspector } from './Inspector'
import { AiPanel } from './AiPanel'
import { RiskPanel } from './RiskPanel'
import { VersionHistoryPanel } from './VersionHistoryPanel'
import { SimulationPanel } from './SimulationPanel'
import { Button, EmptyState, Field, Input, Select, Textarea } from './ui'

interface GraphSnapshot {
  nodes: ProcessNode[]
  edges: ProcessEdge[]
}

const UNDO_LIMIT = 10

/**
 * Rückgängig für Graph-Bearbeitung (Konzept "Rückgängig"). Bewusst nicht bei jedem
 * `patchTemplate`-Aufruf ein Checkpoint - sonst ein Dutzend Einträge pro Node-Drag (der bei
 * jedem `pointermove` feuert) oder pro Tastendruck beim Umbenennen. Aufrufer setzt Checkpoints
 * gezielt an sinnvollen Grenzen (vor dem Anlegen/Löschen, beim Start eines Ziehens/einer
 * Inline-Bearbeitung). `stackRef` ist die eigentliche Quelle der Wahrheit (synchron lesbar/
 * schreibbar innerhalb von `undo()`, das den zuletzt gesicherten Stand zurückgeben muss); `length`
 * spiegelt nur dessen Größe als echten React-State, damit `canUndo` nie während des Renderns
 * `stackRef.current` lesen muss (Refs dürfen laut react(refs) nur außerhalb des Renderns gelesen
 * werden).
 */
function useUndoStack() {
  const stackRef = useRef<GraphSnapshot[]>([])
  const [length, setLength] = useState(0)

  const checkpoint = useCallback((snapshot: GraphSnapshot) => {
    stackRef.current = [...stackRef.current, { nodes: structuredClone(snapshot.nodes), edges: structuredClone(snapshot.edges) }].slice(
      -UNDO_LIMIT,
    )
    setLength(stackRef.current.length)
  }, [])

  const undo = useCallback((): GraphSnapshot | undefined => {
    const last = stackRef.current.at(-1)
    if (!last) return undefined
    stackRef.current = stackRef.current.slice(0, -1)
    setLength(stackRef.current.length)
    return last
  }, [])

  const reset = useCallback(() => {
    stackRef.current = []
    setLength(0)
  }, [])

  return { checkpoint, undo, reset, canUndo: length > 0 }
}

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

type Tab = 'grafik' | 'text' | 'versionen' | 'simulation' | 'prompt'

const TAB_LABEL: Record<Tab, string> = {
  grafik: 'Grafik',
  text: 'Text',
  versionen: 'Versionen',
  simulation: 'Simulation',
  prompt: 'Prompt',
}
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
  const undoStack = useUndoStack()

  // Vor jeder Graph-Änderung aufgerufen, die rückgängig machbar sein soll - sichert den
  // aktuellen Stand, bevor die Änderung passiert. Guard hier statt erst beim Aufrufer, damit
  // ein Tastaturkürzel-Handler (unten) sich unbedingt vor dem "Prozess nicht gefunden"-Ausstieg
  // registrieren kann, ohne dass ein Druck auf Strg+Z dort auf ein nicht existierendes
  // `template` zugreift.
  const checkpoint = useCallback(() => {
    if (!template) return
    undoStack.checkpoint({ nodes: template.nodes, edges: template.edges })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template])

  const handleUndo = useCallback(() => {
    if (!template) return
    const snapshot = undoStack.undo()
    if (snapshot) store.replaceGraph(template.id, snapshot.nodes, snapshot.edges)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template])

  // Beim Wechsel auf einen anderen Prozess darf der Stack nicht stehen bleiben - sonst würde
  // "Rückgängig" hier den Graphen eines völlig anderen Prozesses einspielen.
  useEffect(() => {
    undoStack.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId])

  useEffect(() => {
    if (readOnly || tab !== 'grafik') return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        handleUndo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [readOnly, tab, handleUndo])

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
      checkpoint()
      store.deleteEdge(template.id, selectedEdgeId)
      setSelectedEdgeId(undefined)
    } else if (selectedNodeIds.length > 0) {
      checkpoint()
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
    checkpoint()
    const meta = NODE_KINDS[kind]
    const node = createNode(kind, quickInsertPosition(fromNode, side, meta.width, meta.height, template.nodes))
    store.addNode(template.id, node)
    // Bei einer Entscheidung als Quelle die ersten beiden ausgehenden Kanten automatisch als
    // JA/NEIN beschriften - ab dem dritten Weg (mehr als zwei Wege sind laut Konzept erlaubt)
    // keine Annahme mehr treffen, der Nutzer beschriftet dann selbst.
    const branchLabel =
      fromNode.kind === 'entscheidung'
        ? (['JA', 'NEIN'][outgoingEdges(template, fromNodeId).length] ?? undefined)
        : undefined
    store.addEdge(template.id, fromNodeId, node.id, branchLabel)
    focusNode(node.id)
  }

  const handleQuickTypeChange = (nodeId: string, kind: NodeKind) => {
    const node = template.nodes.find((n) => n.id === nodeId)
    if (!node) return
    checkpoint()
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
              {store.data.processGroups.length > 0 && (
                <>
                  <span>·</span>
                  <select
                    value={template.processGroupId ?? ''}
                    onChange={(e) => store.updateTemplate(template.id, { processGroupId: e.target.value || undefined })}
                    className="cursor-pointer bg-transparent outline-none focus:text-brand disabled:cursor-not-allowed"
                  >
                    <option value="">Keine Prozessgruppe</option>
                    {store.data.processGroups.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </>
              )}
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
          {(
            ['grafik', 'text', 'versionen', 'simulation', ...(template.sourcePrompt ? (['prompt'] as const) : [])] as Tab[]
          ).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={clsx(
                'rounded-md px-3 py-1.5 text-xs font-medium transition',
                tab === item ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
              )}
            >
              {TAB_LABEL[item]}
            </button>
          ))}
        </div>

        {!readOnly && tab === 'grafik' && (
          <Button
            className="shrink-0 px-2.5 py-1.5 text-xs"
            disabled={!undoStack.canUndo}
            title="Rückgängig (Strg+Z) - bis zu 10 Schritte zurück"
            onClick={handleUndo}
          >
            ↺ Rückgängig
          </Button>
        )}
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
              onDragStart={checkpoint}
              onRenameNode={(id, name) => store.updateNode(template.id, id, { name })}
              onStartEditNode={checkpoint}
              onStartEditEdge={checkpoint}
              onQuickTypeChange={handleQuickTypeChange}
              onQuickInsert={handleQuickInsert}
              onConnect={(from, to) => {
                checkpoint()
                store.addEdge(template.id, from, to)
              }}
              onReconnectEdge={(edgeId, end, nodeId) => {
                checkpoint()
                store.reassignEdgeEndpoint(template.id, edgeId, end, nodeId)
              }}
              onRenameEdge={(edgeId, label) => store.updateEdge(template.id, edgeId, { label })}
              onDropKind={(kind, position) => {
                checkpoint()
                const node = createNode(kind, position)
                store.addNode(template.id, node)
                focusNode(node.id)
              }}
              onDeleteSelection={deleteSelection}
              onAutoLayout={() => {
                checkpoint()
                store.layoutTemplate(template.id)
              }}
              canExport={can.datenExportieren}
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
          ) : tab === 'simulation' ? (
            <div className="mx-auto max-w-3xl p-6">
              <SimulationPanel template={template} />
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-2 p-6">
              <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">
                Prompt, aus dem dieser Prozess per KI erstellt wurde
              </p>
              <p className="rounded-lg border border-line bg-surface-2 p-3 text-sm leading-relaxed whitespace-pre-wrap text-ink-soft">
                {template.sourcePrompt}
              </p>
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
