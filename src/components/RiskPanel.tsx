import { useState } from 'react'
import type { Risk, RiskLevel, RiskStatus, Role } from '../types/process'
import { RISK_LEVEL_LABEL, RISK_LEVEL_ORDER, RISK_SCORE_COLOR, RISK_STATUS_LABEL, riskScore } from '../lib/risk'
import { Badge, Button, Field, Input, Select, Textarea } from './ui'

/**
 * Einfaches Risiko-Register (Konzept "Risikomanagement") - wird sowohl an einer Prozessvorlage
 * (grundsätzliches Prozessrisiko) als auch an einem Projekt (konkretes Projektrisiko) verwendet.
 */
export function RiskPanel({
  risks,
  roles,
  readOnly,
  onAdd,
  onUpdate,
  onDelete,
}: {
  risks: Risk[]
  roles: Role[]
  readOnly: boolean
  onAdd: (risk: Omit<Risk, 'id' | 'createdAt' | 'updatedAt'>) => void
  onUpdate: (riskId: string, patch: Partial<Risk>) => void
  onDelete: (riskId: string) => void
}) {
  const [title, setTitle] = useState('')

  const add = () => {
    const clean = title.trim()
    if (!clean) return
    onAdd({ title: clean, probability: 'mittel', impact: 'mittel', status: 'offen' })
    setTitle('')
  }

  const sorted = [...risks].sort((a, b) => riskScore(b) - riskScore(a))

  return (
    <div className="space-y-3">
      {!readOnly && (
        <div className="flex gap-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="Neues Risiko, z.B. Lieferengpass Material"
            className="py-1.5 text-xs"
          />
          <Button variant="primary" onClick={add} disabled={!title.trim()} className="shrink-0 px-2.5 py-1.5 text-xs">
            Hinzufügen
          </Button>
        </div>
      )}

      {sorted.length === 0 ? (
        <p className="text-xs text-ink-faint">Keine Risiken erfasst.</p>
      ) : (
        <div className="space-y-2">
          {sorted.map((risk) => (
            <RiskRow
              key={risk.id}
              risk={risk}
              roles={roles}
              readOnly={readOnly}
              onUpdate={(patch) => onUpdate(risk.id, patch)}
              onDelete={() => onDelete(risk.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function RiskRow({
  risk,
  roles,
  readOnly,
  onUpdate,
  onDelete,
}: {
  risk: Risk
  roles: Role[]
  readOnly: boolean
  onUpdate: (patch: Partial<Risk>) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const score = riskScore(risk)

  return (
    <div className="rounded-lg border border-line bg-surface-2 p-2.5 text-xs">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 truncate text-left font-medium text-ink">
          {risk.title}
        </button>
        <Badge className={RISK_SCORE_COLOR(score)}>Score {score}</Badge>
        <Badge className="bg-surface-3 text-ink-faint">{RISK_STATUS_LABEL[risk.status]}</Badge>
      </div>

      {open && (
        <fieldset disabled={readOnly} className="mt-2.5 space-y-2 border-t border-line-soft pt-2.5 disabled:opacity-70">
          <Field label="Titel">
            <Input value={risk.title} onChange={(e) => onUpdate({ title: e.target.value })} className="py-1.5 text-xs" />
          </Field>
          <Field label="Beschreibung">
            <Textarea
              rows={2}
              value={risk.description ?? ''}
              onChange={(e) => onUpdate({ description: e.target.value || undefined })}
              className="py-1.5 text-xs"
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Wahrscheinlichkeit">
              <Select value={risk.probability} onChange={(e) => onUpdate({ probability: e.target.value as RiskLevel })} className="py-1 text-xs">
                {RISK_LEVEL_ORDER.map((l) => (
                  <option key={l} value={l}>{RISK_LEVEL_LABEL[l]}</option>
                ))}
              </Select>
            </Field>
            <Field label="Auswirkung">
              <Select value={risk.impact} onChange={(e) => onUpdate({ impact: e.target.value as RiskLevel })} className="py-1 text-xs">
                {RISK_LEVEL_ORDER.map((l) => (
                  <option key={l} value={l}>{RISK_LEVEL_LABEL[l]}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Verantwortlich">
              <Select value={risk.responsibleRoleId ?? ''} onChange={(e) => onUpdate({ responsibleRoleId: e.target.value || undefined })} className="py-1 text-xs">
                <option value="">— keine —</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={risk.status} onChange={(e) => onUpdate({ status: e.target.value as RiskStatus })} className="py-1 text-xs">
                {(Object.keys(RISK_STATUS_LABEL) as RiskStatus[]).map((s) => (
                  <option key={s} value={s}>{RISK_STATUS_LABEL[s]}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Gegenmaßnahme">
            <Textarea
              rows={2}
              value={risk.mitigation ?? ''}
              onChange={(e) => onUpdate({ mitigation: e.target.value || undefined })}
              placeholder="Was wird getan, um das Risiko zu verringern?"
              className="py-1.5 text-xs"
            />
          </Field>
          <Field label="Frühwarnindikator">
            <Input
              value={risk.earlyWarningIndicator ?? ''}
              onChange={(e) => onUpdate({ earlyWarningIndicator: e.target.value || undefined })}
              placeholder="Woran erkennt man, dass sich das Risiko konkretisiert?"
              className="py-1.5 text-xs"
            />
          </Field>
          {!readOnly && (
            <button type="button" onClick={onDelete} className="text-[11px] text-ink-faint transition hover:text-red-600 dark:hover:text-red-400">
              Risiko löschen
            </button>
          )}
        </fieldset>
      )}
    </div>
  )
}
