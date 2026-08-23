import { useState } from 'react'
import type { ChecklistTemplate } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { createId } from '../lib/id'
import { formatRelative } from '../lib/format'
import { AiCreateChecklistDialog } from './AiCreateChecklistDialog'
import { Badge, Button, Card, EmptyState, Input, SectionTitle } from './ui'

/**
 * Checklisten-Bibliothek (Konzept §7): eine Checkliste einmal zentral pflegen, in
 * beliebig vielen Prozessschritten verwenden (Verknüpfung im Inspector des
 * Prozess-Editors). Schon laufende Projekte behalten automatisch den Stand, der beim
 * Start der Kopie galt - siehe `ProcessNode.checklistTemplateVersion` und
 * `applyChecklistTemplate` im Store.
 */
export function ChecklistLibrary() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')
  const [aiOpen, setAiOpen] = useState(false)

  const usageOf = (checklistTemplateId: string) =>
    store.data.templates.reduce(
      (sum, t) => sum + t.nodes.filter((n) => n.checklistTemplateId === checklistTemplateId).length,
      0,
    )

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addChecklistTemplate(clean)
    setName('')
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold">Checklisten</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Zentrale Checklisten, die in mehreren Prozessen wiederverwendet werden — statt zehn
          verschiedenen Versionen derselben Abnahmecheckliste in zehn Prozessen.
        </p>
      </header>

      {can.checklistenBearbeiten && (
        <Card className="mb-6">
          <SectionTitle>Neue Checkliste</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Fahrzeugprüfung"
            />
            <Button onClick={add} disabled={!name.trim()} className="shrink-0">
              Anlegen
            </Button>
            <Button variant="primary" onClick={() => setAiOpen(true)} className="shrink-0">
              Mit KI erstellen
            </Button>
          </div>
        </Card>
      )}

      {aiOpen && (
        <AiCreateChecklistDialog onClose={() => setAiOpen(false)} onCreated={() => setAiOpen(false)} />
      )}

      {store.data.checklistTemplates.length === 0 ? (
        <EmptyState title="Noch keine Checkliste" detail="Legen Sie oben die erste zentrale Checkliste an." />
      ) : (
        <div className="space-y-3">
          {store.data.checklistTemplates.map((template) => (
            <ChecklistCard key={template.id} template={template} usage={usageOf(template.id)} canEdit={can.checklistenBearbeiten} canDelete={can.checklistenBearbeiten && can.endgueltigLoeschen} />
          ))}
        </div>
      )}
    </div>
  )
}

function ChecklistCard({
  template,
  usage,
  canEdit,
  canDelete,
}: {
  template: ChecklistTemplate
  usage: number
  canEdit: boolean
  canDelete: boolean
}) {
  const store = useAppStore()
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState(false)

  const addItem = () => {
    const label = draft.trim()
    if (!label) return
    store.updateChecklistTemplate(template.id, {
      items: [...template.items, { id: createId('cti'), label, required: true }],
    })
    setDraft('')
  }

  return (
    <Card>
      <fieldset disabled={!canEdit} className="disabled:opacity-70">
        <div className="mb-1 flex items-center justify-between gap-2">
          <input
            value={template.name}
            onChange={(e) => store.updateChecklistTemplate(template.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge className="bg-surface-3 text-ink-faint">Version {template.version}</Badge>
            {usage > 0 && <Badge className="bg-brand/15 text-brand">{usage}× verknüpft</Badge>}
          </div>
        </div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-[11px] text-ink-faint">Zuletzt geändert {formatRelative(template.updatedAt)}</p>
          {canEdit && (
            <button
              type="button"
              onClick={() => store.publishChecklistVersion(template.id)}
              className="shrink-0 text-[11px] font-medium text-brand transition hover:underline"
              title="Erhöht die Version, damit verlinkte Schritte den aktuellen Stand als neu erkennen"
            >
              Neue Version veröffentlichen
            </button>
          )}
        </div>

        <ul className="space-y-1.5">
          {template.items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5">
              <input
                type="checkbox"
                checked={item.required}
                onChange={(e) =>
                  store.updateChecklistTemplate(template.id, {
                    items: template.items.map((i) => (i.id === item.id ? { ...i, required: e.target.checked } : i)),
                  })
                }
                className="size-3.5 accent-teal-400"
                title="Pflichtpunkt"
              />
              <input
                value={item.label}
                onChange={(e) =>
                  store.updateChecklistTemplate(template.id, {
                    items: template.items.map((i) => (i.id === item.id ? { ...i, label: e.target.value } : i)),
                  })
                }
                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              />
              <button
                type="button"
                className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                onClick={() =>
                  store.updateChecklistTemplate(template.id, { items: template.items.filter((i) => i.id !== item.id) })
                }
              >
                ✕
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-2 flex gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addItem()}
            placeholder="Punkt hinzufügen …"
            className="text-xs"
          />
          <Button onClick={addItem} className="shrink-0 px-3">
            +
          </Button>
        </div>
      </fieldset>

      {canDelete && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">
                {usage > 0 ? `In ${usage} Schritten verknüpft. Wirklich löschen?` : 'Wirklich löschen?'}
              </span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                  Nein
                </Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteChecklistTemplate(template.id)}>
                  Löschen
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
            >
              Checkliste löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
