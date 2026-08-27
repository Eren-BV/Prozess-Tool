import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { ACTION_KIND_LABEL, CONDITION_FIELD_LABEL, TRIGGER_LABEL } from '../lib/automation'
import { PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { INSTANCE_STATUS_LABEL } from './ProjectDetail'
import type {
  AutomationAction,
  AutomationActionKind,
  AutomationCondition,
  AutomationConditionField,
  AutomationRule,
  AutomationTriggerKind,
  InstanceStatus,
} from '../types/process'
import { Button, Card, Input, Select } from './ui'

const TRIGGER_ORDER: AutomationTriggerKind[] = ['schritt_abgeschlossen', 'schritt_ueberfaellig', 'prozess_gestartet']
const CONDITION_FIELD_ORDER: AutomationConditionField[] = ['rolle', 'prioritaet', 'vorlage', 'schritt']
const ACTION_KIND_ORDER: AutomationActionKind[] = ['benachrichtigen', 'prioritaet_setzen', 'aktivitaet_eintragen', 'projekt_status_setzen']

/**
 * Wenn-Dann-Regelwerk (Konzept "Wenn-Dann-Regelwerk"): frei kombinierbare Trigger, Bedingungen
 * und Aktionen im Jira-Stil - baut auf den festen Eskalationsstufen auf, statt sie zu ersetzen.
 */
export function AutomationRulesManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const rules = store.data.automationRules

  return (
    <fieldset disabled={!can.benutzerverwaltung} className="space-y-4 disabled:opacity-70">
      <p className="text-xs leading-relaxed text-ink-soft">
        Wenn ein Ereignis eintritt und alle Bedingungen einer Regel zutreffen, laufen alle ihre Aktionen. Ergänzt die
        festen Eskalationsstufen (Konzept „Eskalationsregeln") um frei zusammenstellbare Automatisierung.
      </p>

      {rules.length === 0 ? (
        <p className="text-xs text-ink-faint">Noch keine Regeln angelegt.</p>
      ) : (
        rules.map((rule) => <AutomationRuleCard key={rule.id} rule={rule} />)
      )}

      {can.benutzerverwaltung && (
        <Button
          onClick={() =>
            store.addAutomationRule({
              name: 'Neue Regel',
              active: false,
              trigger: 'schritt_abgeschlossen',
              conditions: [],
              actions: [],
            })
          }
        >
          Weitere Regel hinzufügen
        </Button>
      )}
    </fieldset>
  )
}

export function AutomationRuleCard({ rule }: { rule: AutomationRule }) {
  const store = useAppStore()

  const updateCondition = (index: number, patch: Partial<AutomationCondition>) => {
    store.updateAutomationRule(rule.id, {
      conditions: rule.conditions.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    })
  }
  const addCondition = () => {
    store.updateAutomationRule(rule.id, {
      conditions: [...rule.conditions, { field: 'rolle', ...defaultConditionValue('rolle', store.data) }],
    })
  }
  const removeCondition = (index: number) => {
    store.updateAutomationRule(rule.id, { conditions: rule.conditions.filter((_, i) => i !== index) })
  }
  const updateAction = (index: number, patch: Partial<AutomationAction>) => {
    store.updateAutomationRule(rule.id, {
      actions: rule.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    })
  }
  const addAction = () => {
    store.updateAutomationRule(rule.id, { actions: [...rule.actions, { kind: 'benachrichtigen' }] })
  }
  const removeAction = (index: number) => {
    store.updateAutomationRule(rule.id, { actions: rule.actions.filter((_, i) => i !== index) })
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <input
          value={rule.name}
          onChange={(e) => store.updateAutomationRule(rule.id, { name: e.target.value })}
          className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand"
        />
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-ink-soft">
          <input
            type="checkbox"
            checked={rule.active}
            onChange={(e) => store.updateAutomationRule(rule.id, { active: e.target.checked })}
            className="size-3.5 accent-teal-400"
          />
          Aktiv
        </label>
        <button
          type="button"
          onClick={() => store.deleteAutomationRule(rule.id)}
          className="shrink-0 text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
        >
          Löschen
        </button>
      </div>

      <div className="space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0 text-ink-faint">Wenn</span>
          <Select
            value={rule.trigger}
            onChange={(e) => store.updateAutomationRule(rule.id, { trigger: e.target.value as AutomationTriggerKind })}
            className="flex-1 py-1"
          >
            {TRIGGER_ORDER.map((t) => (
              <option key={t} value={t}>{TRIGGER_LABEL[t]}</option>
            ))}
          </Select>
        </div>

        {rule.conditions.map((condition, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-16 shrink-0" />
            <Select
              value={condition.field}
              onChange={(e) => {
                const field = e.target.value as AutomationConditionField
                updateCondition(i, { field, ...defaultConditionValue(field, store.data) })
              }}
              className="w-44 shrink-0 py-1"
            >
              {CONDITION_FIELD_ORDER.map((f) => (
                <option key={f} value={f}>{CONDITION_FIELD_LABEL[f]}</option>
              ))}
            </Select>
            <ConditionValueSelect condition={condition} onChange={(patch) => updateCondition(i, patch)} />
            <button type="button" onClick={() => removeCondition(i)} className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400">✕</button>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0" />
          <button type="button" onClick={addCondition} className="text-[11px] text-brand hover:underline">
            + Bedingung
          </button>
        </div>

        {rule.actions.map((action, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-ink-faint">{i === 0 ? 'Dann' : ''}</span>
            <Select
              value={action.kind}
              onChange={(e) => updateAction(i, { kind: e.target.value as AutomationActionKind })}
              className="w-44 shrink-0 py-1"
            >
              {ACTION_KIND_ORDER.map((k) => (
                <option key={k} value={k}>{ACTION_KIND_LABEL[k]}</option>
              ))}
            </Select>
            <ActionFields action={action} onChange={(patch) => updateAction(i, patch)} />
            <button type="button" onClick={() => removeAction(i)} className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400">✕</button>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <span className="w-16 shrink-0" />
          <button type="button" onClick={addAction} className="text-[11px] text-brand hover:underline">
            + Aktion
          </button>
        </div>
      </div>
    </Card>
  )
}

function defaultConditionValue(
  field: AutomationConditionField,
  data: ReturnType<typeof useAppStore>['data'],
): { value: string; templateId?: string } {
  if (field === 'rolle') return { value: data.roles[0]?.id ?? '', templateId: undefined }
  if (field === 'prioritaet') return { value: 'hoch', templateId: undefined }
  if (field === 'schritt') {
    const template = data.templates[0]
    const node = template?.nodes.find((n) => n.kind !== 'start' && n.kind !== 'ende')
    return { value: node?.id ?? '', templateId: node ? template?.id : undefined }
  }
  return { value: data.templates[0]?.id ?? '', templateId: undefined }
}

function ConditionValueSelect({ condition, onChange }: { condition: AutomationCondition; onChange: (patch: Partial<AutomationCondition>) => void }) {
  const store = useAppStore()
  if (condition.field === 'rolle') {
    return (
      <Select value={condition.value} onChange={(e) => onChange({ value: e.target.value })} className="flex-1 py-1">
        {store.data.roles.map((r) => (
          <option key={r.id} value={r.id}>{r.name}</option>
        ))}
      </Select>
    )
  }
  if (condition.field === 'prioritaet') {
    return (
      <Select value={condition.value} onChange={(e) => onChange({ value: e.target.value })} className="flex-1 py-1">
        {PRIORITY_ORDER.map((p) => (
          <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
        ))}
      </Select>
    )
  }
  if (condition.field === 'schritt') {
    const encoded = condition.templateId && condition.value ? `${condition.templateId}::${condition.value}` : ''
    return (
      <Select
        value={encoded}
        onChange={(e) => {
          const [templateId, nodeId] = e.target.value.split('::')
          onChange({ value: nodeId ?? '', templateId: templateId || undefined })
        }}
        className="flex-1 py-1"
      >
        {store.data.templates.map((t) => (
          <optgroup key={t.id} label={t.name}>
            {t.nodes
              .filter((n) => n.kind !== 'start' && n.kind !== 'ende')
              .map((n) => (
                <option key={n.id} value={`${t.id}::${n.id}`}>{n.name}</option>
              ))}
          </optgroup>
        ))}
      </Select>
    )
  }
  return (
    <Select value={condition.value} onChange={(e) => onChange({ value: e.target.value })} className="flex-1 py-1">
      {store.data.templates.map((t) => (
        <option key={t.id} value={t.id}>{t.name}</option>
      ))}
    </Select>
  )
}

function ActionFields({ action, onChange }: { action: AutomationAction; onChange: (patch: Partial<AutomationAction>) => void }) {
  const store = useAppStore()
  if (action.kind === 'benachrichtigen') {
    return (
      <>
        <Select value={action.roleId ?? ''} onChange={(e) => onChange({ roleId: e.target.value || undefined })} className="w-40 shrink-0 py-1">
          <option value="">— Rolle wählen —</option>
          {store.data.roles.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </Select>
        <Input value={action.text ?? ''} onChange={(e) => onChange({ text: e.target.value || undefined })} placeholder="Meldungstext (optional)" className="flex-1 py-1" />
      </>
    )
  }
  if (action.kind === 'prioritaet_setzen') {
    return (
      <Select value={action.priority ?? ''} onChange={(e) => onChange({ priority: e.target.value as AutomationAction['priority'] })} className="flex-1 py-1">
        <option value="">— Priorität wählen —</option>
        {PRIORITY_ORDER.map((p) => (
          <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
        ))}
      </Select>
    )
  }
  if (action.kind === 'projekt_status_setzen') {
    return (
      <Select
        value={action.projectStatus ?? ''}
        onChange={(e) => onChange({ projectStatus: (e.target.value || undefined) as InstanceStatus | undefined })}
        className="flex-1 py-1"
      >
        <option value="">— Status wählen —</option>
        {(Object.keys(INSTANCE_STATUS_LABEL) as InstanceStatus[]).map((s) => (
          <option key={s} value={s}>{INSTANCE_STATUS_LABEL[s]}</option>
        ))}
      </Select>
    )
  }
  return (
    <Input value={action.text ?? ''} onChange={(e) => onChange({ text: e.target.value || undefined })} placeholder="Eintrag für die Projektakte" className="flex-1 py-1" />
  )
}
