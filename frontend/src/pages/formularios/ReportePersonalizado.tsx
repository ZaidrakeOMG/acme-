import { useEffect, useState } from 'react'
import { Aviso, Boton, Campo } from '../../components/ui'
import { api, descargar, mensajeDeError } from '../../services/api'
import { abrirBlob } from '../../services/minutas'

type Detalle = {id:string; secciones:{titulo:string; campos:{clave:string; etiqueta:string; valor:string}[]}[]}
type Formato='pdf'|'xlsx'|'docx'
export const COLUMNAS_HISTORICO = [{id:'folio',nombre:'Folio'},{id:'tecnico',nombre:'Técnico'},{id:'cliente',nombre:'Cliente'},{id:'unidad',nombre:'Unidad'},{id:'estado_envio',nombre:'Estado'},{id:'enviado_at',nombre:'Fecha de envío'},{id:'formulario',nombre:'Formulario'},{id:'asignatario',nombre:'Asignatario'},{id:'referencia',nombre:'Referencia única'}] as const
const COLUMNAS_DEFAULT = ['folio','tecnico','cliente','unidad','estado_envio']
export type Plantilla={id:string;nombre:string;campos:string[];version:number;titulo:string;color:string;portada:boolean;evidencias:boolean;columnas?:string[];etiquetas?:Record<string,string>}
type Historial={id:string;destinatario:string;asunto:string;estado:string;creado_at:string;enviado_por?:string;diseno?:{nombre?:string;formato?:Formato;version?:number}}
type Datos={plantillas:Plantilla[];historial:Historial[];sugerencias:string[]}
const FORMATOS: {id:Formato;nombre:string}[]=[{id:'pdf',nombre:'PDF'},{id:'xlsx',nombre:'Excel'},{id:'docx',nombre:'Word'}]

