import { useEffect, useId, useRef } from 'react'

/** Fondo inspirado en la referencia visual de ARY: filamentos suaves y puntos de luz.
 * Sin canvas, dependencias externas ni ciclos JS permanentes. */
export function Particulas({ variante = 'acceso' }: { variante?: 'panel' | 'acceso' }) {
  const ref = useRef<SVGSVGElement>(null)
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const ancho = variante === 'panel' ? 1200 : 500
  const alto = variante === 'panel' ? 260 : 650
  const cantidad = variante === 'panel' ? 76 : 42
  const puntos = Array.from({ length: cantidad }, (_, i) => ({
    x: ((i * 137.507 + 31) % ancho),
    y: ((i * 61.793 + 19) % alto),
    r: i % 13 === 0 ? 2.15 : i % 4 === 0 ? 1.45 : .85,
    opacidad: .18 + (i % 7) * .075,
  }))

  useEffect(() => {
    const svg = ref.current
    const zona = svg?.parentElement
    if (!svg || !zona) return
    const luz = svg.querySelector<SVGCircleElement>('[data-luz]')
    const grupo = svg.querySelector<SVGGElement>('[data-ondas-reactivas]')
    const puntos = Array.from(svg.querySelectorAll<SVGCircleElement>('[data-punto]'))
    const reducir = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let frame: number | null = null
    let ultima: { x: number; y: number } | null = null
    let primerPlano = true
    let intersecta = true

    function pintar() {
      frame = null
      if (!ultima || !svg || !zona) return
      const matriz = svg.getScreenCTM?.()
      if (!matriz) return
      const p = svg.createSVGPoint()
      p.x = ultima.x; p.y = ultima.y
      const pos = p.matrixTransform(matriz.inverse())
      luz?.setAttribute('cx', String(pos.x))
      luz?.setAttribute('cy', String(pos.y))
      const dx = reducir?.matches ? 0 : (pos.x / ancho - .5) * 18
      const dy = reducir?.matches ? 0 : (pos.y / alto - .5) * 14
      grupo?.setAttribute('transform', 'translate(' + dx + ' ' + dy + ')')
      puntos.forEach(n => {
        const x = Number(n.getAttribute('cx')), y = Number(n.getAttribute('cy'))
        const cerca = Math.max(0, 1 - Math.hypot(x - pos.x, y - pos.y) / 125)
        const radio = Number(n.dataset.radio)
        n.setAttribute('r', String(radio + cerca * 1.8))
      })
      zona.setAttribute('data-interaccion', 'activa')
    }
    function mover(e: PointerEvent) {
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
    }
    function pausa() { primerPlano = false; actividad() }
    function reanuda() { primerPlano = true; actividad() }
    const observador = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entradas => {
        intersecta = entradas.some(e => e.isIntersecting)
        actividad()
      }) : null
    observador?.observe(zona)
    zona.addEventListener('pointermove', mover, { passive: true })
    zona.addEventListener('pointerdown', mover, { passive: true })
    zona.addEventListener('pointerleave', limpiar)
    zona.addEventListener('pointercancel', limpiar)
    zona.addEventListener('pointerup', soltar)
    window.addEventListener('acma:pause', pausa)
    window.addEventListener('acma:resume', reanuda)
    window.addEventListener('blur', limpiar)
    document.addEventListener('visibilitychange', actividad)
    actividad()
    return () => {
      limpiar()
      observador?.disconnect()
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
    viewBox={'0 0 ' + ancho + ' ' + alto} preserveAspectRatio="xMidYMid slice"
    aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={id + 'onda'} x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0" stopColor="#ffd5dd" stopOpacity=".05" />
        <stop offset=".48" stopColor="#ffd5dd" stopOpacity=".38" />
        <stop offset="1" stopColor="#fff5f7" stopOpacity=".55" />
      </linearGradient>
      <radialGradient id={id + 'luz'}>
        <stop offset="0" stopColor="#fff0f3" stopOpacity=".19" />
        <stop offset="1" stopColor="#fff0f3" stopOpacity="0" />
      </radialGradient>
    </defs>
    <g data-ondas-reactivas="">
      <g className="acma-filamentos" fill="none" stroke={'url(#' + id + 'onda)'} strokeWidth=".8">
        {Array.from({ length: 15 }, (_, i) => {
          const t = i / 14
          const d = 'M ' + (-ancho * .1) + ' ' + (alto * (.88 + t * .26))
            + ' C ' + (ancho * .2) + ' ' + (alto * (.64 + t * .09))
            + ', ' + (ancho * .39) + ' ' + (alto * (.94 - t * .28))
            + ', ' + (ancho * .59) + ' ' + (alto * (.58 + t * .07))
            + ' S ' + (ancho * .9) + ' ' + (alto * (.02 + t * .92))
            + ', ' + (ancho * 1.1) + ' ' + (alto * (.24 + t * .95))
          return <path key={i} d={d} />
        })}
      </g>
    </g>
    {Array.from({ length: 3 }, (_, grupo) => <g key={grupo} className={'acma-polvo-luz acma-polvo-' + grupo}>
      {puntos.map((p,i) => i % 3 === grupo ? <circle key={i} data-punto="" data-radio={p.r}
        cx={p.x} cy={p.y} r={p.r} opacity={p.opacidad} fill="#fff6f8" /> : null)}
    </g>)}
    <circle data-luz="" className="acma-ondas-luz" r="130" fill={'url(#' + id + 'luz)'} />
  </svg>
}
