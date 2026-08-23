import { useState } from 'react'
import type { GeneratedChecklist } from '../lib/ai/checklistGenerator'
import { generateChecklist } from '../lib/ai/checklistGenerator'
import { useAppStore } from '../hooks/useAppStore'
import { createId } from '../lib/id'
import { Modal } from './Modal'
import { Button, Textarea } from './ui'

const EXAMPLES = [
  'Checkliste für die Endabnahme einer Wohnung: Wände und Decken auf Risse prüfen, Fenster und Türen auf Gängigkeit testen, alle Steckdosen prüfen, Heizkörper entlüften, Übergabeprotokoll unterschreiben lassen.',
  'Was muss vor Baubeginn auf der Baustelle geklärt sein: Zufahrt frei, Baustrom vorhanden, Wasseranschluss vorhanden, Bauschild aufgestellt, Nachbarn informiert.',
]

/**
 * Checkliste mit dem Assistenten erstellen - spiegelt `AiCreateDialog.tsx` (Prozesse) bewusst
 * genau, siehe Kommentar dort zum Austauschpunkt-Gedanken.
 */
export function AiCreateChecklistDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (checklistTemplateId: string) => void
}) {
  const store = useAppStore()
  const [prompt, setPrompt] = useState('')
  const [draft, setDraft] = useState<GeneratedChecklist | null>(null)

  const generate = () => {
    if (prompt.trim().length < 8) return
    setDraft(generateChecklist(prompt, store.data.checklistTemplates))
  }

  const accept = () => {
    if (!draft) return
    const id = store.addChecklistTemplate(draft.name)
    store.updateChecklistTemplate(id, {
      items: draft.items.map((label) => ({ id: createId('cti'), label, required: true })),
    })
    onCreated(id)
    onClose()
  }

  return (
    <Modal title="Checkliste mit KI erstellen" onClose={onClose}>
      {!draft ? (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-soft">
            Beschreiben Sie, was geprüft werden soll. Der Assistent zerlegt den Text in
            einzelne Punkte.
          </p>

          <Textarea
            rows={6}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="z.B. Vor der Übergabe: Wände auf Risse prüfen, Fenster auf Gängigkeit …"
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
            <Button variant="primary" onClick={generate} disabled={prompt.trim().length < 8}>
              Checkliste erzeugen
            </Button>
          </div>
        </div>
      ) : (
        <DraftPreview
          draft={draft}
          onBack={() => setDraft(null)}
          onAccept={accept}
          onOpenExisting={
            draft.similarChecklistId
              ? () => {
                  onCreated(draft.similarChecklistId!)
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
  draft: GeneratedChecklist
  onBack: () => void
  onAccept: () => void
  onOpenExisting?: () => void
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-line bg-surface-2 p-3">
        <p className="text-sm font-semibold">{draft.name}</p>
        <ul className="mt-2 space-y-1">
          {draft.notes.map((note, i) => (
            <li key={i} className="text-xs text-ink-soft">
              · {note}
            </li>
          ))}
        </ul>
      </div>

      <ul className="max-h-[45vh] space-y-1.5 overflow-y-auto pr-1">
        {draft.items.map((item, i) => (
          <li key={i} className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs">
            <span className="size-1.5 shrink-0 rounded-full bg-brand" />
            {item}
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-end gap-2">
        {onOpenExisting && (
          <Button className="mr-auto" onClick={onOpenExisting}>
            Stattdessen vorhandene Checkliste öffnen
          </Button>
        )}
        <Button onClick={onBack}>Zurück</Button>
        <Button variant="primary" onClick={onAccept}>
          Übernehmen
        </Button>
      </div>
    </div>
  )
}
