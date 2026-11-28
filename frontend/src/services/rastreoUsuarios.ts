/** Geolocalización voluntaria del usuario conectado; sin relación con folios. */
import { api } from './api'

export interface EstadoMiUbicacion {
  compartiendo: boolean
  ultima_at: string | null
}
export interface UsuarioGps {
  usuario_id: string
  usuario_nombre: string
  dispositivo: 'pc' | 'android' | 'iphone' | 'navegador'
  lat: number
  lng: number
  precision_m: number | null
  ultima_at: string
}

export const consultarMiUbicacion = () => api<EstadoMiUbicacion>('/mi-ubicacion')
export const iniciarMiUbicacion = (dispositivo: string) =>
  api<EstadoMiUbicacion>('/mi-ubicacion/iniciar', {
    metodo: 'POST', cuerpo: { acepto: true, dispositivo },
  })
export const enviarMiUbicacion = (lat: number, lng: number, precision_m: number | null) =>
  api<EstadoMiUbicacion>('/mi-ubicacion', { metodo: 'PUT', cuerpo: { lat, lng, precision_m } })
export const detenerMiUbicacion = () =>
  api<EstadoMiUbicacion>('/mi-ubicacion/detener', { metodo: 'POST' })
export const usuariosCompartiendo = () =>
  api<UsuarioGps[]>('/operacion/usuarios-compartiendo')


/** Una cuenta activa se muestra siempre; GPS solo cuando envía ubicación autorizada. */
export interface UsuarioRastreable {
  usuario_id: string
  usuario_nombre: string
  correo: string
  rol: string
  gps_activo: boolean
  dispositivo: string | null
  lat: number | null
  lng: number | null
  precision_m: number | null
  ultima_at: string | null
  ultimo_acceso_at: string | null
  zona_nombre?: string | null
  zona_estado?: 'dentro' | 'posible' | 'fuera' | 'precision_insuficiente' | 'sin_zonas' | null
}

export const listarUsuariosRastreo = () =>
  api<UsuarioRastreable[]>('/operacion/usuarios-rastreo')


export interface ZonaGps {
  id: string
  nombre: string
  lat: number
  lng: number
  radio_m: number
  activa: boolean
  tenant_id: string | null
  prestador_id: string | null
}
export const listarZonasGps = () => api<ZonaGps[]>('/operacion/zonas-gps')
export function textoZona(u: UsuarioRastreable): string {
  if (!u.gps_activo) return 'Sin ubicación reciente'
  if (u.zona_estado === 'dentro') return u.zona_nombre ?? 'Dentro de zona'
  if (u.zona_estado === 'posible') return 'Posible: ' + u.zona_nombre
  if (u.zona_estado === 'sin_zonas') return 'Sin zonas configuradas'
  if (u.zona_estado === 'precision_insuficiente') return 'Precisión insuficiente'
  return u.zona_estado === 'fuera' ? 'Fuera de zonas registradas' : ''
}
