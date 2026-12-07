import {useEffect,useState} from 'react'
import {Aviso,Boton,Campo,Encabezado,Tabla,Tarjeta} from '../../components/ui'
import {useRecurso} from '../../hooks/useRecurso'
import {api,descargar,mensajeDeError} from '../../services/api'
import {abrirBlob} from '../../services/minutas'
import {ReportePersonalizado} from './ReportePersonalizado'

const RAIZ='/formularios/bitacoras-folios'
type Ficha={id:string;folio:string;folio_id:string;formulario:string;tecnico:string;unidad:string;codigo_unidad:string;enviado_at:string;recibido_at:string|null;iniciado_at:string;version:number;estado_folio:string;estado_envio:string;asignatario:string}
type Evidencia={id:string;nombre:string;tipo:string;etiqueta:string}
type Detalle=Ficha&{estado_cancelacion?:string;corrige?:string;secciones:{titulo:string;campos:{clave:string;etiqueta:string;valor:string;evidencias:Evidencia[]}[]}[];cancelaciones:{id:string;estado:string;motivo:string;resolucion?:string;solicitado_at:string;reemplazo_id?:string}[]}
type Listado={filas:Ficha[];total:number;pagina:number;limite:number}
type Pestaña='datos'|'evidencias'|'reportes'|'historial'
const fecha=(v:string|null|undefined)=>v?new Date(v).toLocaleString('es-MX',{timeZone:'America/Monterrey'}):'—'
const est=(v:string)=>v==='aprobada'?'Cancelado':v==='pendiente'?'En revisión':v==='completado'?'Completado':v?.replaceAll('_',' ')||'—'
function Estado({valor}:{valor:string}){return <span className={'inline-flex rounded-full px-2.5 py-1 text-xs font-medium '+(valor==='completado'?'bg-emerald-100 text-emerald-800':valor==='aprobada'?'bg-red-100 text-red-800':valor==='pendiente'?'bg-amber-100 text-amber-800':'bg-slate-100 text-slate-700')}>{est(valor)}</span>}
function EvidenciaVista({rid,e}:{rid:string;e:Evidencia}){
  const [url,setUrl]=useState(''),[error,setError]=useState(''),[ocupado,setOcupado]=useState(false)
  const ruta=RAIZ+'/'+rid+'/evidencias/'+e.id
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url])
  async function ver(){setOcupado(true);setError('');try{setUrl(URL.createObjectURL(await descargar(ruta+'/miniatura')))}catch(x){setError(mensajeDeError(x))}finally{setOcupado(false)}}
  async function bajar(){setOcupado(true);setError('');try{abrirBlob(await descargar(ruta),e.nombre)}catch(x){setError(mensajeDeError(x))}finally{setOcupado(false)}}
  return <div className="rounded-xl border p-3 space-y-2 min-w-0"><p className="text-xs uppercase tracking-wide text-slate-500">{e.tipo}</p><p className="text-sm font-medium break-words">{e.etiqueta||e.nombre}</p>{url&&<img className="max-h-64 w-full object-contain rounded bg-slate-50" src={url} alt={e.etiqueta||e.nombre}/>}<div className="flex flex-wrap gap-2">{['foto','firma','dibujo'].includes(e.tipo)&&!url&&<Boton variante="secundario" disabled={ocupado} onClick={()=>void ver()}>Vista previa</Boton>}<Boton variante="secundario" disabled={ocupado} onClick={()=>void bajar()}>Descargar original</Boton></div>{error&&<Aviso>{error}</Aviso>}</div>
}

