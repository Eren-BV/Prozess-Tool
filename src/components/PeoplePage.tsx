import { useState } from 'react'
import clsx from 'clsx'
import { RoleManager } from './RoleManager'
import { UserManager } from './UserManager'
import { TeamManager } from './TeamManager'
import { QualificationManager } from './QualificationManager'
import { PermissionsMatrix } from './PermissionsMatrix'
import { EscalationRulesManager } from './EscalationRulesManager'
import { AutomationRulesManager } from './AutomationRulesManager'
import { ExternalGrantsAdmin } from './ExternalGrantsAdmin'

type Tab = 'rollen' | 'benutzer' | 'teams' | 'qualifikationen' | 'rechte' | 'eskalation' | 'automatisierung' | 'extern'

const TAB_LABEL: Record<Tab, string> = {
  rollen: 'Rollen',
  benutzer: 'Benutzer',
  teams: 'Teams',
  qualifikationen: 'Qualifikationen',
  rechte: 'Rechte',
  eskalation: 'Eskalation',
  automatisierung: 'Automatisierung',
  extern: 'Externe Zugänge',
}

/** Rollen & Benutzer (Konzept §6): fachliche Zuständigkeit getrennt von der realen Person. */
export function PeoplePage({ onOpenProject }: { onOpenProject: (projectId: string) => void }) {
  const [tab, setTab] = useState<Tab>('rollen')

  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold">Rollen &amp; Benutzer</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Prozesse werden Rollen zugeordnet, nicht Personen — so bleibt die Vorlage gültig, auch wenn
          jemand das Unternehmen verlässt. Ein Benutzer füllt eine oder mehrere Rollen aus; startet ein
          Projekt einen Schritt für „Bauleiter", weiß das System dadurch konkret, wer gemeint ist.
        </p>
      </header>

      <div className="mb-5 flex flex-wrap rounded-lg bg-surface-2 p-0.5">
        {(['rollen', 'benutzer', 'teams', 'qualifikationen', 'rechte', 'eskalation', 'automatisierung', 'extern'] as Tab[]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className={clsx(
              'flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition',
              tab === item ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
            )}
          >
            {TAB_LABEL[item]}
          </button>
        ))}
      </div>

      {tab === 'rollen' ? (
        <RoleManager />
      ) : tab === 'benutzer' ? (
        <UserManager />
      ) : tab === 'teams' ? (
        <TeamManager />
      ) : tab === 'qualifikationen' ? (
        <QualificationManager />
      ) : tab === 'rechte' ? (
        <PermissionsMatrix />
      ) : tab === 'eskalation' ? (
        <EscalationRulesManager />
      ) : tab === 'automatisierung' ? (
        <AutomationRulesManager />
      ) : (
        <ExternalGrantsAdmin onOpenProject={onOpenProject} />
      )}
    </div>
  )
}
