import {useEffect,useState} from 'react'
import {Link} from 'react-router'
import {Aviso,Boton,Campo,Encabezado,Tarjeta} from '../../components/ui'
import {api,mensajeDeError} from '../../services/api'
import {useAuth} from '../../contexts/AuthContext'
type Registro={id:string;respuesta_id:string;reemplazo_id:string|null;formulario_id:string;formulario:string;tecnico:string;folio:string|null;motivo:string;estado:string;solicitado_at:string;resolucion:string|null;reemplazo_estado:string|null}
function Correccion({f}:{f:Registro}){
 return f.reemplazo_id?<Link className="text-primario underline" to={'/formularios/llenar/'+f.formulario_id+'?respuesta='+f.reemplazo_id}>{f.reemplazo_estado==='enviado'?'Ver corrección':'Completar formulario nuevo'}</Link>:null
}
export function SolicitarCancelacion({rid}:{rid:string}){
 const {usuario}=useAuth()
 const [filas,setFilas]=useState<Registro[]>([]),[motivo,setMotivo]=useState(''),[aviso,setAviso]=useState(''),[ocupado,setOcupado]=useState(false),[listo,setListo]=useState(false)
 const cargar=()=>api<Registro[]>('/formularios/mis-cancelaciones',{params:{respuesta_id:rid}}).then(f=>{setFilas(f);setListo(true)})
 useEffect(()=>{if(usuario?.rol==='tecnico'){setListo(false);cargar().catch(e=>setAviso(mensajeDeError(e)))}},[rid,usuario?.rol])
 if(usuario?.rol!=='tecnico')return null
 const actual=filas.find(f=>f.respuesta_id===rid&&f.estado!=='rechazada')
 return <div className="space-y-2 rounded-xl border border-slate-200 p-3">
 <h4 className="font-semibold text-sm">Corrección de formulario</h4>
 {aviso&&<Aviso>{aviso}</Aviso>}
 {filas.map(f=><div key={f.id} className="text-sm"><p>{f.estado} · {f.motivo}</p>{f.resolucion&&<p>{f.resolucion}</p>}{f.reemplazo_id!==rid&&<Correccion f={f}/>}</div>)}
 {listo&&!actual&&<><Campo etiqueta="Motivo de la solicitud" value={motivo} onChange={e=>setMotivo(e.target.value)}/><Boton variante="secundario" disabled={ocupado||motivo.trim().length<5} onClick={async()=>{setOcupado(true);try{await api('/formularios/respuestas/'+rid+'/cancelacion',{metodo:'POST',cuerpo:{motivo}});setMotivo('');await cargar()}catch(e){setAviso(mensajeDeError(e))}finally{setOcupado(false)}}}>Solicitar cancelación</Boton></>}
 </div>
}
export function MisCorrecciones(){
 const {usuario}=useAuth()
 const [filas,setFilas]=useState<Registro[]>([]),[error,setError]=useState('')
 useEffect(()=>{if(usuario?.rol==='tecnico')api<Registro[]>('/formularios/mis-cancelaciones').then(setFilas).catch(e=>setError(mensajeDeError(e)))},[usuario?.rol])
 if(usuario?.rol!=='tecnico')return null
 return <Tarjeta titulo="Mis solicitudes y correcciones">{error&&<Aviso>{error}</Aviso>}{!filas.length&&<p className="text-sm text-slate-500">No tienes solicitudes registradas.</p>}{filas.map(f=><div key={f.id} className="border-b py-2 text-sm"><b>{f.formulario} · {f.folio||'Sin folio'}</b><p>{f.estado} · {f.motivo}</p>{f.resolucion&&<p>{f.resolucion}</p>}<Correccion f={f}/></div>)}</Tarjeta>
}
export function Cancelaciones(){
 const [filas,setFilas]=useState<Registro[]>([]),[error,setError]=useState(''),[filtro,setFiltro]=useState('pendiente'),[razones,setRazones]=useState<Record<string,string>>({}),[ocupado,setOcupado]=useState(false)
 const cargar=()=>api<Registro[]>('/formularios/cancelaciones').then(setFilas)
 useEffect(()=>{cargar().catch(e=>setError(mensajeDeError(e)))},[])
 async function resolver(f:Registro,aprobar:boolean){setOcupado(true);setError('');try{await api('/formularios/cancelaciones/'+f.id+'/resolver',{metodo:'POST',cuerpo:{aprobar,motivo:razones[f.id]}});await cargar()}catch(e){setError(mensajeDeError(e))}finally{setOcupado(false)}}
 return <div className="space-y-4"><Encabezado titulo="Cancelación de formularios" descripcion="Revisa solicitudes, conserva el original y autoriza una captura nueva."/><Tarjeta><div className="flex flex-wrap gap-2">{['pendiente','aprobada','rechazada','todas'].map(e=><Boton key={e} variante={filtro===e?'primario':'secundario'} onClick={()=>setFiltro(e)}>{e}</Boton>)}<Boton variante="secundario" onClick={()=>void cargar().catch(e=>setError(mensajeDeError(e)))}>Actualizar</Boton></div>{error&&<Aviso>{error}</Aviso>}</Tarjeta>
 {filas.filter(f=>filtro==='todas'||f.estado===filtro).map(f=><Tarjeta key={f.id} titulo={f.formulario}><div className="space-y-2 text-sm"><p><b>{f.folio||'Sin folio'} · {f.tecnico}</b> · {f.estado}</p><p className="break-all">Solicitud: {f.id}</p><p className="break-all">Original: {f.respuesta_id}</p><p>{new Date(f.solicitado_at).toLocaleString('es-MX')}</p><p className="whitespace-pre-wrap break-words">{f.motivo}</p>{f.resolucion&&<p>Resolución: {f.resolucion}</p>}{f.reemplazo_id&&<p className="break-all">Corrección: {f.reemplazo_id} · {f.reemplazo_estado}</p>}{f.estado==='pendiente'&&<><Campo etiqueta="Motivo de la decisión" value={razones[f.id]||''} onChange={e=>setRazones(r=>({...r,[f.id]:e.target.value}))}/><div className="flex flex-wrap gap-2"><Boton disabled={ocupado||(razones[f.id]||'').trim().length<5} onClick={()=>void resolver(f,true)}>Aprobar y crear nueva captura</Boton><Boton variante="secundario" disabled={ocupado||(razones[f.id]||'').trim().length<5} onClick={()=>void resolver(f,false)}>Rechazar</Boton></div></>}</div></Tarjeta>)}
 {!filas.some(f=>filtro==='todas'||f.estado===filtro)&&<p className="text-sm text-slate-500">No hay solicitudes en esta vista.</p>}</div>
}
