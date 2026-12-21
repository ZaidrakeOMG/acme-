import { useMemo, useState } from 'react'
import { Particulas } from './auth/Particulas'
import { Link } from 'react-router'
import { modulosDe, NOMBRE_ROL, type GrupoModulo, type Modulo } from '../config/modulos'
import { IconoAcma } from '../components/IconosAcma'
import { useAuth } from '../contexts/AuthContext'

const AREAS: Array<'Todos' | GrupoModulo> = [
  'Todos', 'Operación', 'Seguimiento', 'Administración', 'Finanzas y activos', 'Análisis',
]

const normalizar = (texto: string) => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX')
const fecha = new Intl.DateTimeFormat('es-MX', {weekday: 'long', day: 'numeric', month: 'long'})

/** Inicio real por rol: directorio compacto, sin métricas ficticias ni módulos sin permiso. */
export function RoleHub() {
  const { usuario } = useAuth()
  const [buscar, setBuscar] = useState('')
  const [area, setArea] = useState<'Todos' | GrupoModulo>('Todos')
  const modulos = useMemo(() => usuario ? modulosDe(usuario.rol, usuario.modulos_habilitados) : [], [usuario?.rol, usuario?.modulos_habilitados])
  const consulta = normalizar(buscar.trim())
  const visibles = modulos.filter(m => (area === 'Todos' || m.grupo === area) &&
    (!consulta || normalizar(m.nombre + ' ' + m.descripcion + ' ' + m.grupo).includes(consulta)))

  if (!usuario) return null
  const disponibles = new Set(modulos.map(m => m.grupo)).size
  const primerNombre = usuario.nombre.split(/\s+/)[0]
  const recomendado = modulos.find(m => m.id === 'folios') ?? modulos.find(m => m.id === 'app_campo') ?? modulos[0]
  const grupos = AREAS.filter((g): g is GrupoModulo => g !== 'Todos' && visibles.some(m => m.grupo === g))

  return (
    <div className="acma-hub space-y-6">
      <section className="acma-hub-portada acma-superficie-interactiva relative isolate overflow-hidden text-white" data-testid="portada-interactiva">
        <Particulas variante="panel" />
        <PlanoMecanico />
        <div className="acma-saludo">
          <p className="acma-fecha">{fecha.format(new Date())}</p>
          <h1 className="break-words text-3xl font-semibold tracking-tight sm:text-4xl">Hola, {primerNombre}</h1>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            {recomendado && <Link to={recomendado.ruta} className="acma-hub-accion inline-flex min-h-11 items-center gap-3 px-4 text-sm font-bold">
              Ir a {recomendado.nombre}<IconoAcma nombre="flecha" className="h-4 w-4" />
            </Link>}
            <span className="flex items-center gap-2 text-xs font-medium text-white/90"><IconoAcma nombre="escudo" className="h-4 w-4" />{NOMBRE_ROL[usuario.rol]}</span>
          </div>
        </div>
      </section>

      {usuario.mfa_obligatorio && !usuario.mfa_habilitado && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <IconoAcma nombre="escudo" className="mt-0.5 h-5 w-5" />
          <div>Tu rol requiere verificación en dos pasos. <Link to="/seguridad" className="font-bold underline underline-offset-2">Actívala aquí</Link>.</div>
        </div>
      )}

      <section aria-labelledby="modulos" className="space-y-4">
        <div className="acma-directorio-titulo">
          <div>
            <h2 id="modulos" className="text-xl font-bold tracking-tight text-slate-900">Módulos de trabajo</h2>
            <p role="status" className="mt-1 text-xs tabular-nums text-slate-500">
              {consulta || area !== 'Todos' ? `${visibles.length} de ${modulos.length} módulos` : `${modulos.length} módulos en ${disponibles} áreas`}
            </p>
          </div>
          <label className="acma-hub-buscar">
            <IconoAcma nombre="buscar" className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="sr-only">Buscar módulos</span>
            <input type="search" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar módulos…"
              className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" />
          </label>
        </div>
        <div className="acma-hub-filtros">
          <div className="flex gap-4 overflow-x-auto" role="group" aria-label="Filtrar módulos por área">
            {AREAS.filter(g => g === 'Todos' || modulos.some(m => m.grupo === g)).map(grupo => (
              <button key={grupo} type="button" onClick={() => setArea(grupo)} aria-pressed={area === grupo}
                className="acma-hub-tab">{grupo}</button>
            ))}
          </div>
        </div>
        {visibles.length ? (
          <div className="space-y-5">
            {grupos.map(grupo => <section key={grupo} aria-label={grupo} className="acma-hub-grupo">
              <div className="acma-hub-grupo-cabecera">
                <h3 className="text-sm font-semibold text-slate-800">{grupo}</h3>
                <span className="text-xs font-semibold tabular-nums text-slate-500">{visibles.filter(m => m.grupo === grupo).length}</span>
              </div>
              <div className="acma-hub-directorio">
                {visibles.filter(m => m.grupo === grupo).map(m => <TarjetaModulo key={m.id} modulo={m} />)}
              </div>
            </section>)}
          </div>
        ) : (
          <div role="status" className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <IconoAcma nombre="buscar" className="mx-auto mb-3 h-7 w-7 text-slate-400" />
            <p className="font-semibold text-slate-800">No encontramos ese módulo</p>
            <p className="mt-1 text-sm text-slate-500">Prueba con otra palabra o selecciona «Todos».</p>
            <button type="button" onClick={() => { setBuscar(''); setArea('Todos') }}
              className="mt-4 rounded-md bg-primario px-4 py-2 text-sm font-semibold text-white">Mostrar todos</button>
          </div>
        )}
      </section>
    </div>
  )
}

