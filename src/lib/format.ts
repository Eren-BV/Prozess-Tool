import type { Duration, DurationUnit } from '../types/process'

const UNIT_LABEL: Record<DurationUnit, [string, string]> = {
  min: ['Minute', 'Minuten'],
  std: ['Stunde', 'Stunden'],
  tage: ['Tag', 'Tage'],
  wochen: ['Woche', 'Wochen'],
}

export function formatDuration(duration: Duration | undefined): string {
  if (!duration) return '-'
  const [one, many] = UNIT_LABEL[duration.unit]
  return `${duration.value} ${duration.value === 1 ? one : many}`
}

const MINUTES_PER_UNIT: Record<DurationUnit, number> = {
  min: 1,
  std: 60,
  // Ein Arbeitstag, nicht 24h - "3 Tage Soll-Zeit" meint Arbeitszeit, nicht Kalenderzeit.
  tage: 8 * 60,
  wochen: 5 * 8 * 60,
}

const CALENDAR_MINUTES_PER_UNIT: Record<DurationUnit, number> = {
  min: 1,
  std: 60,
  tage: 24 * 60,
  wochen: 7 * 24 * 60,
}

export function durationToMinutes(duration: Duration): number {
  return duration.value * MINUTES_PER_UNIT[duration.unit]
}

/** Kalenderzeit statt Arbeitszeit - für Wartepunkte, Vorlaufzeit und Prozessdauer. */
export function calendarMinutes(duration: Duration): number {
  return duration.value * CALENDAR_MINUTES_PER_UNIT[duration.unit]
}

/** Fälligkeit ab jetzt. Wartepunkte rechnen in Kalenderzeit, Soll-Zeiten in Arbeitszeit. */
export function dueDateFrom(start: Date, duration: Duration, calendar = false): Date {
  const minutes = calendar ? calendarMinutes(duration) : durationToMinutes(duration)
  return new Date(start.getTime() + minutes * 60_000)
}

/** Rückwärts von einem Ankertermin - Grundlage der Rückwärtsplanung (Vorlaufzeit). */
export function subtractCalendarDuration(anchor: Date, duration: Duration): Date {
  return new Date(anchor.getTime() - calendarMinutes(duration) * 60_000)
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** "vor 3 Tagen" / "in 2 Stunden" - für Aufgabenlisten lesbarer als ein Datum. */
export function formatRelative(iso: string | undefined): string {
  if (!iso) return '-'
  const diffMs = new Date(iso).getTime() - Date.now()
  const abs = Math.abs(diffMs)
  const minutes = Math.round(abs / 60_000)
  if (minutes < 60) return diffMs < 0 ? `vor ${minutes} Min.` : `in ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return diffMs < 0 ? `vor ${hours} Std.` : `in ${hours} Std.`
  const days = Math.round(hours / 24)
  return diffMs < 0 ? `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}` : `in ${days} ${days === 1 ? 'Tag' : 'Tagen'}`
}
