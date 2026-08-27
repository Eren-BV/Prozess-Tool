import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import type { NodeKind, ProcessNode, ProcessTemplate, Role, StepStatus } from '../types/process'
import { NODE_KINDS, PALETTE_ORDER } from '../lib/nodeKinds'
import { boxOf, edgeGeometry, graphBounds, shapePath } from '../lib/shapes'
import { formatDuration } from '../lib/format'
import { useViewport } from '../hooks/useViewport'
import { quickAddAnchor, quickAddSides } from '../lib/quickAdd'
import type { Side } from '../lib/quickAdd'
import { exportTemplateAsImage, exportTemplateAsPdf } from '../lib/graphExport'
import { Button } from './ui'

type EdgeEnd = 'from' | 'to'

interface Props {
  template: ProcessTemplate
  roles: Role[]
  selectedNodeIds?: string[]
  selectedEdgeId?: string
  onSelectNodes?: (ids: string[]) => void
  onToggleNodeSelection?: (id: string) => void
  onSelectEdge?: (id: string | undefined) => void
  onMoveNode?: (id: string, position: { x: number; y: number }) => void
  /** Feuert genau einmal beim Start eines Zieh-Vorgangs, nicht bei jedem Zwischenschritt - Grundlage für Rückgängig-Checkpoints. */
  onDragStart?: () => void
  onRenameNode?: (id: string, name: string) => void
  /** Feuert genau einmal beim Öffnen der Inline-Bearbeitung, nicht bei jedem Tastendruck. */
  onStartEditNode?: () => void
  onStartEditEdge?: () => void
  onQuickTypeChange?: (id: string, kind: NodeKind) => void
  onQuickInsert?: (fromNodeId: string, kind: NodeKind, side: Side) => void
  onConnect?: (from: string, to: string) => void
  onReconnectEdge?: (edgeId: string, end: EdgeEnd, nodeId: string) => void
  onRenameEdge?: (edgeId: string, label: string) => void
  onDropKind?: (kind: ProcessNode['kind'], position: { x: number; y: number }) => void
  onDeleteSelection?: () => void
  onAutoLayout?: () => void
  canExport?: boolean
  /** Nur-Lesen-Modus mit Statusfarben für laufende Prozesse. */
  statusByNode?: Map<string, { status: StepStatus; overdue: boolean }>
  readOnly?: boolean
}

const GRID = 10
const CLICK_THRESHOLD = 4

interface DragState {
  anchorId: string
  groupIds: string[]
  offsetX: number
  offsetY: number
  start: Record<string, { x: number; y: number }>
}

interface LinkState {
  from: string
  x: number
  y: number
}

interface ReconnectState {
  edgeId: string
  end: EdgeEnd
  fixed: { x: number; y: number }
  x: number
  y: number
}

interface MarqueeState {
  x0: number
  y0: number
  x1: number
  y1: number
  startClientX: number
  startClientY: number
  additive: boolean
  moved: boolean
}

interface QuickAddState {
  nodeId: string
  side: Side
}

