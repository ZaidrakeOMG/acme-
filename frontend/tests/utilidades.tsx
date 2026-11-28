import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { App } from '../src/App'
import { AuthProvider } from '../src/contexts/AuthContext'
import type { PerfilConTema, Rol } from '../src/types/api'

type Manejador = (cuerpo: unknown, url: URL) => { estado?: number; json: unknown }

/** Simula la API: { 'POST /api/auth/login': (cuerpo) => ({ json }) }. Devuelve las llamadas registradas. */
export function simularApi(rutas: Record<string, Manejador>) {
  const llamadas: { clave: string; cuerpo: unknown }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (entrada, init) => {
    const url = new URL(String(entrada), 'http://localhost')
    const clave = `${init?.method ?? 'GET'} ${url.pathname}`
    const cuerpo: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    llamadas.push({ clave, cuerpo })
    const manejador = rutas[clave]
    // Las pantallas de campo usan el proveedor GPS real; simular sus respuestas del servidor
    // solo en el entorno de pruebas. Las pruebas específicas pueden sobrescribir cada ruta.
    if (!manejador && ['GET /api/mi-ubicacion', 'POST /api/mi-ubicacion/iniciar', 'PUT /api/mi-ubicacion', 'POST /api/mi-ubicacion/detener'].includes(clave)) {
      return new Response(JSON.stringify({ compartiendo: clave === 'PUT /api/mi-ubicacion' || clave.endsWith('/iniciar'), ultima_at: clave === 'PUT /api/mi-ubicacion' ? new Date().toISOString() : null }), { headers: { 'Content-Type': 'application/json' } })
    }
    if (!manejador) {
      return new Response(JSON.stringify({ codigo: 'NO_ENCONTRADO', mensaje: `Sin simulación para ${clave}`, detalles: [] }), { status: 404 })
    }
    const { estado = 200, json } = manejador(cuerpo, url)
    return new Response(JSON.stringify(json), { status: estado, headers: { 'Content-Type': 'application/json' } })
  })
  return llamadas
}

// P11a: el refresh ya no viaja en el cuerpo, vive en la cookie httpOnly `acma_refresh`.
export const TOKENS = { access_token: 'acceso', token_type: 'bearer', expira_en: 900, csrf: 'csrf-de-prueba' }

const ROLES_TENANT: Rol[] = ['admin_empresa', 'admin_un', 'supervisor_operadores', 'operador']

export function perfil(rol: Rol, extra: Partial<PerfilConTema> = {}): PerfilConTema {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    email: `${rol}@acma.dev`,
    nombre: 'Persona Prueba',
    telefono: null,
    rol,
    dominio: rol === 'superadmin' ? 'plataforma' : ROLES_TENANT.includes(rol) ? 'tenant' : 'prestador',
    tenant_id: null,
    prestador_id: null,
    mfa_habilitado: false,
    mfa_obligatorio: false,
    contrasena_vencida: false,
    tema: { color_primario: '#1C3D8F', color_acento: '#A2C62B', prestador: 'Prestador Demo' },
    ...extra,
  }
}

/** Por defecto las pruebas de módulos simulan un equipo ya autorizado.
 * Las pruebas de permisos pasan gpsReal=true para ejercer la puerta completa.
 */
export function renderApp(ruta = '/', gpsReal = false) {
  if (!gpsReal) {
    localStorage.setItem('acma.gps.consentimiento.v1.00000000-0000-0000-0000-000000000001', '1')
    vi.stubGlobal('isSecureContext', true)
    if (!('Notification' in window)) vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn().mockResolvedValue('granted') })
    if (!navigator.geolocation) {
      const posicion = (): GeolocationPosition => ({
        coords: { latitude: 25.54, longitude: -103.42, accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null, toJSON: () => ({}) },
        timestamp: Date.now(), toJSON: () => ({}),
      } as GeolocationPosition)
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
        getCurrentPosition: (ok: PositionCallback) => ok(posicion()),
        watchPosition: (ok: PositionCallback) => { ok(posicion()); return 1 },
        clearWatch: vi.fn(),
      } })
    }
  }
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
}
