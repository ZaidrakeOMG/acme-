/**
 * Escrituras de respuestas de formularios. Toda escritura pasa por aquí para que P05 pueda interceptarla con la cola
 * offline (IndexedDB) sin tocar el renderizador: basta con sustituir `transporte`.
 */
import { api, descargar, ErrorAPI } from '../api'
import { baseLocal, type RespuestaBorrador, type EvidenciaPendiente } from '../db'
import { syncEngine, esSinConexion } from '../syncEngine'
import type { ContextoRespuesta, Evidencia, Formulario, OpcionCatalogo, Respuesta } from '../../types/formularios'

export interface EvidenciaSubida {
  archivo: Blob
  nombre: string
  campoClave: string
  etiqueta?: string | null
  orden?: number
  anotaciones?: Record<string, unknown>
  imagenAnotada?: Blob | null
  geolat?: number | null
  geolng?: number | null
}

export interface Transporte {
  crear(formularioId: string, origen: string, contexto: ContextoRespuesta, referenciaId?: string | null): Promise<Respuesta>
  guardar(respuestaId: string, respuestas: Record<string, unknown>, dispositivo?: Record<string, unknown>): Promise<Respuesta>
  enviar(respuestaId: string): Promise<Respuesta>
  subirEvidencia(respuestaId: string, e: EvidenciaSubida): Promise<Evidencia>
  eliminarEvidencia(respuestaId: string, evidenciaId: string): Promise<void>
}

const transporteHttp: Transporte = {
  crear: (formularioId, origen, contexto, referenciaId) =>
    api<Respuesta>(`/formularios/${formularioId}/respuestas`, { metodo: 'POST', cuerpo: { origen, contexto, referencia_id: referenciaId ?? null, dispositivo: dispositivo() } }),
  guardar: (respuestaId, respuestas, disp) =>
    api<Respuesta>(`/formularios/respuestas/${respuestaId}`, { metodo: 'PUT', cuerpo: { respuestas, dispositivo: disp ?? dispositivo() } }),
  enviar: (respuestaId) => api<Respuesta>(`/formularios/respuestas/${respuestaId}/enviar`, { metodo: 'POST' }),
  subirEvidencia: (respuestaId, e) => {
    const f = new FormData()
    f.append('archivo', e.archivo, e.nombre)
    f.append('campo_clave', e.campoClave)
    if (e.etiqueta) f.append('etiqueta', e.etiqueta)
    if (e.orden !== undefined) f.append('orden', String(e.orden))
    if (e.anotaciones) f.append('anotaciones', JSON.stringify(e.anotaciones))
    if (e.imagenAnotada) f.append('imagen_anotada', e.imagenAnotada, 'anotada.png')
    if (e.geolat != null) f.append('geolat', String(e.geolat))
    if (e.geolng != null) f.append('geolng', String(e.geolng))
    return api<Evidencia>(`/formularios/respuestas/${respuestaId}/evidencias`, { metodo: 'POST', formulario: f })
  },
  eliminarEvidencia: async (respuestaId, evidenciaId) => {
    await api(`/formularios/respuestas/${respuestaId}/evidencias/${evidenciaId}`, { metodo: 'DELETE' })
  },
}

let transporte: Transporte = transporteHttp

/** P05: `usarTransporte(colaOffline)` intercepta todas las escrituras. */
export function usarTransporte(t: Transporte | null) {
  transporte = t ?? transporteHttp
}

export function dispositivo(): Record<string, unknown> {
  if (typeof navigator === 'undefined') return {}
  return { user_agent: navigator.userAgent.slice(0, 200), en_linea: navigator.onLine, idioma: navigator.language }
}

export const crearRespuesta = (formularioId: string, origen: string, contexto: ContextoRespuesta, referenciaId?: string | null) =>
  transporte.crear(formularioId, origen, contexto, referenciaId)

/** Única puerta de escritura de valores (guardado parcial, reanudable). */
export const guardarRespuesta = (respuestaId: string, respuestas: Record<string, unknown>) => transporte.guardar(respuestaId, respuestas)

// Evita sellar o abandonar una respuesta mientras se está guardando una evidencia.
const subidasActivas = new Map<string, Set<Promise<Evidencia>>>()
export async function esperarEvidencias(respuestaId: string): Promise<void> {
  const pendientes = subidasActivas.get(respuestaId)
  if (pendientes?.size) await Promise.all([...pendientes])
}
export const enviarRespuesta = async (respuestaId: string) => {
  await esperarEvidencias(respuestaId)
  return transporte.enviar(respuestaId)
}
export async function subirEvidencia(respuestaId: string, e: EvidenciaSubida): Promise<Evidencia> {
  const pendientes = subidasActivas.get(respuestaId) ?? new Set<Promise<Evidencia>>()
  subidasActivas.set(respuestaId, pendientes)
  const subida = Promise.resolve().then(() => transporte.subirEvidencia(respuestaId, e))
  pendientes.add(subida)
  try { return await subida }
  finally {
    pendientes.delete(subida)
    if (!pendientes.size) subidasActivas.delete(respuestaId)
  }
}
export const eliminarEvidencia = (respuestaId: string, evidenciaId: string) => transporte.eliminarEvidencia(respuestaId, evidenciaId)