export function GraphCanvas({
  template,
  roles,
  selectedNodeIds = [],
  selectedEdgeId,
  onSelectNodes,
  onToggleNodeSelection,
  onSelectEdge,
  onMoveNode,
  onDragStart,
  onRenameNode,
  onStartEditNode,
  onStartEditEdge,
  onQuickTypeChange,
  onQuickInsert,
  onConnect,
  onReconnectEdge,
  onRenameEdge,
  onDropKind,
  onDeleteSelection,
  onAutoLayout,
  canExport = true,
  statusByNode,
  readOnly = false,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const { viewport, startPan, panning, toWorld, zoomBy, fitTo } = useViewport(svgRef)

  const [drag, setDrag] = useState<DragState | null>(null)
  const [linking, setLinking] = useState<LinkState | null>(null)
  const [reconnect, setReconnect] = useState<ReconnectState | null>(null)
  const [marquee, setMarquee] = useState<MarqueeState | null>(null)
  const [hoverNode, setHoverNode] = useState<string | undefined>()
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null)
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null)
  const [quickAdd, setQuickAdd] = useState<QuickAddState | null>(null)
  const [exporting, setExporting] = useState<'bild' | 'pdf' | null>(null)

  const worldToScreen = (x: number, y: number) => ({ x: x * viewport.zoom + viewport.x, y: y * viewport.zoom + viewport.y })

  // Beim Öffnen eines Prozesses einmal alles einpassen, damit man nie auf eine leere
  // Fläche schaut, weil die Knoten außerhalb des Ausschnitts liegen.
  const fittedFor = useRef<string>('')
  useEffect(() => {
    if (fittedFor.current === template.id) return
    fittedFor.current = template.id
    fitTo(graphBounds(template.nodes))
  }, [template.id, template.nodes, fitTo])

  // Knoten ziehen, Verbindungen aufziehen/umhängen und Mehrfachauswahl-Rahmen laufen
  // alle über window-Listener, damit die Geste nicht abreißt, wenn der Zeiger den
  // Knoten oder die Fläche kurz verlässt.
  useEffect(() => {
    if (!drag && !linking && !reconnect && !marquee) return

    const onMove = (event: PointerEvent) => {
      const world = toWorld(event.clientX, event.clientY)
      if (drag) {
        const anchorStart = drag.start[drag.anchorId]
        if (!anchorStart) return
        const anchorX = Math.round((world.x - drag.offsetX) / GRID) * GRID
        const anchorY = Math.round((world.y - drag.offsetY) / GRID) * GRID
        const dx = anchorX - anchorStart.x
        const dy = anchorY - anchorStart.y
        drag.groupIds.forEach((id) => {
          const base = drag.start[id]
          if (!base) return
          onMoveNode?.(id, { x: base.x + dx, y: base.y + dy })
        })
      } else if (linking) {
        setLinking({ ...linking, x: world.x, y: world.y })
      } else if (reconnect) {
        setReconnect({ ...reconnect, x: world.x, y: world.y })
      } else if (marquee) {
        const movedPx = Math.hypot(event.clientX - marquee.startClientX, event.clientY - marquee.startClientY)
        setMarquee({ ...marquee, x1: world.x, y1: world.y, moved: marquee.moved || movedPx > CLICK_THRESHOLD })
      }
    }

    const onUp = (event: PointerEvent) => {
      if (linking) {
        const target = nodeAt(template.nodes, toWorld(event.clientX, event.clientY))
        if (target && target.id !== linking.from) onConnect?.(linking.from, target.id)
      }
      if (reconnect) {
        const target = nodeAt(template.nodes, toWorld(event.clientX, event.clientY))
        if (target) onReconnectEdge?.(reconnect.edgeId, reconnect.end, target.id)
      }
      if (marquee) {
        if (!marquee.moved) {
          // Reiner Klick auf die leere Fläche: Auswahl leeren (Shift lässt sie in Ruhe).
          if (!marquee.additive) {
            onSelectNodes?.([])
            onSelectEdge?.(undefined)
          }
        } else {
          const minX = Math.min(marquee.x0, marquee.x1)
          const maxX = Math.max(marquee.x0, marquee.x1)
          const minY = Math.min(marquee.y0, marquee.y1)
          const maxY = Math.max(marquee.y0, marquee.y1)
          const hit = template.nodes
            .filter((n) => {
              const box = boxOf(n)
              return box.x < maxX && box.x + box.width > minX && box.y < maxY && box.y + box.height > minY
            })
            .map((n) => n.id)
          const next = marquee.additive ? Array.from(new Set([...selectedNodeIds, ...hit])) : hit
          onSelectNodes?.(next)
          onSelectEdge?.(undefined)
        }
      }
      setDrag(null)
      setLinking(null)
      setReconnect(null)
      setMarquee(null)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [
    drag,
    linking,
    reconnect,
    marquee,
    onConnect,
    onMoveNode,
    onReconnectEdge,
    onSelectNodes,
    onSelectEdge,
    selectedNodeIds,
    template.nodes,
    toWorld,
  ])

  useEffect(() => {
    if (readOnly) return
    const onKey = (event: KeyboardEvent) => {
      // Nicht löschen, während in einem Eingabefeld getippt wird.
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedNodeIds.length > 0 || selectedEdgeId) {
          event.preventDefault()
          onDeleteSelection?.()
        }
      }
      if (event.key === 'Escape') {
        onSelectNodes?.([])
        onSelectEdge?.(undefined)
        setQuickAdd(null)
        setEditingNodeId(null)
        setEditingEdgeId(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readOnly, selectedNodeIds, selectedEdgeId, onDeleteSelection, onSelectNodes, onSelectEdge])

  const roleById = new Map(roles.map((r) => [r.id, r]))
  const singleSelected =
    selectedNodeIds.length === 1 ? template.nodes.find((n) => n.id === selectedNodeIds[0]) : undefined
  const quickAddNode = quickAdd ? template.nodes.find((n) => n.id === quickAdd.nodeId) : undefined

  const startNodeDrag = (node: ProcessNode, event: React.PointerEvent, additive: boolean) => {
    if (event.button !== 0) return
    event.stopPropagation()
    setQuickAdd(null)
    setEditingEdgeId(null)
    onSelectEdge?.(undefined)

    if (additive && !readOnly) {
      onToggleNodeSelection?.(node.id)
      return
    }

    const isMember = selectedNodeIds.includes(node.id)
    const groupIds = isMember && selectedNodeIds.length > 1 ? selectedNodeIds : [node.id]
    if (!isMember) onSelectNodes?.([node.id])
    if (readOnly) return

    const world = toWorld(event.clientX, event.clientY)
    const start: Record<string, { x: number; y: number }> = {}
    groupIds.forEach((id) => {
      const n = template.nodes.find((x) => x.id === id)
      if (n) start[id] = { ...n.position }
    })
    onDragStart?.()
    setDrag({ anchorId: node.id, groupIds, offsetX: world.x - node.position.x, offsetY: world.y - node.position.y, start })
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-shell">
      <svg
        ref={svgRef}
        className={clsx('no-select h-full w-full', panning ? 'cursor-grabbing' : 'cursor-default')}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          // Rechtsklick verschiebt die Fläche, Linksklick wählt aus/zieht einen Rahmen auf.
          if (event.button === 2) {
            startPan(event)
            return
          }
          if (event.button !== 0) return
          setQuickAdd(null)
          setEditingNodeId(null)
          setEditingEdgeId(null)
          const world = toWorld(event.clientX, event.clientY)
          setMarquee({
            x0: world.x,
            y0: world.y,
            x1: world.x,
            y1: world.y,
            startClientX: event.clientX,
            startClientY: event.clientY,
            additive: event.shiftKey,
            moved: false,
          })
        }}
        onDragOver={(event) => {
          if (readOnly) return
          event.preventDefault()
        }}
        onDrop={(event) => {
          if (readOnly) return
          event.preventDefault()
          const kind = event.dataTransfer.getData('application/x-node-kind') as ProcessNode['kind']
          if (!kind || !(kind in NODE_KINDS)) return
          const world = toWorld(event.clientX, event.clientY)
          const meta = NODE_KINDS[kind]
          // Auf dem Cursor zentriert absetzen - das trifft die Erwartung beim Ziehen.
          onDropKind?.(kind, {
            x: Math.round((world.x - meta.width / 2) / GRID) * GRID,
            y: Math.round((world.y - meta.height / 2) / GRID) * GRID,
          })
        }}
      >
        <defs>
          <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill="var(--grid-dot)" />
          </pattern>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--edge-default)" />
          </marker>
          <marker id="arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--color-brand)" />
          </marker>
          <marker id="arrow-done" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--status-erledigt-stroke)" />
          </marker>
        </defs>

        <rect width="100%" height="100%" fill="url(#grid)" />

        <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`}>
          {/* Kanten zuerst, damit sie hinter den Bausteinen liegen. */}
          {template.edges.map((edge) => {
            const from = template.nodes.find((n) => n.id === edge.from)
            const to = template.nodes.find((n) => n.id === edge.to)
            if (!from || !to) return null
            const geo = edgeGeometry(from, to)
            const selected = edge.id === selectedEdgeId
            const editing = editingEdgeId === edge.id

            // Im laufenden Prozess zeigt die Kantenfarbe, welcher Weg gegangen wurde.
            const fromStatus = statusByNode?.get(from.id)?.status
            const toStatus = statusByNode?.get(to.id)?.status
            const traversed = fromStatus === 'erledigt' && toStatus !== 'uebersprungen'
            const skipped = toStatus === 'uebersprungen'

            const stroke = selected
              ? 'var(--color-brand)'
              : traversed
                ? 'var(--status-erledigt-stroke)'
                : skipped
                  ? 'var(--status-uebersprungen-stroke)'
                  : 'var(--edge-default)'
            const marker = selected ? 'arrow-active' : traversed ? 'arrow-done' : 'arrow'

            return (
              <g key={edge.id}>
                {/* Unsichtbare, dicke Fangspur - eine 2px-Linie ist kaum zu treffen. */}
                {!readOnly && (
                  <path
                    d={geo.path}
                    stroke="transparent"
                    strokeWidth={16}
                    fill="none"
                    className="cursor-pointer"
                    onPointerDown={(event) => {
                      event.stopPropagation()
                      setQuickAdd(null)
                      onSelectEdge?.(edge.id)
                      onSelectNodes?.([])
                    }}
                    onDoubleClick={(event) => {
                      event.stopPropagation()
                      onStartEditEdge?.()
                      setEditingEdgeId(edge.id)
                    }}
                  />
                )}
                <path
                  d={geo.path}
                  stroke={stroke}
                  strokeWidth={selected ? 2.5 : 1.75}
                  fill="none"
                  markerEnd={`url(#${marker})`}
                  strokeDasharray={skipped ? '4 5' : undefined}
                  className="pointer-events-none transition-[stroke]"
                />
                {editing ? (
                  <foreignObject x={geo.labelX - 45} y={geo.labelY - 12} width={90} height={26}>
                    <input
                      autoFocus
                      value={edge.label ?? ''}
                      onChange={(event) => onRenameEdge?.(edge.id, event.target.value)}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                      onBlur={() => setEditingEdgeId(null)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
                      }}
                      placeholder="Beschriftung"
                      className="w-full rounded border border-brand bg-surface px-1.5 py-0.5 text-center text-[11px] font-semibold text-ink outline-none"
                    />
                  </foreignObject>
                ) : (
                  edge.label && (
                    <g className="pointer-events-none">
                      <rect
                        x={geo.labelX - 17}
                        y={geo.labelY - 11}
                        width={34}
                        height={22}
                        rx={6}
                        fill="var(--edge-label-bg)"
                        stroke={stroke}
                        strokeWidth={1}
                      />
                      <text
                        x={geo.labelX}
                        y={geo.labelY + 4}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={600}
                        fill={selected ? 'var(--color-brand)' : 'var(--edge-label-text)'}
                      >
                        {edge.label}
                      </text>
                    </g>
                  )
                )}

                {/* Reconnect-Griffe: Start-/Endpunkt einer ausgewählten Kante neu andocken. */}
                {selected && !readOnly && (
                  <>
                    <ReconnectHandle
                      x={geo.sx}
                      y={geo.sy}
                      onStart={() =>
                        setReconnect({ edgeId: edge.id, end: 'from', fixed: { x: geo.tx, y: geo.ty }, x: geo.sx, y: geo.sy })
                      }
                    />
                    <ReconnectHandle
                      x={geo.tx}
                      y={geo.ty}
                      onStart={() =>
                        setReconnect({ edgeId: edge.id, end: 'to', fixed: { x: geo.sx, y: geo.sy }, x: geo.tx, y: geo.ty })
                      }
                    />
                  </>
                )}
              </g>
            )
          })}

          {/* Verbindung, die gerade aufgezogen oder umgehängt wird. */}
          {linking && <PreviewLine from={boxCenterBottom(template, linking.from)} to={linking} />}
          {reconnect && <PreviewLine from={reconnect.fixed} to={reconnect} />}

          {/* Mehrfachauswahl-Rahmen. */}
          {marquee && marquee.moved && (
            <rect
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              fill="var(--color-brand)"
              fillOpacity={0.08}
              stroke="var(--color-brand)"
              strokeDasharray="4 3"
              strokeWidth={1}
              className="pointer-events-none"
            />
          )}

          {template.nodes.map((node) => (
            <NodeShape
              key={node.id}
              node={node}
              roleName={node.roleId ? roleById.get(node.roleId)?.name : undefined}
              roleColor={node.roleId ? roleById.get(node.roleId)?.color : undefined}
              selected={selectedNodeIds.includes(node.id)}
              hovered={hoverNode === node.id}
              status={statusByNode?.get(node.id)}
              readOnly={readOnly}
              editing={editingNodeId === node.id}
              showQuickAdd={!readOnly && singleSelected?.id === node.id && !drag && !editingNodeId}
              showTypeChange={!readOnly && singleSelected?.id === node.id && !drag}
              onPointerEnter={() => setHoverNode(node.id)}
              onPointerLeave={() => setHoverNode(undefined)}
              onPointerDown={(event) => startNodeDrag(node, event, event.shiftKey)}
              onStartEdit={() => {
                if (readOnly) return
                onStartEditNode?.()
                setEditingNodeId(node.id)
                setQuickAdd(null)
              }}
              onRename={(name) => onRenameNode?.(node.id, name)}
              onStopEdit={() => setEditingNodeId(null)}
              onQuickTypeChange={(kind) => onQuickTypeChange?.(node.id, kind)}
              onStartLink={(world) => {
                setQuickAdd(null)
                setLinking({ from: node.id, x: world.x, y: world.y })
              }}
              onQuickAddClick={(side) =>
                setQuickAdd((prev) => (prev?.nodeId === node.id && prev.side === side ? null : { nodeId: node.id, side }))
              }
              toWorld={toWorld}
            />
          ))}
        </g>
      </svg>

      {quickAdd && quickAddNode && (
        <QuickAddMenu
          side={quickAdd.side}
          screenPoint={worldToScreen(quickAddAnchor(quickAddNode, quickAdd.side).x, quickAddAnchor(quickAddNode, quickAdd.side).y)}
          onPick={(kind) => {
            onQuickInsert?.(quickAddNode.id, kind, quickAdd.side)
            setQuickAdd(null)
          }}
          onClose={() => setQuickAdd(null)}
        />
      )}

      <div className="absolute right-4 bottom-4 flex items-center gap-1.5 rounded-xl border border-line bg-surface/95 p-1.5 backdrop-blur">
        <Button variant="ghost" className="px-2.5 py-1.5" onClick={() => zoomBy(1 / 1.25)} title="Verkleinern">
          −
        </Button>
        <span className="w-12 text-center text-xs tabular-nums text-ink-faint">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <Button variant="ghost" className="px-2.5 py-1.5" onClick={() => zoomBy(1.25)} title="Vergrößern">
          +
        </Button>
        <div className="mx-1 h-5 w-px bg-line" />
        <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => fitTo(graphBounds(template.nodes))}>
          Einpassen
        </Button>
        {!readOnly && onAutoLayout && (
          <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={onAutoLayout} title="Schritte automatisch anordnen">
            Anordnen
          </Button>
        )}
        {canExport && (
          <>
            <div className="mx-1 h-5 w-px bg-line" />
            <Button
              variant="ghost"
              className="px-2.5 py-1.5 text-xs"
              disabled={exporting !== null}
              title="Als Bild (PNG) exportieren"
              onClick={async () => {
                setExporting('bild')
                try {
                  await exportTemplateAsImage(template, roles)
                } catch (err) {
                  alert(err instanceof Error ? err.message : 'Export fehlgeschlagen.')
                } finally {
                  setExporting(null)
                }
              }}
            >
              {exporting === 'bild' ? '…' : 'Als Bild'}
            </Button>
            <Button
              variant="ghost"
              className="px-2.5 py-1.5 text-xs"
              disabled={exporting !== null}
              title="Als PDF exportieren"
              onClick={async () => {
                setExporting('pdf')
                try {
                  await exportTemplateAsPdf(template, roles)
                } catch (err) {
                  alert(err instanceof Error ? err.message : 'Export fehlgeschlagen.')
                } finally {
                  setExporting(null)
                }
              }}
            >
              {exporting === 'pdf' ? '…' : 'Als PDF'}
            </Button>
          </>
        )}
      </div>

      {!readOnly && (
        <p className="pointer-events-none absolute top-3 left-3 rounded-lg bg-surface/90 px-2.5 py-1.5 text-[11px] text-ink-faint backdrop-blur">
          Linksklick: auswählen/verschieben · Rahmen: Mehrfachauswahl · Rechtsklick+Ziehen: verschieben der Fläche · Doppelklick: umbenennen
        </p>
      )}
    </div>
  )
}