function TarjetaModulo({ modulo }: { modulo: Modulo }) {
  return (
    <Link to={modulo.ruta} data-testid={'modulo-' + modulo.id} className="acma-hub-modulo group">
      <span className="acma-hub-icono"><IconoAcma nombre={modulo.id} className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{modulo.nombre}</span>
        <span className="mt-1 block text-xs leading-5 text-slate-500">{modulo.descripcion}</span>
      </span>
      <IconoAcma nombre="flecha" className="acma-hub-flecha h-4 w-4 shrink-0" />
    </Link>
  )
}

/** Vista técnica de un rodamiento. Los elementos giran alrededor de un mismo eje. */
function PlanoMecanico() {
  return (
    <svg viewBox="0 0 520 236" className="acma-rodamiento" aria-hidden="true" fill="none" stroke="currentColor">
      <g strokeWidth=".65" opacity=".52">
        <path d="M10 118H520M320 0v236" strokeDasharray="13 4 2 4" />
        <path d="M230 18H96l-18 18h-54m206 182H96l-18-18h-54M106 18v200m-5-195 10-10m-10 210 10-10M430 41h67m-67 154h67M486 41v154m-5-149 10-10m-10 164 10-10" />
        <circle cx="320" cy="118" r="144" strokeDasharray="4 5" />
      </g>
      <g transform="translate(320 118)">
        {[115,110,92,88,58,53,39,37].map(r => <circle key={r} r={r} strokeWidth={r===92 || r===53 ? 2 : 1}/>)}
        <g className="acma-corona">
          {Array.from({length:12}, (_,i) => (
            <g key={i} transform={'rotate(' + i*30 + ')'}>
              <circle cy="-73" r="14" fill="currentColor" fillOpacity=".14" />
              <path d="M-9-73a9 9 0 0 1 9-9" />
              <circle cy="-101" r="4" /><path d="M-7-101H7M0-108v14" strokeWidth=".55" />
              <path d="M-15-54l-8-32M15-54l8-32" opacity=".6" />
            </g>
          ))}
        </g>
        <path d="M-81 81a115 115 0 0 1 0-162M81-81a115 115 0 0 1 0 162" strokeWidth="3" />
        <path d="M-145 0h290M0-132v264" strokeDasharray="8 4 2 4" strokeWidth=".65" />
      </g>
    </svg>
  )
}
