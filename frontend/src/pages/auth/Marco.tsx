import type { ReactNode } from 'react'
import { Aviso } from '../../components/ui'
import { useMovimiento } from '../../services/temaApariencia'

/** Las etapas de autenticación comparten presentación y conservan el mismo formulario y la sesión. */
export function MarcoAuth({ error, children }: { error?: string | null; children: ReactNode }) {
  const movimiento = useMovimiento()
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
      <aside className="acma-acceso-foto acma-acceso-editorial">
        <svg className="acma-acceso-arte" viewBox="0 0 640 640" fill="none" aria-hidden="true">
          <g className="acma-acceso-orbita">
            {Array.from({ length: 24 }, (_, i) => <ellipse key={i} cx="320" cy="320" rx={105 + i * 6} ry={70 + i * 5} transform={`rotate(${i * 7.5} 320 320)`} stroke="currentColor" strokeWidth=".85" opacity={.18 + i * .012} />)}
          </g>
          <circle cx="320" cy="320" r="94" stroke="currentColor" strokeOpacity=".35" strokeDasharray="2 8" />
          <circle cx="320" cy="320" r="4" fill="#fff1e9" />
        </svg>
        <div className="acma-acceso-editorial-top"><span>ACMA</span><span>GESTIÓN DE MANTENIMIENTO</span></div>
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
