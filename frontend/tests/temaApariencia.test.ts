import { describe, it, expect } from 'vitest'
import { resolverTema, validarTema, validarMovimiento, leerMovimiento } from '../src/services/temaApariencia'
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

describe('movimiento visual ACMA', () => {
  it('arranca automáticamente en instalaciones sin preferencia', () => {
    expect(leerMovimiento()).toBe('animado')
    expect(validarMovimiento(null)).toBe('animado')
    expect(validarMovimiento('desconocido')).toBe('animado')
  })
  it('conserva decisiones explícitas de accesibilidad', () => {
    for (const v of ['sistema', 'reducido', 'animado']) {
      localStorage.setItem('acma.apariencia.movimiento.v2', v)
      expect(leerMovimiento()).toBe(v)
    }
  })
})
