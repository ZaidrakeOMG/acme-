import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MODULOS, modulosDe } from '../src/config/modulos'
import type { PerfilConTema, Rol } from '../src/types/api'
import { perfil, renderApp, simularApi, TOKENS } from './utilidades'

async function entrarComo(rol: Rol, extra: Partial<PerfilConTema> = {}, ruta = '/') {
  localStorage.setItem('acma.sesion', '1')  // P11a: solo la marca; el refresh va en cookie httpOnly
  simularApi({
    'POST /api/auth/refresh': () => ({ json: TOKENS }),
    'GET /api/auth/yo': () => ({ json: perfil(rol, extra) }),
  })
  renderApp(ruta)
}

describe('RoleHub', () => {
  it('el motor mueve las partículas de forma autónoma y pausa al pasar a segundo plano', async () => {
    const { cambiarMovimiento, movimientoActual } = await import('../src/services/temaApariencia')
    expect(movimientoActual()).toBe('animado')
    // El efecto arranca de fábrica incluso si el dispositivo solicita menos movimiento.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'), media: query,
      addEventListener: () => {}, removeEventListener: () => {},
    }))
    let siguiente = 0
    const frames = new Map<number, FrameRequestCallback>()
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { frames.set(++siguiente, cb); return siguiente })
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id) })
    const avanzar = (t: number) => { const lote = [...frames.values()]; frames.clear(); lote.forEach(cb => cb(t)) }
    try {
      await entrarComo('superadmin')
      const svg = (await screen.findByTestId('portada-interactiva')).querySelector('svg.acma-ondas-ary')!
      const onda = svg.querySelector('.acma-polvo-luz')!
      expect(svg).toHaveAttribute('data-movimiento', 'animado')
      avanzar(100)
      const inicio = onda.getAttribute('transform')
      avanzar(200)
      expect(onda.getAttribute('transform')).not.toBe(inicio)
      window.dispatchEvent(new Event('acma:pause'))
      expect(svg).toHaveAttribute('data-movimiento', 'reducido')
      const pausa = onda.getAttribute('transform')
      avanzar(300)
      expect(onda.getAttribute('transform')).toBe(pausa)
      window.dispatchEvent(new Event('acma:resume'))
      expect(svg).toHaveAttribute('data-movimiento', 'animado')
    } finally {
      cambiarMovimiento('animado')
      raf.mockRestore(); cancel.mockRestore()
    }
  })

  it('la portada tiene partículas y luces sin controles manuales, y reacciona al puntero', async () => {
    await entrarComo('superadmin')
    const portada = await screen.findByTestId('portada-interactiva')
    expect(portada.querySelector('svg.acma-ondas-ary')).toHaveAttribute('data-efecto', 'ary-motor-v3')
    expect(portada).not.toHaveAttribute('data-interaccion')
    expect(screen.queryByRole('button', { name: 'Activar animación' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pausar animación' })).not.toBeInTheDocument()
    const svg = portada.querySelector('svg.acma-ondas-ary')!
    // jsdom no implementa la geometría SVG; simular una transformación identidad.
    Object.defineProperty(svg, 'getScreenCTM', { configurable: true, value: () => ({ inverse: () => ({}) }) })
    Object.defineProperty(svg, 'createSVGPoint', { configurable: true, value: () => ({
      x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y } },
    }) })
    let pintar: FrameRequestCallback | undefined
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { pintar = cb; return 1 })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
    expect(svg.querySelectorAll('path, line')).toHaveLength(0)
    expect(svg.querySelectorAll('[data-punto]')).toHaveLength(76)
    const nodo = svg.querySelector('[data-punto]')!
    const inicial = nodo.getAttribute('r')
    const evento = new Event('pointermove', { bubbles: true })
    Object.defineProperties(evento, { clientX: { value: Number(nodo.getAttribute('cx')) }, clientY: { value: Number(nodo.getAttribute('cy')) } })
    portada.dispatchEvent(evento)
    expect(pintar).toBeDefined()
    pintar?.(0)
    expect(portada).toHaveAttribute('data-interaccion', 'activa')
    expect(Number(nodo.getAttribute('r'))).toBeGreaterThan(Number(inicial))
    expect(svg.querySelector('[data-luz]')).toHaveAttribute('cx', String(nodo.getAttribute('cx')))
    expect(svg.querySelector('[data-luz]')).toHaveAttribute('r', '210')
    fireEvent.pointerLeave(portada)
    expect(portada).not.toHaveAttribute('data-interaccion')
    expect(nodo).toHaveAttribute('r', inicial)
  })

  it('superadmin ve los 27 módulos de Fase 1 y todos son enlaces construidos', async () => {
    await entrarComo('superadmin')
    await screen.findByRole('heading', { name: /Hola/ })
    for (const m of MODULOS) expect(screen.getByTestId(`modulo-${m.id}`)).toBeInTheDocument()
    // P10 cierra el desarrollo funcional de Fase 1: ya no quedan módulos pendientes de construir.
    for (const m of MODULOS) {
      const tarjeta = screen.getByTestId(`modulo-${m.id}`)
      expect(tarjeta.tagName).toBe('A')
      expect(tarjeta).toHaveAttribute('href', m.ruta!)
    }
    expect(screen.queryByText(/Disponible en el prompt/)).not.toBeInTheDocument()
    expect(screen.getByTestId('modulo-bi')).toHaveAttribute('href', '/bi')
    expect(screen.getByTestId('modulo-sla')).toHaveAttribute('href', '/contratos?vista=cumplimiento')
    expect(screen.getByTestId('modulo-inventario')).toHaveAttribute('href', '/inventario')
    expect(screen.getByTestId('modulo-presupuestos')).toHaveAttribute('href', '/presupuestos')
    expect(screen.getByTestId('modulo-activos')).toHaveAttribute('href', '/activos')
    expect(screen.getByTestId('modulo-trabajos_especiales')).toHaveAttribute('href', '/trabajos-especiales')
    expect(screen.getByTestId('modulo-oc_activos')).toHaveAttribute('href', '/oc-activos')
    expect(screen.getByTestId('modulo-minuta')).toHaveAttribute('href', '/minutas')
    expect(screen.getByTestId('modulo-preventivos')).toHaveAttribute('href', '/preventivos/calendario')
    expect(screen.getByTestId('modulo-folios')).toHaveAttribute('href', '/folios')
    expect(screen.getByTestId('modulo-app_campo')).toHaveAttribute('href', '/campo')
    expect(screen.getByTestId('modulo-usuarios')).toHaveAttribute('href', '/usuarios')
  })

  it.each<Rol>(['operador', 'tecnico', 'admin_un', 'supervisor_operadores', 'despachador', 'direccion_prestador'])(
    '%s ve exactamente los módulos de su rol',
    async (rol) => {
      await entrarComo(rol)
      await screen.findByRole('heading', { name: /Hola/ })
      const propios = new Set(modulosDe(rol).map((m) => m.id))
      for (const m of MODULOS) {
        if (propios.has(m.id)) expect(screen.getByTestId(`modulo-${m.id}`)).toBeInTheDocument()
        else expect(screen.queryByTestId(`modulo-${m.id}`)).not.toBeInTheDocument()
      }
      expect(screen.queryByTestId('modulo-auditoria')).not.toBeInTheDocument()
    },
  )

  it('técnico: ve sus módulos construidos como enlaces y no los de otros roles', async () => {
    await entrarComo('tecnico')
    const tarjeta = await screen.findByTestId('modulo-inventario')
    expect(tarjeta.tagName).toBe('A')
    expect(tarjeta).toHaveAttribute('href', '/inventario')
    expect(screen.getByTestId('modulo-app_campo')).toHaveAttribute('href', '/campo')
    expect(screen.getByTestId('modulo-caja_chica')).toHaveAttribute('href', '/caja-chica')
    expect(screen.queryByTestId('modulo-usuarios')).not.toBeInTheDocument()
    expect(screen.queryByTestId('modulo-presupuestos')).not.toBeInTheDocument()
  })

  it('admin empresa ve administración de su tenant pero no prestadores ni auditoría', async () => {
    await entrarComo('admin_empresa')
    await screen.findByRole('heading', { name: /Hola/ })
    for (const id of ['usuarios', 'unidades', 'contratos', 'alertas']) expect(screen.getByTestId(`modulo-${id}`)).toBeInTheDocument()
    for (const id of ['prestadores', 'tenants', 'auditoria', 'formularios']) expect(screen.queryByTestId(`modulo-${id}`)).not.toBeInTheDocument()
  })

  it('cabecera con nombre y rol, y aviso si falta MFA obligatorio', async () => {
    await entrarComo('admin_prestador', { nombre: 'Arturo Prestador', mfa_obligatorio: true, mfa_habilitado: false })
    await screen.findByRole('heading', { name: 'Hola, Arturo' })
    expect(screen.getByText('Arturo Prestador')).toBeInTheDocument()
    expect(screen.getAllByText('Admin prestador').length).toBeGreaterThan(0)
    expect(screen.getByText(/Tu rol requiere verificación en dos pasos/)).toBeInTheDocument()
  })

  it('reemplaza la pareja institucional histórica por rojo, incluso en perfiles existentes', async () => {
    await entrarComo('superadmin')
    await screen.findByRole('heading', { name: /Hola/ })
    expect(document.documentElement.style.getPropertyValue('--color-primario')).toBe('#AC1833')
    expect(document.documentElement.style.getPropertyValue('--color-acento')).toBe('#DA425A')
  })

  it('aplica el color primario del prestador', async () => {
    await entrarComo('despachador', { tema: { color_primario: '#123456', color_acento: '#ABCDEF', prestador: 'Otro' } })
    await screen.findByRole('heading', { name: /Hola/ })
    expect(document.documentElement.style.getPropertyValue('--color-primario')).toBe('#123456')
  })

  it('encuentra módulos por nombre sin acentos y conserva el alcance del rol', async () => {
    await entrarComo('tecnico')
    const buscador = await screen.findByRole('searchbox', { name: 'Buscar módulos' })
    fireEvent.change(buscador, { target: { value: 'biblioteca tecnica' } })
    expect(screen.getByTestId('modulo-biblioteca')).toHaveAttribute('href', '/biblioteca')
    expect(screen.queryByTestId('modulo-inventario')).not.toBeInTheDocument()
    fireEvent.change(buscador, { target: { value: 'auditoria' } })
    expect(screen.queryByTestId('modulo-auditoria')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar todos' }))
    expect(screen.getByTestId('modulo-inventario')).toBeInTheDocument()
  })

  it('una ruta sin permiso muestra aviso en lugar de la pantalla', async () => {
    await entrarComo('tecnico', {}, '/auditoria')
    expect(await screen.findByText('Tu rol no tiene acceso a este módulo.')).toBeInTheDocument()
  })
})
