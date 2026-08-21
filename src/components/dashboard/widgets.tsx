import type { ReactNode } from 'react'
import clsx from 'clsx'

/** Rahmen einer Dashboard-Kachel - einheitlicher Look, egal was innen dargestellt wird. */
export function Tile({
  title,
  action,
  span,
  className,
  children,
}: {
  title?: string
  action?: ReactNode
  span?: 'default' | 'wide' | 'tall'
  className?: string
  children: ReactNode
}) {
  return (
    <div
      className={clsx(
        'flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-4',
        span === 'wide' && 'sm:col-span-2',
        span === 'tall' && 'row-span-2',
        className,
      )}
    >
      {title && (
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wide text-ink-faint uppercase">{title}</h3>
          {action}
        </div>
      )}
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  )
}

const TONE_TEXT: Record<Tone, string> = {
  default: 'text-ink',
  brand: 'text-brand',
  warn: 'text-amber-600 dark:text-amber-400',
  danger: 'text-red-600 dark:text-red-400',
  good: 'text-emerald-600 dark:text-emerald-400',
}

type Tone = 'default' | 'brand' | 'warn' | 'danger' | 'good'

/** Kompakte Kennzahl-Kachel: große Zahl + optionale Unterzeilen (Konzept "obere Reihe"). */
export function StatTile({
  label,
  value,
  tone = 'default',
  sublines,
  onClick,
}: {
  label: string
  value: number | string
  tone?: Tone
  sublines?: { text: string; tone?: Tone }[]
  onClick?: () => void
}) {
  const content = (
    <>
      <p className={clsx('text-2xl font-semibold tabular-nums', TONE_TEXT[tone])}>{value}</p>
      <p className="mt-0.5 text-xs text-ink-soft">{label}</p>
      {sublines && sublines.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5">
          {sublines.map((s, i) => (
            <span key={i} className={clsx('text-[10px]', TONE_TEXT[s.tone ?? 'default'], !s.tone && 'text-ink-faint')}>
              {s.text}
            </span>
          ))}
        </div>
      )}
    </>
  )

  if (!onClick) return <div className="rounded-2xl border border-line bg-surface p-4">{content}</div>
  return (
    <button type="button" onClick={onClick} className="rounded-2xl border border-line bg-surface p-4 text-left transition hover:border-line-soft">
      {content}
    </button>
  )
}

/** Fortschritts-Ring: ein Wert 0..1 emotional schnell erfassbar als Kreis statt als Zahl in einer Tabelle. */
export function ProgressRing({ value, label, sublabel, tone = 'brand', size = 120 }: { value: number; label: string; sublabel?: string; tone?: Tone; size?: number }) {
  const clamped = Math.max(0, Math.min(1, value))
  const radius = size / 2 - 10
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - clamped)
  const strokeColor =
    tone === 'danger' ? 'stroke-red-500' : tone === 'warn' ? 'stroke-amber-500' : tone === 'good' ? 'stroke-emerald-500' : 'stroke-brand'

  return (
    <div className="flex flex-col items-center justify-center gap-2 py-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} strokeWidth={10} fill="none" className="stroke-surface-3" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={10}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className={clsx('transition-all duration-500', strokeColor)}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={clsx('text-2xl font-semibold tabular-nums', TONE_TEXT[tone])}>{Math.round(clamped * 100)}%</span>
        </div>
      </div>
      <div className="text-center">
        <p className="text-xs font-medium text-ink">{label}</p>
        {sublabel && <p className="text-[10px] text-ink-faint">{sublabel}</p>}
      </div>
    </div>
  )
}

/** Horizontaler Kapazitätsbalken - eine Zeile je Person/Rolle. */
export function CapacityBar({ label, percent, tone, hint }: { label: string; percent: number; tone?: Tone; hint?: string }) {
  const clamped = Math.max(0, Math.min(100, percent))
  const barTone = tone ?? (percent > 100 ? 'danger' : percent > 80 ? 'warn' : 'good')
  const barColor =
    barTone === 'danger' ? 'bg-red-500' : barTone === 'warn' ? 'bg-amber-500' : barTone === 'good' ? 'bg-emerald-500' : 'bg-brand'

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
        <span className="min-w-0 truncate font-medium text-ink-soft">{label}</span>
        <span className={clsx('shrink-0 tabular-nums', TONE_TEXT[barTone])}>{hint ?? `${percent}%`}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
        <div className={clsx('h-full rounded-full transition-all', barColor)} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  )
}

/** Statusampel als kleiner Punkt - für die Projektübersicht-Zeilen. */
export function TrafficDot({ tone }: { tone: 'good' | 'warn' | 'danger' }) {
  const color = tone === 'danger' ? 'bg-red-500' : tone === 'warn' ? 'bg-amber-500' : 'bg-emerald-500'
  return <span className={clsx('inline-block size-2 shrink-0 rounded-full', color)} />
}