export interface MiFormularioLocal { formulario: Formulario; en_progreso: Respuesta[]; enviados: number }

function sinRed() { return new ErrorAPI(0, { codigo: 'SIN_CONEXION', mensaje: 'Este dato aún no está descargado en el dispositivo.' }) }
export function desdeBorrador(b: RespuestaBorrador): Respuesta {
  return { id:b.id, formulario_id:b.formulario_id, version_id:'', numero_version:0,
    tenant_id: (b.contexto.tenant_id as string | null) ?? null, un_id:(b.contexto.un_id as string | null) ?? null,
    equipo_id:(b.contexto.equipo_id as string | null) ?? null, origen:b.origen, referencia_id:b.referencia_id,
    respuestas_json:b.respuestas, estado:b.estado, iniciado_at:b.iniciado_at,
    enviado_at:b.estado === 'enviado' ? b.actualizado : null, inmutable:b.estado === 'enviado',
    nombre_formulario:null, errores:[], pendiente_sync:true }
}
async function guardarCacheRespuesta(r: Respuesta, db = baseLocal) {
  if (r.estado !== 'en_progreso') return
  await db.respuestas_borrador.put({id:r.id, formulario_id:r.formulario_id, origen:r.origen, referencia_id:r.referencia_id,
    contexto:{tenant_id:r.tenant_id, un_id:r.un_id, equipo_id:r.equipo_id}, respuestas:r.respuestas_json,
    estado:r.estado,iniciado_at:r.iniciado_at,actualizado:new Date().toISOString(),creada_offline:false})
}
export async function cargarMisFormularios(): Promise<MiFormularioLocal[]> {
  const db = baseLocal
  let filas: MiFormularioLocal[] | undefined
  if (syncEngine.enLinea()) {
    try {
      filas = await api<MiFormularioLocal[]>('/formularios/mis-formularios')
      if (db !== baseLocal) throw sinRed()
      await db.metadatos.put({clave:'mis.formularios', valor:filas.map(x=>({formulario:x.formulario,enviados:x.enviados,en_progreso:[]})), actualizado:new Date().toISOString()})
      const pendientes = await db.mutaciones_pendientes.toArray()
      for (const f of filas) for (const r of f.en_progreso) {
        if (!pendientes.some(m=>m.payload.respuesta_id===r.id)) await guardarCacheRespuesta(r, db)
      }
    } catch (e) { if (!esSinConexion(e)) throw e }
  }
  if (db !== baseLocal) throw sinRed()
  filas ??= (await db.metadatos.get('mis.formularios'))?.valor as MiFormularioLocal[] | undefined
  if (!filas) throw sinRed()
  const locales = await db.respuestas_borrador.toArray()
  const cola = await db.mutaciones_pendientes.toArray()
  return filas.map(x=>{
    const rs = new Map(x.en_progreso.map(r=>[r.id,r]))
    for (const b of locales.filter(b=>b.formulario_id===x.formulario.id)) {
      if (b.estado==='enviado') { rs.delete(b.id); continue }
      if (!syncEngine.enLinea() || b.creada_offline || cola.some(m=>m.payload.respuesta_id===b.id)) rs.set(b.id,desdeBorrador(b))
    }
    return {...x,en_progreso:[...rs.values()]}
  })
}
export async function obtenerRespuesta(respuestaId: string, mias = false): Promise<Respuesta> {
  const db = baseLocal
  const b = await db.respuestas_borrador.get(respuestaId)
  const cola = await db.mutaciones_pendientes.toArray()
  if (b && (!syncEngine.enLinea() || cola.some(m=>m.payload.respuesta_id===respuestaId))) return desdeBorrador(b)
  if (syncEngine.enLinea()) {
    try {
      const id = await syncEngine.resolverId(respuestaId) ?? respuestaId
      const r = await api<Respuesta>(`/formularios/respuestas/${id}`, { params: mias ? { mias: true } : {} })
      if (db !== baseLocal) throw sinRed()
      await guardarCacheRespuesta(r, db)
      return r
    } catch(e) { if (!esSinConexion(e)) throw e }
  }
  if (b?.estado==='en_progreso') return desdeBorrador(b)
  throw sinRed()
}
export function evidenciaLocal(e: EvidenciaPendiente): Evidencia {
  const tipo:Evidencia['tipo'] = e.nombre.startsWith('firma')?'firma':e.nombre.startsWith('dibujo')?'dibujo':e.mime.startsWith('image/')?'foto':e.mime.startsWith('audio/')?'audio':'archivo'
  return {id:e.id_cliente,created_at:e.creado,respuesta_id:e.respuesta_id,campo_clave:e.campo_clave,tipo,nombre_original:e.nombre,mime:e.mime,bytes:e.blob.size,
    ancho_px:null,alto_px:null,etiqueta:e.etiqueta??null,orden:0,hash_sha256:e.hash_sha256,anotaciones_json:{},calidad:{pendiente:true}}
}
export async function obtenerEvidencias(respuestaId: string): Promise<Evidencia[]> {
  const db = baseLocal
  const id = await syncEngine.resolverId(respuestaId) ?? respuestaId
  let remotas: Evidencia[] = []
  if (syncEngine.enLinea() && (!(await baseLocal.respuestas_borrador.get(respuestaId))?.creada_offline || id !== respuestaId)) {
    try {
      remotas = await api<Evidencia[]>(`/formularios/respuestas/${id}/evidencias`)
      if (db !== baseLocal) throw sinRed()
      await db.metadatos.put({clave:'evidencias:'+id,valor:remotas,actualizado:new Date().toISOString()})
    } catch(e) { if (!esSinConexion(e)) throw e; remotas = ((await db.metadatos.get('evidencias:'+id))?.valor as Evidencia[] | undefined) ?? [] }
  } else remotas = ((await baseLocal.metadatos.get('evidencias:'+id))?.valor as Evidencia[] | undefined) ?? []
  if (db !== baseLocal) throw sinRed()
  const locales = (await db.evidencias_pendientes.where('respuesta_id').anyOf(respuestaId,id).toArray()).map(evidenciaLocal)
  return [...remotas, ...locales.filter(e=>!remotas.some(r=>r.hash_sha256===e.hash_sha256 && r.campo_clave===e.campo_clave))]
}
export async function obtenerFormulario(formularioId: string): Promise<Formulario> {
  const db = baseLocal
  if (syncEngine.enLinea()) {
    try {
      const f = await api<Formulario>(`/formularios/${formularioId}`)
      if (db !== baseLocal) throw sinRed()
      await db.formularios_cache.put({id:f.id,tipo:f.tipo,updated_at:f.updated_at??'',datos:f as unknown as Record<string,unknown>})
      return f
    } catch(e) { if(!esSinConexion(e)) throw e }
  }
  if (db !== baseLocal) throw sinRed()
  const mis = (await db.metadatos.get('mis.formularios'))?.valor as MiFormularioLocal[] | undefined
  const f = mis?.find(x=>x.formulario.id===formularioId)?.formulario ?? (await db.formularios_cache.get(formularioId))?.datos as unknown as Formulario | undefined
  if (!f) throw sinRed()
  return f
}
export async function descargarEvidencia(respuestaId: string, evidenciaId: string): Promise<Blob> {
  const local = await baseLocal.evidencias_pendientes.get(evidenciaId)
  if (local && local.respuesta_id === respuestaId) return local.blob
  return descargar(`/formularios/respuestas/${await syncEngine.resolverId(respuestaId) ?? respuestaId}/evidencias/${evidenciaId}/archivo`)
}

