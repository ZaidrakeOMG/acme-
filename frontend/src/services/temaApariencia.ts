/** Preferencia de apariencia local del dispositivo; no cambia los colores del prestador. */
import { useSyncExternalStore } from 'react'

export type TemaApariencia = 'claro' | 'oscuro' | 'sistema'
const CLAVE = 'acma.apariencia.v1'
const MEDIA = '(prefers-color-scheme: dark)'
const oyentes = new Set<() => void>()

export function validarTema(valor: unknown): TemaApariencia {
  return valor === 'claro' || valor === 'oscuro' || valor === 'sistema' ? valor : 'claro'
}
export function resolverTema(tema: TemaApariencia, sistemaOscuro: boolean): 'claro' | 'oscuro' {
  return tema === 'sistema' ? (sistemaOscuro ? 'oscuro' : 'claro') : tema
}
function leer(): TemaApariencia {
  try { return validarTema(window.localStorage.getItem(CLAVE)) } catch { return 'claro' }
}
let tema = leer()
let iniciado = false

function aplicar() {
  const oscuro = window.matchMedia?.(MEDIA)?.matches ?? false
  document.documentElement.dataset.acmaTema = resolverTema(tema, oscuro)
  document.documentElement.style.colorScheme = resolverTema(tema, oscuro) === 'oscuro' ? 'dark' : 'light'
}
function emitir() { oyentes.forEach(fn => fn()) }
export function iniciarTema() {
  if (iniciado || typeof window === 'undefined') return
  iniciado = true
  aplicar()
  const media = window.matchMedia?.(MEDIA)
  media?.addEventListener?.('change', () => { if (tema === 'sistema') aplicar() })
  window.addEventListener('storage', e => {
    if (e.key !== CLAVE && e.key !== null) return
    tema = leer()
    aplicar()
    emitir()
  })
}
export function cambiarTema(nuevo: TemaApariencia) {
  tema = validarTema(nuevo)
  try { window.localStorage.setItem(CLAVE, tema) } catch { /* conservar en memoria */ }
  aplicar()
  emitir()
}
function suscribir(fn: () => void) {
  oyentes.add(fn)
  return () => { oyentes.delete(fn) }
}
export function useTemaApariencia() {
  return useSyncExternalStore(suscribir, () => tema, () => 'claro' as TemaApariencia)
}


export type PreferenciaMovimiento = 'sistema' | 'animado' | 'reducido'
const CLAVE_MOVIMIENTO = 'acma.apariencia.movimiento.v2'
const oyentesMovimiento = new Set<() => void>()
export function validarMovimiento(v: unknown): PreferenciaMovimiento {
  // Sin una elección explícita, ACMA inicia sus animaciones automáticamente.
  return v === 'sistema' || v === 'reducido' || v === 'animado' ? v : 'animado'
}
export function leerMovimiento(): PreferenciaMovimiento {
  try { return validarMovimiento(localStorage.getItem(CLAVE_MOVIMIENTO)) }
  catch { return 'animado' }
}
let movimiento = leerMovimiento()
export function cambiarMovimiento(nuevo: PreferenciaMovimiento) {
  movimiento = nuevo
  try { localStorage.setItem(CLAVE_MOVIMIENTO, nuevo) } catch { /* conservar en memoria */ }
  oyentesMovimiento.forEach(fn => fn())
}
export function movimientoActual(): PreferenciaMovimiento { return movimiento }
export function suscribirMovimiento(fn: () => void) {
  oyentesMovimiento.add(fn)
  return () => { oyentesMovimiento.delete(fn) }
}
export function useMovimiento() {
  return useSyncExternalStore(suscribirMovimiento, movimientoActual, () => 'animado' as PreferenciaMovimiento)
}
