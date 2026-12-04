export interface AccentVariables {
  '--accent': string
  '--accent-hover': string
  '--accent-soft': string
  '--accent-faint': string
  '--accent-border': string
  '--accent-contrast': string
}

function parseHex(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16)
  ]
}

function toHex([r, g, b]: [number, number, number]): string {
  const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  return `#${channel(r)}${channel(g)}${channel(b)}`
}

function mix(hex: string, target: [number, number, number], amount: number): string {
  const [r, g, b] = parseHex(hex)
  return toHex([
    r + (target[0] - r) * amount,
    g + (target[1] - g) * amount,
    b + (target[2] - b) * amount
  ])
}

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function accentVariables(hex: string): AccentVariables {
  const [r, g, b] = parseHex(hex)
  const light = luminance(hex) > 0.55
  return {
    '--accent': hex,
    '--accent-hover': mix(hex, light ? [0, 0, 0] : [255, 255, 255], 0.14),
    '--accent-soft': `rgba(${r}, ${g}, ${b}, 0.16)`,
    '--accent-faint': `rgba(${r}, ${g}, ${b}, 0.09)`,
    '--accent-border': `rgba(${r}, ${g}, ${b}, 0.48)`,
    '--accent-contrast': light ? '#09090b' : '#ffffff'
  }
}
