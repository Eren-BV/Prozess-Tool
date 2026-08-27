import { useState } from 'react'
import type { GeneratedProcess } from '../lib/ai/generator'
import { generateProcess } from '../lib/ai/generator'
import { useAppStore } from '../hooks/useAppStore'
import { NODE_KINDS } from '../lib/nodeKinds'
import { topologicalOrder } from '../lib/graph'
import { Modal } from './Modal'
import { Badge, Button, Textarea } from './ui'

const EXAMPLES = [
  'Erstelle mir einen Prozess für eine neue Kundenanfrage bei einem Bauunternehmen. Die Anfrage kommt über die Website rein, wird vom Innendienst geprüft, danach entscheidet der Vertrieb, ob der Kunde geeignet ist. Geeignete Kunden sollen einen Termin bekommen, ungeeignete Kunden bekommen eine Absage.',
  'Prozess für eine Eingangsrechnung: Die Buchhaltung erfasst die Rechnung in DATEV, der Projektleiter prüft sie sachlich. Dann wird entschieden, ob die Rechnung korrekt ist. Korrekte Rechnungen werden zur Zahlung freigegeben, bei Abweichungen klärt der Einkauf mit dem Lieferanten.',
  'Ablauf für den Start einer Baustelle. Der Projektleiter übernimmt den Auftrag, der Einkauf bestellt das Material und der Bauleiter plant die Kolonne ein. Anschließend erfolgt die Baustelleneinweisung und der Kunde wird über den Baubeginn informiert.',
]

/**
 * Prozess mit dem Assistenten erstellen (Konzept §12).
 *
 * Der Entwurf wird zuerst als Vorschau gezeigt - erst mit „Im Editor öffnen" entsteht
 * eine Vorlage. So sieht der Nutzer vorher, was der Assistent verstanden hat.
 */
export function AiCreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (templateId: string) => void
}) {
  const store = useAppStore()
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<GeneratedProcess | null>(null)

  const generate = () => {
    if (prompt.trim().length < 15) return
    setDraft(
      generateProcess(
        prompt,
        store.data.roles,
        { templates: store.data.templates, checklistTemplates: store.data.checklistTemplates },
        store.data.systems,
        store.data.processGroups,
      ),
    )
  }

  const accept = () => {
    if (!draft) return
    const id = store.createTemplate(draft.name, draft.category)
    store.updateTemplate(id, {
      sourcePrompt: draft.sourcePrompt,
      // Die vom Assistenten erzeugten Knoten ersetzen den automatisch angelegten Start.
      nodes: draft.nodes,
      edges: draft.edges,
      processGroupId: draft.processGroupId,
    })
    onCreated(id)
    onClose()
  }

  return (
    <Modal title="Prozess mit KI erstellen" onClose={onClose} wide>
      {!draft ? (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-soft">
            Beschreiben Sie den Ablauf in eigenen Worten. Der Assistent erzeugt daraus Schritte,
            Verantwortlichkeiten, Systeme, Soll-Zeiten, Checklisten und Verbindungen.
          </p>

          <Textarea
            rows={7}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="z.B. Die Anfrage kommt über die Website rein, wird vom Innendienst geprüft …"
          />

          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Beispiele</p>
            <div className="space-y-1.5">
              {EXAMPLES.map((example, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setPrompt(example)}
                  className="block w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-left text-xs leading-relaxed text-ink-soft transition hover:border-line-soft hover:text-ink"
                >
                  {example.slice(0, 130)}…
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button onClick={onClose}>Abbrechen</Button>
            <Button variant="primary" onClick={generate} disabled={prompt.trim().length < 15}>
              Prozess erzeugen
            </Button>
          </div>
        </div>
      ) : (
        <DraftPreview
          draft={draft}
          onBack={() => setDraft(null)}
          onAccept={accept}
          onOpenExisting={
            draft.similarTemplateId
              ? () => {
                  onCreated(draft.similarTemplateId!)
                  onClose()
                }
              : undefined
          }
        />
      )}
    </Modal>
  )
}

function DraftPreview({
  draft,
  onBack,
  onAccept,
  onOpenExisting,
}: {
  draft: GeneratedProcess
  onBack: () => void
  onAccept: () => void
  onOpenExisting?: () => void
}) {
  const store = useAppStore()
  // Reihenfolge über denselben Algorithmus wie in der Textansicht.
  const ordered = topologicalOrder({
    id: 'preview',
    name: draft.name,
    category: draft.category,
    status: 'entwurf',
    version: 1,
    nodes: draft.nodes,
    edges: draft.edges,
    createdAt: '',
    updatedAt: '',
  })

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-line bg-surface-2 p-3">
        <p className="text-sm font-semibold">{draft.name}</p>
        <p className="mt-0.5 text-xs text-ink-faint">Kategorie: {draft.category}</p>
        <ul className="mt-2 space-y-1">
          {draft.notes.map((note, i) => (
            <li key={i} className="text-xs text-ink-soft">
              · {note}
            </li>
          ))}
        </ul>
      </div>

      <div className="max-h-[45vh] space-y-1.5 overflow-y-auto pr-1">
        {ordered.map((node, i) => {
          const meta = NODE_KINDS[node.kind]
          const role = store.data.roles.find((r) => r.id === node.roleId)
          const outgoing = draft.edges.filter((e) => e.from === node.id)
          return (
            <div key={node.id} className="rounded-lg border border-line bg-surface-2 px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-xs tabular-nums text-ink-faint">{i + 1}</span>
                <Badge color={meta.color}>{meta.label}</Badge>
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{node.name}</span>
                {role && (
                  <span className="shrink-0 text-[11px]" style={{ color: role.color }}>
                    {role.name}
                  </span>
                )}
              </div>
              {outgoing.some((e) => e.label) && (
                <p className="mt-1 pl-7 text-[11px] text-ink-faint">
                  {outgoing
                    .map((e) => {
                      const target = draft.nodes.find((n) => n.id === e.to)
                      return `${e.label ?? '→'} → ${target?.name ?? '?'}`
                    })
                    .join('  ·  ')}
                </p>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex items-center justify-end gap-2">
        {onOpenExisting && (
          <Button className="mr-auto" onClick={onOpenExisting}>
            Stattdessen vorhandenen Prozess öffnen
          </Button>
        )}
        <Button onClick={onBack}>Zurück</Button>
        <Button variant="primary" onClick={onAccept}>
          Im Editor öffnen
        </Button>
      </div>
    </div>
  )
}
