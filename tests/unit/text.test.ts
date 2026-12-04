import { describe, expect, it } from 'vitest'
import { naturalCompare, normalizeForSearch, prettyName } from '../../src/shared/text'

describe('text helpers', () => {
  it('ordena de forma natural respetando números', () => {
    const names = ['Capítulo 10', 'Capítulo 2', 'Capítulo 1']
    expect([...names].sort(naturalCompare)).toEqual(['Capítulo 1', 'Capítulo 2', 'Capítulo 10'])
  })

  it('normaliza acentos y mayúsculas para buscar', () => {
    expect(normalizeForSearch('  Shōnen Acción  ')).toBe('shonen accion')
    expect(normalizeForSearch('ÁÉÍÓÚ')).toBe('aeiou')
  })

  it('limpia separadores del nombre', () => {
    expect(prettyName('Mi__manga   favorito')).toBe('Mi manga favorito')
    expect(prettyName('   ')).toBe('')
  })
})
