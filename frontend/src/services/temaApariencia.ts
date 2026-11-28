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
