import { useEffect, useMemo, useRef, useState } from 'react'
import { movimientoActual } from '../services/temaApariencia'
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
        <OndasPortada />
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

function OndasPortada() {
  const ref = useRef<SVGSVGElement>(null)
  const curva = (i: number, t: number, y: number) => Array.from({length: 41}, (_, j) => {
    const x = j * 30
    const altura = 120 + (i - 5) * 10 + Math.sin(x / 155 - t + i * .19) * 38 + Math.sin(x / 280 + t * .65) * 24 + y * Math.sin(x / 1200 * Math.PI)
    return (j ? 'L' : 'M') + x + ' ' + altura.toFixed(2)
  }).join(' ')
  useEffect(() => {
    const svg = ref.current, zona = svg?.parentElement
    if (!svg || !zona || !window.requestAnimationFrame) return
    const paths = Array.from(svg.querySelectorAll('path'))
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let frame = 0, t = 0, last = 0, y = 0, target = 0, paused = false
    const mover = (e: PointerEvent) => { const r = zona.getBoundingClientRect(); target = r.height ? ((e.clientY-r.top)/r.height-.5)*100 : 0 }
    const salir = () => { target = 0 }
    const pausa = () => { paused = true }
    const reanuda = () => { paused = false; last = 0 }
    const tick = (now: number) => {
      const activo = !paused && !document.hidden && (movimientoActual() === 'animado' || (movimientoActual() === 'sistema' && !media?.matches))
      if (activo) {
        t += last ? Math.min(now-last,50)/850 : 0
        y += (target-y)*.09
        paths.forEach((p,i) => p.setAttribute('d',curva(i,t,y)))
      }
      last = now
      frame = window.requestAnimationFrame(tick)
    }
    zona.addEventListener('pointermove',mover,{passive:true})
    zona.addEventListener('pointerdown',mover,{passive:true})
    zona.addEventListener('pointerleave',salir)
    zona.addEventListener('pointerup',salir)
    window.addEventListener('acma:pause',pausa)
    window.addEventListener('acma:resume',reanuda)
    frame = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(frame)
      zona.removeEventListener('pointermove',mover)
      zona.removeEventListener('pointerdown',mover)
      zona.removeEventListener('pointerleave',salir)
      zona.removeEventListener('pointerup',salir)
      window.removeEventListener('acma:pause',pausa)
      window.removeEventListener('acma:resume',reanuda)
    }
  }, [])
  return <svg ref={ref} viewBox="0 0 1200 240" preserveAspectRatio="none" aria-hidden="true" data-testid="ondas-portada" style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',zIndex:0,maskImage:'linear-gradient(90deg, transparent 12%, #000 65%)'}}>
    {Array.from({length:11},(_,i) => <path key={i} d={curva(i,0,0)} fill="none" stroke="#ffe1e8" strokeWidth={1.2} opacity={.18+i*.035} vectorEffect="non-scaling-stroke" />)}
  </svg>
}