/** Vista previa pequeña: no descarga originales remotos al abrir un formulario. */
export async function descargarMiniaturaEvidencia(respuestaId: string, evidenciaId: string): Promise<Blob> {
  const db = baseLocal
  const local = await db.evidencias_pendientes.get(evidenciaId)
  if (db !== baseLocal) throw sinRed()
  if (local && local.respuesta_id === respuestaId) return local.blob
  const id = await syncEngine.resolverId(respuestaId) ?? respuestaId
  if (db !== baseLocal) throw sinRed()
  return descargar(`/formularios/respuestas/${id}/evidencias/${evidenciaId}/miniatura`)
}

const cacheOpciones = new Map<string, Promise<{ opciones: OpcionCatalogo[]; aviso: string | null }>>()

/** Opciones de un catálogo del sistema (con contexto y cascada), cacheadas por consulta. */
export function opcionesCatalogo(params: Record<string, string | undefined>) {
  const clave = JSON.stringify(params)
  if (!cacheOpciones.has(clave)) {
    const promesa = api<{ opciones: OpcionCatalogo[]; aviso: string | null }>('/formularios/opciones', { params }).catch((e) => {
      cacheOpciones.delete(clave)
      throw e
    })
    cacheOpciones.set(clave, promesa)
  }
  return cacheOpciones.get(clave)!
}

export function limpiarCacheOpciones() {
  cacheOpciones.clear()
}
