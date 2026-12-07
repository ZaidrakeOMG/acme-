import {useEffect,useState} from 'react'
import {Aviso,Boton,Campo,Encabezado,Tarjeta} from '../../components/ui'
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

function TablaEnvios({filas,abrir,ocupado,plantilla,mostrarCampos=false,soloEjemplo=false}:{filas:Ficha[];abrir:(id:string)=>void;ocupado:boolean;plantilla?:Plantilla|null;mostrarCampos?:boolean;soloEjemplo?:boolean}){
  const extras=mostrarCampos?plantilla?.campos??[]:[]
  const columnas=mostrarCampos?(plantilla?.columnas??[]).filter(k=>k==='cliente'||k==='unidad'):[]
  return <div className="overflow-x-auto rounded-lg border border-slate-200">
    <table className="w-full min-w-[960px] text-left text-sm">
      <thead className="bg-slate-700 text-white"><tr>{['# de referencia','Nombre de envío','Formulario y versión','Estado','Enviado en dispositivo','Recibido en servidor','Remitente','Asignatario',...columnas.map(k=>COLUMNAS_HISTORICO.find(c=>c.id===k)?.nombre??k),...extras.map(k=>plantilla?.etiquetas?.[k]??k),...(!soloEjemplo?['Acciones']:[])].map((h,i)=><th key={i} scope="col" className="border-r border-white/20 px-3 py-3 align-top font-semibold">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-200">{filas.map(r=><tr key={r.id} className="odd:bg-white even:bg-slate-50 hover:bg-slate-100">
        <td className="max-w-44 px-3 py-3 align-top">{soloEjemplo?<span className="break-all">{r.id}</span>:<button type="button" disabled={ocupado} onClick={()=>void abrir(r.id)} className="text-left break-all font-medium text-primario underline">{r.id}</button>}</td>
        <td className="min-w-44 px-3 py-3 align-top"><b className="block">{r.folio}</b><span className="text-xs text-slate-500">{r.formulario} · {fecha(r.enviado_at)}</span></td>
        <td className="min-w-40 px-3 py-3 align-top">{r.formulario}<span className="block text-xs text-slate-500">Versión {r.version}</span></td>
        <td className="px-3 py-3 align-top"><Estado valor={r.estado_envio||'completado'}/></td>
        <td className="min-w-36 px-3 py-3 align-top">{fecha(r.enviado_at)}</td><td className="min-w-36 px-3 py-3 align-top">{fecha(r.recibido_at)}</td>
        <td className="min-w-32 px-3 py-3 align-top">{r.tecnico}</td><td className="min-w-28 px-3 py-3 align-top">{r.asignatario||'—'}</td>
        {columnas.map(k=><td key={k} className="px-3 py-3 align-top">{k==='cliente'?r.cliente:[r.codigo_unidad,r.unidad].filter(Boolean).join(' · ')}</td>)}
        {extras.map(k=><td key={k} className="min-w-36 max-w-72 whitespace-pre-wrap break-words px-3 py-3 align-top">{r.valores?.[k]??'—'}</td>)}
        {!soloEjemplo&&<td className="px-3 py-3 align-top"><Boton variante="secundario" disabled={ocupado} onClick={()=>void abrir(r.id)}>Ver</Boton>{!!r.faltantes?.length&&<p className="mt-1 text-xs text-amber-700">Versión con campos diferentes</p>}</td>}
      </tr>)}</tbody>
    </table>
    {!filas.length&&<p className="p-4 text-sm text-slate-500">No hay folios compatibles con los filtros.</p>}
  </div>
}

