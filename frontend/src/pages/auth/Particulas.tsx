import { useEffect, useId, useRef } from 'react'
import { movimientoActual, suscribirMovimiento } from '../../services/temaApariencia'

/** Fondo inspirado en la referencia visual de ARY: partículas flotantes, puntos de luz y ondas en el panel.
 * Motor SVG con reloj de animación independiente del puntero y del CSS. */
export function Particulas({ variante = 'acceso' }: { variante?: 'panel' | 'acceso' }) {
  const ref = useRef<SVGSVGElement>(null)
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const ancho = variante === 'panel' ? 1200 : 500
  const alto = variante === 'panel' ? 260 : 650
  const cantidad = variante === 'panel' ? 76 : 42
  const puntos = Array.from({ length: cantidad }, (_, i) => ({
    x: ((i * 137.507 + 31) % ancho),
    y: ((i * 61.793 + 19) % alto),
    r: i % 13 === 0 ? 3 : i % 4 === 0 ? 2.1 : 1.25,
    opacidad: .36 + (i % 7) * .075,
  }))

  useEffect(() => {
    const svg = ref.current
    const zona = svg?.parentElement
    if (!svg || !zona) return
    const luz = svg.querySelector<SVGCircleElement>('[data-luz]')
    const grupo = svg.querySelector<SVGGElement>('[data-particulas-reactivas]')
    const puntos = Array.from(svg.querySelectorAll<SVGCircleElement>('[data-punto]'))
    const reducir = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let frame: number | null = null
    let ultima: { x: number; y: number } | null = null
    let primerPlano = true
    let intersecta = true
    let animacion: number | null = null
    let ultimoTiempo = 0
    let ultimoDibujo = 0
    const movil = window.matchMedia?.('(pointer: coarse)')?.matches ?? false
    let tiempo = 0
    const ondas = Array.from(svg.querySelectorAll<SVGPathElement>('[data-onda]'))
    const dibujarOndas = (t: number) => {
      ondas.forEach((onda, i) => {
        const y = alto * (.40 + i * .025)
        const fase = t * .65 + i * .12
        const a = Math.sin(fase) * 38
        const b = Math.cos(fase * .8) * 45
        onda.setAttribute('d', `M -80 ${y + 48} C ${ancho*.2} ${y + 65 + a}, ${ancho*.3} ${y - 110 + b}, ${ancho*.52} ${y - 46 + a} S ${ancho*.8} ${y + 100 + b}, ${ancho+80} ${y - 65}`)
      })
    }
    const grupos = Array.from(svg.querySelectorAll<SVGGElement>('.acma-polvo-luz'))
    const activo = () => primerPlano && intersecta && !document.hidden
    const animar = () => movimientoActual() === 'animado' ||
      (movimientoActual() === 'sistema' && !reducir?.matches)
    function dibujarParticulas(t: number) {
      // Atributos SVG, sin keyframes CSS que puedan anular el desplazamiento.
      grupos.forEach((g,i) => {
        const fase = t * (.7 + i * .14) + i * 2.1
        g.setAttribute('transform', 'translate(' + (Math.sin(fase) * 23).toFixed(2) + ' ' + (Math.cos(fase * .93) * 17).toFixed(2) + ')')
      })
    }
    function tick(ahora: number) {
      animacion = null
      if (!activo() || !animar()) return
      if (ultimoTiempo) tiempo += Math.min(100, Math.max(0, ahora - ultimoTiempo)) / 1000
      ultimoTiempo = ahora
      // El fondo ornamental no necesita 60/120 dibujos por segundo en pantallas táctiles.
      if (!movil || ahora - ultimoDibujo >= 66) {
        dibujarParticulas(tiempo)
        dibujarOndas(tiempo)
        ultimoDibujo = ahora
      }
      animacion = requestAnimationFrame(tick)
    }
    function ajustarAnimacion() {
      const mover = activo() && animar()
      svg?.setAttribute('data-movimiento', mover ? 'animado' : 'reducido')
      if (mover && animacion === null) {
        ultimoTiempo = 0
        animacion = requestAnimationFrame(tick)
      } else if (!mover && animacion !== null) {
        cancelAnimationFrame(animacion); animacion = null; ultimoTiempo = 0
      }
      if (!animar()) {
        grupos.forEach(g => g.removeAttribute('transform'))
        dibujarOndas(0)
      }
    }

    function pintar() {
      frame = null
      if (!ultima || !svg || !zona) return
      let pos: { x: number; y: number }
      try {
        const matriz = svg.getScreenCTM?.()
        if (!matriz) throw new Error('SVG sin matriz')
        const p = svg.createSVGPoint()
        p.x = ultima.x; p.y = ultima.y
        pos = p.matrixTransform(matriz.inverse())
      } catch {
        const rect = svg.getBoundingClientRect()
        if (!rect.width || !rect.height) return
        const escala = Math.max(rect.width / ancho, rect.height / alto)
        pos = { x: (ultima.x - rect.left + (ancho * escala - rect.width) / 2) / escala,
          y: (ultima.y - rect.top + (alto * escala - rect.height) / 2) / escala }
      }
      luz?.setAttribute('cx', String(pos.x))
      luz?.setAttribute('cy', String(pos.y))
      const dx = !animar() ? 0 : (pos.x / ancho - .5) * 95
      const dy = !animar() ? 0 : (pos.y / alto - .5) * 54
      grupo?.setAttribute('transform', 'translate(' + dx + ' ' + dy + ')')
      puntos.forEach(n => {
        const x = Number(n.getAttribute('cx')), y = Number(n.getAttribute('cy'))
        const cerca = Math.max(0, 1 - Math.hypot(x - pos.x, y - pos.y) / 125)
        const radio = Number(n.dataset.radio)
        n.setAttribute('r', String(radio + cerca * 3))
      })
      zona.setAttribute('data-interaccion', 'activa')
    }
    function mover(e: PointerEvent) {
      // El gesto táctil de desplazamiento no debe recalcular todo el SVG.
      if (movil && e.type === 'pointermove' && e.pointerType === 'touch') return
      ultima = { x: e.clientX, y: e.clientY }
      if (frame === null) frame = requestAnimationFrame(pintar)
    }
    function limpiar() {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null; ultima = null
      zona?.removeAttribute('data-interaccion')
      grupo?.removeAttribute('transform')
      puntos.forEach(n => n.setAttribute('r', n.dataset.radio || '1'))
    }
    function soltar(e: PointerEvent) { if (e.pointerType !== 'mouse') limpiar() }
    function actividad() {
      if (!svg) return
      const activo = primerPlano && intersecta && !document.hidden
      svg.toggleAttribute('data-en-pausa', !activo)
      if (!activo) limpiar()
      ajustarAnimacion()
    }
    function pausa() { primerPlano = false; actividad() }
    function reanuda() { primerPlano = true; actividad() }
    const observador = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entradas => {
        intersecta = entradas.some(e => e.isIntersecting)
        actividad()
      }) : null
    observador?.observe(zona)
    zona.addEventListener('pointerenter', mover, { passive: true })
    zona.addEventListener('pointermove', mover, { passive: true })
    zona.addEventListener('pointerdown', mover, { passive: true })
    zona.addEventListener('pointerleave', limpiar)
    zona.addEventListener('pointercancel', limpiar)
    zona.addEventListener('pointerup', soltar)
    window.addEventListener('acma:pause', pausa)
    window.addEventListener('acma:resume', reanuda)
    window.addEventListener('blur', limpiar)
    document.addEventListener('visibilitychange', actividad)
    const cancelarPreferencia = suscribirMovimiento(ajustarAnimacion)
    reducir?.addEventListener?.('change', ajustarAnimacion)
    actividad()
    return () => {
      cancelarPreferencia()
      reducir?.removeEventListener?.('change', ajustarAnimacion)
      if (animacion !== null) cancelAnimationFrame(animacion)
      limpiar()
      observador?.disconnect()
      zona.removeEventListener('pointerenter', mover)
      zona.removeEventListener('pointermove', mover)
      zona.removeEventListener('pointerdown', mover)
      zona.removeEventListener('pointerleave', limpiar)
      zona.removeEventListener('pointercancel', limpiar)
      zona.removeEventListener('pointerup', soltar)
      window.removeEventListener('acma:pause', pausa)
      window.removeEventListener('acma:resume', reanuda)
      window.removeEventListener('blur', limpiar)
      document.removeEventListener('visibilitychange', actividad)
    }
  }, [ancho, alto])

  return <svg ref={ref} className={'acma-ondas-ary acma-ondas-' + variante}
    data-efecto="ary-motor-v3" viewBox={'0 0 ' + ancho + ' ' + alto} preserveAspectRatio="xMidYMid slice"
    aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id={id + 'luz'}>
        <stop offset="0" stopColor="#fff0f3" stopOpacity=".54" />
        <stop offset=".45" stopColor="#fff0f3" stopOpacity=".22" />
        <stop offset="1" stopColor="#fff0f3" stopOpacity="0" />
      </radialGradient>
    </defs>
    {<g fill="none" stroke="#ffd9e2" strokeWidth="1.15">
      {Array.from({ length: 14 }, (_, i) => {
        const y = alto * (.40 + i * .025)
        return <path key={i} data-onda="" opacity={.14 + i * .019}
          d={`M -80 ${y + 48} C ${ancho*.2} ${y + 65}, ${ancho*.3} ${y - 110}, ${ancho*.52} ${y - 46} S ${ancho*.8} ${y + 100}, ${ancho+80} ${y - 65}`} />
      })}
    </g>}
    <g data-particulas-reactivas="">
    {Array.from({ length: 3 }, (_, grupo) => <g key={grupo} className={'acma-polvo-luz acma-polvo-' + grupo}>
      {puntos.map((p,i) => i % 3 === grupo ? <circle key={i} data-punto="" data-radio={p.r}
        cx={p.x} cy={p.y} r={p.r} opacity={p.opacidad} fill="#fff6f8" /> : null)}
    </g>)}
    </g>
    <circle data-luz="" className="acma-ondas-luz" r={variante === 'panel' ? 210 : 140} fill={'url(#' + id + 'luz)'} />
  </svg>
}
