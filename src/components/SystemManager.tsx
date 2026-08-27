import { useState } from 'react'
import type { System, SystemKind } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { Button, Card, Field, Input, Select, SectionTitle } from './ui'

const KIND_LABEL: Record<SystemKind, string> = {
  mail: 'E-Mail (SMTP)',
  api: 'API',
  sonstiges: 'Sonstiges',
}

/**
 * Systeme-Verwaltung (Konzept "Systeme verwalten"): zentrale Liste der im Betrieb genutzten
 * Systeme mit typspezifischen Einstellungen. Die KI bezieht sich bei der Prozesserstellung
 * bevorzugt auf diese hinterlegten Systeme (siehe `lib/ai/generator.ts`), die manuelle
 * Bearbeitung schlägt sie als Autocomplete vor (`Inspector.tsx`/`TextView.tsx`).
 */
export function SystemManager() {
  const store = useAppStore()
  const { can } = usePermissions()
  const [name, setName] = useState('')

  const usageOf = (system: System) =>
    store.data.templates.reduce((sum, t) => sum + t.nodes.filter((n) => n.system === system.name).length, 0)

  const add = () => {
    const clean = name.trim()
    if (!clean) return
    store.addSystem(clean)
    setName('')
  }

  return (
    <div>
      <p className="mb-4 text-sm text-ink-soft">
        Diese Systeme stehen bei der manuellen Prozessbearbeitung als Vorschlag zur Verfügung und sind die
        einzige Grundlage, auf die sich die KI bei der Prozesserstellung bezieht.
      </p>

      {can.benutzerverwaltung && (
        <Card className="mb-6">
          <SectionTitle>Neues System</SectionTitle>
          <div className="flex gap-2">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="z.B. Outlook"
            />
            <Button variant="primary" onClick={add} disabled={!name.trim()} className="shrink-0">
              Hinzufügen
            </Button>
          </div>
        </Card>
      )}

      {store.data.systems.length === 0 ? (
        <p className="text-sm text-ink-faint">
          Noch keine Systeme hinterlegt - die KI greift bis dahin auf eine allgemeine Wissensbasis zurück.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {store.data.systems.map((system) => (
            <SystemCard key={system.id} system={system} usage={usageOf(system)} />
          ))}
        </div>
      )}
    </div>
  )
}

function SystemCard({ system, usage }: { system: System; usage: number }) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [confirming, setConfirming] = useState(false)
  const settings = system.settings ?? {}

  const updateSettings = (patch: Partial<NonNullable<System['settings']>>) =>
    store.updateSystem(system.id, { settings: { ...settings, ...patch } })

  return (
    <Card>
      <fieldset disabled={!can.benutzerverwaltung} className="disabled:opacity-70">
        <div className="mb-3 flex items-center gap-2.5">
          <input
            value={system.name}
            onChange={(e) => store.updateSystem(system.id, { name: e.target.value })}
            className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus:text-brand disabled:cursor-not-allowed"
          />
          <span className="shrink-0 text-[11px] text-ink-faint">{usage}×</span>
        </div>

        <div className="space-y-2.5">
          <Field label="Art">
            <Select
              value={system.kind}
              onChange={(e) => store.updateSystem(system.id, { kind: e.target.value as SystemKind })}
              className="py-1.5 text-xs"
            >
              {(['mail', 'api', 'sonstiges'] as SystemKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </Field>

          {system.kind === 'mail' && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Host">
                  <Input
                    value={settings.host ?? ''}
                    onChange={(e) => updateSettings({ host: e.target.value || undefined })}
                    placeholder="smtp.example.com"
                    className="py-1.5 text-xs"
                  />
                </Field>
                <Field label="Port">
                  <Input
                    value={settings.port ?? ''}
                    onChange={(e) => updateSettings({ port: e.target.value || undefined })}
                    placeholder="587"
                    className="py-1.5 text-xs"
                  />
                </Field>
              </div>
              <Field label="Benutzername">
                <Input
                  value={settings.username ?? ''}
                  onChange={(e) => updateSettings({ username: e.target.value || undefined })}
                  className="py-1.5 text-xs"
                />
              </Field>
              <Field label="Passwort">
                <Input
                  type="password"
                  value={settings.password ?? ''}
                  onChange={(e) => updateSettings({ password: e.target.value || undefined })}
                  className="py-1.5 text-xs"
                />
              </Field>
            </>
          )}

          {system.kind === 'api' && (
            <>
              <Field label="API-Endpunkt">
                <Input
                  value={settings.apiEndpoint ?? ''}
                  onChange={(e) => updateSettings({ apiEndpoint: e.target.value || undefined })}
                  placeholder="https://api.example.com"
                  className="py-1.5 text-xs"
                />
              </Field>
              <Field label="API-Key">
                <Input
                  type="password"
                  value={settings.apiKey ?? ''}
                  onChange={(e) => updateSettings({ apiKey: e.target.value || undefined })}
                  className="py-1.5 text-xs"
                />
              </Field>
            </>
          )}

          <div>
            <span className="mb-1 block text-xs font-medium tracking-wide text-ink-faint uppercase">Verwendet in</span>
            {usage === 0 ? (
              <p className="text-xs text-ink-faint">Noch in keinem Baustein ausgewählt.</p>
            ) : (
              <p className="text-xs text-ink-soft">{usage} Baustein(e) über alle Prozesse.</p>
            )}
          </div>
        </div>
      </fieldset>

      {can.endgueltigLoeschen && can.benutzerverwaltung && (
        <div className="mt-3 border-t border-line-soft pt-2.5">
          {confirming ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-ink-soft">
                {usage > 0 ? `In ${usage} Bausteinen ausgewählt. Wirklich löschen?` : 'Wirklich löschen?'}
              </span>
              <div className="flex shrink-0 gap-1.5">
                <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                  Nein
                </Button>
                <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => store.deleteSystem(system.id)}>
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
              System löschen
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
