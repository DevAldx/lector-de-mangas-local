import { describe, expect, it } from 'vitest'
import {
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  clampZoom,
  stepZoom,
  wheelZoom
} from '../../src/renderer/src/lib/zoom'

describe('zoom del lector', () => {
  it('usa los límites 50%–300%', () => {
    expect(ZOOM_MIN).toBe(0.5)
    expect(ZOOM_MAX).toBe(3)
    expect(clampZoom(0.1)).toBe(0.5)
    expect(clampZoom(9)).toBe(3)
    expect(clampZoom(1.37)).toBe(1.37)
  })

  it('los botones y el teclado avanzan en pasos de 10%', () => {
    expect(ZOOM_STEP).toBe(0.1)
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
  })

  it('el paso discreto se detiene exactamente en los límites', () => {
    let value = 1
    for (let i = 0; i < 30; i += 1) value = stepZoom(value, 1)
    expect(value).toBe(ZOOM_MAX)
    for (let i = 0; i < 40; i += 1) value = stepZoom(value, -1)
    expect(value).toBe(ZOOM_MIN)
  })

  it('la rueda hacia adelante amplía y hacia atrás reduce', () => {
    expect(wheelZoom(1, -100)).toBe(1.13)
    expect(wheelZoom(1, 100)).toBe(0.89)
  })

  it('el zoom por rueda es gradual (no salta de golpe)', () => {
    const oneNotch = Math.abs(wheelZoom(1, -100) - 1)
    expect(oneNotch).toBeGreaterThan(0)
    expect(oneNotch).toBeLessThan(0.15)
    // El trackpad genera deltas pequeños: cada evento mueve poco.
    expect(wheelZoom(1, -5)).toBe(1.01)
  })

  it('la rueda respeta los límites 50%–300%', () => {
    expect(wheelZoom(3, -1000)).toBe(ZOOM_MAX)
    expect(wheelZoom(3, -100)).toBe(ZOOM_MAX)
    expect(wheelZoom(0.5, 1000)).toBe(ZOOM_MIN)
    expect(wheelZoom(0.5, 100)).toBe(ZOOM_MIN)
  })

  it('acumula el zoom encadenando eventos de rueda', () => {
    let value = 1
    for (let i = 0; i < 10; i += 1) value = wheelZoom(value, -100)
    expect(value).toBeGreaterThan(2.5)
    expect(value).toBeLessThanOrEqual(ZOOM_MAX)
  })

  it('interpreta deltaMode en líneas además de píxeles', () => {
    expect(wheelZoom(1, -3, 1)).toBe(1.06)
  })
})
