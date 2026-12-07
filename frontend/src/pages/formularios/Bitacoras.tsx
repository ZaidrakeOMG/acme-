import { useEffect, useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { ReportePersonalizado } from './ReportePersonalizado'
import { GoogleDrivePanel } from './GoogleDrivePanel'
import { Aviso, Boton, Campo, Encabezado, Modal, Tabla, Tarjeta } from '../../components/ui'
import { useRecurso } from '../../hooks/useRecurso'
import { api, descargar, mensajeDeError } from '../../services/api'
import { abrirBlob } from '../../services/minutas'

type Ficha = { id: string; formulario: string; tecnico: string; unidad: string; codigo_unidad: string; enviado_at: string; referencia: string }
type Detalle = Ficha & { estado_cancelacion?: string; corrige?: string; folio: string; version: number; secciones: { titulo: string; campos: { clave: string; etiqueta: string; valor: string; evidencias: { nombre: string; tipo: string; etiqueta: string }[] }[] }[] }
type Listado = { filas: Ficha[]; total: number; pagina: number; limite: number }
const fecha = (v: string) => new Date(v).toLocaleString('es-MX', { timeZone: 'America/Monterrey' })

export function Bitacoras() {
  const { usuario } = useAuth()
  const [driveListo, setDriveListo] = useState(false)
  const [respaldo, setRespaldo] = useState<string | null>(null)
  const [estadoDocumento, setEstadoDocumento] = useState('')
  const [revisionDrive, setRevisionDrive] = useState(0)
  const [buscar, setBuscar] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [pagina, setPagina] = useState(1)
  const [editarReporte,setEditarReporte]=useState(false)
  const [detalle, setDetalle] = useState<Detalle | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const { datos, error, cargando } = useRecurso<Listado>('/formularios/bitacoras', { buscar, desde: desde || undefined, hasta: hasta || undefined, pagina: String(pagina) })
  useEffect(() => {
    setEstadoDocumento('')
    if (!detalle || !driveListo) return
    let vigente = true
    setEstadoDocumento('consultando')
    api<{ estado: string }>('/integraciones/google-drive/documentos/' + detalle.id + '/estado')
      .then(r => { if (vigente) setEstadoDocumento(r.estado) })
      .catch(() => { if (vigente) setEstadoDocumento('no_disponible') })
    return () => { vigente = false }
  }, [detalle?.id, driveListo, revisionDrive])

  async function descargarDrive(id: string) {
    setOcupado(true); setAviso('')
    try { abrirBlob(await descargar('/integraciones/google-drive/documentos/' + id + '/pdf'), 'bitacora-' + id + '.pdf') }
    catch (e) { setAviso(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  async function exportar() {
    setOcupado(true); setAviso('')
    try { abrirBlob(await descargar('/integraciones/google-drive/exportar', { buscar, desde: desde || undefined, hasta: hasta || undefined }), 'bitacoras.xlsx') }
    catch (e) { setAviso(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  async function ver(id: string) {
    setOcupado(true); setAviso('')
    try { setEditarReporte(false); setDetalle(await api<Detalle>('/formularios/bitacoras/' + id)) }
    catch (e) { setAviso(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  async function pdf(id: string) {
    setOcupado(true); setAviso('')
    try { abrirBlob(await descargar('/formularios/bitacoras/' + id + '/pdf'), 'bitacora-' + id + '.pdf') }
    catch (e) { setAviso(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  async function respaldar(id: string) {
    setOcupado(true); setAviso(''); setRespaldo(null)
    try {
      const r = await api<{ archivo_id: string }>('/integraciones/google-drive/respaldar/' + id, { metodo: 'POST' })
      setRespaldo(r.archivo_id); setRevisionDrive(v => v + 1)
    } catch (e) { setAviso(mensajeDeError(e)) }
    finally { setOcupado(false) }
  }
  return <div className="space-y-4">
    <Encabezado titulo="Bitácoras" descripcion="Historial de formularios, evidencias y respaldos documentales." acciones={<Boton variante="secundario" disabled={ocupado} onClick={() => void exportar()}>Exportar Excel</Boton>} />
    <GoogleDrivePanel administrador={usuario?.rol === 'superadmin'} alCambiar={setDriveListo} />
    <Tarjeta>
      {respaldo && <p role="status" className="mb-3 text-sm text-emerald-700">PDF respaldado correctamente. Consulta el documento desde Ver.</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Campo etiqueta="Buscar formulario, técnico o unidad" value={buscar} onChange={e => { setBuscar(e.target.value); setPagina(1) }} />
        <Campo etiqueta="Desde" type="date" value={desde} onChange={e => { setDesde(e.target.value); setPagina(1) }} />
        <Campo etiqueta="Hasta" type="date" value={hasta} onChange={e => { setHasta(e.target.value); setPagina(1) }} />
      </div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3"><span className="text-sm font-semibold">Registros</span><span className="text-xs tabular-nums text-slate-500">{datos?.total ?? 0} resultados</span></div>
      {(aviso || error) && <Aviso>{aviso || error}</Aviso>}
      {cargando ? <p role="status" className="text-sm">Consultando bitácoras…</p> : !error && <Tabla filas={datos?.filas ?? []} columnas={[
        { titulo: 'Referencia', celda: r => <span className="text-xs break-all" title={r.id}>{r.id}</span> },
        { titulo: 'Formulario', celda: r => <span className="font-medium">{r.formulario}</span> },
        { titulo: 'Técnico', celda: r => r.tecnico },
        { titulo: 'Unidad de negocio', celda: r => [r.codigo_unidad, r.unidad].filter(Boolean).join(' · ') || '—' },
        { titulo: 'Fecha de envío', celda: r => fecha(r.enviado_at) },
        { titulo: 'Entregable', celda: r => <div className="flex flex-wrap gap-2">
          <Boton variante="secundario" disabled={ocupado} onClick={() => void ver(r.id)}>Ver</Boton>
          <Boton disabled={ocupado} onClick={() => void pdf(r.id)}>PDF</Boton>
          {usuario?.rol === 'superadmin' && driveListo && <Boton variante="secundario" disabled={ocupado} onClick={() => void respaldar(r.id)}>Respaldar</Boton>}
        </div> },
      ]} />}
      <div className="mt-3 flex items-center justify-between gap-2 text-sm">
        <Boton variante="secundario" disabled={pagina <= 1 || cargando} onClick={() => setPagina(p => p - 1)}>Anterior</Boton>
        <span>{datos?.total ?? 0} registros · Página {pagina}</span>
        <Boton variante="secundario" disabled={cargando || !datos || pagina * datos.limite >= datos.total} onClick={() => setPagina(p => p + 1)}>Siguiente</Boton>
      </div>
    </Tarjeta>
    <Modal titulo="Detalle de bitácora" abierto={!!detalle} alCerrar={() => setDetalle(null)}>
      {detalle && <div className="space-y-4">
        <h3 className="font-semibold text-lg">{detalle.formulario}</h3>
        <p className="text-sm">{detalle.tecnico} · {fecha(detalle.enviado_at)}</p>
        <p className="text-sm">UN: {detalle.codigo_unidad} {detalle.unidad || '—'} · Folio: {detalle.folio || '—'} · Versión {detalle.version}</p>
        {detalle.secciones.map((s,i) => <section key={i}>
          <h4 className="font-semibold border-b pb-1">{s.titulo}</h4>
          {s.campos.map((c,j) => <div key={j} className="py-2">
            <p className="text-xs font-medium text-slate-500">{c.etiqueta}</p>
            <p className="text-sm whitespace-pre-wrap break-words">{c.valor}</p>
            {c.evidencias.map((e,k) => <p key={k} className="text-xs text-slate-600">{e.tipo}: {e.etiqueta || e.nombre}</p>)}
          </div>)}
        </section>)}
        {detalle.estado_cancelacion && <Aviso>Cancelación: {detalle.estado_cancelacion}. Se conserva el documento original.</Aviso>}
        {detalle.corrige && <p className="text-xs break-all">Corrige: {detalle.corrige}</p>}
        <div className="flex flex-wrap gap-2"><Boton variante="secundario" onClick={()=>setEditarReporte(v=>!v)}>{editarReporte?'Cerrar editor':'Abrir editor de reportes'}</Boton></div>
        <ReportePersonalizado key={detalle.id+String(editarReporte)} detalle={detalle} modo={editarReporte?'disenar':'usar'} />
        {!editarReporte&&<ReportePersonalizado key={detalle.id+'historial'} detalle={detalle} soloHistorial />}
        {aviso && <Aviso>{aviso}</Aviso>}
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Documentos</p>
          <p role="status" className="text-sm text-slate-600">Google Drive: {estadoDocumento === 'respaldado' ? 'Respaldado' : estadoDocumento === 'pendiente' ? 'Pendiente de respaldo' : estadoDocumento === 'consultando' ? 'Consultando…' : 'No disponible'}</p>
          <div className="flex flex-wrap gap-2">
            <Boton disabled={ocupado} onClick={() => void pdf(detalle.id)}>{ocupado ? 'Procesando…' : 'Generar PDF con evidencias'}</Boton>
            {estadoDocumento === 'respaldado' && <Boton variante="secundario" disabled={ocupado} onClick={() => void descargarDrive(detalle.id)}>Descargar respaldo de Drive</Boton>}
          </div>
        </div>
      </div>}
    </Modal>
  </div>
}