function ReconnectHandle({ x, y, onStart }: { x: number; y: number; onStart: () => void }) {
  return (
    <circle
      cx={x}
      cy={y}
      r={6}
      fill="var(--color-surface)"
      stroke="var(--color-brand)"
      strokeWidth={2}
      className="cursor-grab"
      onPointerDown={(event) => {
        event.stopPropagation()
        onStart()
      }}
    >
      <title>Ziehen, um dieses Ende der Verbindung neu anzudocken</title>
    </circle>
  )
}

function PreviewLine({ from, to }: { from: { x: number; y: number }; to: { x: number; y: number } }) {
  return (
    <path
      d={`M ${from.x} ${from.y} C ${from.x} ${from.y + 40}, ${to.x} ${to.y - 40}, ${to.x} ${to.y}`}
      stroke="var(--color-brand)"
      strokeWidth={2}
      strokeDasharray="5 4"
      fill="none"
      className="pointer-events-none"
    />
  )
}

function boxCenterBottom(template: ProcessTemplate, nodeId: string): { x: number; y: number } {
  const node = template.nodes.find((n) => n.id === nodeId)
  if (!node) return { x: 0, y: 0 }
  const box = boxOf(node)
  return { x: box.x + box.width / 2, y: box.y + box.height }
}

function QuickAddMenu({
  side,
  screenPoint,
  onPick,
  onClose,
}: {
  side: Side
  screenPoint: { x: number; y: number }
  onPick: (kind: NodeKind) => void
  onClose: () => void
}) {
  const kinds = PALETTE_ORDER.filter((k) => k !== 'start')
  const alignLeft = side === 'links'
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div
        className="absolute z-40 w-44 overflow-hidden rounded-lg border border-line bg-surface-2 py-1 shadow-2xl"
        style={{
          left: alignLeft ? screenPoint.x - 176 : screenPoint.x,
          top: screenPoint.y - 14,
        }}
      >
        <p className="px-3 py-1.5 text-[10px] font-medium tracking-wide text-ink-faint uppercase">Schritt einfügen</p>
        {kinds.map((kind) => {
          const meta = NODE_KINDS[kind]
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onPick(kind)}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-ink-soft transition hover:bg-surface-3 hover:text-ink"
            >
              <span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: meta.color }} />
              {meta.label}
            </button>
          )
        })}
      </div>
    </>
  )
}

