import { MisCorrecciones } from './Cancelaciones'
import { useEffect, useState } from 'react'
import { useConexion } from '../../hooks/useConexion'
import { cargarMisFormularios, type MiFormularioLocal } from '../../services/formularios/respuestas'
import { mensajeDeError } from '../../services/api'
import { Link } from 'react-router'
import { Aviso, Boton, Encabezado, Insignia, Tarjeta } from '../../components/ui'
import { useRecurso } from '../../hooks/useRecurso'
import type { Respuesta } from '../../types/formularios'

/** Formularios publicados dirigidos a mi rol: iniciar, reanudar en progreso y consultar enviados. */
export function MisFormularios() {
  const { enLinea, pendientes } = useConexion()
  const [datos, setDatos] = useState<MiFormularioLocal[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { let vigente=true; cargarMisFormularios().then(d=>{if(vigente){setDatos(d);setError(null)}}).catch(e=>{if(vigente)setError(mensajeDeError(e))}); return ()=>{vigente=false} }, [enLinea, pendientes])
  const enviados = useRecurso<Respuesta[]>(enLinea ? '/formularios/respuestas' : null, { mias: 'true', estado: 'enviado' })
  return (
    <div className="space-y-6">
      <Encabezado titulo="Mis formularios" descripcion="Formularios dirigidos a tu rol. Puedes reanudar los que dejaste en progreso; los enviados se pueden consultar durante siete días desde su envío." />
      {!enLinea && <Aviso tipo="info">Mostrando formularios descargados. Los nuevos envíos quedan pendientes de sincronizar.</Aviso>}
      {error && <Aviso>{error}</Aviso>}
      <div className="grid gap-4 sm:grid-cols-2">
        {(datos ?? []).map(({ formulario, en_progreso, enviados: n }) => (
          <Tarjeta key={formulario.id} titulo={formulario.nombre} acciones={<Insignia tono="acento">{formulario.tipo.replace('_', ' ')}</Insignia>}>
            <p className="mb-3 text-sm text-slate-600">{formulario.descripcion || 'Sin descripción'}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/formularios/llenar/${formulario.id}`}><Boton>Iniciar</Boton></Link>
              <span className="text-xs text-slate-500">{n} enviado(s) en los últimos 7 días</span>
            </div>
            {en_progreso.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-slate-100 pt-2 text-sm">
                {en_progreso.map((r) => (
                  <li key={r.id} className="flex items-center justify-between">
                    <span className="text-slate-600">En progreso desde {new Date(r.iniciado_at).toLocaleString('es-MX')}</span>
                    <Link to={`/formularios/llenar/${formulario.id}?respuesta=${r.id}`} className="text-primario underline">Reanudar</Link>
                  </li>
                ))}
              </ul>
            )}
          </Tarjeta>
        ))}
        {datos && datos.length === 0 && <p className="text-sm text-slate-500">No hay formularios publicados para tu rol.</p>}
      </div>
      {enLinea && <MisCorrecciones/>}
      {enLinea && enviados.error && <Aviso>{enviados.error}</Aviso>}
      {enLinea && enviados.datos && enviados.datos.length > 0 && (
        <Tarjeta titulo="Enviados en los últimos 7 días">
          <ul className="divide-y divide-slate-100 text-sm">
            {enviados.datos.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span>{r.nombre_formulario} · v{r.numero_version} · {new Date(r.enviado_at!).toLocaleString('es-MX')}</span>
                <Link to={`/formularios/llenar/${r.formulario_id}?respuesta=${r.id}&mias=true`} className="text-primario underline">Ver</Link>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </div>
  )
}
