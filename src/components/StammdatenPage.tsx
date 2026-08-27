import clsx from 'clsx'
import { ProcessGroupManager } from './ProcessGroupManager'
import { ProjectTypeManager } from './ProjectTypeManager'
import { ProjectStatusRulesManager } from './ProjectStatusRulesManager'
import { SystemManager } from './SystemManager'

export type StammdatenTab = 'prozessgruppen' | 'projektarten' | 'projektstatus' | 'systeme'

const TAB_LABEL: Record<StammdatenTab, string> = {
  prozessgruppen: 'Prozessgruppen',
  projektarten: 'Projektarten',
  projektstatus: 'Projektstatus-Regeln',
  systeme: 'Systeme',
}

/**
 * Stammdaten (Konzept "Stammdaten"): alles, was ein Betrieb einmal grundlegend einrichtet und
 * das dann für jedes Projekt/jeden Prozess gilt - Tab-Zustand liegt bewusst beim Aufrufer
 * (`App.tsx`), damit das Stammdaten-Untermenü in der Navigation direkt auf einen Unter-Tab
 * verlinken kann.
 */
export function StammdatenPage({ tab, onTabChange }: { tab: StammdatenTab; onTabChange: (tab: StammdatenTab) => void }) {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold">Stammdaten</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Grundlegende Einstellungen, die für jedes Projekt/jeden Prozess gelten - Prozessgruppen, Projektarten mit
          ihren Standardprozessen, automatische Projektstatus-Regeln und die genutzten Systeme.
        </p>
      </header>

      <div className="mb-5 flex flex-wrap rounded-lg bg-surface-2 p-0.5">
        {(Object.keys(TAB_LABEL) as StammdatenTab[]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onTabChange(item)}
            className={clsx(
              'flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition',
              tab === item ? 'bg-surface-3 text-ink' : 'text-ink-faint hover:text-ink',
            )}
          >
            {TAB_LABEL[item]}
          </button>
        ))}
      </div>

      {tab === 'prozessgruppen' ? (
        <ProcessGroupManager />
      ) : tab === 'projektarten' ? (
        <ProjectTypeManager />
      ) : tab === 'projektstatus' ? (
        <ProjectStatusRulesManager />
      ) : (
        <SystemManager />
      )}
    </div>
  )
}
