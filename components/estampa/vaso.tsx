import { useId } from "react";
import { srmAColor } from "@/lib/carta/color";
import type { VasoCerveza } from "@/lib/carta/vasos";
import { Condensacion } from "./condensacion";
import { GEOMETRIA_VASOS, LIENZO_VASO } from "./vaso-geometria";
import "./vaso.css";

/** Vidrio y cerveza en capas SVG exportables; CSS solo dimensiona o mueve la pieza. */
export function Vaso({
  vaso,
  tamano = "grande",
  className,
  fria = false,
  titulo,
}: {
  vaso: VasoCerveza;
  tamano?: "grande" | "pequeno";
  className?: string;
  fria?: boolean;
  titulo?: string;
}) {
  const id = `vaso-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  // Datos de otra versión pueden traer una forma desconocida o un SRM no numérico: nunca tumbar la cabecera
  const forma = Object.prototype.hasOwnProperty.call(GEOMETRIA_VASOS, vaso.forma) ? vaso.forma : "pinta";
  const g = GEOMETRIA_VASOS[forma];
  const srm = Number.isFinite(vaso.srm) ? Math.max(0, vaso.srm) : 6;
  const cerveza = srmAColor(srm);
  const grande = tamano === "grande";
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={`estampa-vidrio estampa-vidrio-${tamano}${className ? ` ${className}` : ""}`}
      viewBox={`0 0 ${LIENZO_VASO.ancho} ${LIENZO_VASO.alto}`}
      width={40}
      height={64}
      data-pieza={`vaso-${forma}-${srm}${fria ? "-fria" : ""}`}
      data-forma={forma}
      fill="none"
      aria-hidden={titulo ? undefined : true}
      role={titulo ? "img" : undefined}
      aria-label={titulo}
      focusable="false"
    >
      {titulo && <title>{titulo}</title>}
      <defs>
        <clipPath id={`${id}-hueco`}>
          <path d={g.hueco} />
        </clipPath>
        <clipPath id={`${id}-cuerpo`}>
          <path d={g.cuerpo} />
        </clipPath>
        <linearGradient id={`${id}-vidrio`}>
          <stop stopColor="var(--th-vidrio-transparente-1)" stopOpacity="0.65" />
          <stop offset="0.12" stopColor="var(--th-vidrio-transparente-2)" stopOpacity="0.3" />
          <stop offset="0.26" stopColor="var(--th-vidrio-reflejo)" stopOpacity="0.5" />
          <stop offset="0.4" stopColor="var(--th-vidrio-transparente-4)" stopOpacity="0.08" />
          <stop offset="0.75" stopColor="var(--th-vidrio-transparente-2)" stopOpacity="0.1" />
          <stop offset="0.93" stopColor="var(--th-vidrio-transparente-1)" stopOpacity="0.5" />
          <stop offset="1" stopColor="var(--th-vidrio-reflejo)" stopOpacity="0.65" />
        </linearGradient>
        <linearGradient id={`${id}-cerveza`} x1="0" y1="0" x2="1" y2="0.25">
          <stop stopColor={cerveza} stopOpacity="0.86" />
          <stop offset="0.4" stopColor={cerveza} />
          <stop offset="1" stopColor={cerveza} />
        </linearGradient>
        <linearGradient id={`${id}-brillo`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--th-vidrio-reflejo)" stopOpacity="0.9" />
          <stop offset="0.7" stopColor="var(--th-vidrio-reflejo)" stopOpacity="0.5" />
          <stop offset="1" stopColor="var(--th-vidrio-reflejo)" stopOpacity="0.1" />
        </linearGradient>
        <radialGradient id={`${id}-sombra`}>
          <stop stopColor="var(--th-caucho)" stopOpacity="0.45" />
          <stop offset="1" stopColor="var(--th-caucho)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-caustica`}>
          <stop stopColor={cerveza} stopOpacity="0.65" />
          <stop offset="0.45" stopColor={cerveza} stopOpacity="0.3" />
          <stop offset="1" stopColor={cerveza} stopOpacity="0" />
        </radialGradient>
      </defs>
      {grande && (
        <>
          <g data-pieza-sombra="">
            <ellipse cx="20.5" cy="62.5" rx={g.sombra.rx} ry="1.4" fill={`url(#${id}-sombra)`} />
          </g>
          <g data-pieza-caustica="">
            <ellipse cx="24" cy="62.4" rx={g.sombra.rx} ry="1.6" fill={`url(#${id}-caustica)`} />
          </g>
        </>
      )}
      <g data-pieza-cuerpo="">
        <path d={g.cuerpo} fill={`url(#${id}-vidrio)`} />
        <g clipPath={`url(#${id}-hueco)`}>
          <rect x="0" y={g.liquido.y} width="40" height={g.liquido.alto} fill={`url(#${id}-cerveza)`} />
          {grande &&
            g.burbujas.map(([cx, cy, radio]) => (
              <circle
                key={`${cx}-${cy}`}
                cx={cx}
                cy={cy}
                r={radio}
                fill="var(--th-vidrio-reflejo)"
                fillOpacity="0.35"
              />
            ))}
          <rect x="0" y="0" width="40" height={g.espumaHasta} fill="var(--th-vidrio-espuma)" />
        </g>
        <path d={g.cuerpo} fill={`url(#${id}-vidrio)`} opacity="0.42" />
        <path d={g.cabeza} fill="var(--th-vidrio-espuma)" />
        <path
          d={g.brillo}
          stroke={`url(#${id}-brillo)`}
          strokeWidth={grande ? 2.8 : 1.8}
          opacity="0.18"
          strokeLinecap="round"
        />
        <path
          d={g.brillo}
          stroke={`url(#${id}-brillo)`}
          strokeWidth={grande ? 0.7 : 1}
          strokeLinecap="round"
        />
        <path d={g.fondo} stroke="var(--th-vidrio-transparente-1)" strokeWidth="1.2" strokeOpacity="0.42" />
        <path
          d={g.fondo}
          transform="translate(0 1.2)"
          stroke="var(--th-vidrio-reflejo)"
          strokeWidth="0.7"
          strokeOpacity="0.7"
        />
        <path
          d={g.perfil}
          stroke="var(--th-vidrio-transparente-2)"
          strokeWidth={grande ? 0.5 : 1}
          strokeOpacity="0.75"
        />
        <ellipse
          cx="20"
          cy={g.boca.cy}
          rx={g.boca.rx}
          ry={g.boca.ry}
          stroke="var(--th-vidrio-transparente-2)"
          strokeWidth="0.6"
          strokeOpacity="0.7"
        />
        <path
          d={`M${20 - g.boca.rx} ${g.boca.cy}A${g.boca.rx} ${g.boca.ry} 0 0 0 ${20 + g.boca.rx} ${g.boca.cy}`}
          stroke="var(--th-vidrio-reflejo)"
          strokeWidth="0.7"
          strokeOpacity="0.9"
        />
        {fria && (
          <g clipPath={`url(#${id}-cuerpo)`}>
            <g transform="translate(8 18) scale(0.55)">
              <Condensacion x={0} y={0} ancho={42} alto={65} />
            </g>
          </g>
        )}
      </g>
    </svg>
  );
}
