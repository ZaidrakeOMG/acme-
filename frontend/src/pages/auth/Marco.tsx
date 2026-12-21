import { useEffect, useRef, type ReactNode } from 'react'
import { Aviso } from '../../components/ui'
import { cambiarMovimiento, useMovimiento } from '../../services/temaApariencia'

/** Las etapas de autenticación comparten presentación y conservan el mismo formulario y la sesión. */
export function MarcoAuth({ error, children }: { error?: string | null; children: ReactNode }) {
  const movimiento = useMovimiento()
  const arte = useRef<SVGSVGElement>(null)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const svg = arte.current, zona = panel.current
    if (!svg || !zona) return
    const orbita = svg.querySelector<SVGGElement>('.acma-acceso-orbita')
    let frame = 0, angulo = 0, anterior = 0, x = 0, y = 0, tx = 0, ty = 0
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const mover = (e: PointerEvent) => { const r = zona.getBoundingClientRect(); tx = (e.clientX-r.left-r.width/2)/r.width*70; ty = (e.clientY-r.top-r.height/2)/r.height*70 }
    const salir = () => { tx = 0; ty = 0 }
    const tick = (t: number) => {
      if (!document.hidden && (movimiento === 'animado' || (movimiento === 'sistema' && !media?.matches))) {
        angulo = (angulo + Math.min(50, anterior ? t-anterior : 0)*.045)%360
        x += (tx-x)*.075; y += (ty-y)*.075
        orbita?.style.setProperty('transform', `translate(${x}px, ${y}px) rotate(${angulo}deg)`)
      }
      anterior = t
      frame = window.requestAnimationFrame?.(tick) ?? 0
    }
    window.addEventListener('pointermove', mover, { passive: true }); zona.addEventListener('pointerleave', salir)
    frame = requestAnimationFrame(tick)
    return () => { window.cancelAnimationFrame?.(frame); window.removeEventListener('pointermove', mover); zona.removeEventListener('pointerleave', salir) }
  }, [movimiento])
  return (
    <main className="acma-acceso" data-movimiento={movimiento}>
      <div className="acma-acceso-panel">
        <div className="acma-acceso-centro">
          <header className="acma-acceso-identidad">
            <span className="acma-acceso-logo"><img src="/icono.svg" alt="ACMA" /></span>
            <span>Gestión de<br />mantenimiento</span>
          </header>
          <div className="acma-acceso-formulario">
            {error && <div className="mb-5"><Aviso>{error}</Aviso></div>}
            {children}
          </div>
        </div>
      </div>
      <aside ref={panel} className="acma-acceso-foto acma-acceso-editorial">
        <svg ref={arte} className="acma-acceso-arte" viewBox="0 0 640 640" fill="none" aria-hidden="true">
          <g className="acma-acceso-orbita" style={{ animation: 'none', transformOrigin: '320px 320px' }}>
            {Array.from({ length: 24 }, (_, i) => <ellipse key={i} cx="320" cy="320" rx={105 + i * 6} ry={70 + i * 5} transform={`rotate(${i * 7.5} 320 320)`} stroke="currentColor" strokeWidth=".85" opacity={.18 + i * .012} />)}
          </g>
          <circle cx="320" cy="320" r="94" stroke="currentColor" strokeOpacity=".35" strokeDasharray="2 8" />
          <circle cx="320" cy="320" r="4" fill="#fff1e9" />
        </svg>
        <div className="acma-acceso-editorial-top"><span>ACMA</span><button type="button" onClick={() => cambiarMovimiento(movimiento === 'animado' ? 'reducido' : 'animado')} style={{ border: '1px solid #ffffff55', borderRadius: 6, padding: '8px 12px', color: 'inherit', cursor: 'pointer' }}>{movimiento === 'animado' ? 'Pausar animación' : 'Activar animación'}</button></div>
        <div className="acma-acceso-editorial-copy">
          <span className="acma-acceso-kicker">OPERACIÓN · CONTROL · CONTINUIDAD</span>
          <p>El mantenimiento,<br />en movimiento.</p>
          <span>Organiza tus activos y operaciones en un solo lugar.</span>
        </div>
      </aside>
    </main>
  )
}

/** Mismas reglas que el servidor. */
export const REGLAS_CONTRASENA =
  'Al menos 10 caracteres, con mayúscula, minúscula, número y símbolo. No puede repetir ninguna de tus últimas 10 contraseñas.'