export function BitacorasFolios(){
  const [buscar,setBuscar]=useState(''),[desde,setDesde]=useState(''),[hasta,setHasta]=useState(''),[pagina,setPagina]=useState(1)
  const [detalle,setDetalle]=useState<Detalle|null>(null),[ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState(''),[tab,setTab]=useState<Pestaña>('datos')
  const {datos,error,cargando}=useRecurso<Listado>(RAIZ,{buscar,desde:desde||undefined,hasta:hasta||undefined,pagina:String(pagina)})
  async function abrir(id:string){setOcupado(true);setAviso('');try{setDetalle(await api<Detalle>(RAIZ+'/'+id));setTab('datos')}catch(e){setAviso(mensajeDeError(e))}finally{setOcupado(false)}}
  if(detalle){
    const evidencias=detalle.secciones.flatMap(s=>s.campos.flatMap(c=>c.evidencias.map(e=>({...e,etiqueta:e.etiqueta||c.etiqueta}))))
    const tabs:{id:Pestaña;nombre:string}[]=[{id:'datos',nombre:'Datos y flujo'},{id:'evidencias',nombre:'Evidencias ('+evidencias.length+')'},{id:'reportes',nombre:'Diseñar reporte'},{id:'historial',nombre:'Histórico de envíos'}]
    return <div className="space-y-4">
      <Encabezado titulo={'Folio '+detalle.folio} descripcion="Detalle de la entrega y trazabilidad documental." acciones={<Boton variante="secundario" onClick={()=>setDetalle(null)}>Volver a Bitácoras de Folios</Boton>}/>
      <Tarjeta>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold text-slate-500">REFERENCIA ÚNICA DE ENVÍO</p><p className="break-all text-sm font-mono">{detalle.id}</p><h3 className="mt-2 text-lg font-semibold break-words">{detalle.formulario} · V{detalle.version}</h3></div><Estado valor={detalle.estado_cancelacion||'completado'}/></div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{[
          ['Folio / estado',detalle.folio+' · '+est(detalle.estado_folio)],['ID único del folio',detalle.folio_id],['Técnico remitente',detalle.tecnico],['Asignatario actual',detalle.asignatario||'—'],['Unidad',detalle.codigo_unidad+' '+detalle.unidad],['Inicio de captura',fecha(detalle.iniciado_at)],['Envío registrado',fecha(detalle.enviado_at)],['Registro en servidor',fecha(detalle.recibido_at)]
        ].map(([k,v])=><div key={k} className="rounded-lg bg-slate-50 p-3 text-slate-900"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 break-all text-sm font-medium">{v}</p></div>)}</div>
        {detalle.corrige&&<p className="mt-3 break-all text-sm">Corrige referencia: <button className="underline" onClick={()=>void abrir(detalle.corrige!)}>{detalle.corrige}</button></p>}
      </Tarjeta>
      <div role="tablist" aria-label="Detalle de folio" className="flex flex-wrap gap-2">{tabs.map(t=><button key={t.id} role="tab" aria-selected={tab===t.id} className={'rounded-lg border px-4 py-3 text-sm font-medium '+(tab===t.id?'bg-slate-800 text-white':'bg-white text-slate-700')} onClick={()=>setTab(t.id)}>{t.nombre}</button>)}</div>
      {aviso&&<Aviso>{aviso}</Aviso>}
      <Tarjeta>
        {tab==='datos'&&<div className="space-y-4">
          {detalle.cancelaciones.length>0&&<section className="rounded-xl border p-3 space-y-2"><h4 className="font-semibold">Flujo de cancelaciones y correcciones</h4>{detalle.cancelaciones.map(c=><div key={c.id} className="border-b pb-2 text-sm"><Estado valor={c.estado}/><p className="mt-1">{fecha(c.solicitado_at)} · {c.motivo}</p>{c.resolucion&&<p>{c.resolucion}</p>}{c.reemplazo_id&&c.reemplazo_id!==detalle.id&&<button type="button" disabled={ocupado} className="break-all underline" onClick={()=>void abrir(c.reemplazo_id!)}>Consultar corrección {c.reemplazo_id}</button>}</div>)}</section>}
          {detalle.secciones.map((s,i)=><section className="rounded-xl border p-4" key={i}><h4 className="font-semibold border-b pb-2">{s.titulo}</h4><div className="grid gap-3 sm:grid-cols-2">{s.campos.map(c=><div className="py-2" key={c.clave}><p className="text-xs text-slate-500 font-medium">{c.etiqueta}</p><p className="text-sm whitespace-pre-wrap break-words">{c.valor}</p>{c.evidencias.length>0&&<button type="button" className="text-xs underline" onClick={()=>setTab('evidencias')}>{c.evidencias.length} evidencia(s)</button>}</div>)}</div></section>)}
        </div>}
        {tab==='evidencias'&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{evidencias.length?evidencias.map(e=><EvidenciaVista key={e.id} rid={detalle.id} e={e}/>):<p className="text-sm text-slate-500">No hay evidencias registradas.</p>}</div>}
        <div hidden={tab!=='reportes'}><ReportePersonalizado key={detalle.id} detalle={detalle} raiz={RAIZ}/></div>
        {tab==='historial'&&<ReportePersonalizado key={detalle.id+'-historial'} detalle={detalle} raiz={RAIZ} soloHistorial/>}
      </Tarjeta>
    </div>
  }
  return <div className="space-y-4">
    <Encabezado titulo="Bitácoras de Folios" descripcion="Histórico de formularios enviados vinculados a folios, evidencias, versiones y entregables para clientes."/>
    <Tarjeta><div className="grid gap-3 sm:grid-cols-3"><Campo etiqueta="Buscar folio, referencia, técnico o unidad" value={buscar} onChange={e=>{setBuscar(e.target.value);setPagina(1)}}/><Campo etiqueta="Desde" type="date" value={desde} onChange={e=>{setDesde(e.target.value);setPagina(1)}}/><Campo etiqueta="Hasta" type="date" value={hasta} onChange={e=>{setHasta(e.target.value);setPagina(1)}}/></div><p className="mt-3 text-xs text-slate-500">Zona horaria: Monterrey · Se muestran entregas enviadas, no borradores.</p></Tarjeta>
    <Tarjeta>
      <div className="flex items-center justify-between gap-2 mb-3"><h3 className="font-semibold">Histórico de entregas</h3><span className="text-sm tabular-nums text-slate-500">{datos?.total??0} resultados</span></div>
      {(aviso||error)&&<Aviso>{aviso||error}</Aviso>}
      {cargando?<p role="status">Consultando folios…</p>:!error&&<Tabla filas={datos?.filas??[]} vacio="No hay formularios enviados vinculados a folios con estos filtros." columnas={[
        {titulo:'Referencia / Folio',celda:r=><button type="button" disabled={ocupado} className="block text-left min-w-36 hover:underline" onClick={()=>void abrir(r.id)}><b>{r.folio}</b><span className="block text-xs break-all text-slate-500">{r.id}</span></button>},
        {titulo:'Formulario / versión',celda:r=><div className="min-w-40"><b className="break-words">{r.formulario}</b><p className="text-xs text-slate-500">V{r.version}</p></div>},
        {titulo:'Estado',celda:r=><Estado valor={r.estado_envio}/>},
        {titulo:'Enviado',celda:r=>fecha(r.enviado_at)},
        {titulo:'Servidor',celda:r=>fecha(r.recibido_at)},
        {titulo:'Remitente',celda:r=>r.tecnico},
        {titulo:'Asignatario actual',celda:r=>r.asignatario||'—'},
        {titulo:'Unidad',celda:r=>[r.codigo_unidad,r.unidad].filter(Boolean).join(' · ')},
        {titulo:'Acciones',celda:r=><Boton variante="secundario" disabled={ocupado} onClick={()=>void abrir(r.id)}>Abrir</Boton>}
      ]}/>}
      <div className="mt-4 flex items-center justify-between gap-2 text-sm"><Boton variante="secundario" disabled={pagina===1||cargando} onClick={()=>setPagina(p=>p-1)}>Anterior</Boton><span>Página {pagina}</span><Boton variante="secundario" disabled={cargando||!datos||pagina*datos.limite>=datos.total} onClick={()=>setPagina(p=>p+1)}>Siguiente</Boton></div>
    </Tarjeta>
  </div>
}
