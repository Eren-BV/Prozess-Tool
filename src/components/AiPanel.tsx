import { useState } from 'react'
import clsx from 'clsx'
import type { ProcessTemplate } from '../types/process'
import { SCOPE_HINT, SCOPE_LABEL, analyzeFreeText, analyzeProcess } from '../lib/ai/copilot'
import type { AnalysisScope, Finding } from '../lib/ai/copilot'
import { useAppStore } from '../hooks/useAppStore'
import { autoLayout } from '../lib/layout'
import { Button, Input } from './ui'

const SCOPES: AnalysisScope[] = ['verbessern', 'luecken', 'verantwortlichkeiten', 'automatisierung']

const SEVERITY_STYLE = {
  fehler: 'border-l-red-500 dark:border-l-red-400',
  hinweis: 'border-l-amber-500 dark:border-l-amber-400',
  idee: 'border-l-brand',
} as const

/**
 * Co-Pilot im Editor (Konzept §13).
 *
 * Der Assistent ändert nichts von sich aus: jeder Befund bleibt ein Vorschlag, den der
 * Nutzer einzeln übernimmt. Angewendete Vorschläge verschwinden aus der Liste, damit
 * sichtbar bleibt, was noch offen ist.
 */
export function AiPanel({
  template,
  onFocusNode,
}: {
  template: ProcessTemplate
  onFocusNode: (id: string) => void
}) {
  const store = useAppStore()
  // `null` deckt sowohl "noch nichts geprüft" als auch "zuletzt per Freitext geprüft" ab -
  // in beiden Fällen soll keiner der vier festen Buttons als aktiv markiert sein.
  const [activeScope, setActiveScope] = useState<AnalysisScope | null>(null)
  const [findings, setFindings] = useState<Finding[] | null>(null)
  const [applied, setApplied] = useState<string[]>([])
  const [question, setQuestion] = useState('')

  const run = (next: AnalysisScope) => {
    setActiveScope(next)
    setFindings(analyzeProcess(template, store.data.roles, next))
    setApplied([])
  }

  const runFreeText = () => {
    const clean = question.trim()
    if (!clean) return
    setActiveScope(null)
    setFindings(analyzeFreeText(template, store.data.roles, clean))
    setApplied([])
  }

  const apply = (finding: Finding) => {
    if (!finding.apply) return
    const updated = finding.apply(template)
    // Ergänzte Knoten haben noch keine sinnvolle Position - Layout neu rechnen.
    const needsLayout = updated.nodes.length !== template.nodes.length
    store.replaceGraph(template.id, needsLayout ? autoLayout(updated) : updated.nodes, updated.edges)
    setApplied((prev) => [...prev, finding.id])
  }

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line px-4 py-3">
        <p className="text-sm font-semibold">Prozess-Co-Pilot</p>
        <p className="mt-0.5 text-xs text-ink-faint">
          Prüft den Ablauf und macht Vorschläge. Übernommen wird nur, was Sie bestätigen.
        </p>
      </header>

      <div className="border-b border-line p-3">
        <div className="flex gap-2">
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runFreeText()}
            placeholder="Eigene Frage, z.B. Was fehlt hier noch?"
            className="text-xs"
          />
          <Button variant="primary" className="shrink-0 px-2.5 text-xs" disabled={!question.trim()} onClick={runFreeText}>
            Fragen
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 border-b border-line p-3">
        {SCOPES.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => run(item)}
            className={clsx(
              'rounded-lg border px-3 py-2 text-left text-xs transition',
              activeScope === item && findings
                ? 'border-brand bg-brand/10 text-ink'
                : 'border-line bg-surface-2 text-ink-soft hover:border-line-soft hover:text-ink',
            )}
          >
            <span className="block font-medium">{SCOPE_LABEL[item]}</span>
            <span className="mt-0.5 block text-[11px] text-ink-faint">{SCOPE_HINT[item]}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {findings === null ? (
          <p className="px-1 py-8 text-center text-xs text-ink-faint">
            Wählen Sie oben eine Prüfung aus.
          </p>
        ) : findings.filter((f) => !applied.includes(f.id)).length === 0 ? (
          <p className="px-1 py-8 text-center text-xs text-ink-faint">
            Alle Vorschläge aus dieser Prüfung sind übernommen.
          </p>
        ) : (
          <ul className="space-y-2">
            {findings
              .filter((f) => !applied.includes(f.id))
              .map((finding) => (
                <li
                  key={finding.id}
                  className={clsx(
                    'rounded-lg border border-line border-l-2 bg-surface-2 p-3',
                    SEVERITY_STYLE[finding.severity],
                  )}
                >
                  <p className="text-xs font-semibold text-ink">{finding.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-soft">{finding.detail}</p>
                  <div className="mt-2 flex gap-2">
                    {finding.apply && (
                      <Button variant="primary" className="px-2.5 py-1 text-xs" onClick={() => apply(finding)}>
                        Übernehmen
                      </Button>
                    )}
                    {finding.nodeId && (
                      <Button
                        variant="ghost"
                        className="px-2.5 py-1 text-xs"
                        onClick={() => onFocusNode(finding.nodeId!)}
                      >
                        Schritt zeigen
                      </Button>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        )}
      </div>

      <footer className="border-t border-line px-4 py-2.5">
        <p className="text-[11px] leading-relaxed text-ink-faint">
          Der Assistent arbeitet in dieser Version regelbasiert im Browser — ohne Server und ohne
          externen Schlüssel.
        </p>
      </footer>
    </div>
  )
}
