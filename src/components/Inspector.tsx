import { useRef, useState } from 'react'
import clsx from 'clsx'
import type {
  Attachment,
  CompletionRequirement,
  Duration,
  NodeKind,
  NotifyTrigger,
  ProcessNode,
  ProcessTemplate,
  Role,
} from '../types/process'
import { NODE_KINDS, PALETTE_ORDER } from '../lib/nodeKinds'
import { incomingEdges, outgoingEdges } from '../lib/graph'
import { useAppStore } from '../hooks/useAppStore'
import { createId } from '../lib/id'
import { ATTACHMENT_COLOR, ATTACHMENT_LABEL, ATTACHMENT_SHORT, fileToAttachment, formatFileSize } from '../lib/attachments'
import { PRIORITY_LABEL, PRIORITY_ORDER } from '../lib/priority'
import { MicButton } from './MicButton'
import { Badge, Button, Field, Input, Select, Textarea } from './ui'

const TRIGGER_LABEL: Record<NotifyTrigger, string> = {
  start: 'wenn der Schritt startet',
  abschluss: 'wenn der Schritt fertig ist',
  ueberfaellig: 'wenn der Schritt überfällig ist',
}

/**
 * Detailmaske eines Schrittes. Sie schreibt direkt in dieselbe Vorlage wie die Grafik
 * und die Textansicht - eine Änderung hier ist deshalb sofort überall sichtbar.
 */
