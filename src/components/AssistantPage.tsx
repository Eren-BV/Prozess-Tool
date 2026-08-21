import { useState } from 'react'
import clsx from 'clsx'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { answerQuestion, ASSISTANT_EXAMPLES } from '../lib/ai/assistant'
import type { AssistantAnswer } from '../lib/ai/assistant'
import { generateBriefing } from '../lib/ai/briefing'
import type { BriefingTone } from '../lib/ai/briefing'
import { formatDateTime } from '../lib/format'
import { MicButton } from './MicButton'
import { Badge, Button, Card, Input } from './ui'

const TONE_STYLE: Record<BriefingTone, string> = {
  kritisch: 'border-l-red-500 bg-red-500/[0.04]',
  hinweis: 'border-l-amber-500 bg-amber-500/[0.04]',
  neutral: 'border-l-line-soft',
}

const TONE_BADGE: Record<BriefingTone, string> = {
  kritisch: 'bg-red-500/15 text-red-600 dark:text-red-300',
  hinweis: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  neutral: 'bg-surface-3 text-ink-faint',
}

interface ChatEntry {
  id: string
  question: string
  answer: AssistantAnswer
}

/**
 * KI-Unternehmensassistent + Managementbriefing (Konzept "KI-Unternehmensassistent",
 * "Managementbriefing"). Regelbasiert wie der übrige KI-Teil - siehe lib/ai/assistant.ts
 * und lib/ai/briefing.ts für den dokumentierten Austauschpunkt zu einer echten Modellanbindung.
 */
export function AssistantPage() {
  const store = useAppStore()
  const { can } = usePermissions()
  const currentUser = store.data.users.find((u) => u.id === store.data.currentUserId)
  const [question, setQuestion] = useState('')
  const [chat, setChat] = useState<ChatEntry[]>([])
  // Erzwingt beim Klick auf "Neu erstellen" ein Re-Render, weil das Briefing Tage-bis-Fälligkeit
  // aus der aktuellen Uhrzeit ableitet, nicht nur aus den Daten selbst - ohne Memoisierung ist
  // jede Berechnung ohnehin frisch, der Klick macht das nur für die Person sichtbar/bewusst.
  const [, forceRefresh] = useState(0)
  const briefing = generateBriefing(store.data, currentUser, can)

  const ask = (text: string) => {
    const clean = text.trim()
    if (!clean) return
    const answer = answerQuestion(clean, { data: store.data, currentUser, can })
    setChat((prev) => [...prev, { id: `${Date.now()}`, question: clean, answer }])
    setQuestion('')
  }

  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">KI-Assistent</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Managementbriefing und Fragen zu echten Unternehmensdaten - regelbasiert, ohne Server und ohne
          externen Schlüssel.
        </p>
      </header>

      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-wide text-ink-faint uppercase">Tagesbriefing</h2>
          <Button className="px-2.5 py-1.5 text-xs" onClick={() => forceRefresh((n) => n + 1)}>
            Neu erstellen
          </Button>
        </div>
        <Card>
          <p className="text-sm font-medium text-ink">{briefing.headline}</p>
          <p className="mt-1 text-[11px] text-ink-faint">Stand {formatDateTime(briefing.generatedAt)}</p>

          <div className="mt-4 space-y-3">
            {briefing.sections.map((section) => (
              <div key={section.title} className={clsx('rounded-lg border-l-4 bg-surface-2 px-3 py-2.5 text-xs', TONE_STYLE[section.tone])}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="font-medium text-ink">{section.title}</p>
                  <Badge className={TONE_BADGE[section.tone]}>{section.tone === 'kritisch' ? 'Kritisch' : section.tone === 'hinweis' ? 'Hinweis' : 'Neutral'}</Badge>
                </div>
                <ul className="space-y-1 text-ink-soft">
                  {section.items.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-faint uppercase">Fragen an die echten Unternehmensdaten</h2>

        {chat.length === 0 ? (
          <div className="mb-4 flex flex-wrap gap-1.5">
            {ASSISTANT_EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => ask(example)}
                className="rounded-md bg-surface-3 px-2.5 py-1 text-xs text-ink-soft transition hover:bg-line hover:text-ink"
              >
                {example}
              </button>
            ))}
          </div>
        ) : (
          <div className="mb-4 space-y-3">
            {chat.map((entry) => (
              <Card key={entry.id}>
                <p className="text-xs font-medium text-ink-faint">{entry.question}</p>
                <p className="mt-1.5 text-sm text-ink">{entry.answer.answer}</p>
                {entry.answer.details.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-line-soft pt-2 text-xs text-ink-soft">
                    {entry.answer.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}
          </div>
        )}

        <div className="relative flex gap-2">
          <div className="relative flex-1">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ask(question)}
              placeholder="z.B. Wie viele Aufgaben sind überfällig?"
              className="pr-9"
            />
            <MicButton onResult={(t) => setQuestion((prev) => (prev ? `${prev} ${t}` : t))} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink" />
          </div>
          <Button variant="primary" onClick={() => ask(question)} disabled={!question.trim()} className="shrink-0">
            Fragen
          </Button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
          Der Assistent arbeitet regelbasiert im Browser - erkennt Stichwörter und beantwortet sie mit echten
          Auswertungen, kein freies Sprachverständnis.
        </p>
      </section>
    </div>
  )
}