export function BitacorasFolios(){
  const [modo,setModo]=useState<Modo>('historico')
  const [fuenteId,setFuenteId]=useState('')
  const [activa,setActiva]=useState<Plantilla|null>(null)
  const [seleccionInicial,setSeleccionInicial]=useState(false)
  const [mostrarCampos,setMostrarCampos]=useState(false)
  const catalogo=useRecurso<Fuente[]>(RAIZ+'/fuentes')
  const fuentes=catalogo.datos??[]
  const fuente=fuentes.find(f=>f.id===fuenteId)??fuentes[0]
  const muestra=useRecurso<Detalle>(modo==='disenador'&&fuente?RAIZ+'/'+fuente.id:null)
  const plantillas=fuentes.flatMap(f=>f.plantillas.map(p=>({p,etiqueta:f.cliente+' · '+f.formulario+' · '+f.prestador})))
  useEffect(()=>{
    if((catalogo.datos!==null||catalogo.error)&&!seleccionInicial){
      setActiva(prev=>prev??(plantillas.length===1?plantillas[0]?.p??null:null))
      setSeleccionInicial(true)
    }
  },[catalogo.datos,catalogo.error,seleccionInicial])
  const [buscar,setBuscar]=useState(''),[desde,setDesde]=useState(''),[hasta,setHasta]=useState(''),[pagina,setPagina]=useState(1)
  const [detalle,setDetalle]=useState<Detalle|null>(null),[ocupado,setOcupado]=useState(false),[aviso,setAviso]=useState(''),[tab,setTab]=useState<Pestaña>('datos')
  const [buscarEstable,setBuscarEstable]=useState(buscar)
  useEffect(()=>{const t=setTimeout(()=>setBuscarEstable(buscar),350);return ()=>clearTimeout(t)},[buscar])
  const {datos,error,cargando}=useRecurso<Listado>(modo==='historico'&&seleccionInicial?RAIZ:null,{buscar:buscarEstable,desde:desde||undefined,hasta:hasta||undefined,pagina:String(pagina),plantilla_id:activa?.id})
  const listado=datos&&(datos.plantilla_id??null)===(activa?.id??null)?datos:null
  const vinculados=useRecurso<Listado>(modo==='historico'&&detalle?RAIZ:null,{buscar:detalle?.folio_id,limite:'100'})
  async function abrir(id:string){setOcupado(true);setAviso('');try{setDetalle(await api<Detalle>(RAIZ+'/'+id));setTab('datos')}catch(e){setAviso(mensajeDeError(e))}finally{setOcupado(false)}}
  function cambiarModo(nuevo:Modo){
    if(nuevo===modo)return
    setModo(nuevo);setDetalle(null);setAviso('');setPagina(1)
  }
  function guardar(p:Plantilla){
    setActiva(p);setSeleccionInicial(true);setMostrarCampos(true);setModo('historico');setDetalle(null);setPagina(1);setBuscar('');setDesde('');setHasta('');setAviso('');void catalogo.recargar()
  }
  function elegirPlantilla(id:string){
    const p=plantillas.find(x=>x.p.id===id)?.p
    setSeleccionInicial(true)
    if(p){setActiva(p);setPagina(1);setDetalle(null);setAviso('')}
    else if(!id){setActiva(null);setPagina(1);setDetalle(null)}
  }
  const navegacion=<div role="tablist" aria-label="Modos de Bitácoras de Folios" className="grid gap-3 sm:grid-cols-2">
    {([{id:'disenador',titulo:'Editor de reportes',descripcion:'Configura o crea una versión del diseño',numero:'02'},{id:'historico',titulo:'Histórico de folios',descripcion:'Consulta envíos y elige un reporte guardado',numero:'01'}] as const).slice().reverse().map(m=><button key={m.id} type="button" role="tab" aria-selected={modo===m.id} onClick={()=>cambiarModo(m.id)} disabled={ocupado} className={'flex items-center gap-3 rounded-2xl border p-4 text-left transition min-w-0 '+(modo===m.id?'border-[#92203b] bg-[#92203b]/10 ring-1 ring-[#92203b]':'border-slate-200 bg-white hover:border-[#92203b]')}><span className="rounded-lg bg-[#92203b] text-white px-3 py-2 font-semibold text-sm">{m.numero}</span><span className="min-w-0"><span className="block font-semibold text-slate-900">{m.titulo}</span><span className="block text-xs text-slate-600 mt-1">{m.descripcion}</span></span></button>)}
  </div>
  if(modo==='disenador'){
    return <div className="space-y-4">
      <Encabezado titulo="Bitácoras de Folios" descripcion="Crea o modifica un diseño reutilizable para los reportes y el histórico."/>
      {navegacion}
      <Tarjeta><div className="space-y-3"><h3 className="font-semibold">Selecciona el cliente y formulario de origen</h3><p className="text-sm text-slate-500">ACMA utiliza automáticamente una captura real de ese formulario como ejemplo. No necesitas buscar un folio en el histórico.</p>
      {catalogo.error&&<Aviso>{catalogo.error}</Aviso>}
      <label className="block text-sm">Origen del diseño<select className="mt-1 w-full rounded-lg border p-3" value={fuente?.id??''} onChange={e=>setFuenteId(e.target.value)}><option value="" disabled>Selecciona un origen</option>{fuentes.map(f=><option key={f.id} value={f.id}>{f.cliente} · {f.formulario} · {f.prestador}</option>)}</select></label>
      {catalogo.cargando&&!fuentes.length&&<p role="status">Consultando orígenes…</p>}
      {catalogo.datos!==null&&!fuentes.length&&!catalogo.cargando&&!catalogo.error&&<Aviso>No hay formularios de folios enviados todavía. Se necesita una captura real para crear el diseño.</Aviso>}
      <Boton variante="secundario" disabled={catalogo.cargando} onClick={()=>void catalogo.recargar()}>{catalogo.cargando?'Actualizando…':'Actualizar orígenes'}</Boton>
      </div></Tarjeta>
      {muestra.error&&<Aviso>{muestra.error}</Aviso>}
      {fuente&&muestra.datos?.id===fuente.id&&!muestra.error?<Tarjeta><p className="text-xs text-slate-500 mb-3">Ejemplo: {muestra.datos.folio} · {muestra.datos.tecnico}</p><ReportePersonalizado key={'diseno-'+fuente.id} detalle={muestra.datos} raiz={RAIZ} modo="disenar" onGuardar={guardar}/><div className="mt-5"><h4 className="mb-2 font-semibold">Vista previa de folios</h4><TablaEnvios filas={[muestra.datos]} abrir={abrir} ocupado={ocupado} soloEjemplo/></div></Tarjeta>:fuente&&!muestra.error&&<p role="status">Cargando campos del formulario…</p>}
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
          <section className="space-y-2"><h4 className="font-semibold">Flujo de trabajo</h4>{vinculados.error?<Aviso>{vinculados.error}</Aviso>:vinculados.cargando?<p role="status" className="text-sm text-slate-500">Consultando envíos vinculados…</p>:<TablaEnvios filas={vinculados.datos?.filas.filter(r=>r.folio_id===detalle.folio_id)??[]} abrir={abrir} ocupado={ocupado}/>}<p className="text-xs text-slate-500">Entregas registradas para este folio (hasta 100).</p></section>{detalle.cancelaciones.length>0&&<section className="rounded-xl border p-3 space-y-2"><h4 className="font-semibold">Flujo de cancelaciones y correcciones</h4>{detalle.cancelaciones.map(c=><div key={c.id} className="border-b pb-2 text-sm"><Estado valor={c.estado}/><p className="mt-1">{fecha(c.solicitado_at)} · {c.motivo}</p>{c.resolucion&&<p>{c.resolucion}</p>}{c.reemplazo_id&&c.reemplazo_id!==detalle.id&&<button type="button" disabled={ocupado} className="break-all underline" onClick={()=>void abrir(c.reemplazo_id!)}>Consultar corrección {c.reemplazo_id}</button>}</div>)}</section>}
          {detalle.secciones.map((s,i)=><section className="rounded-xl border p-4" key={i}><h4 className="font-semibold bg-slate-700 text-white px-3 py-2 rounded-t">{s.titulo}</h4><div className="divide-y">{s.campos.map(c=><div className="grid gap-1 p-3 sm:grid-cols-[2fr_3fr] odd:bg-slate-50" key={c.clave}><p className="text-sm text-slate-600 font-medium">{c.etiqueta}</p><div><p className="text-sm whitespace-pre-wrap break-words">{c.valor}</p>{c.evidencias.length>0&&<button type="button" className="text-xs underline" onClick={()=>setTab('evidencias')}>{c.evidencias.length} evidencia(s)</button>}</div></div>)}</div></section>)}
        </div>}
        {tab==='evidencias'&&<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{evidencias.length?evidencias.map(e=><EvidenciaVista key={e.id} rid={detalle.id} e={e}/>):<p className="text-sm text-slate-500">No hay evidencias registradas.</p>}</div>}
        {tab==='reportes'&&<ReportePersonalizado key={detalle.id+activa?.id} detalle={detalle} raiz={RAIZ} modo="usar" plantillaInicial={activa??undefined}/>}
        {tab==='historial'&&<ReportePersonalizado key={detalle.id+'-historial'} detalle={detalle} raiz={RAIZ} soloHistorial/>}
      </Tarjeta>
    </div>
  }
  return <div className="space-y-4">
    <Encabezado titulo="Bitácoras de Folios" descripcion="Histórico de formularios enviados vinculados a folios, evidencias, versiones y entregables para clientes."/>
    {navegacion}
    <Tarjeta><div className="space-y-3"><h3 className="font-semibold">Selecciona el diseño del histórico</h3><label className="block text-sm">Diseño y versión<select className="mt-1 block w-full rounded-lg border p-3" value={activa?.id??''} onChange={e=>elegirPlantilla(e.target.value)}><option value="">Todos los folios · sin diseño</option>{activa&&!plantillas.some(x=>x.p.id===activa.id)&&<option value={activa.id}>{activa?activa.nombre+' · V'+activa.version:'Resultados'}</option>}{plantillas.map(({p,etiqueta})=><option key={p.id} value={p.id}>{p.nombre} · V{p.version} — {etiqueta}</option>)}</select></label>
    {catalogo.error&&<Aviso>{catalogo.error}</Aviso>}
    {!activa&&<p className="text-sm text-slate-500">Consulta todos los folios. Selecciona un diseño si quieres limitar la consulta y generar un reporte personalizado.</p>}
    <div className="flex flex-wrap items-center gap-3"><Boton variante="secundario" onClick={()=>cambiarModo('disenador')}>Abrir editor de reportes</Boton>{activa&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mostrarCampos} onChange={e=>setMostrarCampos(e.target.checked)}/> Mostrar columnas del diseño</label>}</div></div></Tarjeta>
    {seleccionInicial&&<>
    <Tarjeta><div className="grid gap-3 sm:grid-cols-3"><Campo etiqueta="Buscar folio, referencia, técnico o unidad" value={buscar} onChange={e=>{setBuscar(e.target.value);setPagina(1)}}/><Campo etiqueta="Desde" type="date" value={desde} onChange={e=>{setDesde(e.target.value);setPagina(1)}}/><Campo etiqueta="Hasta" type="date" value={hasta} onChange={e=>{setHasta(e.target.value);setPagina(1)}}/></div><p className="mt-3 text-xs text-slate-500">Zona horaria: Monterrey · Se muestran entregas enviadas, no borradores.</p><div className="mt-2"><Boton variante="secundario" onClick={()=>{setBuscar('');setDesde('');setHasta('');setPagina(1)}}>Limpiar filtros</Boton></div></Tarjeta>
    <Tarjeta>
      <div className="flex items-center justify-between gap-2 mb-3"><h3 className="font-semibold">{activa?activa.nombre+' · V'+activa.version:'Resultados'}</h3><span className="text-sm tabular-nums text-slate-500">{error?'Sin actualizar':listado?`${listado.total} resultados`:'Consultando…'}</span></div>
      {(aviso||error)&&<Aviso>{aviso||error}</Aviso>}
      {cargando||(!listado&&!error)?<p role="status">Consultando folios…</p>:!error&&<TablaEnvios filas={listado?.filas??[]} abrir={abrir} ocupado={ocupado} plantilla={activa} mostrarCampos={mostrarCampos}/>} 
      <div className="mt-4 flex items-center justify-between gap-2 text-sm"><Boton variante="secundario" disabled={pagina===1||cargando} onClick={()=>setPagina(p=>p-1)}>Anterior</Boton><span>Página {pagina}</span><Boton variante="secundario" disabled={cargando||!listado||pagina*listado.limite>=listado.total} onClick={()=>setPagina(p=>p+1)}>Siguiente</Boton></div>
    </Tarjeta>
    </>}
  </div>
}
