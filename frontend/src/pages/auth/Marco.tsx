import type { ReactNode } from 'react'
import { Particulas } from './Particulas'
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
      <div className="acma-acceso-foto acma-superficie-interactiva" aria-hidden="true" style={{ position: 'relative', overflow: 'hidden', isolation: 'isolate', background: 'linear-gradient(145deg, #480a1b, #a30e35 58%, #d43b57)' }}>
        <Particulas variante="acceso" />
      </div>
    </main>
  )
}

/** Mismas reglas que el servidor. */
export const REGLAS_CONTRASENA =
  'Al menos 10 caracteres, con mayúscula, minúscula, número y símbolo. No puede repetir ninguna de tus últimas 10 contraseñas.'
