/** Límites de zoom compartidos por botones, teclado y rueda (50%–300%). */
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 3
export const ZOOM_STEP = 0.1

export function clampZoom(value: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value))
}

/** Paso discreto de los botones y del teclado (±10%), redondeado a décimas. */
export function stepZoom(value: number, direction: 1 | -1): number {
  return Math.round(clampZoom(value + direction * ZOOM_STEP) * 10) / 10
}

/**
 * Zoom continuo para Ctrl + rueda: multiplicativo y proporcional al
 * desplazamiento, suave tanto con rueda de ratón (saltos de ~100) como con
 * trackpad (deltas pequeños). Rueda hacia adelante (deltaY negativo) amplía;
 * hacia atrás reduce. Se redondea a centésimas para que el indicador % sea
 * estable sin perder gradualidad.
 */
export function wheelZoom(value: number, deltaY: number, deltaMode = 0): number {
  let units = deltaY
  if (deltaMode === 1) units *= 16 // líneas
  else if (deltaMode === 2) units *= 100 // páginas
  const next = value * Math.exp(-units * 0.0012)
  return Math.round(clampZoom(next) * 100) / 100
}
