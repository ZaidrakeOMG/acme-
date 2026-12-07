import { useEffect, useState } from 'react'
import { Aviso, Boton, Campo } from '../../components/ui'
import { api, descargar, mensajeDeError } from '../../services/api'
import { abrirBlob } from '../../services/minutas'

type Detalle = {id:string; secciones:{titulo:string; campos:{clave:string; etiqueta:string; valor:string}[]}[]}
type Datos = {plantillas:{id:string;nombre:string;campos:string[]}[]; historial:{id:string;destinatario:string;asunto:string;estado:string;creado_at:string}[]; sugerencias:string[]}
export function ReportePersonalizado({detalle}:{detalle:Detalle}) {
  const base='/formularios/bitacoras/'+detalle.id+'/reportes'
  const campos=detalle.secciones.flatMap(s=>s.campos)
  const [seleccion,setSeleccion]=useState<string[]>([])
  const [nombre,setNombre]=useState('Reporte cliente V1')
  const [destino,setDestino]=useState('')
  const [asunto,setAsunto]=useState('Reporte de servicio ACMA')
  const [mensaje,setMensaje]=useState('Adjuntamos el reporte del servicio.')
  const [datos,setDatos]=useState<Datos|null>(null)
  const [aviso,setAviso]=useState('')
  const [ocupado,setOcupado]=useState(false)
  const [vista,setVista]=useState(false)
  const [confirmar,setConfirmar]=useState(false)
  async function cargar(){setDatos(await api<Datos>(base))}
  useEffect(()=>{cargar().catch(e=>setAviso(mensajeDeError(e)))},[base])
  const diseno={nombre,campos:seleccion}
  async function ejecutar(fn:()=>Promise<void>){setOcupado(true);setAviso('');try{await fn()}catch(e){setAviso(mensajeDeError(e))}finally{setOcupado(false)}}
  const disponibles=new Set(campos.map(c=>c.clave))
  return <section className="space-y-3 border-t pt-4">
    <h4 className="font-semibold">Diseñador de reporte para clientes</h4>
    <p className="text-xs text-slate-500">Selecciona solo los campos que deseas entregar. La respuesta original no cambia. El PDF siempre incluye los datos de identificación del servicio.</p>
    {aviso&&<Aviso>{aviso}</Aviso>}
    <label className="block text-sm">Diseños guardados<select className="block w-full rounded border p-2" defaultValue="" onChange={e=>{const p=datos?.plantillas.find(x=>x.id===e.target.value);if(p){setNombre(p.nombre);setSeleccion(p.campos.filter(k=>disponibles.has(k)));setConfirmar(false)}}}><option value="">Seleccionar diseño</option>{datos?.plantillas.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
    <Campo etiqueta="Nombre / versión" value={nombre} onChange={e=>setNombre(e.target.value)} />
    <div className="flex gap-2"><Boton variante="secundario" onClick={()=>{setSeleccion(campos.map(c=>c.clave));setConfirmar(false)}}>Todos</Boton><Boton variante="secundario" onClick={()=>{setSeleccion([]);setConfirmar(false)}}>Ninguno</Boton></div>
    {detalle.secciones.map((s,i)=><div key={i}><p className="text-sm font-semibold">{s.titulo}</p>{s.campos.map(c=><label key={c.clave} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={seleccion.includes(c.clave)} onChange={e=>{setSeleccion(prev=>e.target.checked?[...prev,c.clave]:prev.filter(k=>k!==c.clave));setConfirmar(false)}}/>{c.etiqueta}</label>)}</div>)}
    <div className="flex flex-wrap gap-2">
      <Boton disabled={ocupado||!seleccion.length||!nombre.trim()} onClick={()=>void ejecutar(async()=>{await api(base+'/diseno',{metodo:'POST',cuerpo:diseno});await cargar();setAviso('Diseño guardado')})}>Guardar diseño</Boton>
      <Boton variante="secundario" disabled={!seleccion.length} onClick={()=>setVista(v=>!v)}>Vista previa</Boton>
      <Boton variante="secundario" disabled={ocupado||!seleccion.length||!nombre.trim()} onClick={()=>void ejecutar(async()=>{abrirBlob(await descargar(base+'/pdf',undefined,{metodo:'POST',cuerpo:diseno}),'reporte-'+detalle.id+'.pdf')})}>PDF personalizado</Boton>
    </div>
    {vista&&<div className="rounded border p-3">{campos.filter(c=>seleccion.includes(c.clave)).map(c=><div key={c.clave} className="py-1 text-sm"><b>{c.etiqueta}</b><p className="whitespace-pre-wrap break-words">{c.valor}</p></div>)}</div>}
    <h4 className="font-semibold">Enviar PDF</h4>
    <Campo etiqueta="Correos separados por coma" value={destino} onChange={e=>{setDestino(e.target.value);setConfirmar(false)}} />
    <div className="flex flex-wrap gap-1">{datos?.sugerencias.map(s=><button type="button" key={s} className="rounded border px-2 py-1 text-xs" onClick={()=>{setDestino(d=>[...new Set([...d.split(',').map(x=>x.trim()).filter(Boolean),s])].join(', '));setConfirmar(false)}}>{s}</button>)}</div>
    <Campo etiqueta="Asunto" value={asunto} onChange={e=>{setAsunto(e.target.value);setConfirmar(false)}} />
    <label className="block text-sm">Mensaje<textarea className="block w-full rounded border p-2" value={mensaje} onChange={e=>{setMensaje(e.target.value);setConfirmar(false)}} /></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmar} onChange={e=>setConfirmar(e.target.checked)}/> Revisé los campos seleccionados y destinatarios.</label>
    <Boton disabled={ocupado||!confirmar||!seleccion.length||!destino.trim()||!nombre.trim()||!asunto.trim()} onClick={()=>void ejecutar(async()=>{const r=await api<{resultados:{destinatario:string;estado:string}[]}>(base+'/enviar',{metodo:'POST',cuerpo:{...diseno,destinatarios:destino.split(',').map(x=>x.trim()).filter(Boolean),asunto,mensaje}});setConfirmar(false);setAviso(r.resultados.map(x=>x.destinatario+': '+(x.estado==='enviada'?'aceptado por servidor':'fallido')).join(' · '));await cargar()})}>Enviar correo</Boton>
    <h4 className="font-semibold">Histórico de envíos</h4>
    {datos?.historial.map(h=><p className="text-xs break-words" key={h.id}>{new Date(h.creado_at).toLocaleString('es-MX')} · {h.destinatario} · {h.asunto} · {h.estado} · REP-{h.id}</p>)}
  </section>
}
