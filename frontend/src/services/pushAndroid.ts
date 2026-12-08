import { api } from './api'
type Puente = { postMessage: (mensaje: string) => void }
const puente = () => (window as Window & { AcmaPush?: Puente }).AcmaPush
export const esPushAndroid = () => /android/i.test(navigator.userAgent) && !!puente()
export function iniciarPushAndroid() {
  if (!esPushAndroid()) return () => {}
  let vigente = true
  publicarRegistro('pendiente')
  const registrar = (ev: Event) => {
    const token = (ev as CustomEvent<{ token?: string }>).detail?.token
    if (vigente && token) void api('/push/android', { metodo: 'POST', cuerpo: { token } }).then(() => {
      if (vigente) publicarRegistro('registrado')
    }).catch(() => { if (vigente) publicarRegistro('error') })
  }
  const actualizar = () => { if (vigente) puente()?.postMessage('registrar') }
  window.addEventListener('acma:token-push', registrar)
  window.addEventListener('acma:resume', actualizar)
  const intervalo = window.setInterval(actualizar, 60000)
  actualizar()
  return () => { vigente = false; clearInterval(intervalo); window.removeEventListener('acma:token-push', registrar); window.removeEventListener('acma:resume', actualizar) }
}

export type EstadoRegistroPush = 'registrado' | 'error' | 'pendiente'
let registro: EstadoRegistroPush = 'pendiente'
export function estadoRegistroPush() { return registro }
function publicarRegistro(estado: EstadoRegistroPush) {
  registro = estado
  window.dispatchEvent(new Event('acma:estado-push'))
}
export function consultarPushAndroid() {
  puente()?.postMessage('estado-push')
  puente()?.postMessage('registrar')
}
export function abrirAjustesPushAndroid() { puente()?.postMessage('ajustes-push') }
export function estadoCanalPush() {
  const w = window as Window & { __acmaNotificacionesAutorizadas?: boolean; __acmaCanalAvisos?: { habilitado: boolean; importancia: number } | null; __acmaAppVersion?: string }
  return { permiso: w.__acmaNotificacionesAutorizadas, canal: w.__acmaCanalAvisos, version: w.__acmaAppVersion }
}
