import {useEffect,useState} from 'react'
import {Aviso,Boton,Campo,Encabezado,Tabla,Tarjeta} from '../../components/ui'
import {useRecurso} from '../../hooks/useRecurso'
import {api,descargar,mensajeDeError} from '../../services/api'
import {abrirBlob} from '../../services/minutas'
import {ReportePersonalizado,COLUMNAS_HISTORICO,type Plantilla} from './ReportePersonalizado'

const RAIZ='/formularios/bitacoras-folios'
type Ficha={id:string;folio:string;folio_id:string;formulario:string;tecnico:string;unidad:string;codigo_unidad:string;enviado_at:string;recibido_at:string|null;iniciado_at:string;version:number;estado_folio:string;estado_envio:string;asignatario:string;cliente:string;valores?:Record<string,string>;faltantes?:string[];referencia?:string}
type Evidencia={id:string;nombre:string;tipo:string;etiqueta:string}
type Detalle=Ficha&{estado_cancelacion?:string;corrige?:string;secciones:{titulo:string;campos:{clave:string;etiqueta:string;valor:string;evidencias:Evidencia[]}[]}[];cancelaciones:{id:string;estado:string;motivo:string;resolucion?:string;solicitado_at:string;reemplazo_id?:string}[]}
type Listado={filas:Ficha[];total:number;pagina:number;limite:number;plantilla_id?:string|null}
type Fuente={id:string;formulario:string;cliente:string;prestador:string;plantillas:Plantilla[]}
type Pestaña='datos'|'evidencias'|'reportes'|'historial'
type Modo='historico'|'disenador'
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
  const [modo,setModo]=useState<Modo>('disenador')
  const [fuenteId,setFuenteId]=useState('')
  const [activa,setActiva]=useState<Plantilla|null>(null)
  const catalogo=useRecurso<Fuente[]>(RAIZ+'/fuentes')
  const fuentes=catalogo.datos??[]
  const fuente=fuentes.find(f=>f.id===fuenteId)??fuentes[0]
  const muestra=useRecurso<Detalle>(modo==='disenador'&&fuente?RAIZ+'/'+fuente.id:null)
  const plantillas=fuentes.flatMap(f=>f.plantillas.map(p=>({p,etiqueta:f.cliente+' · '+f.formulario+' · '+f.prestador})))
  const [buscar,setBuscar]=useState(''),[desde,setDesde]=useState(''),[hasta,setHasta]=useState(''),[pagina,setPagina]=useState(1)
  const [detalle,setDetalle]=useState<Detalle|null>(null),[ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState(''),[tab,setTab]=useState<Pestaña>('datos')
  const [buscarEstable,setBuscarEstable]=useState(buscar)
  useEffect(()=>{const t=setTimeout(()=>setBuscarEstable(buscar),350);return ()=>clearTimeout(t)},[buscar])
  const {datos,error,cargando}=useRecurso<Listado>(modo==='historico'&&activa?RAIZ:null,{buscar:buscarEstable,desde:desde||undefined,hasta:hasta||undefined,pagina:String(pagina),plantilla_id:activa?.id})
  const listado=datos?.plantilla_id===activa?.id?datos:null
  async function abrir(id:string){setOcupado(true);setAviso('');try{setDetalle(await api<Detalle>(RAIZ+'/'+id));setTab('reportes')}catch(e){setAviso(mensajeDeError(e))}finally{setOcupado(false)}}
  function cambiarModo(nuevo:Modo){
    if(nuevo===modo)return
    setModo(nuevo);setDetalle(null);setAviso('');setPagina(1)
  }
  function guardar(p:Plantilla){
    setActiva(p);setModo('historico');setDetalle(null);setPagina(1);setBuscar('');setDesde('');setHasta('');setAviso('');void catalogo.recargar()
  }
  function elegirPlantilla(id:string){
    const p=plantillas.find(x=>x.p.id===id)?.p
    if(p){setActiva(p);setPagina(1);setDetalle(null);setAviso('')}
    else if(!id){setActiva(null);setPagina(1);setDetalle(null)}
  }
  const navegacion=<div role="tablist" aria-label="Modos de Bitácoras de Folios" className="grid gap-3 sm:grid-cols-2">
    {([{id:'disenador',titulo:'Diseñador de reportes',descripcion:'Configura los campos y guarda un diseño',numero:'01'},{id:'historico',titulo:'Histórico de folios',descripcion:'Elige un diseño y consulta los folios',numero:'02'}] as const).map(m=><button key={m.id} type="button" role="tab" aria-selected={modo===m.id} onClick={()=>cambiarModo(m.id)} disabled={ocupado} className={'flex items-center gap-3 rounded-2xl border p-4 text-left transition min-w-0 '+(modo===m.id?'border-[#92203b] bg-[#92203b]/10 ring-1 ring-[#92203b]':'border-slate-200 bg-white hover:border-[#92203b]')}><span className="rounded-lg bg-[#92203b] text-white px-3 py-2 font-semibold text-sm">{m.numero}</span><span className="min-w-0"><span className="block font-semibold text-slate-900">{m.titulo}</span><span className="block text-xs text-slate-600 mt-1">{m.descripcion}</span></span></button>)}
  </div>
  if(modo==='disenador'){
    return <div className="space-y-4">
      <Encabezado titulo="Bitácoras de Folios" descripcion="Diseña primero cómo quieres visualizar y entregar tus folios."/>
      {navegacion}
      <Tarjeta><div className="space-y-3"><h3 className="font-semibold">Selecciona el cliente y formulario de origen</h3><p className="text-sm text-slate-500">ACMA utiliza automáticamente una captura real de ese formulario como ejemplo. No necesitas buscar un folio en el histórico.</p>
      {catalogo.error&&<Aviso>{catalogo.error}</Aviso>}
      <label className="block text-sm">Origen del diseño<select className="mt-1 w-full rounded-lg border p-3" value={fuente?.id??''} onChange={e=>setFuenteId(e.target.value)}><option value="" disabled>Selecciona un origen</option>{fuentes.map(f=><option key={f.id} value={f.id}>{f.cliente} · {f.formulario} · {f.prestador}</option>)}</select></label>
      {catalogo.cargando&&!fuentes.length&&<p role="status">Consultando orígenes…</p>}
      {catalogo.datos!==null&&!fuentes.length&&!catalogo.cargando&&!catalogo.error&&<Aviso>No hay formularios de folios enviados todavía. Se necesita una captura real para crear el diseño.</Aviso>}
      <Boton variante="secundario" disabled={catalogo.cargando} onClick={()=>void catalogo.recargar()}>{catalogo.cargando?'Actualizando…':'Actualizar orígenes'}</Boton>
      </div></Tarjeta>
      {muestra.error&&<Aviso>{muestra.error}</Aviso>}
      {fuente&&muestra.datos?.id===fuente.id&&!muestra.error?<Tarjeta><p className="text-xs text-slate-500 mb-3">Ejemplo: {muestra.datos.folio} · {muestra.datos.tecnico}</p><ReportePersonalizado key={'diseno-'+fuente.id} detalle={muestra.datos} raiz={RAIZ} modo="disenar" onGuardar={guardar}/></Tarjeta>:fuente&&!muestra.error&&<p role="status">Cargando campos del formulario…</p>}
    </div>
  }
  if(detalle){
    const evidencias=detalle.secciones.flatMap(s=>s.campos.flatMap(c=>c.evidencias.map(e=>({...e,etiqueta:e.etiqueta||c.etiqueta}))))
    const tabs:{id:Pestaña;nombre:string}[]=[{id:'datos',nombre:'Datos y flujo'},{id:'evidencias',nombre:'Evidencias ('+evidencias.length+')'},{id:'reportes',nombre:'Generar y enviar'},{id:'historial',nombre:'Histórico de envíos'}]
    return <div className="space-y-4">
      <Encabezado titulo={'Folio '+detalle.folio} descripcion="Detalle de la entrega y trazabilidad documental." acciones={<Boton variante="secundario" onClick={()=>setDetalle(null)}>Volver a Bitácoras de Folios</Boton>}/>
      {navegacion}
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
        <div hidden={tab!=='reportes'}><ReportePersonalizado key={detalle.id+activa?.id} detalle={detalle} raiz={RAIZ} modo="usar" plantillaInicial={activa??undefined}/></div>
        {tab==='historial'&&<ReportePersonalizado key={detalle.id+'-historial'} detalle={detalle} raiz={RAIZ} soloHistorial/>}
      </Tarjeta>
    </div>
  }
  return <div className="space-y-4">
    <Encabezado titulo="Bitácoras de Folios" descripcion="Histórico de formularios enviados vinculados a folios, evidencias, versiones y entregables para clientes."/>
    {navegacion}
    <Tarjeta><div className="space-y-3"><h3 className="font-semibold">Selecciona el diseño del histórico</h3><label className="block text-sm">Diseño y versión<select className="mt-1 block w-full rounded-lg border p-3" value={activa?.id??''} onChange={e=>elegirPlantilla(e.target.value)}><option value="">Seleccionar diseño guardado</option>{activa&&!plantillas.some(x=>x.p.id===activa.id)&&<option value={activa.id}>{activa.nombre} · V{activa.version}</option>}{plantillas.map(({p,etiqueta})=><option key={p.id} value={p.id}>{p.nombre} · V{p.version} — {etiqueta}</option>)}</select></label>
    {catalogo.error&&<Aviso>{catalogo.error}</Aviso>}
    {!activa&&<p className="text-sm text-slate-500">Selecciona un diseño para mostrar los folios con sus columnas. Si todavía no tienes uno, créalo en el diseñador.</p>}
    <Boton variante="secundario" onClick={()=>cambiarModo('disenador')}>Crear otro diseño</Boton></div></Tarjeta>
    {activa&&<>
    <Tarjeta><div className="grid gap-3 sm:grid-cols-3"><Campo etiqueta="Buscar folio, referencia, técnico o unidad" value={buscar} onChange={e=>{setBuscar(e.target.value);setPagina(1)}}/><Campo etiqueta="Desde" type="date" value={desde} onChange={e=>{setDesde(e.target.value);setPagina(1)}}/><Campo etiqueta="Hasta" type="date" value={hasta} onChange={e=>{setHasta(e.target.value);setPagina(1)}}/></div><p className="mt-3 text-xs text-slate-500">Zona horaria: Monterrey · Se muestran entregas enviadas, no borradores.</p><div className="mt-2"><Boton variante="secundario" onClick={()=>{setBuscar('');setDesde('');setHasta('');setPagina(1)}}>Limpiar filtros</Boton></div></Tarjeta>
    <Tarjeta>
      <div className="flex items-center justify-between gap-2 mb-3"><h3 className="font-semibold">{activa.nombre} · V{activa.version}</h3><span className="text-sm tabular-nums text-slate-500">{error?'Sin actualizar':listado?`${listado.total} resultados`:'Consultando…'}</span></div>
      {(aviso||error)&&<Aviso>{aviso||error}</Aviso>}
      {cargando||(!listado&&!error)?<p role="status">Consultando folios…</p>:!error&&<Tabla filas={listado?.filas??[]} vacio="No hay folios compatibles con este diseño y los filtros." columnas={[
        ...(activa.columnas??['folio','tecnico','cliente','unidad','estado_envio']).map(k=>({titulo:COLUMNAS_HISTORICO.find(c=>c.id===k)?.nombre??k,celda:(r:Ficha)=>k==='folio'?r.folio:k==='tecnico'?r.tecnico:k==='cliente'?r.cliente:k==='unidad'?r.codigo_unidad+' · '+r.unidad:k==='estado_envio'?<Estado valor={r.estado_envio}/>:k==='enviado_at'?fecha(r.enviado_at):k==='formulario'?r.formulario+' · V'+r.version:k==='asignatario'?r.asignatario:r.id})),
        ...activa.campos.map(k=>({titulo:activa.etiquetas?.[k]??k,celda:(r:Ficha)=><span className="block min-w-28 max-w-72 whitespace-pre-wrap break-words">{r.valores?.[k]??'Sin respuesta'}</span>})),
        {titulo:'Acciones',celda:(r:Ficha)=><div className="space-y-1"><Boton variante="secundario" disabled={ocupado} onClick={()=>void abrir(r.id)}>Ver reporte</Boton>{!!r.faltantes?.length&&<p className="text-xs text-amber-700">Versión con campos diferentes</p>}</div>}
      ]}/>}
      <div className="mt-4 flex items-center justify-between gap-2 text-sm"><Boton variante="secundario" disabled={pagina===1||cargando} onClick={()=>setPagina(p=>p-1)}>Anterior</Boton><span>Página {pagina}</span><Boton variante="secundario" disabled={cargando||!listado||pagina*listado.limite>=listado.total} onClick={()=>setPagina(p=>p+1)}>Siguiente</Boton></div>
    </Tarjeta>
    </>}
  </div>
}
