import { lazy, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router'
import { AppShell } from './components/AppShell'
import { MODULOS, puedeAccederModulo } from './config/modulos'
import { useAuth } from './contexts/AuthContext'






import { Campo } from './pages/campo/Campo'
import { CierreOperador } from './pages/campo/operador/CierreOperador'
import { DetalleOperador } from './pages/campo/operador/DetalleOperador'
import { AtencionTecnico } from './pages/campo/tecnico/AtencionTecnico'
import { MisManuales } from './pages/campo/tecnico/MisManuales'
import { RegistrarLectura } from './pages/campo/operador/RegistrarLectura'
import { Biblioteca } from './pages/biblioteca/Biblioteca'


import { Aprobaciones } from './pages/folios/Aprobaciones'
import { CapturaFolio } from './pages/folios/CapturaFolio'
import { FolioDetalle } from './pages/folios/FolioDetalle'
import { Folios } from './pages/folios/Folios'
import { ROLES_APROBADOR, ROLES_CAPTURA } from './pages/folios/comunes'

import { Formularios } from './pages/formularios/Formularios'
import { Llenar } from './pages/formularios/Llenar'
import { Cancelaciones } from './pages/formularios/Cancelaciones'


import { MisFormularios } from './pages/formularios/MisFormularios'





import { Login } from './pages/Login'
import { CambioObligatorio } from './pages/auth/CambioObligatorio'
import { Restablecer } from './pages/auth/Restablecer'



import { EnlaceCorto } from './pages/EnlaceCorto'
import { Notificaciones } from './pages/Notificaciones'





import { MiUbicacion } from './pages/MiUbicacion'











import { RoleHub } from './pages/RoleHub'
import { Seguridad } from './pages/Seguridad'
import { Sincronizacion } from './pages/Sincronizacion'
import { ROLES_CALENDARIO, ROLES_PLANES } from './types/preventivos'

// Conserva el núcleo de campo y los formularios de captura en el arranque.
// Los módulos pesados se cargan al entrar; Workbox precachea también sus chunks.
const Alertas = lazy(() => import('./pages/admin/Alertas').then(m => ({ default: m.Alertas })))
const Auditoria = lazy(() => import('./pages/admin/Auditoria').then(m => ({ default: m.Auditoria })))
const Contratos = lazy(() => import('./pages/admin/Contratos').then(m => ({ default: m.Contratos })))
const Prestadores = lazy(() => import('./pages/admin/Organizaciones').then(m => ({ default: m.Prestadores })))
const Tenants = lazy(() => import('./pages/admin/Organizaciones').then(m => ({ default: m.Tenants })))
const Unidades = lazy(() => import('./pages/admin/Unidades').then(m => ({ default: m.Unidades })))
const Usuarios = lazy(() => import('./pages/admin/Usuarios').then(m => ({ default: m.Usuarios })))
const Capacitacion = lazy(() => import('./pages/capacitacion/Capacitacion').then(m => ({ default: m.Capacitacion })))
const Catalogos = lazy(() => import('./pages/catalogos/Catalogos').then(m => ({ default: m.Catalogos })))
const Constructor = lazy(() => import('./pages/formularios/Constructor').then(m => ({ default: m.Constructor })))
const BitacorasFolios = lazy(() => import('./pages/formularios/BitacorasFolios').then(m => ({ default: m.BitacorasFolios })))
const Bitacoras = lazy(() => import('./pages/formularios/Bitacoras').then(m => ({ default: m.Bitacoras })))
const Plantillas = lazy(() => import('./pages/formularios/Plantillas').then(m => ({ default: m.Plantillas })))
const Autorizaciones = lazy(() => import('./pages/preventivos/Autorizaciones').then(m => ({ default: m.Autorizaciones })))
const Calendario = lazy(() => import('./pages/preventivos/Calendario').then(m => ({ default: m.Calendario })))
const Planes = lazy(() => import('./pages/preventivos/Planes').then(m => ({ default: m.Planes })))
const ReporteReasignaciones = lazy(() => import('./pages/reasignaciones/Reporte').then(m => ({ default: m.Reporte })))
const Clasificacion = lazy(() => import('./pages/clasificacion/Clasificacion').then(m => ({ default: m.Clasificacion })))
const Minutas = lazy(() => import('./pages/minutas/Minutas').then(m => ({ default: m.Minutas })))
const ResponderMinuta = lazy(() => import('./pages/minutas/ResponderMinuta').then(m => ({ default: m.ResponderMinuta })))
const Medidores = lazy(() => import('./pages/medidores/Medidores').then(m => ({ default: m.Medidores })))
const Iso55000 = lazy(() => import('./pages/criticidad/Iso55000').then(m => ({ default: m.Iso55000 })))
const PlanDelDia = lazy(() => import('./pages/rutas/PlanDelDia').then(m => ({ default: m.PlanDelDia })))
const Mensajeria = lazy(() => import('./pages/mensajeria/Mensajeria').then(m => ({ default: m.Mensajeria })))
const RastreoUsuariosOperaciones = lazy(() => import('./pages/operaciones/RastreoUsuariosOperaciones').then(m => ({ default: m.RastreoUsuariosOperaciones })))
const Activos = lazy(() => import('./pages/activos/Activos').then(m => ({ default: m.Activos })))
const Dashboard = lazy(() => import('./pages/bi/Dashboard').then(m => ({ default: m.Dashboard })))
const Reportes = lazy(() => import('./pages/bi/Reportes').then(m => ({ default: m.Reportes })))
const FichaEquipo = lazy(() => import('./pages/activos/FichaEquipo').then(m => ({ default: m.FichaEquipo })))
const CajaChica = lazy(() => import('./pages/caja_chica/CajaChica').then(m => ({ default: m.CajaChica })))
const Erp = lazy(() => import('./pages/erp/Erp').then(m => ({ default: m.Erp })))
const Inventario = lazy(() => import('./pages/inventario/Inventario').then(m => ({ default: m.Inventario })))
const Presupuestos = lazy(() => import('./pages/presupuestos/Presupuestos').then(m => ({ default: m.Presupuestos })))
const OcActivos = lazy(() => import('./pages/oc_activos/OcActivos').then(m => ({ default: m.OcActivos })))
const TrabajosEspeciales = lazy(() => import('./pages/trabajos_especiales/TrabajosEspeciales').then(m => ({ default: m.TrabajosEspeciales })))
const Seguimiento = lazy(() => import('./pages/seguimiento/Seguimiento').then(m => ({ default: m.Seguimiento })))

const PAGINAS: Record<string, ReactNode> = {
  usuarios: <Usuarios />,
  tenants: <Tenants />,
  prestadores: <Prestadores />,
  unidades: <Unidades />,
  contratos: <Contratos />,
  alertas: <Alertas />,
  auditoria: <Auditoria />,
  capacitacion: <Capacitacion />,
  biblioteca: <Biblioteca />,
  catalogos: <Catalogos />,
  formularios: <Formularios />,
  mis_formularios: <MisFormularios />,
  bitacoras: <Bitacoras />,
  bitacoras_folios: <BitacorasFolios />,
  cancelaciones_formularios: <Cancelaciones />,
  folios: <Folios />,
  app_campo: <Campo />,
  preventivos: <Calendario />,
  reasignaciones: <ReporteReasignaciones />,
  minuta: <Minutas />,
  seguimiento: <Seguimiento />,
  clasificacion: <Clasificacion />,
  notificaciones: <Notificaciones />,
  mensajeria: <Mensajeria />,
  medidores: <Medidores />,
  iso55000: <Iso55000 />,
  rutas: <PlanDelDia />,
  operaciones: <RastreoUsuariosOperaciones />,
  trabajos_especiales: <TrabajosEspeciales />,
  oc_activos: <OcActivos />,
  inventario: <Inventario />,
  caja_chica: <CajaChica />,
  presupuestos: <Presupuestos />,
  activos: <Activos />,
  erp: <Erp />,
  bi: <Dashboard />,
  sla: <Dashboard />,
}

function SinPermiso() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Sin acceso</h1>
      <p className="mt-2 text-sm text-slate-600">Tu rol no tiene acceso a este módulo.</p>
    </div>
  )
}

