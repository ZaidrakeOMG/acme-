import type { PerfilConTema } from '../../types/api'
const CLAVE = 'acma.perfil-campo.v1'
export const VIGENCIA_OFFLINE_MS = 24 * 60 * 60 * 1000
const ROLES = new Set(['tecnico', 'operador', 'admin_un'])
export const MODULOS_OFFLINE = ['app_campo', 'mis_formularios', 'biblioteca']
export function admiteOffline(p: PerfilConTema) {
  return ROLES.has(p.rol) && !p.contrasena_vencida && (!p.mfa_obligatorio || p.mfa_habilitado)
}
export function borrarPerfilLocal() {
  try { localStorage.removeItem(CLAVE) } catch { /* almacenamiento no disponible */ }
}
export function guardarPerfilLocal(p: PerfilConTema, ahora = Date.now(), expiraServidor?: number) {
  if (!admiteOffline(p)) { borrarPerfilLocal(); return }
  // No JWT, contraseña, MFA, teléfono, foto ni datos de autenticación.
  const perfil: PerfilConTema = { id:p.id, nombre:p.nombre, email:'', telefono:null,
    rol:p.rol, dominio:p.dominio, tenant_id:p.tenant_id, prestador_id:p.prestador_id,
    mfa_obligatorio:p.mfa_obligatorio, mfa_habilitado:p.mfa_habilitado,
    contrasena_vencida:false, modulos_habilitados:p.modulos_habilitados, tema:p.tema }
  try { localStorage.setItem(CLAVE, JSON.stringify({ perfil, verificado: ahora,
    vence: Math.min(ahora + VIGENCIA_OFFLINE_MS, expiraServidor ?? Infinity) })) } catch { /* sin almacenamiento */ }
}
export function leerPerfilLocal(ahora = Date.now()): PerfilConTema | null {
  try {
    const r = JSON.parse(localStorage.getItem(CLAVE) || 'null')
    if (!r?.perfil?.id || !r.perfil.tema || !Number.isFinite(r.verificado) || !Number.isFinite(r.vence)
       || ahora < r.verificado || ahora >= r.vence || ahora - r.verificado >= VIGENCIA_OFFLINE_MS || !admiteOffline(r.perfil)) return null
    return { ...r.perfil, modulos_habilitados: MODULOS_OFFLINE.filter(m => r.perfil.modulos_habilitados == null || r.perfil.modulos_habilitados.includes(m)) }
  } catch { return null }
}
