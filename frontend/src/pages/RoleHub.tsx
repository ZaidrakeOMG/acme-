import { useMemo, useState } from 'react'
import { Particulas } from './auth/Particulas'
import { Link } from 'react-router'
import { modulosDe, NOMBRE_ROL, type GrupoModulo, type Modulo } from '../config/modulos'
import { IconoAcma } from '../components/IconosAcma'
import { useAuth } from '../contexts/AuthContext'

const AREAS: Array<'Todos' | GrupoModulo> = [
  'Todos', 'Operación', 'Seguimiento', 'Administración', 'Finanzas y activos', 'Análisis',
]

/** Inicio real por rol: directorio compacto, sin métricas ficticias ni módulos sin permiso. */
export function RoleHub() {
  const { usuario } = useAuth()
  const [buscar, setBuscar] = useState('')
  const [area, setArea] = useState<'Todos' | GrupoModulo>('Todos')
  const modulos = useMemo(() => usuario ? modulosDe(usuario.rol, usuario.modulos_habilitados) : [], [usuario?.rol, usuario?.modulos_habilitados])
  const consulta = buscar.trim().toLocaleLowerCase('es-MX')
  const visibles = modulos.filter(m => (area === 'Todos' || m.grupo === area) &&
    (!consulta || (m.nombre + ' ' + m.descripcion + ' ' + m.grupo).toLocaleLowerCase('es-MX').includes(consulta)))

  if (!usuario) return null
  const disponibles = new Set(modulos.map(m => m.grupo)).size
  const primerNombre = usuario.nombre.split(/\s+/)[0]
  const recomendado = modulos.find(m => m.id === 'folios') ?? modulos.find(m => m.id === 'app_campo') ?? modulos[0]
  const grupos = AREAS.filter((g): g is GrupoModulo => g !== 'Todos' && visibles.some(m => m.grupo === g))

  return (
    <div className="acma-hub space-y-6">
      <section className="acma-hub-portada acma-superficie-interactiva relative isolate overflow-hidden text-white" data-testid="portada-interactiva">
        <Particulas variante="panel" />
        <div className="acma-hub-sombra" aria-hidden="true" />
        <div className="relative z-10 grid gap-6 p-5 sm:p-7 lg:grid-cols-[1fr_auto] lg:items-end lg:px-8 lg:py-7">
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium tracking-wide text-white/85">
              <IconoAcma nombre="actividad" className="h-4 w-4" /> Centro de operaciones
            </div>
            <h1 className="break-words text-3xl font-semibold tracking-tight sm:text-4xl">Hola, {primerNombre}</h1>
            <p className="mt-2 text-sm text-white/85">Selecciona un módulo para continuar tu trabajo.</p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {recomendado && <Link to={recomendado.ruta} className="acma-hub-accion inline-flex min-h-11 items-center gap-2 px-4 text-sm font-semibold">
                <IconoAcma nombre={recomendado.id} className="h-4 w-4" /> Ir a {recomendado.nombre}<IconoAcma nombre="flecha" className="h-4 w-4" />
              </Link>}
              <span className="inline-flex items-center gap-2 text-xs font-medium text-white/90"><IconoAcma nombre="escudo" className="h-4 w-4" />{NOMBRE_ROL[usuario.rol]}</span>
            </div>
          </div>
          <div className="acma-hub-resumen flex items-center gap-5 text-white sm:gap-7">
            <div><span className="block text-3xl font-semibold tabular-nums">{modulos.length}</span><span className="text-xs text-white/85">Módulos disponibles</span></div>
            <div><span className="block text-3xl font-semibold tabular-nums">{disponibles}</span><span className="text-xs text-white/85">Áreas de trabajo</span></div>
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="modulos" className="text-xl font-semibold tracking-tight text-slate-900">Módulos de trabajo</h2>
          <span className="text-sm tabular-nums text-slate-500">{visibles.length} disponibles</span>
        </div>
        <div className="acma-hub-filtros">
          <label className="acma-hub-buscar">
            <IconoAcma nombre="buscar" className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="sr-only">Buscar módulos</span>
            <input type="search" value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar herramientas, folios, inventario..."
              className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400" />
          </label>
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
                <span className="text-xs tabular-nums text-slate-500">{visibles.filter(m => m.grupo === grupo).length}</span>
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