function AbrirFolioAviso() {
  const { usuario } = useAuth()
  const { folioId } = useParams()
  if (!usuario || !folioId) return <SinPermiso />
  const acceso = (id: string) => puedeAccederModulo(usuario.rol, id, usuario.modulos_habilitados)
  if (acceso('app_campo') && ['tecnico', 'operador', 'admin_un'].includes(usuario.rol)) return <Navigate replace to={'/campo/folio/' + folioId} />
  if (acceso('folios')) return <Navigate replace to={'/folios/' + folioId} />
  return <SinPermiso />
}

export function App() {
  const { usuario, cargando, esperandoConexion, modoOffline, reintentarSesion } = useAuth()
  const { pathname } = useLocation()
  // Un enlace de recuperacion debe abrirse incluso si existe una sesion activa
  // (p. ej. al abrir el correo desde una computadora donde ya se inicio sesion).
  if (pathname === '/restablecer') return <Restablecer />
  if (cargando) {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Cargando…</div>
  }
  if (!usuario && esperandoConexion) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <section className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Recuperando tu sesión</h1>
          <p className="mt-3 text-sm text-slate-600">
            No podemos contactar al servidor. Tu sesión permanece guardada en este dispositivo y
            volveremos a intentar conectarnos, sin pedirte la contraseña.
          </p>
          <button
            type="button"
            className="mt-6 rounded-xl bg-primario px-6 py-3 font-semibold text-white"
            onClick={() => void reintentarSesion()}
          >
            Reintentar conexión
          </button>
        </section>
      </main>
    )
  }
  if (!usuario) {
    return (
      <Routes>
        {/* El enlace del correo llega sin sesión: su pantalla va antes del login. P11a. */}
        <Route path="restablecer" element={<Restablecer />} />
        {/* F2-02: el enlace corto de un SMS o de WhatsApp se abre desde el teléfono, normalmente sin sesión. */}
        <Route path="l/:codigo" element={<EnlaceCorto />} />
        <Route path="*" element={<Login />} />
      </Routes>
    )
  }
  // §6.9.5: con la contraseña vencida el servidor rechaza todo menos el cambio, así que la app entera se reemplaza
  // por esa pantalla en lugar de dejar al usuario chocar con un 403 en cada módulo. P11a.
  if (usuario.contrasena_vencida) {
    return (
      <Routes>
        <Route path="*" element={<CambioObligatorio />} />
      </Routes>
    )
  }
  const acceso = (id: string) => puedeAccederModulo(usuario.rol, id, usuario.modulos_habilitados)
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<RoleHub />} />
        <Route path="seguridad" element={modoOffline ? <SinPermiso /> : <Seguridad />} />
        <Route path="mi-ubicacion" element={modoOffline ? <SinPermiso /> : <MiUbicacion />} />
        <Route path="l/:codigo" element={<EnlaceCorto />} />
        <Route path="formularios/plantillas" element={acceso('formularios') ? (['superadmin', 'admin_prestador', 'mesa_control'].includes(usuario.rol) ? <Plantillas /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="formularios/constructor/:formularioId?" element={acceso('formularios') ? (['superadmin', 'admin_prestador', 'mesa_control'].includes(usuario.rol) ? <Constructor /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="formularios/llenar/:formularioId" element={acceso('mis_formularios') ? (<Llenar />) : <SinPermiso />} />
        <Route path="folio-aviso/:folioId" element={<AbrirFolioAviso />} />
        <Route path="folios/nuevo" element={acceso('folios') ? (ROLES_CAPTURA.includes(usuario.rol) ? <CapturaFolio /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="folios/aprobaciones" element={acceso('folios') ? (ROLES_APROBADOR.includes(usuario.rol) ? <Aprobaciones /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="folios/:folioId" element={acceso('folios') ? (<FolioDetalle />) : <SinPermiso />} />
        <Route path="sincronizacion" element={(acceso('app_campo') || acceso('mis_formularios')) ? (<Sincronizacion />) : <SinPermiso />} />
        <Route path="minutas/:minutaId" element={acceso('minuta') ? (<ResponderMinuta />) : <SinPermiso />} />
        <Route path="activos/:equipoId" element={acceso('activos') ? (<FichaEquipo />) : <SinPermiso />} />
        <Route path="bi/reportes" element={acceso('bi') ? (<Reportes />) : <SinPermiso />} />
        <Route path="preventivos/planes" element={acceso('preventivos') ? (ROLES_PLANES.includes(usuario.rol) || ['admin_empresa', 'admin_un', 'mesa_control'].includes(usuario.rol) ? <Planes /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="preventivos/autorizaciones" element={acceso('preventivos') ? (ROLES_CALENDARIO.includes(usuario.rol) ? <Autorizaciones /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="campo/manuales" element={acceso('biblioteca') ? (usuario.rol === 'tecnico' ? <MisManuales /> : <SinPermiso />) : <SinPermiso />} />
        {/* F2-04 (§6.9.2): «Registrar lectura» del operador y del Admin UN de la unidad. */}
        <Route path="campo/lectura" element={acceso('app_campo') ? (['operador', 'admin_un', 'supervisor_operadores', 'superadmin'].includes(usuario.rol) ? <RegistrarLectura /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="campo/nuevo" element={acceso('app_campo') ? (ROLES_CAPTURA.includes(usuario.rol) ? <CapturaFolio modoCampo /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="campo/folio/:folioId/cierre" element={acceso('app_campo') ? (['operador', 'admin_un', 'superadmin'].includes(usuario.rol) ? <CierreOperador /> : <SinPermiso />) : <SinPermiso />} />
        <Route path="campo/folio/:folioId" element={acceso('app_campo') ? (usuario.rol === 'tecnico' ? <AtencionTecnico /> : <DetalleOperador />) : <SinPermiso />} />
        {MODULOS.map((m) => (
          <Route
            key={m.id}
            path={m.ruta.slice(1)}
            element={acceso(m.id) ? PAGINAS[m.id] : <SinPermiso />}
          />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
