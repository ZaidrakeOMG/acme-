import { describe, it, expect } from 'vitest'
import { resolverTema, validarTema } from '../src/services/temaApariencia'
describe('apariencia ACMA', () => {
  it('respeta una elección explícita', () => {
    expect(resolverTema('claro', true)).toBe('claro')
    expect(resolverTema('oscuro', false)).toBe('oscuro')
  })
  it('modo automático sigue el sistema', () => {
    expect(resolverTema('sistema', true)).toBe('oscuro')
    expect(resolverTema('sistema', false)).toBe('claro')
  })
  it('conserva modo claro para instalaciones sin preferencia', () => {
    expect(validarTema(null)).toBe('claro')
    expect(validarTema('desconocido')).toBe('claro')
  })
})
