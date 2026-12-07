import { useEffect, useRef } from 'react'

type Punto = readonly [number, number]
const NODOS: readonly Punto[] = [
  [28,58],[114,25],[195,78],[280,32],[365,95],[448,45],[548,76],
  [55,170],[150,145],[235,215],[315,158],[410,205],[523,150],[575,245],
  [45,290],[135,260],[220,338],[320,275],[400,340],[495,280],[565,350],
]
const ENLACES: readonly Punto[] = [
  [0,1],[0,7],[1,2],[2,3],[2,8],[3,4],[4,5],[4,10],[5,6],[6,12],
  [7,8],[7,14],[8,9],[8,15],[9,10],[9,16],[10,11],[10,17],[11,12],
  [11,18],[12,13],[13,19],[14,15],[15,16],[16,17],[17,18],[18,19],[19,20],
]

/** Solo reacciona a eventos del puntero: no hay animación autónoma ni bucle de render. */
export function Particulas({ variante = 'acceso' }: { variante?: 'panel' | 'acceso' }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const svg = ref.current
    const zona = svg?.parentElement
    if (!svg || !zona) return
    const nodos = Array.from(svg.querySelectorAll<SVGCircleElement>('[data-nodo]'))
    const lineas = Array.from(svg.querySelectorAll<SVGLineElement>('[data-enlace]'))
    const luz = svg.querySelector<SVGGElement>('[data-luz]')
    const reducido = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let frame: number | null = null
    let ultima: { x: number; y: number } | null = null
    function pintar() {
      frame = null
      const matriz = svg!.getScreenCTM()
      if (!ultima || !matriz) return
      // getScreenCTM incluye el recorte xMidYMid y cualquier escala responsive.
      const p = svg!.createSVGPoint()
      p.x = ultima.x; p.y = ultima.y
      const pos = p.matrixTransform(matriz.inverse())
      const radio = 150
      const puntos = NODOS.map(([x,y]) => {
        const dx = x - pos.x, dy = y - pos.y
        const d = Math.hypot(dx,dy)
        const intensidad = Math.max(0, 1 - d / radio)
        const empuje = reducido?.matches ? 0 : 24 * intensidad
        return { x: x + dx / Math.max(d,1) * empuje, y: y + dy / Math.max(d,1) * empuje, intensidad }
      })
      nodos.forEach((n,i) => {
        const p = puntos[i]
        if (!p) return
        n.setAttribute('cx', String(p.x)); n.setAttribute('cy', String(p.y))
        n.setAttribute('r', String((i % 4 === 0 ? 3 : 1.8) + p.intensidad * 4))
        n.setAttribute('opacity', String(.38 + .62 * p.intensidad))
      })
      lineas.forEach((l,i) => {
        const e = ENLACES[i]
        if (!e) return
        const p = puntos[e[0]], q = puntos[e[1]]
        if (!p || !q) return
        l.setAttribute('x1', String(p.x)); l.setAttribute('y1', String(p.y))
        l.setAttribute('x2', String(q.x)); l.setAttribute('y2', String(q.y))
        l.setAttribute('opacity', String(.18 + .7 * Math.max(p.intensidad,q.intensidad)))
      })
      luz?.setAttribute('transform', 'translate(' + pos.x + ' ' + pos.y + ')')
      zona!.setAttribute('data-interaccion', 'activa')
    }
    function mover(e: PointerEvent) {
      // No cancelar el gesto nativo: enlaces, formularios y scroll siguen intactos.
      ultima = { x: e.clientX, y: e.clientY }
      if (frame === null) frame = requestAnimationFrame(pintar)
    }
    function limpiar() {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null; ultima = null
      zona!.removeAttribute('data-interaccion')
      nodos.forEach((n,i) => {
        const p = NODOS[i]
        if (!p) return
        n.setAttribute('cx', String(p[0])); n.setAttribute('cy', String(p[1]))
        n.setAttribute('r', String(i % 4 === 0 ? 3 : 1.8)); n.setAttribute('opacity','.38')
      })
      lineas.forEach((l,i) => {
        const e = ENLACES[i]
        if (!e) return
        const p = NODOS[e[0]], q = NODOS[e[1]]
        if (!p || !q) return
        l.setAttribute('x1',String(p[0])); l.setAttribute('y1',String(p[1]))
        l.setAttribute('x2',String(q[0])); l.setAttribute('y2',String(q[1]))
        l.setAttribute('opacity','.18')
      })
    }
    function soltar(e: PointerEvent) { if (e.pointerType !== 'mouse') limpiar() }
    zona.addEventListener('pointermove', mover, { passive: true })
    zona.addEventListener('pointerdown', mover, { passive: true })
    zona.addEventListener('pointerleave', limpiar)
    zona.addEventListener('pointercancel', limpiar)
    zona.addEventListener('pointerup', soltar)
    window.addEventListener('acma:pause', limpiar)
    window.addEventListener('blur', limpiar)
    document.addEventListener('visibilitychange', limpiar)
    return () => {
      limpiar()
      zona.removeEventListener('pointermove', mover)
      zona.removeEventListener('pointerdown', mover)
      zona.removeEventListener('pointerleave', limpiar)
      zona.removeEventListener('pointercancel', limpiar)
      zona.removeEventListener('pointerup', soltar)
      window.removeEventListener('acma:pause', limpiar)
      window.removeEventListener('blur', limpiar)
      document.removeEventListener('visibilitychange', limpiar)
    }
  }, [])
  return <svg ref={ref} className={'acma-red-interactiva acma-red-' + variante} viewBox="0 0 600 370" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <g stroke="currentColor" strokeWidth="1.1">
      {ENLACES.map(([a,b],i) => {
        const p = NODOS[a], q = NODOS[b]
        if (!p || !q) return null
        return <line key={i} data-enlace="" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} opacity=".18" />
      })}
    </g>
    {NODOS.map(([x,y],i) => <circle key={i} data-nodo="" cx={x} cy={y} r={i % 4 === 0 ? 3 : 1.8} opacity=".38" fill="currentColor" />)}
    <g data-luz="" className="acma-red-luz" fill="none" stroke="currentColor">
      <circle r="15" strokeWidth="1.5" opacity=".8" /><circle r="31" strokeWidth=".8" opacity=".35" />
      <circle r="4" fill="currentColor" stroke="none" />
    </g>
  </svg>
}
