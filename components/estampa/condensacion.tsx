/** Gotas quietas, distribuidas a mano; coordenadas relativas al cuerpo de cada envase. */
const GOTAS = [
  [0.16, 0.08, 0.9], [0.63, 0.15, 1.25], [0.81, 0.31, 0.7],
  [0.28, 0.39, 1.1], [0.11, 0.64, 0.65], [0.72, 0.57, 0.85],
  [0.46, 0.79, 0.7], [0.86, 0.88, 1.15], [0.23, 0.93, 0.8],
] as const;

export function Condensacion({ x, y, ancho, alto }: { x: number; y: number; ancho: number; alto: number }) {
  return <g data-condensacion="">
    {GOTAS.map(([u, v, r], i) => <g key={i} transform={`translate(${x + u * ancho} ${y + v * alto})`}>
      <ellipse rx={r} ry={r * 1.3} fill="var(--th-condensacion)" fillOpacity="0.17"
        stroke="var(--th-vidrio-transparente-1)" strokeOpacity="0.3" strokeWidth="0.35" />
      <path d={`M${-r * 0.55} 0A${r * 0.6} ${r * 0.8} 0 0 1 0 ${-r * 0.85}`}
        fill="none" stroke="var(--th-condensacion)" strokeWidth="0.65" strokeLinecap="round" opacity="0.85" />
    </g>)}
  </g>;
}
