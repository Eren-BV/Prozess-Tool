import type { AppData } from '../types/process'

export interface SearchResult {
  group: string
  id: string
  title: string
  subtitle?: string
  /** Navigationsziel - vom Aufrufer (globaler Suche im Header) interpretiert. */
  go: { kind: 'projekt'; id: string } | { kind: 'instanz'; id: string } | { kind: 'prozess'; id: string } | { kind: 'kontakt'; id: string } | { kind: 'checkliste'; id: string } | { kind: 'rolle'; id: string }
}

const match = (needle: string, ...haystack: (string | undefined)[]) =>
  haystack.some((h) => h?.toLowerCase().includes(needle))

/**
 * Durchsucht wirklich alles: Projekte, Prozesse, Prozessschritte, Kontakte, Dateien,
 * Checklisten, Kommentare, E-Mails, Rollen, Projektaktivitäten (Konzept "Globale Suche").
 * Bewusst eine reine Funktion über `AppData` statt eines separaten Suchindex - bei der
 * Datenmenge einer Demo/eines mittelständischen Betriebs reicht ein linearer Scan.
 */
export function globalSearch(data: AppData, query: string): SearchResult[] {
  const needle = query.trim().toLowerCase()
  if (needle.length < 2) return []
  const results: SearchResult[] = []

  data.projects.forEach((p) => {
    if (match(needle, p.title)) {
      results.push({ group: 'Projekte', id: p.id, title: p.title, subtitle: 'Projekt', go: { kind: 'projekt', id: p.id } })
    }
  })

  data.instances.forEach((i) => {
    if (match(needle, i.title, i.snapshot.name)) {
      results.push({
        group: 'Prozesse',
        id: i.id,
        title: i.title,
        subtitle: i.snapshot.name,
        go: { kind: 'instanz', id: i.id },
      })
    }
    i.snapshot.nodes.forEach((n) => {
      if (match(needle, n.name, n.description)) {
        results.push({
          group: 'Prozessschritte',
          id: `${i.id}-${n.id}`,
          title: n.name,
          subtitle: `${i.title} · ${i.snapshot.name}`,
          go: { kind: 'instanz', id: i.id },
        })
      }
    })
    ;(i.files ?? []).forEach((f) => {
      if (match(needle, f.name)) {
        results.push({
          group: 'Dateien',
          id: `${i.id}-${f.id}`,
          title: f.name,
          subtitle: i.title,
          go: { kind: 'instanz', id: i.id },
        })
      }
    })
  })

  data.templates.forEach((t) => {
    if (match(needle, t.name, t.category, t.description)) {
      results.push({ group: 'Prozessvorlagen', id: t.id, title: t.name, subtitle: t.category, go: { kind: 'prozess', id: t.id } })
    }
  })

  data.contacts.forEach((c) => {
    if (match(needle, c.name, c.company, c.email)) {
      results.push({ group: 'Kontakte', id: c.id, title: c.name, subtitle: c.company, go: { kind: 'kontakt', id: c.id } })
    }
  })

  data.checklistTemplates.forEach((c) => {
    if (match(needle, c.name) || c.items.some((item) => match(needle, item.label))) {
      results.push({ group: 'Checklisten', id: c.id, title: c.name, subtitle: `${c.items.length} Punkte`, go: { kind: 'checkliste', id: c.id } })
    }
  })

  data.roles.forEach((r) => {
    if (match(needle, r.name, r.description)) {
      results.push({ group: 'Rollen', id: r.id, title: r.name, subtitle: r.description, go: { kind: 'rolle', id: r.id } })
    }
  })

  data.activity.forEach((entry) => {
    if (match(needle, entry.text)) {
      const project = data.projects.find((p) => p.id === entry.projectId)
      results.push({
        group: 'Projektaktivitäten',
        id: entry.id,
        title: entry.text,
        subtitle: project?.title,
        go: { kind: 'projekt', id: entry.projectId },
      })
    }
  })

  return results.slice(0, 60)
}
