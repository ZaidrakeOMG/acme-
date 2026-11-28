import { api } from './api'
type Puente = { postMessage: (mensaje: string) => void }
const puente = () => (window as Window & { AcmaPush?: Puente }).AcmaPush
export const esPushAndroid = () => /android/i.test(navigator.userAgent) && !!puente()
export function iniciarPushAndroid() {
  if (!esPushAndroid()) return () => {}
  let vigente = true
  const registrar = (ev: Event) => {
    const token = (ev as CustomEvent<{ token?: string }>).detail?.token
    if (vigente && token) void api('/push/android', { metodo: 'POST', cuerpo: { token } }).catch(() => undefined)
  }
  const actualizar = () => { if (vigente) puente()?.postMessage('registrar') }
  window.addEventListener('acma:token-push', registrar)
  window.addEventListener('acma:resume', actualizar)
  const intervalo = window.setInterval(actualizar, 60000)
  actualizar()
  return () => { vigente = false; clearInterval(intervalo); window.removeEventListener('acma:token-push', registrar); window.removeEventListener('acma:resume', actualizar) }
}