export function Inspector({
  template,
  node,
  onClose,
}: {
  template: ProcessTemplate
  node: ProcessNode
  onClose: () => void
}) {
  const store = useAppStore()
  const { roles, systems, qualificationTypes } = store.data
  const update = (patch: Partial<ProcessNode>) => store.updateNode(template.id, node.id, patch)

  const meta = NODE_KINDS[node.kind]
  const predecessors = incomingEdges(template, node.id)
  const successors = outgoingEdges(template, node.id)

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <Badge color={meta.color}>{meta.label}</Badge>
          <p className="mt-1.5 truncate text-sm font-semibold">{node.name}</p>
        </div>
        <Button variant="ghost" className="px-2 py-1" onClick={onClose} title="Schließen">
          ✕
        </Button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <Field label="Name des Schrittes">
          <Input
            value={node.name}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="Kurze eindeutige Bezeichnung"
          />
        </Field>

        <Field label="Baustein">
          <Select value={node.kind} onChange={(e) => update({ kind: e.target.value as NodeKind })}>
            {PALETTE_ORDER.map((kind) => (
              <option key={kind} value={kind}>
                {NODE_KINDS[kind].label}
              </option>
            ))}
          </Select>
        </Field>
        <p className="-mt-2 text-xs text-ink-faint">{meta.hint}</p>

        {node.kind === 'entscheidung' && (
          <Field label="Bedingung" hint="Woran wird die Entscheidung festgemacht?">
            <Textarea
              rows={2}
              value={node.condition ?? ''}
              onChange={(e) => update({ condition: e.target.value })}
              placeholder="z.B. Auftragswert über 50.000 €?"
            />
          </Field>
        )}

        {node.kind === 'warten' && <WaitEditor node={node} onChange={(wait) => update({ wait })} />}

        {node.kind !== 'start' && node.kind !== 'ende' && (
          <>
            <Field label="Verantwortlicher" hint="Bewusst eine Rolle, keine Person.">
              <Select value={node.roleId ?? ''} onChange={(e) => update({ roleId: e.target.value || undefined })}>
                <option value="">— nicht zugewiesen —</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Aufgaben-Priorität" hint="Überschreibt die Prozess-Priorität, wenn gesetzt.">
              <Select value={node.priority ?? ''} onChange={(e) => update({ priority: (e.target.value || undefined) as ProcessNode['priority'] })}>
                <option value="">— von Prozess übernehmen ({PRIORITY_LABEL[template.priority ?? 'normal']}) —</option>
                {PRIORITY_ORDER.map((p) => (
                  <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                ))}
              </Select>
            </Field>

            <Field label="Vertretungsrolle (optional)" hint="Nur wenn abweichend von der Prozess-Vertretung.">
              <Select value={node.deputyRoleId ?? ''} onChange={(e) => update({ deputyRoleId: e.target.value || undefined })}>
                <option value="">— Standard des Prozesses —</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>{role.name}</option>
                ))}
              </Select>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Bereich">
                <Input
                  value={node.area ?? ''}
                  onChange={(e) => update({ area: e.target.value || undefined })}
                  placeholder="z.B. Vertrieb"
                  list="bereiche"
                />
              </Field>
              <Field label="System">
                <Input
                  value={node.system ?? ''}
                  onChange={(e) => update({ system: e.target.value || undefined })}
                  onBlur={(e) => e.target.value && store.addSystem(e.target.value)}
                  placeholder="z.B. CRM"
                  list="systeme"
                />
              </Field>
            </div>
            <datalist id="systeme">
              {systems.map((s) => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
            <datalist id="bereiche">
              {['Vertrieb', 'Einkauf', 'Bauleitung', 'Buchhaltung', 'Personal', 'Projektabwicklung'].map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>

            <Field label="Beschreibung" hint="So formulieren, dass es ohne Rückfrage verständlich ist.">
              <div className="relative">
                <Textarea
                  rows={3}
                  value={node.description ?? ''}
                  onChange={(e) => update({ description: e.target.value || undefined })}
                  placeholder="Was genau ist zu tun?"
                />
                <MicButton onResult={(t) => update({ description: node.description ? `${node.description} ${t}` : t })} className="absolute right-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink" />
              </div>
            </Field>

            <DurationEditor
              label="Soll-Bearbeitungszeit"
              value={node.duration}
              onChange={(duration) => update({ duration })}
              hint="Wie lange jemand aktiv daran arbeitet - Grundlage für die Überfälligkeits-Meldung."
            />

            <DurationEditor
              label="Prozessdauer"
              value={node.processDuration}
              onChange={(processDuration) => update({ processDuration })}
              hint="Kalenderzeit bis zur Antwort (z.B. Behördenbearbeitung) - anders als die aktive Soll-Bearbeitungszeit."
            />

            <Field label="Fixkosten (€)" hint="Zusätzliche Kosten je Durchführung, z.B. Material/Gebühren - kommen zur Zeitkosten (Rolle × Soll-Zeit) hinzu.">
              <Input
                type="number"
                min={0}
                step={1}
                value={node.fixedCost ?? ''}
                onChange={(e) => update({ fixedCost: e.target.value === '' ? undefined : Number(e.target.value) })}
                placeholder="0"
              />
            </Field>

            {qualificationTypes.length > 0 && (
              <Field label="Benötigte Qualifikationen" hint="Warnt beim Zuweisen einer Person ohne (gültigen) Nachweis - blockiert aber nicht.">
                <div className="flex flex-wrap gap-1.5">
                  {qualificationTypes.map((qt) => {
                    const active = (node.requiredQualificationTypeIds ?? []).includes(qt.id)
                    return (
                      <button
                        key={qt.id}
                        type="button"
                        onClick={() => {
                          const current = node.requiredQualificationTypeIds ?? []
                          update({
                            requiredQualificationTypeIds: active
                              ? current.filter((id) => id !== qt.id)
                              : [...current, qt.id],
                          })
                        }}
                        className={clsx(
                          'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium transition',
                          active ? 'bg-brand/15 text-brand' : 'bg-surface-3 text-ink-faint hover:text-ink-soft',
                        )}
                      >
                        {qt.name}
                      </button>
                    )
                  })}
                </div>
              </Field>
            )}

            <ScheduleEditor node={node} onChange={update} />

            <ChecklistEditor
              templateId={template.id}
              node={node}
              onChange={(checklist) => update({ checklist })}
              onUnlink={() => update({ checklistTemplateId: undefined, checklistTemplateVersion: undefined })}
            />

            <CompletionRequirementsEditor
              node={node}
              roles={roles}
              onChange={(completionRequirements) => update({ completionRequirements })}
            />

            <NotifyEditor node={node} roles={roles} onChange={(notify) => update({ notify })} />

            <AttachmentEditor node={node} onChange={(attachments) => update({ attachments })} />
          </>
        )}

        <section>
          <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Vorgänger</p>
          {predecessors.length === 0 ? (
            <p className="text-xs text-ink-faint">Keine — dieser Schritt kann sofort starten.</p>
          ) : (
            <ul className="space-y-1">
              {predecessors.map((edge) => {
                const from = template.nodes.find((n) => n.id === edge.from)
                return (
                  <li
                    key={edge.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate">{from?.name ?? 'Unbekannt'}</span>
                    <button
                      type="button"
                      className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => store.deleteEdge(template.id, edge.id)}
                      title="Verbindung entfernen"
                    >
                      ✕
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section>
          <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Nachfolger</p>
          {successors.length === 0 ? (
            <p className="text-xs text-ink-faint">Keine — der Prozess endet hier.</p>
          ) : (
            <ul className="space-y-1">
              {successors.map((edge) => {
                const to = template.nodes.find((n) => n.id === edge.to)
                return (
                  <li key={edge.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
                    <span className="flex-1 truncate">{to?.name ?? 'Unbekannt'}</span>
                    {node.kind === 'entscheidung' && (
                      <Input
                        value={edge.label ?? ''}
                        onChange={(e) => store.updateEdge(template.id, edge.id, { label: e.target.value })}
                        placeholder="JA"
                        className="w-20 px-2 py-1 text-center text-xs"
                      />
                    )}
                    <button
                      type="button"
                      className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                      onClick={() => store.deleteEdge(template.id, edge.id)}
                      title="Verbindung entfernen"
                    >
                      ✕
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-ink-faint">
            Neue Verbindung: im Bild den blauen Punkt am unteren Rand auf den nächsten Schritt ziehen.
          </p>
        </section>
      </div>

      <footer className="border-t border-line p-3">
        <Button
          variant="danger"
          className="w-full"
          onClick={() => {
            store.deleteNode(template.id, node.id)
            onClose()
          }}
        >
          Schritt löschen
        </Button>
      </footer>
    </div>
  )
}

function DurationEditor({
  label,
  value,
  onChange,
  hint = 'Grundlage für die Überfälligkeits-Meldung.',
}: {
  label: string
  value: Duration | undefined
  onChange: (duration: Duration | undefined) => void
  hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <Input
          type="number"
          min={0}
          value={value?.value ?? ''}
          onChange={(e) => {
            const num = Number(e.target.value)
            if (!e.target.value || num <= 0) return onChange(undefined)
            onChange({ value: num, unit: value?.unit ?? 'min' })
          }}
          placeholder="—"
          className="w-24"
        />
        <Select
          value={value?.unit ?? 'min'}
          onChange={(e) => value && onChange({ ...value, unit: e.target.value as Duration['unit'] })}
          disabled={!value}
        >
          <option value="min">Minuten</option>
          <option value="std">Stunden</option>
          <option value="tage">Tage</option>
          <option value="wochen">Wochen</option>
        </Select>
      </div>
    </Field>
  )
}

function WaitEditor({ node, onChange }: { node: ProcessNode; onChange: (wait: ProcessNode['wait']) => void }) {
  const wait = node.wait ?? { kind: 'ereignis' as const, event: '' }
  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface-2 p-3">
      <Field label="Worauf wird gewartet?">
        <Select
          value={wait.kind}
          onChange={(e) =>
            onChange(
              e.target.value === 'dauer'
                ? { kind: 'dauer', duration: wait.duration ?? { value: 7, unit: 'tage' } }
                : { kind: 'ereignis', event: wait.event ?? '' },
            )
          }
        >
          <option value="ereignis">Auf ein Ereignis</option>
          <option value="dauer">Eine feste Zeit</option>
        </Select>
      </Field>
      {wait.kind === 'ereignis' ? (
        <Field label="Ereignis" hint="Der Schritt bleibt blockiert, bis jemand das Ereignis bestätigt.">
          <Input
            value={wait.event ?? ''}
            onChange={(e) => onChange({ kind: 'ereignis', event: e.target.value })}
            placeholder="z.B. Kundenfreigabe liegt vor"
          />
        </Field>
      ) : (
        <DurationEditor
          label="Wartezeit"
          value={wait.duration}
          onChange={(duration) => onChange({ kind: 'dauer', duration: duration ?? { value: 1, unit: 'tage' } })}
        />
      )}
    </div>
  )
}

/**
 * Rückwärtsplanung (Konzept §10): statt einer Soll-Zeit ab Aktivierung wird hier ein
 * Termin gegen ein Projekt-Datum zurückgerechnet - "Fenster bestellen, 8 Wochen vor
 * Baustart" taucht dadurch auf, lange bevor der normale Ablauf den Schritt erreichen
 * würde. Sichtbar in der Aufgabenliste unter "Vorausschau" (siehe lib/scheduling.ts).
 */
function ScheduleEditor({ node, onChange }: { node: ProcessNode; onChange: (patch: Partial<ProcessNode>) => void }) {
  const active = Boolean(node.scheduleAnchor)

  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface-2 p-3">
      <Field label="Rückwärtsplanung" hint="Löst eine frühzeitige Erinnerung aus, unabhängig vom normalen Ablauf.">
        <Select
          value={node.scheduleAnchor ?? ''}
          onChange={(e) =>
            onChange({
              scheduleAnchor: e.target.value ? (e.target.value as 'projektstart' | 'projektende') : undefined,
              leadTime: e.target.value ? (node.leadTime ?? { value: 1, unit: 'wochen' }) : undefined,
            })
          }
        >
          <option value="">Keine</option>
          <option value="projektstart">Vor dem Projektbeginn</option>
          <option value="projektende">Vor dem Projektende</option>
        </Select>
      </Field>
      {active && (
        <DurationEditor
          label="Vorlaufzeit"
          value={node.leadTime}
          onChange={(leadTime) => onChange({ leadTime: leadTime ?? { value: 1, unit: 'wochen' } })}
          hint="Wie lange vorher spätestens angestoßen werden muss, z.B. 8 Wochen vor Einbau."
        />
      )}
    </div>
  )
}

function ChecklistEditor({
  templateId,
  node,
  onChange,
  onUnlink,
}: {
  templateId: string
  node: ProcessNode
  onChange: (items: ProcessNode['checklist']) => void
  onUnlink: () => void
}) {
  const store = useAppStore()
  const [draft, setDraft] = useState('')
  const [savingAsLibrary, setSavingAsLibrary] = useState(false)
  const [libraryName, setLibraryName] = useState(node.name)

  const add = () => {
    const label = draft.trim()
    if (!label) return
    onChange([...node.checklist, { id: createId('chk'), label, required: true }])
    setDraft('')
  }

  const saveAsLibraryChecklist = () => {
    const name = libraryName.trim()
    if (!name) return
    const id = store.addChecklistTemplate(name)
    store.updateChecklistTemplate(id, {
      items: node.checklist.map((item) => ({ ...item, id: createId('chk') })),
    })
    setSavingAsLibrary(false)
  }

  const linkedLib = node.checklistTemplateId
    ? store.data.checklistTemplates.find((c) => c.id === node.checklistTemplateId)
    : undefined
  const hasNewerVersion = linkedLib && node.checklistTemplateVersion !== undefined && linkedLib.version > node.checklistTemplateVersion

  return (
    <section>
      <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Checkliste</p>

      <div className="mb-2">
        <Select
          value={node.checklistTemplateId ?? ''}
          onChange={(e) => {
            if (e.target.value) store.applyChecklistTemplate(templateId, node.id, e.target.value)
          }}
          className="text-xs"
        >
          <option value="">— eigene Liste —</option>
          {store.data.checklistTemplates.map((c) => (
            <option key={c.id} value={c.id}>
              Aus Bibliothek: {c.name}
            </option>
          ))}
        </Select>
        {linkedLib && (
          <p className="mt-1 flex items-center gap-2 text-[11px] text-ink-faint">
            Verknüpft mit „{linkedLib.name}" (Version {node.checklistTemplateVersion})
            <button type="button" className="text-ink-faint underline transition hover:text-ink" onClick={onUnlink}>
              lösen
            </button>
          </p>
        )}
        {hasNewerVersion && (
          <p className="mt-1 flex items-center gap-2 rounded-lg bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-600 dark:text-amber-300">
            Bibliothek wurde aktualisiert (Version {linkedLib!.version}).
            <button
              type="button"
              className="font-medium underline"
              onClick={() => store.applyChecklistTemplate(templateId, node.id, linkedLib!.id)}
            >
              Übernehmen
            </button>
          </p>
        )}
      </div>

      <ul className="space-y-1.5">
        {node.checklist.map((item) => (
          <li key={item.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5">
            <input
              type="checkbox"
              checked={item.required}
              onChange={(e) =>
                onChange(node.checklist.map((c) => (c.id === item.id ? { ...c, required: e.target.checked } : c)))
              }
              className="size-3.5 accent-teal-400"
              title="Pflichtpunkt: Schritt kann sonst nicht abgeschlossen werden"
            />
            <input
              value={item.label}
              onChange={(e) =>
                onChange(node.checklist.map((c) => (c.id === item.id ? { ...c, label: e.target.value } : c)))
              }
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            />
            <button
              type="button"
              className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
              onClick={() => onChange(node.checklist.filter((c) => c.id !== item.id))}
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
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Punkt hinzufügen …"
          className="text-xs"
        />
        <Button onClick={add} className="shrink-0 px-3">
          +
        </Button>
      </div>
      {node.checklist.length > 0 && (
        <p className="mt-1.5 text-xs text-ink-faint">Das Häkchen links markiert einen Pflichtpunkt.</p>
      )}

      {!node.checklistTemplateId && node.checklist.length > 0 && (
        <div className="mt-2 border-t border-line-soft pt-2">
          {savingAsLibrary ? (
            <div className="flex gap-2">
              <Input
                autoFocus
                value={libraryName}
                onChange={(e) => setLibraryName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && saveAsLibraryChecklist()}
                placeholder="Name der Checkliste"
                className="text-xs"
              />
              <Button variant="primary" className="shrink-0 px-2.5 text-xs" disabled={!libraryName.trim()} onClick={saveAsLibraryChecklist}>
                Speichern
              </Button>
              <Button className="shrink-0 px-2.5 text-xs" onClick={() => setSavingAsLibrary(false)}>
                Abbrechen
              </Button>
            </div>
          ) : (
            <button
              type="button"
              className="text-xs text-brand hover:underline"
              onClick={() => {
                setLibraryName(node.name)
                setSavingAsLibrary(true)
              }}
            >
              Als Bibliotheks-Checkliste speichern
            </button>
          )}
        </div>
      )}
    </section>
  )
}

function NotifyEditor({
  node,
  roles,
  onChange,
}: {
  node: ProcessNode
  roles: Role[]
  onChange: (notify: ProcessNode['notify']) => void
}) {
  const [roleId, setRoleId] = useState('')
  const [trigger, setTrigger] = useState<NotifyTrigger>('abschluss')

  return (
    <section>
      <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Benachrichtigungen</p>
      <ul className="space-y-1.5">
        {node.notify.map((rule, i) => {
          const role = roles.find((r) => r.id === rule.roleId)
          return (
            <li key={`${rule.roleId}-${rule.trigger}-${i}`} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
              <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: role?.color ?? '#6b7482' }} />
              <span className="flex-1 truncate">
                {role?.name ?? 'Unbekannt'} <span className="text-ink-faint">{TRIGGER_LABEL[rule.trigger]}</span>
              </span>
              <button
                type="button"
                className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                onClick={() => onChange(node.notify.filter((_, index) => index !== i))}
              >
                ✕
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-2 flex gap-2">
        <Select value={roleId} onChange={(e) => setRoleId(e.target.value)} className="text-xs">
          <option value="">Rolle …</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <Select value={trigger} onChange={(e) => setTrigger(e.target.value as NotifyTrigger)} className="text-xs">
          <option value="start">bei Start</option>
          <option value="abschluss">bei Abschluss</option>
          <option value="ueberfaellig">bei Überfälligkeit</option>
        </Select>
        <Button
          className="shrink-0 px-3"
          disabled={!roleId}
          onClick={() => {
            if (!roleId) return
            if (node.notify.some((n) => n.roleId === roleId && n.trigger === trigger)) return
            onChange([...node.notify, { roleId, trigger }])
            setRoleId('')
          }}
        >
          +
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-ink-faint">
        Der Verantwortliche wird beim Start immer automatisch informiert.
      </p>
    </section>
  )
}

function AttachmentEditor({
  node,
  onChange,
}: {
  node: ProcessNode
  onChange: (attachments: Attachment[]) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const attachments = node.attachments ?? []

  const addFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    const added = await Promise.all([...files].map(fileToAttachment))
    onChange([...attachments, ...added])
    setBusy(false)
  }

  return (
    <section>
      <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Anhänge</p>
      {attachments.length > 0 && (
        <ul className="mb-2 space-y-1.5">
          {attachments.map((att) => (
            <li key={att.id} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5">
              {att.dataUrl ? (
                <img src={att.dataUrl} alt="" className="size-7 shrink-0 rounded object-cover" />
              ) : (
                <span
                  className="flex size-7 shrink-0 items-center justify-center rounded text-[9px] font-bold text-white"
                  style={{ backgroundColor: ATTACHMENT_COLOR[att.kind] }}
                >
                  {ATTACHMENT_SHORT[att.kind]}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-ink" title={att.name}>
                  {att.name}
                </span>
                <span className="block text-[10px] text-ink-faint">
                  {ATTACHMENT_LABEL[att.kind]} · {formatFileSize(att.size)}
                </span>
              </span>
              <button
                type="button"
                className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                onClick={() => onChange(attachments.filter((a) => a.id !== att.id))}
                title="Anhang entfernen"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*,.pdf,.xls,.xlsx,.csv,.doc,.docx,.rtf"
        className="hidden"
        onChange={(e) => {
          void addFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <Button className="w-full" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? 'Wird hinzugefügt …' : 'Datei anhängen'}
      </Button>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-faint">
        Bilder unter 400 KB bekommen eine Vorschau. Für PDF, Excel und Word wird in dieser Version
        nur der Verweis (Name, Größe) gespeichert - eine echte Dateiablage braucht einen Server.
      </p>
    </section>
  )
}

const REQUIREMENT_LABEL: Record<CompletionRequirement['kind'], string> = {
  dokument: 'Dokument hochladen',
  foto: 'Foto hochladen',
  fotos: 'Mehrere Fotos hochladen',
  freigabe: 'Freigabe durch andere Rolle',
  kommentar: 'Kommentar erforderlich',
}

/**
 * Abschlussbedingungen (Konzept "Pflichtnachweis für Prozessschritte"): zusätzlich zu
 * geforderten Checklistenpunkten kann ein Schritt Nachweise verlangen, bevor er als
 * erledigt gilt. Erfüllt werden sie während der Ausführung in InstanceDetail/TaskList,
 * geprüft von `openRequiredItems` in der Engine.
 */
function CompletionRequirementsEditor({
  node,
  roles,
  onChange,
}: {
  node: ProcessNode
  roles: Role[]
  onChange: (requirements: CompletionRequirement[]) => void
}) {
  const [kind, setKind] = useState<CompletionRequirement['kind']>('foto')
  const requirements = node.completionRequirements ?? []

  const add = () => {
    const requirement: CompletionRequirement = { id: createId('req'), kind }
    if (kind === 'fotos') requirement.minCount = 2
    if (kind === 'freigabe') requirement.approverRoleId = roles[0]?.id
    onChange([...requirements, requirement])
  }

  return (
    <section>
      <p className="mb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">Abschlussbedingungen</p>
      {requirements.length === 0 ? (
        <p className="mb-2 text-xs text-ink-faint">
          Ohne Bedingung reicht ein Klick auf „Erledigt". Fügen Sie einen Nachweis hinzu, wenn mehr nötig ist.
        </p>
      ) : (
        <ul className="mb-2 space-y-1.5">
          {requirements.map((req) => (
            <li key={req.id} className="rounded-lg bg-surface-2 px-2.5 py-1.5">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs text-ink">{REQUIREMENT_LABEL[req.kind]}</span>
                <button
                  type="button"
                  className="shrink-0 text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
                  onClick={() => onChange(requirements.filter((r) => r.id !== req.id))}
                >
                  ✕
                </button>
              </div>
              {req.kind === 'fotos' && (
                <label className="mt-1.5 flex items-center gap-2 text-[11px] text-ink-faint">
                  Mindestens
                  <Input
                    type="number"
                    min={1}
                    value={req.minCount ?? 2}
                    onChange={(e) =>
                      onChange(requirements.map((r) => (r.id === req.id ? { ...r, minCount: Number(e.target.value) || 1 } : r)))
                    }
                    className="w-16 py-1 text-xs"
                  />
                  Fotos
                </label>
              )}
              {req.kind === 'freigabe' && (
                <Select
                  value={req.approverRoleId ?? ''}
                  onChange={(e) => onChange(requirements.map((r) => (r.id === req.id ? { ...r, approverRoleId: e.target.value } : r)))}
                  className="mt-1.5 py-1 text-xs"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Select value={kind} onChange={(e) => setKind(e.target.value as CompletionRequirement['kind'])} className="text-xs">
          {(Object.keys(REQUIREMENT_LABEL) as CompletionRequirement['kind'][]).map((k) => (
            <option key={k} value={k}>
              {REQUIREMENT_LABEL[k]}
            </option>
          ))}
        </Select>
        <Button onClick={add} className="shrink-0 px-3">
          +
        </Button>
      </div>
    </section>
  )
}
