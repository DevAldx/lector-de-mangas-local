const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' })

export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b)
}

export function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function prettyName(value: string): string {
  return value.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim()
}