export function ReportePersonalizado({detalle,raiz='/formularios/bitacoras',soloHistorial=false,modo='completo',plantillaInicial,onGuardar}:{detalle:Detalle;raiz?:string;soloHistorial?:boolean;modo?:'completo'|'disenar'|'usar';plantillaInicial?:Plantilla;onGuardar?:(p:Plantilla)=>void}) {
  const editar=modo!=='usar'
  const enviar=modo!=='disenar'
  const base=raiz+'/'+detalle.id+'/reportes'
  const campos=detalle.secciones.flatMap(s=>s.campos)
  const [seleccion,setSeleccion]=useState<string[]>([])
  const [columnas,setColumnas]=useState<string[]>(COLUMNAS_DEFAULT)
  const [nombre,setNombre]=useState('Reporte cliente')
  const [titulo,setTitulo]=useState('Reporte de servicio ACMA')
  const [color,setColor]=useState('#92203b')
  const [portada,setPortada]=useState(true)
  const [evidencias,setEvidencias]=useState(true)
  const [plantilla,setPlantilla]=useState('')
  const [formatos,setFormatos]=useState<Formato[]>(['pdf'])
  const [destino,setDestino]=useState('')
  const [asunto,setAsunto]=useState('Reporte de servicio ACMA')
  const [mensaje,setMensaje]=useState('Adjuntamos el reporte del servicio.')
  const [datos,setDatos]=useState<Datos|null>(null)
  const [aviso,setAviso]=useState('')
  const [ocupado,setOcupado]=useState(false)
  const [vista,setVista]=useState(modo==='usar')
  const [confirmar,setConfirmar]=useState(false)
  async function cargar(){setDatos(await api<Datos>(base))}
  useEffect(()=>{cargar().catch(e=>setAviso(mensajeDeError(e)))},[base])
  useEffect(()=>{setConfirmar(false)},[seleccion,nombre,titulo,color,portada,evidencias,plantilla,formatos,destino,asunto,mensaje,columnas])
  const diseno={nombre,titulo,color,portada,evidencias,columnas,campos:seleccion,plantilla_id:plantilla||null}
  const listo=(seleccion.length>0||columnas.length>0)&&!!nombre.trim()&&!!titulo.trim()&&(editar||!!plantilla)
  async function ejecutar(fn:()=>Promise<void>){setOcupado(true);setAviso('');try{await fn()}catch(e){setAviso(mensajeDeError(e))}finally{setOcupado(false)}}
  const disponibles=new Set(campos.map(c=>c.clave))
  const elegidos=seleccion.map(k=>campos.find(c=>c.clave===k)).filter((c):c is typeof campos[number]=>!!c)
  const [faltantes,setFaltantes]=useState(0)
  function aplicar(p:Plantilla){
    setPlantilla(p.id);setNombre(p.nombre);setTitulo(p.titulo);setColor(p.color);setPortada(p.portada);setEvidencias(p.evidencias);setColumnas(p.columnas??COLUMNAS_DEFAULT)
    setSeleccion(p.campos.filter(k=>disponibles.has(k)));setFaltantes(p.campos.filter(k=>!disponibles.has(k)).length)
  }
  useEffect(()=>{if(plantillaInicial){aplicar(plantillaInicial);setVista(true)}},[plantillaInicial?.id,detalle.id])
  useEffect(()=>{
    if(modo==='usar'&&!plantillaInicial&&datos?.plantillas.length&&!plantilla){
      aplicar(datos.plantillas[0]!)
    }
  },[datos,modo,plantillaInicial?.id])
  const compatible=editar||faltantes===0
  function mover(i:number,d:number){
    setSeleccion(prev=>{const arr=[...prev],j=i+d;if(j<0||j>=arr.length)return prev;[arr[i],arr[j]]=[arr[j]!,arr[i]!];return arr})
  }
  function descargarFormato(f:Formato){return ejecutar(async()=>{abrirBlob(await descargar(base+'/archivo/'+f,undefined,{metodo:'POST',cuerpo:diseno}),'reporte-'+detalle.id+'.'+f)})}
  const historial=<section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Histórico de envíos</h4><Boton variante="secundario" disabled={ocupado} onClick={()=>void ejecutar(cargar)}>Actualizar</Boton></div>
    {datos&&!datos.historial.length&&<p className="text-sm text-slate-500">Todavía no hay reportes enviados para esta referencia.</p>}
    {!datos&&!aviso&&<p role="status" className="text-sm text-slate-500">Cargando envíos…</p>}
    {!!datos?.historial.length&&<div className="overflow-x-auto rounded-lg border"><table className="w-full min-w-[740px] text-left text-sm"><thead className="bg-slate-700 text-white"><tr>{['Referencia','Destinatario','Asunto / diseño','Estado','Fecha de envío','Remitente','Archivo'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody className="divide-y">{datos.historial.map(h=><tr key={h.id} className="odd:bg-white even:bg-slate-50">
      <td className="max-w-40 break-all p-3 align-top">REP-{h.id}</td><td className="max-w-48 break-all p-3 align-top">{h.destinatario}</td><td className="p-3 align-top">{h.asunto}<p className="text-xs text-slate-500">{h.diseno?.nombre||'Reporte'} · {(h.diseno?.formato||'pdf').toUpperCase()}</p></td>
      <td className="p-3 align-top">{h.estado==='enviada'?'Aceptado por servidor':h.estado}</td><td className="p-3 align-top">{new Date(h.creado_at).toLocaleString('es-MX',{timeZone:'America/Monterrey'})}</td><td className="p-3 align-top">{h.enviado_por||'Usuario registrado'}</td>
      <td className="p-3 align-top"><Boton variante="secundario" disabled={ocupado} onClick={()=>void ejecutar(async()=>{abrirBlob(await descargar(base+'/historico/'+h.id),'REP-'+h.id+'.'+(h.diseno?.formato||'pdf'))})}>Descargar</Boton></td></tr>)}</tbody></table></div>}
  </section>
  if(soloHistorial)return <div className="space-y-3">{aviso&&<Aviso>{aviso}</Aviso>}{historial}</div>
  return <section className="space-y-5">
    <div><h4 className="text-lg font-semibold">{editar?'Diseñador de reportes':'Generar y enviar reporte'}</h4><p className="text-sm text-slate-500">{editar?'Crea una estructura reutilizable con este folio de ejemplo.':'Selecciona un diseño guardado. Se rellenará con los datos de este folio, sin modificar la versión.'} Los datos de identificación del servicio siempre se incluyen.</p></div>
    {aviso&&<Aviso>{aviso}</Aviso>}
    <div className={editar?"grid gap-4 lg:grid-cols-2":"grid gap-4"}>
      <div className="space-y-3 rounded-xl border p-4">
        <h5 className="font-semibold">1. Diseño y versión</h5>
        <label className="block text-sm">Diseños guardados<select className="mt-1 block w-full rounded-lg border p-2" value={plantilla} onChange={e=>{const p=datos?.plantillas.find(x=>x.id===e.target.value)??(plantillaInicial?.id===e.target.value?plantillaInicial:undefined);if(p)aplicar(p);else{setPlantilla('');setFaltantes(0)}}}><option value="">{editar?'Nuevo diseño':'Selecciona un diseño guardado'}</option>{(datos?.plantillas??(plantillaInicial?[plantillaInicial]:[])).map(p=><option key={p.id} value={p.id}>{p.nombre} · V{p.version}</option>)}</select></label>
        {faltantes>0&&<Aviso>{faltantes} campos de este diseño no existen en la captura actual. {editar?'Revisa la selección; la versión anterior permanece guardada.':'Elige otro diseño o crea una nueva versión compatible en el Diseñador.'}</Aviso>}
        {!editar&&!plantillaInicial&&datos&&!datos.plantillas.length&&<Aviso>No hay diseños guardados compatibles. Abre el modo Diseñador de reportes y selecciona este folio para crear uno.</Aviso>}
        {editar?<>

        <Campo etiqueta="Nombre del diseño" value={nombre} onChange={e=>setNombre(e.target.value)} />
        <Campo etiqueta="Título del reporte" value={titulo} onChange={e=>setTitulo(e.target.value)} />
        <label className="flex items-center justify-between gap-2 text-sm">Color institucional<input type="color" value={color} onChange={e=>setColor(e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={portada} onChange={e=>setPortada(e.target.checked)}/> Portada separada en PDF</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={evidencias} onChange={e=>setEvidencias(e.target.checked)}/> Incluir fotografías y firmas de campos seleccionados</label>
        {modo==='disenar'&&<div className="space-y-2 rounded-lg border p-3"><h6 className="font-semibold text-sm">Columnas generales del histórico</h6><p className="text-xs text-slate-500">Los campos del formulario seleccionados a la derecha se agregarán a estas columnas. Los documentos conservan sus datos de identificación.</p><div className="grid gap-2 sm:grid-cols-2">{COLUMNAS_HISTORICO.map(c=><label key={c.id} className="flex gap-2 items-center text-sm"><input type="checkbox" checked={columnas.includes(c.id)} onChange={e=>setColumnas(v=>e.target.checked?[...v,c.id]:v.filter(x=>x!==c.id))}/>{c.nombre}</label>)}</div></div>}
        <Boton disabled={ocupado||!listo} onClick={()=>void ejecutar(async()=>{const r=await api<{id:string;version:number}>(base+'/diseno',{metodo:'POST',cuerpo:diseno});if(onGuardar){onGuardar({...diseno,id:r.id,version:r.version,nombre:nombre.trim(),titulo:titulo.trim(),etiquetas:Object.fromEntries(elegidos.map(c=>[c.clave,c.etiqueta]))});return}await cargar();setPlantilla(r.id);setFaltantes(0);setAviso('Guardado como V'+r.version)})}>{onGuardar?'Guardar diseño y visualizar folios':'Guardar nueva versión'}</Boton>
        </>:plantilla&&<div className="text-sm space-y-1"><p><b>{nombre}</b> · {seleccion.length} campos</p><p>{titulo}</p><p>{evidencias?'Incluye evidencias':'Sin evidencias'}</p></div>}
      </div>
      {editar&&<div className="space-y-3 rounded-xl border p-4">
        <h5 className="font-semibold">2. Campos y orden</h5>
        <div className="flex flex-wrap gap-2"><Boton variante="secundario" onClick={()=>setSeleccion(campos.map(c=>c.clave))}>Todos</Boton><Boton variante="secundario" onClick={()=>setSeleccion([])}>Ninguno</Boton><span className="self-center text-xs text-slate-500">{seleccion.length} seleccionados</span></div>
        <div className="max-h-72 overflow-auto space-y-3">{detalle.secciones.map((s,i)=><div key={i}><p className="text-sm font-semibold">{s.titulo}</p>{s.campos.map(c=><label key={c.clave} className="flex items-center gap-2 py-1.5 text-sm"><input type="checkbox" checked={seleccion.includes(c.clave)} onChange={e=>setSeleccion(prev=>e.target.checked?[...prev,c.clave]:prev.filter(k=>k!==c.clave))}/>{c.etiqueta}</label>)}</div>)}</div>
        {elegidos.length>0&&<div className="max-h-52 overflow-auto border-t pt-2">{elegidos.map((c,i)=><div key={c.clave} className="flex items-center gap-2 border-b py-1 text-xs"><span className="min-w-0 flex-1 break-words">{i+1}. {c.etiqueta}</span><button type="button" aria-label={'Subir '+c.etiqueta} disabled={i===0} className="rounded border px-3 py-2 disabled:opacity-30" onClick={()=>mover(i,-1)}>↑</button><button type="button" aria-label={'Bajar '+c.etiqueta} disabled={i===elegidos.length-1} className="rounded border px-3 py-2 disabled:opacity-30" onClick={()=>mover(i,1)}>↓</button></div>)}</div>}
      </div>}
    </div>
    <div className="rounded-xl border p-4 space-y-3">
      <h5 className="font-semibold">3. Vista previa y documentos</h5>
      <div className="flex flex-wrap gap-2"><Boton variante="secundario" disabled={!listo||!compatible} onClick={()=>setVista(v=>!v)}>{vista?'Ocultar vista previa':'Vista previa'}</Boton>{FORMATOS.map(f=><Boton key={f.id} variante="secundario" disabled={ocupado||!listo||!compatible} onClick={()=>void descargarFormato(f.id)}>Descargar {f.nombre}</Boton>)}</div>
      {vista&&listo&&compatible&&<div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-sm"><thead className="bg-slate-700 text-white"><tr><th className="p-3">Campo</th><th className="p-3">Respuesta registrada</th></tr></thead><tbody className="divide-y divide-slate-200">{elegidos.map(c=><tr key={c.clave} className="odd:bg-white even:bg-slate-50"><th scope="row" className="w-2/5 p-3 align-top font-medium text-slate-700">{c.etiqueta}</th><td className="p-3 whitespace-pre-wrap break-words">{c.valor}</td></tr>)}</tbody></table>
        <p className="p-3 text-xs text-slate-500">Consulta de datos. El diseño corporativo y el logotipo se aplican únicamente al PDF descargado.</p></div>}
    </div>
    {enviar&&<div className="rounded-xl border p-4 space-y-3">
      <h5 className="font-semibold">4. Enviar reporte por correo</h5>
      <div className="flex flex-wrap gap-4">{FORMATOS.map(f=><label className="flex items-center gap-2 text-sm" key={f.id}><input type="checkbox" checked={formatos.includes(f.id)} onChange={e=>setFormatos(prev=>e.target.checked?[...prev,f.id]:prev.filter(x=>x!==f.id))}/>{f.nombre}</label>)}</div>
      <Campo etiqueta="Correos destinatarios (separados por coma)" value={destino} onChange={e=>setDestino(e.target.value)} />
      <div className="flex flex-wrap gap-1">{datos?.sugerencias.map(s=><button type="button" key={s} className="rounded-full border px-3 py-2 text-xs break-all" onClick={()=>setDestino(d=>[...new Set([...d.split(',').map(x=>x.trim()).filter(Boolean),s])].join(', '))}>{s}</button>)}</div>
      <Campo etiqueta="Asunto" value={asunto} onChange={e=>setAsunto(e.target.value)} />
      <label className="block text-sm">Mensaje<textarea className="mt-1 block w-full rounded-lg border p-2" rows={3} value={mensaje} onChange={e=>setMensaje(e.target.value)} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmar} onChange={e=>setConfirmar(e.target.checked)}/> Revisé los campos, archivos y destinatarios.</label>
      <Boton disabled={ocupado||!confirmar||!listo||!compatible||!formatos.length||!destino.trim()||!asunto.trim()} onClick={()=>void ejecutar(async()=>{const r=await api<{resultados:{destinatario:string;estado:string}[]}>(base+'/enviar',{metodo:'POST',cuerpo:{...diseno,formatos,destinatarios:destino.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean),asunto,mensaje}});setConfirmar(false);setAviso(r.resultados.map(x=>x.destinatario+': '+(x.estado==='enviada'?'aceptado por servidor':'fallido')).join(' · '));await cargar()})}>{ocupado?'Procesando…':'Enviar reporte'}</Boton>
      <p className="text-xs text-slate-500">Se envía un correo individual a cada destinatario, con los formatos marcados. Se guarda cada archivo exacto en el histórico y se programa su respaldo.</p>
    </div>}
    {enviar&&modo==='completo'&&historial}
  </section>
}
