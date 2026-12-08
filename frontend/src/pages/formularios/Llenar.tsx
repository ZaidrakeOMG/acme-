import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { SolicitarCancelacion } from './Cancelaciones'
import { Renderizador } from '../../components/formularios/Renderizador'
import { Aviso, Boton, Encabezado, Insignia, Modal } from '../../components/ui'
import { syncEngine } from '../../services/syncEngine'
import { api, mensajeDeError } from '../../services/api'
import { crearRespuesta, enviarRespuesta, esperarEvidencias, guardarRespuesta, obtenerEvidencias, obtenerFormulario, obtenerRespuesta } from '../../services/formularios/respuestas'
import { validar } from '../../services/formularios/validacion'
import type { Evidencia, Formulario, Respuesta } from '../../types/formularios'

type Calidad = { tamano_minimo_kb: number; resolucion_minima_ancho: number; resolucion_minima_alto: number; compresion_maxima_pct: number }

/**
 * Llenado de un formulario publicado: crea o reanuda una respuesta, guarda parcial (debounce) y envía.
 * Ruta: /formularios/llenar/:formularioId?respuesta=&origen=&referencia=&un_id=&equipo_id=&tenant_id=
 */
export function Llenar() {
  const { formularioId } = useParams()
  const [params] = useSearchParams()
  const navegar = useNavigate()
  const [formulario, setFormulario] = useState<Formulario | null>(null)
  const [respuesta, setRespuesta] = useState<Respuesta | null>(null)
  const [valores, setValores] = useState<Record<string, unknown>>({})
  const [evidencias, setEvidencias] = useState<Record<string, Evidencia[]>>({})
  const [calidad, setCalidad] = useState<Calidad | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mostrarErrores, setMostrarErrores] = useState(false)
  const [guardando, setGuardando] = useState<'idle' | 'guardando' | 'guardado'>('idle')
  const [confirmar, setConfirmar] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const envioEnCurso = useRef(false)
  const guardadoEnCurso = useRef<Promise<unknown>>(Promise.resolve())
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  const contexto = { tenant_id: params.get('tenant_id'), un_id: params.get('un_id'), equipo_id: params.get('equipo_id') }

  useEffect(() => {
    if (!formularioId) return
    ;(async () => {
      try {
        const f = await obtenerFormulario(formularioId)
        setFormulario(f)
        api<Calidad>('/formularios/calidad-foto-defaults').then(setCalidad).catch(() => setCalidad(null))
        const existente = params.get('respuesta')
        const r = existente ? await obtenerRespuesta(existente, params.get('mias') === 'true') : await crearRespuesta(f.id, params.get('origen') ?? 'independiente', contexto, params.get('referencia'))
        if (existente && typeof f.version_actual === 'number' && r.numero_version !== f.version_actual) {
          const esquema = await api<Formulario['esquema_json']>('/formularios/respuestas/'+r.id+'/esquema')
          setFormulario({...f,esquema_json:esquema})
        }
        setRespuesta(r)
        setValores(r.respuestas_json)
        const ev = await obtenerEvidencias(r.id)
        setEvidencias(ev.reduce<Record<string, Evidencia[]>>((acc, e) => ({ ...acc, [e.campo_clave]: [...(acc[e.campo_clave] ?? []), e] }), {}))
      } catch (e) {
        setError(mensajeDeError(e))
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formularioId, params.get('respuesta')])

  function cambiar(nuevos: Record<string, unknown>) {
    setValores(nuevos)
    if (!respuesta || respuesta.estado === 'enviado') return
    if (temporizador.current) clearTimeout(temporizador.current)
    setGuardando('guardando')
    const persistir = () => {
      guardadoEnCurso.current = guardadoEnCurso.current.catch(()=>undefined).then(async()=>{
        const r = await guardarRespuesta(respuesta.id, nuevos)
        setRespuesta(r)
        setGuardando('guardado')
      }).catch(e=>{setError(mensajeDeError(e));setGuardando('idle')})
    }
    if (!syncEngine.enLinea()) persistir()
    else temporizador.current = setTimeout(persistir, 600)
  }

  function solicitarEnvio() {
    if (!formulario || !respuesta || envioEnCurso.current) return
    setMostrarErrores(true)
    const ctx = { evidencias: Object.fromEntries(Object.entries(evidencias).map(([k, v]) => [k, v.map((e) => ({ tipo: e.tipo }))])), iniciadoAt: new Date(respuesta.iniciado_at) }
    const { errores } = validar(formulario.esquema_json, valores, ctx, true)
    if (errores.length) {
      setError(`Revisa ${errores.length} campo(s) antes de enviar`)
      return
    }
    setError(null)
    setConfirmar(true)
  }

  async function enviar() {
    if (!respuesta || !confirmar || envioEnCurso.current || respuesta.estado === 'enviado') return
    envioEnCurso.current = true
    setEnviando(true)
    setConfirmar(false)
    setError(null)
    try {
      if (temporizador.current) clearTimeout(temporizador.current)
      await guardadoEnCurso.current
      await guardarRespuesta(respuesta.id, valores)
      const r = await enviarRespuesta(respuesta.id)
      setRespuesta(r)
      setValores(r.respuestas_json)
      setGuardando('guardado')
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      envioEnCurso.current = false
      setEnviando(false)
    }
  }

  async function guardarYSalir() {
    if (!respuesta) return
    setEnviando(true)
    try {
      if (temporizador.current) clearTimeout(temporizador.current)
      await guardadoEnCurso.current
      await guardarRespuesta(respuesta.id, valores)
      await esperarEvidencias(respuesta.id)
      navegar(-1)
    } catch(e) {setError(mensajeDeError(e))}
    finally {setEnviando(false)}
  }

  if (error && (!formulario || !respuesta)) return <Aviso>{error}</Aviso>
  if (!formulario || !respuesta) return <p className="text-slate-500">Cargando formulario…</p>
  const enviado = respuesta.estado === 'enviado'

  return (
    <div className="mx-auto max-w-3xl">
      <Encabezado titulo={formulario.nombre} descripcion={formulario.descripcion || undefined}
                  acciones={<div className="flex items-center gap-2 text-xs text-slate-500">
                    <Insignia tono={enviado && !respuesta.pendiente_sync ? 'ok' : 'alerta'}>{enviado ? (respuesta.pendiente_sync ? 'Pendiente de sincronizar' : 'Enviado') : 'En progreso'}</Insignia>
                    <span>v{respuesta.numero_version}</span>
                    {!enviado && <span>{guardando === 'guardando' ? 'Guardando…' : guardando === 'guardado' ? 'Guardado' : ''}</span>}
                  </div>} />
      {enviado && respuesta.pendiente_sync && <div className="mb-4"><Aviso tipo="info">Formulario guardado en este dispositivo. Se enviará cuando haya conexión y se valide tu sesión.</Aviso></div>}
      {enviado && !respuesta.pendiente_sync && <div className="mb-4"><Aviso tipo="exito">Formulario enviado el {new Date(respuesta.enviado_at!).toLocaleString('es-MX')}. Es inmutable; la evidencia adicional va por el chat del folio.</Aviso></div>}
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <Renderizador esquema={formulario.esquema_json} respuestas={valores} onChange={cambiar} contexto={{ ...contexto, tenant_id: respuesta.tenant_id ?? contexto.tenant_id }}
                      respuestaId={respuesta.id} evidencias={evidencias} onEvidencias={(k, l) => setEvidencias((e) => ({ ...e, [k]: l }))}
                      soloLectura={enviado || enviando} mostrarErrores={mostrarErrores} iniciadoAt={new Date(respuesta.iniciado_at)} calidadDefaults={calidad} />
      </div>
      {enviado && !respuesta.pendiente_sync && <div className="mt-4"><SolicitarCancelacion rid={respuesta.id}/></div>}
      {!enviado && (
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Boton variante="secundario" disabled={enviando} onClick={() => void guardarYSalir()}>Guardar y salir</Boton>
          <Boton disabled={enviando} onClick={solicitarEnvio}>{enviando ? 'Enviando…' : 'Enviar formulario'}</Boton>
        </div>
      )}
      <Modal titulo="¿Estás seguro del envío de este formulario?" abierto={confirmar} alCerrar={() => setConfirmar(false)}>
        <p className="text-sm text-slate-600">Confirma que revisaste y corroboraste toda la información. Una vez enviado, no podrás modificarlo.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Boton variante="secundario" onClick={() => setConfirmar(false)}>Cancelar y revisar</Boton>
          <Boton onClick={() => void enviar()}>Confirmar envío</Boton>
        </div>
      </Modal>
    </div>
  )
}
