import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { Contact, ContactKind } from '../types/process'
import { useAppStore } from '../hooks/useAppStore'
import { usePermissions } from '../hooks/usePermissions'
import { canSeeProject } from '../lib/permissions'
import { CONTACT_KIND_LABEL } from '../lib/contacts'
import { ContactImportDialog } from './ContactImportDialog'
import { Badge, Button, EmptyState, Field, Input, Select, Textarea } from './ui'

const CONTACT_KIND_COLOR: Record<ContactKind, string> = {
  kunde: '#3b82f6',
  partner: '#22c55e',
  nachunternehmer: '#f59e0b',
  lieferant: '#a855f7',
  architekt: '#14b8a6',
  planer: '#06b6d4',
  sonstige: '#64748b',
}

const KIND_ORDER: ContactKind[] = ['kunde', 'architekt', 'planer', 'nachunternehmer', 'lieferant', 'partner', 'sonstige']

/**
 * Kontakte (Konzept §5): externe Beteiligte - Kunden, Nachunternehmer, Lieferanten,
 * Architekten, Planer. Getrennt von Rollen & Benutzer, die den eigenen Betrieb abbilden.
 */
export function ContactManager({ onOpenProject }: { onOpenProject: (instanceId: string) => void }) {
  const store = useAppStore()
  const { can, currentUser } = usePermissions()
  const canEditContacts = can.kontakteSichtbarkeit === 'alle'
  const [query, setQuery] = useState('')
  const [kindFilter, setKindFilter] = useState<ContactKind | 'alle'>('alle')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const visibleContacts = useMemo(() => {
    if (can.kontakteSichtbarkeit === 'alle') return store.data.contacts
    // 'eingeschraenkt': nur Kontakte, die an einem für den Benutzer sichtbaren Projekt beteiligt sind.
    const visibleInstances = store.data.instances.filter((i) => canSeeProject(i, currentUser, can))
    const visibleContactIds = new Set(
      visibleInstances.flatMap((i) => (i.participants ?? []).map((p) => p.contactId)),
    )
    return store.data.contacts.filter((c) => visibleContactIds.has(c.id))
  }, [store.data.contacts, store.data.instances, can, currentUser])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return visibleContacts.filter((c) => {
      if (kindFilter !== 'alle' && c.kind !== kindFilter) return false
      if (!needle) return true
      return (
        c.name.toLowerCase().includes(needle) ||
        c.company?.toLowerCase().includes(needle) ||
        c.email?.toLowerCase().includes(needle)
      )
    })
  }, [visibleContacts, query, kindFilter])

  const grouped = useMemo(() => {
    const map = new Map<ContactKind, Contact[]>()
    filtered.forEach((c) => {
      const list = map.get(c.kind) ?? []
      list.push(c)
      map.set(c.kind, list)
    })
    return KIND_ORDER.filter((k) => map.has(k)).map((k) => [k, map.get(k)!] as const)
  }, [filtered])

  const editing = editingId ? store.data.contacts.find((c) => c.id === editingId) : undefined

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Kontakte</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Kunden, Partner, Nachunternehmer, Lieferanten, Architekten und Planer — getrennt von den
            eigenen Mitarbeitern unter Rollen &amp; Benutzer.
          </p>
        </div>
        {canEditContacts && (
          <div className="flex gap-2">
            <Button onClick={() => setImportOpen(true)}>Adressen importieren</Button>
            <Button
              variant="primary"
              onClick={() => {
                const id = store.addContact({ name: 'Neuer Kontakt', kind: 'kunde' })
                setEditingId(id)
              }}
            >
              Kontakt anlegen
            </Button>
          </div>
        )}
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Suchen …" className="max-w-xs" />
        <div className="flex flex-wrap gap-1.5">
          <FilterChip active={kindFilter === 'alle'} onClick={() => setKindFilter('alle')}>
            Alle
          </FilterChip>
          {KIND_ORDER.map((kind) => (
            <FilterChip key={kind} active={kindFilter === kind} onClick={() => setKindFilter(kind)}>
              {CONTACT_KIND_LABEL[kind]}
            </FilterChip>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Keine Kontakte gefunden" detail="Ändern Sie die Suche oder legen Sie einen neuen Kontakt an." />
      ) : (
        <div className="space-y-7">
          {grouped.map(([kind, contacts]) => (
            <section key={kind}>
              <h2 className="mb-2.5 text-xs font-semibold tracking-wide text-ink-faint uppercase">
                {CONTACT_KIND_LABEL[kind]}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {contacts.map((contact) => (
                  <ContactCard
                    key={contact.id}
                    contact={contact}
                    projectCount={countProjects(store.data.instances, contact.id)}
                    onOpen={() => setEditingId(contact.id)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {importOpen && <ContactImportDialog onClose={() => setImportOpen(false)} />}

      {editing && (
        <ContactEditor
          contact={editing}
          projects={store.data.instances.filter((i) => i.participants?.some((p) => p.contactId === editing.id))}
          canEdit={canEditContacts}
          canDelete={canEditContacts && can.endgueltigLoeschen}
          onClose={() => setEditingId(null)}
          onOpenProject={(id) => {
            setEditingId(null)
            onOpenProject(id)
          }}
        />
      )}
    </div>
  )
}

function countProjects(instances: { participants?: { contactId: string }[] }[], contactId: string): number {
  return instances.filter((i) => i.participants?.some((p) => p.contactId === contactId)).length
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'rounded-lg px-2.5 py-1 text-xs font-medium transition',
        active ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:bg-surface-2 hover:text-ink',
      )}
    >
      {children}
    </button>
  )
}

function ContactCard({
  contact,
  projectCount,
  onOpen,
}: {
  contact: Contact
  projectCount: number
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-4 text-left transition hover:border-line-soft"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="truncate text-sm font-semibold">{contact.name}</h3>
        <Badge color={CONTACT_KIND_COLOR[contact.kind]}>{CONTACT_KIND_LABEL[contact.kind]}</Badge>
      </div>
      {contact.company && <p className="truncate text-xs text-ink-soft">{contact.company}</p>}
      <p className="truncate text-xs text-ink-faint">{contact.email || contact.phone || '—'}</p>
      {projectCount > 0 && (
        <p className="mt-1 text-[11px] text-brand">
          {projectCount} {projectCount === 1 ? 'Projekt' : 'Projekte'}
        </p>
      )}
    </button>
  )
}

function ContactEditor({
  contact,
  projects,
  canEdit,
  canDelete,
  onClose,
  onOpenProject,
}: {
  contact: Contact
  projects: { id: string; title: string }[]
  canEdit: boolean
  canDelete: boolean
  onClose: () => void
  onOpenProject: (instanceId: string) => void
}) {
  const store = useAppStore()
  const [confirming, setConfirming] = useState(false)
  const update = (patch: Partial<Contact>) => store.updateContact(contact.id, patch)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl">
        <header className="sticky top-0 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3.5">
          <h2 className="text-sm font-semibold">Kontakt bearbeiten</h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-0.5 text-ink-faint transition hover:bg-surface-3 hover:text-ink">
            ✕
          </button>
        </header>
        <div className="space-y-3 p-5">
          <fieldset disabled={!canEdit} className="space-y-3 disabled:opacity-70">
            <div className="grid grid-cols-[1fr_2fr] gap-3">
              <Field label="Anrede">
                <Input value={contact.salutation ?? ''} onChange={(e) => update({ salutation: e.target.value || undefined })} />
              </Field>
              <Field label="Titel">
                <Input value={contact.title ?? ''} onChange={(e) => update({ title: e.target.value || undefined })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Vorname">
                <Input value={contact.firstName ?? ''} onChange={(e) => update({ firstName: e.target.value || undefined })} />
              </Field>
              <Field label="Nachname">
                <Input value={contact.lastName ?? ''} onChange={(e) => update({ lastName: e.target.value || undefined })} />
              </Field>
            </div>
            <Field label="Name" hint="Wird in Listen und der Suche angezeigt.">
              <Input value={contact.name} onChange={(e) => update({ name: e.target.value })} />
            </Field>
            <Field label="Art">
              <Select value={contact.kind} onChange={(e) => update({ kind: e.target.value as ContactKind })}>
                {KIND_ORDER.map((k) => (
                  <option key={k} value={k}>
                    {CONTACT_KIND_LABEL[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Firma">
                <Input value={contact.company ?? ''} onChange={(e) => update({ company: e.target.value || undefined })} />
              </Field>
              <Field label="Branche">
                <Input value={contact.industry ?? ''} onChange={(e) => update({ industry: e.target.value || undefined })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="E-Mail">
                <Input value={contact.email ?? ''} onChange={(e) => update({ email: e.target.value || undefined })} />
              </Field>
              <Field label="Website">
                <Input value={contact.website ?? ''} onChange={(e) => update({ website: e.target.value || undefined })} />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Telefon">
                <Input value={contact.phone ?? ''} onChange={(e) => update({ phone: e.target.value || undefined })} />
              </Field>
              <Field label="Mobil">
                <Input value={contact.mobile ?? ''} onChange={(e) => update({ mobile: e.target.value || undefined })} />
              </Field>
              <Field label="Fax">
                <Input value={contact.fax ?? ''} onChange={(e) => update({ fax: e.target.value || undefined })} />
              </Field>
            </div>
            <Field label="Straße">
              <Input value={contact.street ?? ''} onChange={(e) => update({ street: e.target.value || undefined })} />
            </Field>
            <div className="grid grid-cols-[1fr_2fr] gap-3">
              <Field label="PLZ">
                <Input value={contact.postalCode ?? ''} onChange={(e) => update({ postalCode: e.target.value || undefined })} />
              </Field>
              <Field label="Ort">
                <Input value={contact.city ?? ''} onChange={(e) => update({ city: e.target.value || undefined })} />
              </Field>
            </div>
            <Field label="Anschrift (Freitext)" hint="Nur falls Straße/PLZ/Ort nicht ausreichen.">
              <Input value={contact.address ?? ''} onChange={(e) => update({ address: e.target.value || undefined })} />
            </Field>
            <Field label="Priorität">
              <Input value={contact.priority ?? ''} onChange={(e) => update({ priority: e.target.value || undefined })} />
            </Field>
            <Field label="Notizen">
              <Textarea rows={3} value={contact.notes ?? ''} onChange={(e) => update({ notes: e.target.value || undefined })} />
            </Field>
          </fieldset>

          {projects.length > 0 && (
            <div>
              <span className="mb-1.5 block text-xs font-medium tracking-wide text-ink-faint uppercase">Projekte</span>
              <ul className="space-y-1">
                {projects.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onOpenProject(p.id)}
                      className="w-full truncate rounded-lg bg-surface-2 px-2.5 py-1.5 text-left text-xs text-ink-soft transition hover:text-brand"
                    >
                      {p.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {canDelete && (
          <div className="border-t border-line-soft pt-3">
            {confirming ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-ink-soft">Wirklich löschen?</span>
                <div className="flex gap-1.5">
                  <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setConfirming(false)}>
                    Nein
                  </Button>
                  <Button
                    variant="danger"
                    className="px-2 py-1 text-xs"
                    onClick={() => {
                      store.deleteContact(contact.id)
                      onClose()
                    }}
                  >
                    Löschen
                  </Button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="text-xs text-ink-faint transition hover:text-red-600 dark:hover:text-red-400"
              >
                Kontakt löschen
              </button>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  )
}
