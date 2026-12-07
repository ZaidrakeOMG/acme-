import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Aviso, Boton, Campo, Encabezado, Insignia, Tarjeta } from '../components/ui'
import { api, mensajeDeError } from '../services/api'
import { esPushAndroid } from '../services/pushAndroid'
import {
  borrarMiTelefono, fijarConsentimiento, guardarMiTelefono, miTelefono, pedirCodigo, verificarTelefono,
} from '../services/mensajeria'
import { bandejaNotificaciones, marcarLeidas } from '../services/minutas'
import type { CanalMensajeria, MiTelefono } from '../types/mensajeria'
import type { Notificacion } from '../types/minutas'
import { fecha as fmtFecha } from './folios/comunes'

/**
 * Bandeja de notificaciones (canal app). Desde F2-02 WhatsApp y SMS son
 * canales normales: el usuario registra su celular, lo verifica con un código y da su consentimiento por canal.
 */
export function Notificaciones() {
  const [lista, setLista] = useState<Notificacion[]>([])
  const [soloNoLeidas, setSoloNoLeidas] = useState(false)
  const [telefono, setTelefono] = useState<MiTelefono | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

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
  useEffect(() => {
    void miTelefono().then(setTelefono).catch(e => setError(mensajeDeError(e)))
  }, [])

  return (
    <div>
      <Encabezado titulo="Notificaciones"
        descripcion="Avisos del sistema por evento: bandeja interna, push, correo y —si registras tu celular— WhatsApp y SMS."
        acciones={<div className="flex gap-2">
          <Boton variante="secundario" onClick={() => setSoloNoLeidas((v) => !v)}>{soloNoLeidas ? 'Ver todas' : 'Solo no leídas'}</Boton>
          <Boton onClick={() => void marcarLeidas().then(cargar).catch((e) => setError(mensajeDeError(e)))}>Marcar todas como leídas</Boton>
        </div>} />
      {error && <div className="mb-3"><Aviso>{error}</Aviso></div>}
      {aviso && <div className="mb-3"><Aviso tipo="exito">{aviso}</Aviso></div>}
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
          <MiCelular telefono={telefono} alCambiar={setTelefono} alAvisar={setAviso} alFallar={setError} />

        </div>
      </div>
    </div>
  )
}

/** Mi celular: alta, verificación por código de un solo uso y consentimiento por canal (§6.9.5). */
function MiCelular({ telefono, alCambiar, alAvisar, alFallar }: {
  telefono: MiTelefono | null
  alCambiar: (t: MiTelefono) => void
  alAvisar: (t: string | null) => void
  alFallar: (t: string | null) => void
}) {
  const [numero, setNumero] = useState('')
  const [codigo, setCodigo] = useState('')
  const [pidiendo, setPidiendo] = useState(false)
  const [canalCodigo, setCanalCodigo] = useState<CanalMensajeria>('sms')
  const [codigoSolicitado, setCodigoSolicitado] = useState<boolean | null>(null)

  async function ejecutar(accion: () => Promise<MiTelefono>, mensaje: string) {
    alFallar(null)
    alAvisar(null)
    try {
      alCambiar(await accion())
      setCodigoSolicitado(null)
      setCodigo('')
      alAvisar(mensaje)
    } catch (e) { alFallar(mensajeDeError(e)) }
  }

  if (!telefono) return null

  return (
    <Tarjeta titulo="Mi celular para WhatsApp y SMS">
      {!telefono.tiene_telefono ? (
        <div className="space-y-2">
          <Campo etiqueta="Celular (formato internacional)" value={numero} placeholder="+52 871 123 4567"
            onChange={(e) => setNumero(e.target.value)} />
          <Boton onClick={() => void ejecutar(() => guardarMiTelefono(numero), 'Celular guardado: ahora verifícalo')}>
            Guardar
          </Boton>
        </div>
      ) : (
        <div className="space-y-3 text-sm" data-testid="mi-telefono">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-slate-800">{telefono.telefono_mascara}</span>
            {telefono.verificado
              ? <Insignia tono="ok">Verificado</Insignia>
              : <Insignia tono="alerta">Sin verificar</Insignia>}
          </div>

          {!telefono.verificado && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-600">
                Te mandamos un código de 6 dígitos por el canal que elijas; vence en 10 minutos.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs">
                  <span className="mb-1 block font-medium text-slate-700">Por</span>
                  <select className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" value={canalCodigo}
                    aria-label="Canal del código" onChange={(e) => setCanalCodigo(e.target.value as CanalMensajeria)}>
                    <option value="sms">SMS</option>
                    <option value="whatsapp">WhatsApp</option>
                  </select>
                </label>
                <Boton variante="secundario" disabled={pidiendo} onClick={() => {
                  setPidiendo(true)
                  alFallar(null)
                  alAvisar(null)
                  setCodigoSolicitado(false)
                  setCodigo('')
                  void pedirCodigo(canalCodigo)
                    .then((r) => {
                      if (!r.enviado) {
                        alFallar(r.mensaje || 'No se pudo enviar el código. Intenta el otro canal o contacta al administrador.')
                        return
                      }
                      setCodigoSolicitado(true)
                      alAvisar(r.modo === 'stub'
                        ? 'Código generado en modo simulado de pruebas: no se envió a tu celular.'
                        : `Código aceptado por el proveedor de ${r.canal === 'whatsapp' ? 'WhatsApp' : 'SMS'}. Puede tardar en llegar.`)
                    })
                    .catch((e) => alFallar(mensajeDeError(e)))
                    .finally(() => setPidiendo(false))
                }}>Enviarme el código</Boton>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <Campo etiqueta="Código" value={codigo} inputMode="numeric" maxLength={6}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                <Boton disabled={pidiendo || codigoSolicitado === false || !/^\d{6}$/.test(codigo)} onClick={() => void ejecutar(() => verificarTelefono(codigo), 'Celular verificado')}>
                  Verificar
                </Boton>
              </div>
            </div>
          )}

          <div className="space-y-1">
            {(['whatsapp', 'sms'] as CanalMensajeria[]).map((canal) => (
              <label key={canal} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={telefono[canal].activo} disabled={!telefono.verificado}
                  aria-label={`Consentimiento para ${canal}`}
                  onChange={(e) => void ejecutar(() => fijarConsentimiento(canal, e.target.checked),
                    e.target.checked ? `Activaste ${canal}` : `Te diste de baja de ${canal}`)} />
                Acepto recibir avisos operativos por {canal === 'whatsapp' ? 'WhatsApp' : 'SMS'}
                {telefono[canal].baja_at && !telefono[canal].activo && (
                  <span className="text-xs text-slate-500">· baja el {fmtFecha(telefono[canal].baja_at)}</span>
                )}
              </label>
            ))}
          </div>

          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer font-medium text-slate-700">Aviso de privacidad</summary>
            <p className="mt-1">{telefono.aviso_privacidad}</p>
          </details>

          <Boton variante="fantasma"
            onClick={() => void ejecutar(borrarMiTelefono, 'Celular eliminado')}>Quitar mi celular</Boton>
        </div>
      )}
    </Tarjeta>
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
