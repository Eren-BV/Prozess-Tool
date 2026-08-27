import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { ProcessTemplate } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { formatRelative } from '../lib/format'
import { acknowledgmentProgress } from '../lib/templateAudience'
import { simulateTemplate, formatMinutes } from '../lib/simulation'
import { STATUS_LABEL } from './ProcessEditor'
import { AiCreateDialog } from './AiCreateDialog'
import { CreateProjectDialog } from './CreateProjectDialog'
import { Badge, Button, EmptyState, Input, RoleBadge } from './ui'

const RECURRENCE_SHORT: Record<string, string> = {
  taeglich: 'Täglich',
  woechentlich: 'Wöchentlich',
  monatlich: 'Monatlich',
  jaehrlich: 'Jährlich',
  benutzerdefiniert: 'Wiederkehrend',
}

const STATUS_STYLE: Record<ProcessTemplate['status'], string> = {
  aktiv: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300',
  pruefung: 'bg-blue-500/15 text-blue-600 dark:text-blue-300',
  entwurf: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  archiviert: 'bg-surface-3 text-ink-faint',
}

/** Prozessübersicht (Konzept §2). */
export function ProcessList({
  onOpen,
  onOpenInstance,
}: {
  onOpen: (templateId: string) => void
  onOpenInstance: (instanceId: string) => void
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [startFor, setStartFor] = useState<ProcessTemplate | null>(null)

  const templates = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return store.data.templates
      .filter((t) => showArchived || t.status !== 'archiviert')
      .filter(
        (t) =>
          !needle ||
          t.name.toLowerCase().includes(needle) ||
          t.category.toLowerCase().includes(needle) ||
          t.nodes.some((n) => n.name.toLowerCase().includes(needle)),
      )
  }, [store.data.templates, query, showArchived])

  const byCategory = useMemo(() => {
    const map = new Map<string, ProcessTemplate[]>()
    templates.forEach((t) => {
      const list = map.get(t.category) ?? []
      list.push(t)
      map.set(t.category, list)
    })
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'))
  }, [templates])

  return (
    <div className="mx-auto max-w-6xl p-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Prozesse</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Vorlagen für wiederkehrende Abläufe. Aus jeder Vorlage lassen sich beliebig viele
            konkrete Projekte starten.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can.prozesseBearbeiten && (
            <>
              <Button variant="primary" onClick={() => setAiOpen(true)}>
                Mit KI erstellen
              </Button>
              <Button
                onClick={() => {
                  const id = store.createTemplate('Neuer Prozess', 'Allgemein')
                  onOpen(id)
                }}
              >
                Leerer Prozess
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Prozess oder Schritt suchen …"
          className="max-w-xs"
        />
        <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-soft">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="size-3.5 accent-brand"
          />
          Archivierte anzeigen
        </label>
      </div>

      {templates.length === 0 ? (
        <EmptyState
          title="Keine Prozesse gefunden"
          detail="Ändern Sie die Suche oder legen Sie einen neuen Prozess an."
          action={
            can.prozesseBearbeiten ? (
              <Button variant="primary" onClick={() => setAiOpen(true)}>
                Mit KI erstellen
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-7">
          {byCategory.map(([category, items]) => (
            <section key={category}>
              <h2 className="mb-2.5 text-xs font-semibold tracking-wide text-ink-faint uppercase">{category}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((template) => (
                  <TemplateCard
                    key={template.id}
                    template={template}
                    onOpen={() => onOpen(template.id)}
                    onStart={() => setStartFor(template)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {aiOpen && <AiCreateDialog onClose={() => setAiOpen(false)} onCreated={onOpen} />}
      {startFor && (
        <CreateProjectDialog
          template={startFor}
          onClose={() => setStartFor(null)}
          onCreated={(id) => {
            setStartFor(null)
            onOpenInstance(id)
          }}
        />
      )}
    </div>
  )
}

function TemplateCard({
  template,
  onOpen,
  onStart,
}: {
  template: ProcessTemplate
  onOpen: () => void
  onStart: () => void
}) {
  const store = useAppStore()
  const { can } = usePermissions()
  const [menuOpen, setMenuOpen] = useState(false)
  const mainRole = store.data.roles.find((r) => r.id === template.mainRoleId)
  const stepCount = template.nodes.filter((n) => n.kind !== 'start' && n.kind !== 'ende').length
  const runningCount = store.data.instances.filter(
    (i) => i.templateId === template.id && i.status === 'aktiv',
  ).length
  const ackProgress = acknowledgmentProgress(template, store.data.users)
  const creator = template.createdByUserId ? store.data.users.find((u) => u.id === template.createdByUserId) : undefined
  const duration = simulateTemplate(template, store.data.roles, store.data.users).totalMinutes

  return (
    <article className="group relative flex flex-col rounded-xl border border-line bg-surface p-4 transition hover:border-line-soft">
      <div className="mb-2 flex items-start justify-between gap-2">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <h3 className="truncate text-sm font-semibold transition group-hover:text-brand">{template.name}</h3>
        </button>
        {(can.prozesseBearbeiten || can.endgueltigLoeschen) && (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="rounded-md px-1.5 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink"
              title="Weitere Aktionen"
            >
              ⋯
            </button>
            {menuOpen && (
              <>
                {/* Klick daneben schließt das Menü. */}
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-lg border border-line bg-surface-2 py-1 shadow-xl">
                  <MenuItem onClick={() => { onOpen(); setMenuOpen(false) }}>Öffnen</MenuItem>
                  {can.prozesseBearbeiten && (
                    <>
                      <MenuItem
                        onClick={() => {
                          store.duplicateTemplate(template.id)
                          setMenuOpen(false)
                        }}
                      >
                        Duplizieren
                      </MenuItem>
                      <MenuItem
                        onClick={() => {
                          store.updateTemplate(template.id, {
                            status: template.status === 'archiviert' ? 'aktiv' : 'archiviert',
                          })
                          setMenuOpen(false)
                        }}
                      >
                        {template.status === 'archiviert' ? 'Wiederherstellen' : 'Archivieren'}
                      </MenuItem>
                    </>
                  )}
                  {can.endgueltigLoeschen && (
                    <MenuItem
                      danger
                      onClick={() => {
                        store.deleteTemplate(template.id)
                        setMenuOpen(false)
                      }}
                    >
                      Löschen
                    </MenuItem>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <p className="mb-3 text-[11px] text-ink-faint">
        {creator ? `Erstellt von ${creator.name}` : 'Erstellt von unbekannt'}
        {duration > 0 && <> · Dauer ca. {formatMinutes(duration)}</>}
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <Badge className={STATUS_STYLE[template.status]}>{STATUS_LABEL[template.status]}</Badge>
        <Badge className="bg-surface-3 text-ink-soft">{stepCount} Schritte</Badge>
        {runningCount > 0 && (
          <Badge className="bg-brand/15 text-brand">{runningCount} aktiv</Badge>
        )}
        {template.recurrence && template.recurrence.kind !== 'einmalig' && (
          <Badge className="bg-purple-500/15 text-purple-600 dark:text-purple-300">{RECURRENCE_SHORT[template.recurrence.kind]}</Badge>
        )}
        {template.status === 'aktiv' && ackProgress.pending.length > 0 && (
          <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-300">
            {ackProgress.confirmed.length}/{ackProgress.confirmed.length + ackProgress.pending.length} bestätigt
          </Badge>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-line-soft pt-3">
        <div className="min-w-0">
          <RoleBadge role={mainRole} fallback="Keine Hauptrolle" />
          <p className="mt-1 text-[11px] text-ink-faint">Geändert {formatRelative(template.updatedAt)}</p>
        </div>
        {can.prozesseStarten && template.status === 'aktiv' && (
          <Button variant="primary" className="shrink-0 px-2.5 py-1.5 text-xs" onClick={onStart}>
            Projekt anlegen
          </Button>
        )}
      </div>
    </article>
  )
}

function MenuItem({
  children,
  onClick,
  danger,
}: {
  children: React.ReactNode
  onClick: () => void
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'block w-full px-3 py-1.5 text-left text-xs transition hover:bg-surface-3',
        danger ? 'text-red-600 dark:text-red-300' : 'text-ink-soft',
      )}
    >
      {children}
    </button>
  )
}
