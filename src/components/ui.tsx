import clsx from 'clsx'
import { useLayoutEffect, useRef } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import type { Role, StepStatus } from '../types/process'

/** Kleine, bewusst schlichte Bausteine - die Tiefe liegt in der Logik, nicht in der Oberfläche. */

type ButtonVariant = 'primary' | 'ghost' | 'quiet' | 'danger'

export function Button({
  variant = 'quiet',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type="button"
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition',
        'disabled:cursor-not-allowed disabled:opacity-40',
        variant === 'primary' && 'bg-brand text-white hover:bg-brand/85',
        variant === 'quiet' && 'bg-surface-3 text-ink hover:bg-line',
        variant === 'ghost' && 'text-ink-soft hover:bg-surface-3 hover:text-ink',
        variant === 'danger' && 'bg-red-500/15 text-red-600 hover:bg-red-500/25 dark:text-red-300',
        className,
      )}
      {...props}
    />
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium tracking-wide text-ink-faint uppercase">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-faint">{hint}</span>}
    </label>
  )
}

const CONTROL =
  'w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm outline-none transition placeholder:text-ink-faint focus:border-brand'

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={clsx(CONTROL, className)} {...props} />
}

/**
 * Wächst automatisch mit dem Inhalt (z.B. lange KI-generierte Beschreibungen) statt Text
 * abzuschneiden oder eine interne Scrollleiste zu zeigen - kein `resize-y` mehr nötig, das
 * würde der Automatik nur in die Quere kommen.
 */
export function Textarea({ className, value, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <textarea
      ref={ref}
      value={value}
      className={clsx(CONTROL, 'resize-none overflow-hidden leading-relaxed', className)}
      {...props}
    />
  )
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={clsx(CONTROL, 'cursor-pointer', className)} {...props} />
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx('rounded-xl border border-line bg-surface p-4', className)}>{children}</div>
}

export function Badge({
  children,
  color,
  className,
}: {
  children: ReactNode
  color?: string
  className?: string
}) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        className,
      )}
      style={color ? { backgroundColor: `${color}22`, color } : undefined}
    >
      {children}
    </span>
  )
}

export function RoleBadge({ role, fallback = 'Nicht zugewiesen' }: { role?: Role; fallback?: string }) {
  if (!role) {
    return (
      <Badge className="bg-red-500/10 text-red-600 dark:text-red-300">
        <span className="size-1.5 rounded-full bg-red-500 dark:bg-red-400" />
        {fallback}
      </Badge>
    )
  }
  return (
    <Badge color={role.color}>
      <span className="size-1.5 rounded-full" style={{ backgroundColor: role.color }} />
      {role.name}
    </Badge>
  )
}

const STATUS_STYLE: Record<StepStatus, { label: string; className: string }> = {
  aktiv: { label: 'Offen', className: 'bg-brand/15 text-brand' },
  erledigt: { label: 'Erledigt', className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' },
  offen: { label: 'Wartet', className: 'bg-surface-3 text-ink-faint' },
  blockiert: { label: 'Blockiert', className: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' },
  uebersprungen: { label: 'Übersprungen', className: 'bg-surface-3 text-ink-faint line-through' },
}

export function StatusBadge({ status, overdue }: { status: StepStatus; overdue?: boolean }) {
  if (overdue) return <Badge className="bg-red-500/15 text-red-600 dark:text-red-300">Überfällig</Badge>
  const style = STATUS_STYLE[status]
  return <Badge className={style.className}>{style.label}</Badge>
}

export function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line px-6 py-16 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="max-w-md text-sm text-ink-soft">{detail}</p>
      {action}
    </div>
  )
}

export function ProgressBar({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
      <div
        className="h-full rounded-full bg-brand transition-[width] duration-500"
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold tracking-wide text-ink-faint uppercase">{children}</h2>
      {action}
    </div>
  )
}
