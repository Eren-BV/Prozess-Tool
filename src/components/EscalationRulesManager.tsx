import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { ESCALATION_STAGE_LABEL, ESCALATION_STAGE_ORDER } from '../lib/escalation'
import { Button, Card, Input } from './ui'

/**
 * Konfiguration der Eskalationsregeln (Konzept "Eskalationsregeln"). Zwei Kategorien -
 * Termin-Eskalation (Fälligkeit überschritten) und Zeit-Eskalation (Soll-Zeit überschritten,
 * ggf. wiederholt) - jede mit eigener Stufenlogik Mitarbeiter → Projektleiter → Geschäftsführer.
 */
export function EscalationRulesManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const rules = store.data.escalationRules

  return (
    <fieldset disabled={!can.benutzerverwaltung} className="space-y-4 disabled:opacity-70">
      {rules.map((rule) => (
        <Card key={rule.id}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">{rule.name}</h3>
              <p className="text-[11px] text-ink-faint">{rule.category === 'termin' ? 'Termin-Eskalation' : 'Zeit-Eskalation'}</p>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-ink-soft">
              <input
                type="checkbox"
                checked={rule.active}
                onChange={(e) => store.updateEscalationRule(rule.id, { active: e.target.checked })}
                className="size-3.5 accent-teal-400"
              />
              Aktiv
            </label>
          </div>

          {rule.category === 'termin' && rule.terminStages && (
            <div className="space-y-2">
              <p className="text-[11px] text-ink-faint">Ab wie vielen Tagen nach Fälligkeit eskaliert wird - stufenweise statt sofort ganz oben.</p>
              {ESCALATION_STAGE_ORDER.map((stage) => {
                const entry = rule.terminStages!.find((s) => s.stage === stage)
                return (
                  <div key={stage} className="flex items-center gap-2 text-xs">
                    <span className="w-32 shrink-0 text-ink-soft">{ESCALATION_STAGE_LABEL[stage]}</span>
                    <span className="text-ink-faint">ab</span>
                    <Input
                      type="number"
                      min={0}
                      value={entry?.afterDays ?? ''}
                      onChange={(e) => {
                        const afterDays = Number(e.target.value)
                        const stages = rule.terminStages!.some((s) => s.stage === stage)
                          ? rule.terminStages!.map((s) => (s.stage === stage ? { ...s, afterDays } : s))
                          : [...rule.terminStages!, { stage, afterDays }]
                        store.updateEscalationRule(rule.id, { terminStages: stages })
                      }}
                      className="w-16 py-1"
                    />
                    <span className="text-ink-faint">Tag(en) überfällig</span>
                  </div>
                )
              })}
            </div>
          )}

          {rule.category === 'zeit' && (
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="w-56 shrink-0 text-ink-soft">Eskaliert ab Soll-Zeit-Überschreitung von</span>
                <Input
                  type="number"
                  min={0}
                  value={rule.zeitSchwellePercent ?? ''}
                  onChange={(e) => store.updateEscalationRule(rule.id, { zeitSchwellePercent: Number(e.target.value) })}
                  className="w-16 py-1"
                />
                <span className="text-ink-faint">%</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-56 shrink-0 text-ink-soft">Eskaliert an die Geschäftsführung ab</span>
                <Input
                  type="number"
                  min={2}
                  value={rule.wiederholungenSchwelle ?? ''}
                  onChange={(e) => store.updateEscalationRule(rule.id, { wiederholungenSchwelle: Number(e.target.value) })}
                  className="w-16 py-1"
                />
                <span className="text-ink-faint">wiederholten Überschreitungen derselben Person</span>
              </div>
            </div>
          )}
        </Card>
      ))}

      {can.benutzerverwaltung && (
        <Button
          onClick={() =>
            store.addEscalationRule({
              category: 'termin',
              name: 'Neue Regel',
              active: false,
              terminStages: ESCALATION_STAGE_ORDER.map((stage, i) => ({ stage, afterDays: i * 3 })),
            })
          }
        >
          Weitere Regel hinzufügen
        </Button>
      )}
    </fieldset>
  )
}
