import { useEffect, useState } from 'react'
import { Aviso, Boton, Campo, Insignia, Tarjeta } from './ui'
import { mensajeDeError } from '../services/api'
import { borrarMiTelefono, fijarConsentimiento, guardarMiTelefono, miTelefono, pedirCodigo, verificarTelefono } from '../services/mensajeria'
import type { CanalMensajeria, MiTelefono } from '../types/mensajeria'
import { fecha as fmtFecha } from '../pages/folios/comunes'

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