interface NodeShapeProps {
  node: ProcessNode
  roleName?: string
  roleColor?: string
  selected: boolean
  hovered: boolean
  status?: { status: StepStatus; overdue: boolean }
  readOnly: boolean
  editing: boolean
  showQuickAdd: boolean
  showTypeChange: boolean
  onPointerEnter: () => void
  onPointerLeave: () => void
  onPointerDown: (event: React.PointerEvent) => void
  onStartEdit: () => void
  onRename: (name: string) => void
  onStopEdit: () => void
  onQuickTypeChange: (kind: NodeKind) => void
  onStartLink: (world: { x: number; y: number }) => void
  onQuickAddClick: (side: Side) => void
  toWorld: (clientX: number, clientY: number) => { x: number; y: number }
}

function NodeShape({
  node,
  roleName,
  roleColor,
  selected,
  hovered,
  status,
  readOnly,
  editing,
  showQuickAdd,
  showTypeChange,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  onStartEdit,
  onRename,
  onStopEdit,
  onQuickTypeChange,
  onStartLink,
  onQuickAddClick,
  toWorld,
}: NodeShapeProps) {
  const meta = NODE_KINDS[node.kind]
  const box = boxOf(node)
  const tint = status
    ? { fill: `var(--status-${status.status}-fill)`, stroke: `var(--status-${status.status}-stroke)`, dim: status.status === 'offen' || status.status === 'uebersprungen' }
    : undefined
  const accent = status?.overdue ? '#ef4444' : (tint?.stroke ?? meta.color)
  const compact = node.kind === 'start' || node.kind === 'ende'
  const attachmentCount = node.attachments?.length ?? 0

  return (
    <g
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      className={clsx(tint?.dim && 'opacity-60', !readOnly && 'cursor-move')}
    >
      <path
        d={shapePath(node.kind, box)}
        fill={tint?.fill ?? 'var(--node-fill)'}
        stroke={selected ? 'var(--color-brand)' : accent}
        strokeWidth={selected ? 2.5 : 1.5}
        onPointerDown={onPointerDown}
        onDoubleClick={(event) => {
          event.stopPropagation()
          if (!readOnly) onStartEdit()
        }}
      />
      {/* Farbiger Streifen links: zeigt den Bausteintyp auch dann, wenn Statusfarben aktiv sind. */}
      {!compact && node.kind !== 'entscheidung' && (
        <rect x={box.x} y={box.y + 10} width={3} height={box.height - 20} rx={1.5} fill={meta.color} className="pointer-events-none" />
      )}

      <foreignObject x={box.x} y={box.y} width={box.width} height={box.height} className="pointer-events-none">
        <div
          className={clsx(
            'flex h-full w-full flex-col justify-center gap-0.5 overflow-hidden px-3 text-center',
            node.kind === 'entscheidung' ? 'px-6' : 'text-left',
            compact && 'items-center',
          )}
        >
          {editing ? (
            <input
              autoFocus
              value={node.name}
              onChange={(event) => onRename(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onBlur={onStopEdit}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
              }}
              className="pointer-events-auto w-full rounded border border-brand bg-surface px-1 py-0.5 text-[13px] font-semibold text-ink outline-none"
            />
          ) : (
            <p
              className={clsx(
                'line-clamp-2 text-[13px] leading-tight font-semibold text-ink',
                node.kind === 'entscheidung' && 'text-[12px]',
              )}
              title={node.name}
            >
              {node.name}
            </p>
          )}
          {!compact && (
            <div className="flex items-center gap-1.5 overflow-hidden text-[10px] leading-tight">
              {roleName ? (
                <span className="truncate font-medium" style={{ color: roleColor }}>
                  {roleName}
                </span>
              ) : (
                node.kind !== 'warten' && (
                  <span className="truncate text-red-600 dark:text-red-400">Ohne Verantwortlichen</span>
                )
              )}
              {node.duration && <span className="text-ink-faint">· {formatDuration(node.duration)}</span>}
            </div>
          )}
          {!compact && node.system && <span className="truncate text-[10px] text-ink-faint">{node.system}</span>}
          {node.kind === 'warten' && node.wait?.event && (
            <span className="truncate text-[10px] text-ink-faint">{node.wait.event}</span>
          )}
          <div className="flex items-center gap-1.5 overflow-hidden">
            {node.checklist.length > 0 && (
              <span className="truncate text-[10px] text-teal-600 dark:text-teal-300">{node.checklist.length} Punkte</span>
            )}
            {attachmentCount > 0 && (
              <span className="truncate text-[10px] text-purple-600 dark:text-purple-300">
                {attachmentCount} {attachmentCount === 1 ? 'Anhang' : 'Anhänge'}
              </span>
            )}
          </div>
        </div>
      </foreignObject>

      {/* Verbindungspunkt: erscheint erst beim Überfahren, damit die Fläche ruhig bleibt. */}
      {!readOnly && node.kind !== 'ende' && (hovered || selected) && (
        <circle
          cx={box.x + box.width / 2}
          cy={box.y + box.height}
          r={7}
          fill="var(--color-brand)"
          stroke="var(--color-shell)"
          strokeWidth={2}
          className="cursor-crosshair"
          onPointerDown={(event) => {
            event.stopPropagation()
            onStartLink(toWorld(event.clientX, event.clientY))
          }}
        >
          <title>Ziehen, um mit dem nächsten Schritt zu verbinden</title>
        </circle>
      )}

      {status?.overdue && (
        <circle cx={box.x + box.width - 8} cy={box.y + 8} r={5} fill="#ef4444" className="pointer-events-none" />
      )}

      {/* Schnell-Typwechsel: kleine Auswahl direkt über der Form, Inhalte bleiben erhalten. */}
      {showTypeChange && (
        <foreignObject x={box.x} y={box.y - 30} width={box.width} height={24}>
          <select
            value={node.kind}
            onChange={(event) => onQuickTypeChange(event.target.value as NodeKind)}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            className="w-full cursor-pointer rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-soft shadow"
            title="Bausteintyp wechseln"
          >
            {PALETTE_ORDER.map((kind) => (
              <option key={kind} value={kind}>
                {NODE_KINDS[kind].label}
              </option>
            ))}
          </select>
        </foreignObject>
      )}

      {/* Schnell-Einfügen: an freien Seiten einen bereits verbundenen Folgeschritt anlegen. */}
      {showQuickAdd &&
        quickAddSides(node.kind).map((side) => {
          const point = quickAddAnchor(node, side)
          return (
            <g
              key={side}
              className="cursor-pointer"
              onPointerDown={(event) => {
                event.stopPropagation()
                onQuickAddClick(side)
              }}
            >
              <circle cx={point.x} cy={point.y} r={9} fill="var(--color-brand)" stroke="var(--color-shell)" strokeWidth={2} />
              <path d={`M ${point.x - 4} ${point.y} H ${point.x + 4} M ${point.x} ${point.y - 4} V ${point.y + 4}`} stroke="white" strokeWidth={1.6} strokeLinecap="round" />
              <title>Schritt {side} einfügen</title>
            </g>
          )
        })}
    </g>
  )
}

function nodeAt(nodes: ProcessNode[], point: { x: number; y: number }): ProcessNode | undefined {
  // Rückwärts suchen: zuletzt gezeichnete Knoten liegen oben.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const box = boxOf(nodes[i])
    if (point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height) {
      return nodes[i]
    }
  }
  return undefined
}
