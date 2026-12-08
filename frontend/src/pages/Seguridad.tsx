import { useEffect, useState } from 'react'
import { usarAsistenteVisible, guardarAsistenteVisible } from '../services/asistenteBurbuja'
import { borrarMiTelefono, fijarConsentimiento, guardarMiTelefono, miTelefono, pedirCodigo, verificarTelefono } from '../services/mensajeria'
import type { CanalMensajeria, MiTelefono } from '../types/mensajeria'
import { fecha as fmtFecha } from './folios/comunes'
import { PreferenciasNotificaciones } from '../components/PreferenciasNotificaciones'
import { FotoPerfil } from '../components/FotoPerfil'
import { SelectorApariencia } from '../components/SelectorApariencia'
import { Aviso, Boton, Campo, Encabezado, Insignia, Tarjeta } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import { api, mensajeDeError } from '../services/api'
import type { MfaSetupSalida, MfaVerificarSalida } from '../types/api'

/** Enrolamiento MFA voluntario, regeneración de códigos y cambio de contraseña. */
export function Seguridad() {
  const { usuario, recargarPerfil } = useAuth()
  const asistenteVisible = usarAsistenteVisible(usuario?.id ?? '')
  const [setup, setSetup] = useState<MfaSetupSalida | null>(null)
  const [codigo, setCodigo] = useState('')
  const [codigos, setCodigos] = useState<string[] | null>(null)
  const [mensaje, setMensaje] = useState<{ tipo: 'error' | 'exito'; texto: string } | null>(null)
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  if (!usuario) return null

  async function ejecutar(accion: () => Promise<void>) {
    setMensaje(null)
    try {
      await accion()
    } catch (e) {
      setMensaje({ tipo: 'error', texto: mensajeDeError(e) })
    }
  }

  return (
    <div className="space-y-6">
      <Encabezado titulo="Configuración de mi cuenta" descripcion="Fotografía, apariencia, verificación en dos pasos y contraseña." />
      <FotoPerfil />
      <SelectorApariencia />
      <Tarjeta titulo="Asistente ACMA">
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={asistenteVisible} onChange={e => guardarAsistenteVisible(usuario.id, e.target.checked)} /> Mostrar asistente flotante de ACMA</label>
        <p className="mt-2 text-xs text-slate-500">Puedes ocultarlo por completo en este dispositivo y activarlo nuevamente aquí. No afecta las notificaciones.</p>
      </Tarjeta>
      <PreferenciasNotificaciones />
      <ConfiguracionCelular />
      {mensaje && <Aviso tipo={mensaje.tipo}>{mensaje.texto}</Aviso>}

      <Tarjeta titulo="Verificación en dos pasos (TOTP)">
        {codigos ? (
          <div className="space-y-3">
            <Aviso tipo="info">Guarda estos códigos de recuperación; se muestran una sola vez.</Aviso>
            <ul aria-label="Códigos de recuperación" className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-4 font-mono text-sm sm:grid-cols-5">
              {codigos.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <Boton variante="secundario" onClick={() => setCodigos(null)}>Listo</Boton>
          </div>
        ) : usuario.mfa_habilitado ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">MFA activo{usuario.mfa_obligatorio ? ' (obligatorio para tu rol)' : ''}.</p>
            <div className="flex max-w-md items-end gap-2">
              <Campo etiqueta="Código actual de la app" inputMode="numeric" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
              <Boton variante="secundario" onClick={() => void ejecutar(async () => {
                const r = await api<{ codigos_recuperacion: string[] }>('/auth/mfa/codigos-recuperacion', { metodo: 'POST', cuerpo: { codigo } })
                setCodigos(r.codigos_recuperacion)
                setCodigo('')
              })}>Nuevos códigos</Boton>
              {!usuario.mfa_obligatorio && (
                <Boton variante="peligro" onClick={() => void ejecutar(async () => {
                  await api('/auth/mfa/disable', { metodo: 'POST', cuerpo: { codigo } })
                  setCodigo('')
                  await recargarPerfil()
                  setMensaje({ tipo: 'exito', texto: 'MFA deshabilitado' })
                })}>Deshabilitar</Boton>
              )}
            </div>
          </div>
        ) : setup ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Escanea el código con tu app autenticadora y escribe el código generado.</p>
            <img src={setup.qr_svg} alt="Código QR para la app autenticadora" className="h-44 w-44" />
            <p className="text-xs text-slate-500">Clave manual: <code className="select-all font-mono">{setup.secreto}</code></p>
            <div className="flex max-w-sm items-end gap-2">
              <Campo etiqueta="Código" inputMode="numeric" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
              <Boton onClick={() => void ejecutar(async () => {
                const r = await api<MfaVerificarSalida>('/auth/mfa/verify', { metodo: 'POST', cuerpo: { codigo } })
                setCodigos(r.codigos_recuperacion)
                setSetup(null)
                setCodigo('')
                await recargarPerfil()
              })}>Activar</Boton>
            </div>
          </div>
        ) : (
          <Boton onClick={() => void ejecutar(async () => setSetup(await api<MfaSetupSalida>('/auth/mfa/setup', { metodo: 'POST', cuerpo: {} })))}>
            Activar MFA
          </Boton>
        )}
      </Tarjeta>

      <Tarjeta titulo="Cambiar contraseña">
        <form
          className="grid max-w-md gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void ejecutar(async () => {
              await api('/auth/cambiar-contrasena', { metodo: 'POST', cuerpo: { actual, nueva } })
              setActual('')
              setNueva('')
              setMensaje({ tipo: 'exito', texto: 'Contraseña actualizada' })
            })
          }}
        >
          <Campo etiqueta="Contraseña actual" type="password" autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} />
          <Campo etiqueta="Nueva contraseña (10+ caracteres, mayúscula, minúscula, número y símbolo)" type="password" autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} />
          <Boton type="submit">Actualizar</Boton>
        </form>
      </Tarjeta>
    </div>
  )
}

/** Configuración opcional: no es necesaria para recibir avisos push de ACMA. */
export function ConfiguracionCelular() {
  const [abierto, setAbierto] = useState(false)
  return <section className="space-y-2">
    <Boton variante="secundario" aria-expanded={abierto} onClick={() => setAbierto(v => !v)}>
      {abierto ? 'Ocultar WhatsApp y SMS' : 'Configurar WhatsApp y SMS (opcional)'}
    </Boton>
    {abierto && <EditorCelular />}
  </section>
}

function EditorCelular() {
  const [telefono, setTelefono] = useState<MiTelefono | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  useEffect(() => {
    let vigente = true
    void miTelefono().then(t => { if (vigente) setTelefono(t) }).catch(e => { if (vigente) setError(mensajeDeError(e)) })
    return () => { vigente = false }
  }, [])
  return <div className="space-y-2">
    {error && <Aviso>{error}</Aviso>}
    {aviso && <Aviso tipo="exito">{aviso}</Aviso>}
    <MiCelular telefono={telefono} alCambiar={setTelefono} alAvisar={setAviso} alFallar={setError} />
  </div>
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
