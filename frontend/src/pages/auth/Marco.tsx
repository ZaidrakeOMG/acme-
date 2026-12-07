import type { ReactNode } from 'react'
import { IconoAcma } from '../../components/IconosAcma'
import { Aviso } from '../../components/ui'
import { Particulas } from './Particulas'

/** Marco coherente en web y Android para login, MFA y recuperación. Sin tocar el flujo de sesión. */
export function MarcoAuth({ error, children }: { error?: string | null; children: ReactNode }) {
  return (
    <div className="acma-auth relative flex min-h-dvh items-center justify-center bg-[#eef0f3] px-4 py-7 sm:px-6 lg:px-12">
      <div className="acma-auth-marco relative grid w-full max-w-5xl overflow-hidden rounded-xl border border-slate-200 bg-white lg:min-h-[620px] lg:grid-cols-[.95fr_1fr]">
        <aside className="acma-auth-aside acma-superficie-interactiva relative hidden flex-col justify-between overflow-hidden bg-[#252832] p-10 text-white lg:flex">
          <Particulas variante="acceso" />
          <div className="relative flex items-center gap-3">
            <span className="grid h-14 w-14 place-items-center rounded-2xl border border-white/20 bg-white/10">
              <img src="/icono.svg" alt="" className="h-10 w-10 object-contain" />
            </span>
            <div>
              <p className="text-2xl font-extrabold tracking-[.15em]">ACMA</p>
              <p className="text-xs font-semibold uppercase tracking-[.12em] text-white/70">Gestión empresarial</p>
            </div>
          </div>
          <div className="relative space-y-5">
            <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-slate-300">
              <IconoAcma nombre="escudo" className="h-4 w-4 text-[#e8a5b4]" /> OPERACIONES Y MANTENIMIENTO
            </div>
            <h2 className="max-w-sm text-[2.65rem] font-semibold leading-[1.12] tracking-tight">
              Control de mantenimiento.
            </h2>
            <p className="max-w-xs text-sm leading-6 text-slate-300">
              Folios, equipos, técnicos y documentación en una plataforma.
            </p>
          </div>
          <p className="relative text-xs text-white/65">ACMA · Plataforma de gestión de mantenimiento</p>
        </aside>
        <div className="flex flex-col justify-center px-5 py-8 sm:px-10 sm:py-12 lg:px-12">
          <div className="acma-auth-movil acma-superficie-interactiva relative isolate overflow-hidden mb-8 flex items-center gap-3 rounded-lg p-4 lg:hidden">
            <Particulas variante="acceso" />
            <span className="grid h-12 w-12 place-items-center rounded-[.9rem] bg-[#f9e9ed]">
              <img src="/icono.svg" alt="" className="h-9 w-9 object-contain" />
            </span>
            <div>
              <p className="text-xl font-extrabold tracking-[.13em] text-white">ACMA</p>
              <p className="text-xs font-semibold text-white/90">Gestión de mantenimiento</p>
            </div>
          </div>
          <div className="mb-5 hidden items-center gap-2 text-xs font-medium uppercase tracking-wider text-slate-500 lg:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-[#a70d2d]" /> Acceso al sistema
          </div>
          <div className="w-full max-w-md">
            {error && <div className="mb-5"><Aviso>{error}</Aviso></div>}
            {children}
          </div>
          <p className="mt-8 flex items-center justify-center gap-2 text-center text-xs text-slate-400">
            <IconoAcma nombre="seguridad" className="h-4 w-4" />
            Acceso privado · Conexión segura
          </p>
        </div>
      </div>
    </div>
  )
}

/** Mismas reglas que el servidor. */
export const REGLAS_CONTRASENA =
  'Al menos 10 caracteres, con mayúscula, minúscula, número y símbolo. No puede repetir ninguna de tus últimas 10 contraseñas.'
