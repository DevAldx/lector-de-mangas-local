import type { LastRead } from '../../../shared/types'

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function readingPercent(lastRead: LastRead | null): number {
  if (!lastRead || lastRead.pageCount <= 0) return 0
  return Math.round((clamp(lastRead.page + 1, 1, lastRead.pageCount) / lastRead.pageCount) * 100)
}

export function formatRelativeTime(timestamp: number): string {
  const now = Date.now()
  const diff = Math.max(0, now - timestamp)
  if (diff < 60_000) return 'Ahora mismo'
  if (diff < 3_600_000) {
    const minutes = Math.floor(diff / 60_000)
    return `Hace ${minutes} min`
  }
  if (diff < 86_400_000) {
    const hours = Math.floor(diff / 3_600_000)
    return `Hace ${hours} h`
  }

  const date = new Date(timestamp)
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const time = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' }).format(date)
  if (isSameDay(date, today)) return `Hoy, ${time}`
  if (isSameDay(date, yesterday)) return `Ayer, ${time}`

  const sameYear = date.getFullYear() === today.getFullYear()
  return new Intl.DateTimeFormat('es', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' })
  }).format(date)
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function formatPage(page: number, total: number): string {
  return `${page + 1} / ${total}`
}

export function formatPageRange(page: number, total: number, spread: boolean): string {
  if (!spread) return formatPage(page, total)
  const last = Math.min(page + 1, total - 1)
  if (last <= page) return formatPage(page, total)
  return `${page + 1}–${last + 1} / ${total}`
}
