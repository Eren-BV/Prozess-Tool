import { useMemo, useRef, useState } from 'react'
import { useAppStore } from '../hooks/useAppStore'
import { globalSearch } from '../lib/search'
import type { SearchResult } from '../lib/search'
import { Input } from './ui'

/** Durchsucht wirklich alles (Konzept "Globale Suche") - ein Eingabefeld im Header, Ergebnisse gruppiert nach Typ. */
export function GlobalSearch({
  onOpenInstance,
  onOpenProject,
  onOpenTemplate,
  onOpenContacts,
  onOpenChecklisten,
  onOpenRollen,
}: {
  onOpenInstance: (id: string) => void
  onOpenProject: (id: string) => void
  onOpenTemplate: (id: string) => void
  onOpenContacts: () => void
  onOpenChecklisten: () => void
  onOpenRollen: () => void
}) {
  const store = useAppStore()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  const results = useMemo(() => globalSearch(store.data, query), [store.data, query])
  const grouped = useMemo(() => {
    const map = new Map<string, SearchResult[]>()
    results.forEach((r) => {
      const list = map.get(r.group) ?? []
      list.push(r)
      map.set(r.group, list)
    })
    return [...map.entries()]
  }, [results])

  const go = (result: SearchResult) => {
    setOpen(false)
    setQuery('')
    switch (result.go.kind) {
      case 'projekt':
        onOpenProject(result.go.id)
        break
      case 'instanz':
        onOpenInstance(result.go.id)
        break
      case 'prozess':
        onOpenTemplate(result.go.id)
        break
      case 'kontakt':
        onOpenContacts()
        break
      case 'checkliste':
        onOpenChecklisten()
        break
      case 'rolle':
        onOpenRollen()
        break
    }
  }

  return (
    <div ref={boxRef} className="relative mr-auto w-72">
      <Input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        placeholder="Alles durchsuchen …"
        className="py-1.5 text-xs"
      />
      {open && query.trim().length >= 2 && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-96 w-[26rem] overflow-y-auto rounded-lg border border-line bg-surface-2 py-1.5 shadow-xl">
          {results.length === 0 ? (
            <p className="px-3 py-2 text-xs text-ink-faint">Keine Treffer für „{query}".</p>
          ) : (
            grouped.map(([group, items]) => (
              <div key={group} className="mb-1">
                <p className="px-3 py-1 text-[10px] font-semibold tracking-wide text-ink-faint uppercase">{group}</p>
                {items.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => go(r)}
                    className="block w-full truncate px-3 py-1.5 text-left text-xs text-ink-soft transition hover:bg-surface-3 hover:text-ink"
                  >
                    {r.title}
                    {r.subtitle && <span className="ml-1.5 text-ink-faint">· {r.subtitle}</span>}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
