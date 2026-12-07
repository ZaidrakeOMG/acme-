/** Red geométrica ligera, sin librerías, sin solicitudes de red. Decorativa y accesible. */
const nodos: ReadonlyArray<readonly [number, number]> = [[28, 80], [104, 38], [180, 108], [280, 54], [370, 126], [454, 66],
  [52, 216], [152, 182], [258, 218], [398, 244], [478, 174],
  [96, 338], [200, 294], [310, 362], [430, 318], [36, 478],
  [160, 452], [276, 512], [386, 440], [480, 532], [88, 610], [228, 638], [354, 590]]
const enlaces: ReadonlyArray<readonly [number, number]> = [[0,1],[0,6],[1,2],[2,3],[2,7],[3,4],[4,5],[4,9],[5,10],
  [6,7],[6,11],[7,8],[7,12],[8,9],[8,13],[9,10],[9,14],[11,12],[11,15],
  [12,13],[12,16],[13,14],[13,17],[14,18],[15,16],[15,20],[16,17],[16,20],
  [17,18],[17,21],[18,19],[18,22],[19,22],[20,21],[21,22]]

export function Particulas() {
  return <svg className="acma-auth-particulas" viewBox="0 0 500 680" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <g className="acma-particulas-red" stroke="currentColor" strokeWidth=".7" fill="none">
      {enlaces.map(([a,b]) => {
        const inicio = nodos[a], fin = nodos[b]
        if (!inicio || !fin) return null
        return <line key={a + '-' + b} x1={inicio[0]} y1={inicio[1]} x2={fin[0]} y2={fin[1]} />
      })}
    </g>
    {nodos.map(([x,y], i) => <circle key={i} cx={x} cy={y} r={i % 5 === 0 ? 2.6 : 1.45}
      fill="currentColor" className={'acma-particula acma-particula-' + (i % 3)} />)}
  </svg>
}
