import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Aviso, Boton, Encabezado, Insignia, Tarjeta } from '../components/ui'
import { api, mensajeDeError } from '../services/api'
import { esPushAndroid } from '../services/pushAndroid'
import { useAuth } from '../contexts/AuthContext'
import { EnviarAvisoManual } from '../components/EnviarAvisoManual'
import { bandejaNotificaciones, marcarLeidas } from '../services/minutas'
import type { Notificacion } from '../types/minutas'
import { fecha as fmtFecha } from './folios/comunes'

/** Bandeja de avisos reales de ACMA. */
export function Notificaciones() {
  const [lista, setLista] = useState<Notificacion[]>([])
  const [soloNoLeidas, setSoloNoLeidas] = useState(false)
  const { usuario } = useAuth()
  const [error, setError] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    try {
      setLista(await bandejaNotificaciones(soloNoLeidas, 100))
    } catch (e) { setError(mensajeDeError(e)) }
  }, [soloNoLeidas])
  useEffect(() => {
    void cargar()
    const actualizar = () => { if (!document.hidden) void cargar() }
    const intervalo = window.setInterval(actualizar, 15000)
    window.addEventListener('acma:resume', actualizar)
    document.addEventListener('visibilitychange', actualizar)
    navigator.serviceWorker?.addEventListener('message', actualizar)
    return () => {
      window.clearInterval(intervalo)
      window.removeEventListener('acma:resume', actualizar)
      document.removeEventListener('visibilitychange', actualizar)
      navigator.serviceWorker?.removeEventListener('message', actualizar)
    }
  }, [cargar])

  return (
    <div>
      <Encabezado titulo="Notificaciones"
        descripcion="Avisos de trabajos, folios y mensajes. Recíbelos en ACMA y en tu dispositivo sin registrar un teléfono."
        acciones={<div className="flex gap-2">
          <Boton variante="secundario" onClick={() => setSoloNoLeidas((v) => !v)}>{soloNoLeidas ? 'Ver todas' : 'Solo no leídas'}</Boton>
          <Boton onClick={() => void marcarLeidas().then(cargar).catch((e) => setError(mensajeDeError(e)))}>Marcar todas como leídas</Boton>
        </div>} />
      {error && <div className="mb-3"><Aviso>{error}</Aviso></div>}
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="rounded-xl border border-slate-200 bg-white" data-testid="bandeja">
          {lista.length === 0 && <p className="p-4 text-sm text-slate-500">Sin notificaciones.</p>}
          <ul className="divide-y divide-slate-100">
            {lista.map((n) => (
              <li key={n.id} className={`px-4 py-3 text-sm ${n.leida_at ? '' : 'bg-primario/5'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className={n.leida_at ? 'text-slate-800' : 'font-semibold text-slate-900'}>{n.url ? <Link to={n.url} className="hover:underline" onClick={() => void marcarLeidas([n.id])}>{n.asunto}</Link> : n.asunto}</p>
                    {n.cuerpo && <p className="text-slate-600">{n.cuerpo}</p>}
                    <p className="text-xs text-slate-500">{fmtFecha(n.timestamp)} · <Insignia>{n.evento}</Insignia></p>
                  </div>
                  {!n.leida_at && <Boton variante="fantasma" onClick={() => void marcarLeidas([n.id]).then(cargar)}>Leída</Boton>}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-5">
          <AvisosDispositivo />
          {(usuario?.rol === "superadmin" || usuario?.rol === "admin_prestador") && <EnviarAvisoManual />}

        </div>
      </div>
    </div>
  )
}

/** Notificaciones del sistema: autorización explícita del navegador o Android. */
function AvisosDispositivo() {
  const [estado, setEstado] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const android = esPushAndroid()
  async function activar() {
    setOcupado(true); setEstado('')
    try {
      if (android) {
        setEstado('Autoriza las notificaciones de ACMA en Ajustes de Android y vuelve a la aplicación.')
        return
      }
      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        setEstado('Este navegador no admite notificaciones push.')
        return
      }
      const permiso = await Notification.requestPermission()
      if (permiso !== 'granted') { setEstado('Permiso no concedido. Revisa los permisos del sitio en el navegador.'); return }
      const clave = await api<{ clave_publica: string | null; habilitado: boolean }>('/push/clave-publica')
      if (!clave.habilitado || !clave.clave_publica) { setEstado('El servidor aún no tiene activado el envío a escritorio.'); return }
      const reg = await navigator.serviceWorker.getRegistration()
      if (!reg?.active) { setEstado('Recarga ACMA para terminar de iniciar las notificaciones.'); return }
      const valor = clave.clave_publica.replace(/-/g, '+').replace(/_/g, '/')
      const bytes = Uint8Array.from(atob(valor.padEnd(Math.ceil(valor.length / 4) * 4, '=')), c => c.charCodeAt(0))
      let suscripcion = await reg.pushManager.getSubscription()
      const actual = suscripcion?.options.applicationServerKey
      if (suscripcion && actual && (new Uint8Array(actual).join(',') !== bytes.join(','))) {
        await suscripcion.unsubscribe(); suscripcion = null
      }
      suscripcion ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes })
      const json = suscripcion.toJSON()
      await api('/push/suscripcion', { metodo: 'POST', cuerpo: { endpoint: suscripcion.endpoint, keys: json.keys } })
      setEstado('Este navegador quedó registrado. Recibirás avisos según tus preferencias y permisos.')
    } catch (e) { setEstado(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  return <Tarjeta titulo="Avisos del dispositivo">
    <p className="mb-3 text-sm text-slate-600">{android ? 'Notificaciones de Android, incluso con ACMA en segundo plano.' : 'Recibe avisos de ACMA en el escritorio, con el título y un resumen operativo.'}</p>
    <Boton variante="secundario" disabled={ocupado} onClick={() => void activar()}>{android ? 'Cómo activar en Android' : 'Activar avisos de escritorio'}</Boton>
    {estado && <p role="status" className="mt-2 text-xs text-slate-600">{estado}</p>}
  </Tarjeta>
}
