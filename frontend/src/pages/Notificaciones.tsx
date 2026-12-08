import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Aviso, Boton, Campo, Encabezado, Insignia, Selector, Tarjeta } from '../components/ui'
import { api, mensajeDeError } from '../services/api'
import { esPushAndroid, consultarPushAndroid, abrirAjustesPushAndroid, estadoRegistroPush, estadoCanalPush } from '../services/pushAndroid'
import { useAuth } from '../contexts/AuthContext'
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
  const [registro, setRegistro] = useState(estadoRegistroPush)
  const [canal, setCanal] = useState(estadoCanalPush)
  useEffect(() => {
    if (!android) return
    const actualizar = () => { setRegistro(estadoRegistroPush()); setCanal(estadoCanalPush()) }
    window.addEventListener('acma:estado-push', actualizar)
    window.addEventListener('acma:resume', actualizar)
    consultarPushAndroid()
    actualizar()
    return () => { window.removeEventListener('acma:estado-push', actualizar); window.removeEventListener('acma:resume', actualizar) }
  }, [android])
  async function activar() {
    setOcupado(true); setEstado('')
    try {
      if (android) {
        abrirAjustesPushAndroid()
        setEstado('Revisa el canal Avisos ACMA en Ajustes de Android. Si no se abrió, actualiza el APK y revisa los ajustes del sistema.')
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
    {android && <div className="mb-3 space-y-1 text-sm" aria-live="polite">
      <p>Permiso Android: {canal.permiso === undefined ? 'Sin comprobar' : canal.permiso ? 'Concedido' : 'No concedido'}</p>
      <p>Registro Firebase: {registro === 'registrado' ? 'Confirmado por ACMA' : registro === 'error' ? 'Error al registrar' : 'Pendiente de confirmar'}</p>
      <p>Canal del sistema: {canal.canal ? (!canal.canal.habilitado || canal.canal.importancia === 0 ? 'Bloqueado' : canal.canal.importancia >= 4 ? 'Importancia alta' : 'Importancia reducida') : 'No disponible; comprueba la versión del APK'}</p>
      {canal.version && <p className="text-xs text-slate-500">APK {canal.version}</p>}
      <Boton variante="secundario" onClick={() => consultarPushAndroid()}>Comprobar registro</Boton>
    </div>}
    <Boton variante="secundario" disabled={ocupado} onClick={() => void activar()}>{android ? 'Ajustes de notificaciones Android' : 'Activar avisos de escritorio'}</Boton>
    {estado && <p role="status" className="mt-2 text-xs text-slate-600">{estado}</p>}
  </Tarjeta>
}

type Destinatario = { id: string; nombre: string; rol: string }
type Resultado = { id: string; estado: 'pendiente' | 'enviada' | 'omitida' | 'fallida' }

export function EnviarAvisoManual() {
  const [abierto, setAbierto] = useState(false)
  const [usuarios, setUsuarios] = useState<Destinatario[]>([])
  const [destinatario, setDestinatario] = useState('')
  const [asunto, setAsunto] = useState('')
  const [cuerpo, setCuerpo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  useEffect(() => {
    if (!abierto) return
    let vigente = true
    void api<Destinatario[]>('/notificaciones/manual/destinatarios')
      .then(u => { if (vigente) setUsuarios(u) })
      .catch(e => { if (vigente) setError(mensajeDeError(e)) })
    return () => { vigente = false }
  }, [abierto])

  useEffect(() => {
    if (!resultado || resultado.estado !== 'pendiente') return
    let vigente = true
    const revisar = () => void api<Resultado>('/notificaciones/manual/' + resultado.id)
      .then(r => { if (vigente) setResultado(r) })
      .catch(e => { if (vigente) setError(mensajeDeError(e)) })
    const id = window.setInterval(revisar, 4000)
    return () => { vigente = false; window.clearInterval(id) }
  }, [resultado?.id, resultado?.estado])

  async function enviar() {
    if (enviando || !destinatario || !asunto.trim() || !cuerpo.trim()) return
    setEnviando(true); setError(null); setResultado(null)
    try {
      setResultado(await api<Resultado>('/notificaciones/manual', {
        metodo: 'POST', cuerpo: { destinatario_id: destinatario, asunto: asunto.trim(), cuerpo: cuerpo.trim() },
      }))
      setAsunto(''); setCuerpo('')
    } catch (e) { setError(mensajeDeError(e)) }
    finally { setEnviando(false) }
  }

  return <Tarjeta titulo="Enviar aviso manual">
    <p className="mb-3 text-sm text-slate-600">Envía una notificación real a un usuario de ACMA. No requiere WhatsApp ni número de celular.</p>
    {!abierto ? <Boton onClick={() => setAbierto(true)}>Nuevo aviso</Boton> :
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void enviar() }}>
        <Selector etiqueta="Destinatario" value={destinatario} onChange={e => setDestinatario(e.target.value)}
          opciones={[{ valor: '', texto: 'Selecciona un usuario' }, ...usuarios.map(u => ({ valor: u.id, texto: u.nombre + ' · ' + u.rol }))]} />
        <Campo etiqueta="Título del aviso" maxLength={120} value={asunto} onChange={e => setAsunto(e.target.value)} required />
        <label className="block text-sm font-medium text-slate-700">Mensaje
          <textarea className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" rows={4} maxLength={1000}
            value={cuerpo} onChange={e => setCuerpo(e.target.value)} required />
        </label>
        <p className="text-xs text-slate-500">En pantalla bloqueada aparecerá un aviso genérico; el título y mensaje completos se leen dentro de ACMA.</p>
        <Boton type="submit" disabled={enviando || !destinatario || !asunto.trim() || !cuerpo.trim()}>
          {enviando ? 'Encolando…' : 'Enviar notificación'}
        </Boton>
      </form>}
    {error && <Aviso>{error}</Aviso>}
    {resultado && <div className="mt-3" role="status"><Aviso tipo={resultado.estado === 'enviada' ? 'exito' : resultado.estado === 'fallida' ? 'error' : 'info'}>
      {resultado.estado === 'pendiente' ? 'Aviso guardado en la bandeja. Envío al dispositivo pendiente.' :
        resultado.estado === 'enviada' ? 'Proveedor push aceptó el aviso. La recepción en el teléfono aún debe confirmarse.' :
        resultado.estado === 'omitida' ? 'Aviso en la bandeja; no se pudo enviar a un dispositivo habilitado.' :
        'Aviso en la bandeja; el proveedor push reportó un error.'}
    </Aviso></div>}
  </Tarjeta>
}
