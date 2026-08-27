import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { AutomationRuleCard } from './AutomationRulesManager'
import { Button } from './ui'

/**
 * Projektstatus-Regeln (Konzept "Projektstatus-Abhängigkeiten"): bewusst keine eigene, parallele
 * Datenstruktur - eine gefilterte, geschäftsfreundlich beschriftete Sicht auf dieselben
 * Automatisierungsregeln (Rollen & Benutzer → Automatisierung), nur Regeln mit Auslöser
 * "Schritt abgeschlossen" und mindestens einer "Projektstatus setzen"-Aktion.
 */
export function ProjectStatusRulesManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const rules = store.data.automationRules.filter(
    (r) => r.trigger === 'schritt_abgeschlossen' && r.actions.some((a) => a.kind === 'projekt_status_setzen'),
  )

  return (
    <fieldset disabled={!can.benutzerverwaltung} className="space-y-4 disabled:opacity-70">
      <p className="text-xs leading-relaxed text-ink-soft">
        Beispiel: wenn der Schritt „Schlussrechnung bezahlt" abgeschlossen wird, Projektstatus auf „Abgeschlossen"
        setzen. Umfangreichere Regeln (weitere Bedingungen/Aktionen, andere Auslöser) sind weiterhin unter Rollen &amp;
        Benutzer → Automatisierung sichtbar - hier steht dieselbe Regelliste, nur auf diesen Anwendungsfall gefiltert.
      </p>

      {rules.length === 0 ? (
        <p className="text-xs text-ink-faint">Noch keine Projektstatus-Regel angelegt.</p>
      ) : (
        rules.map((rule) => <AutomationRuleCard key={rule.id} rule={rule} />)
      )}

      {can.benutzerverwaltung && (
        <Button
          onClick={() =>
            store.addAutomationRule({
              name: 'Neue Projektstatus-Regel',
              active: true,
              trigger: 'schritt_abgeschlossen',
              conditions: [],
              actions: [{ kind: 'projekt_status_setzen' }],
            })
          }
        >
          Weitere Regel hinzufügen
        </Button>
      )}
    </fieldset>
  )
}
