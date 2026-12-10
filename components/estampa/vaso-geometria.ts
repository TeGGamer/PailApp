import type { FormaVaso } from "@/lib/carta/vasos";

/**
 * Geometría de los vasos, generada en código (spec 032). Cada forma se describe como medio perfil
 * de vidrio torneado: pares (altura, medio ancho) de la boca al pie. El perfil se refleja sobre el
 * eje y los tramos curvos se trazan como splines de Hermite convertidas a Bézier cúbicas.
 * Lienzo propio: 40 × 64 unidades, eje en x = 20, pie apoyado en y = 62.
 */
export const LIENZO_VASO = { ancho: 40, alto: 64 } as const;
const EJE = LIENZO_VASO.ancho / 2;

/** [y, medio ancho, el tramo hacia el siguiente nodo es curvo] */
type Nodo = readonly [number, number, boolean?];

interface Molde {
  exterior: readonly Nodo[];
  /** Hueco del vidrio: donde cabe la cerveza. */
  interior: readonly Nodo[];
  /** Altura del borde superior del líquido (bajo la espuma). */
  nivel: number;
}

const MOLDES: Record<FormaVaso, Molde> = {
  // Pinta cónica de bar (shaker): paredes rectas, fondo grueso.
  pinta: {
    exterior: [[8, 13], [59, 9.4, true], [60, 9]],
    interior: [[9, 11.9], [57, 8.6]],
    nivel: 14.5,
  },
  // Nonic: el anillo abombado bajo la boca.
  nonic: {
    exterior: [[8.5, 12.9, true], [12.5, 13.1, true], [15.5, 14.3, true], [19, 12.9], [59, 9.4, true], [60, 9]],
    interior: [[9.5, 11.8, true], [12.5, 12, true], [15.5, 13.1, true], [19, 11.8], [57, 8.6]],
    nivel: 15,
  },
  // Pilsner: copa alta y esbelta sobre un pie macizo.
  pilsner: {
    exterior: [[3, 10.6], [47, 4.6, true], [52, 5.3, true], [56, 7.6], [59.2, 8], [60, 7.6]],
    interior: [[4, 9.5], [46.5, 3.5]],
    nivel: 9.5,
  },
  // Tulipa: cáliz que se cierra en la boca, tallo y pie.
  tulipa: {
    exterior: [[7, 10.4, true], [21, 14.2, true], [34, 8.4, true], [39, 3, true], [44, 2.2], [55, 2.2, true], [58, 9.4], [60, 9.6]],
    interior: [[8, 9.3, true], [21, 13.1, true], [33.5, 7.3, true], [37.6, 0.6]],
    nivel: 15.5,
  },
  // Weizen: alto, cintura estrecha y boca abombada para la espuma.
  weizen: {
    exterior: [[3.4, 10.6, true], [14, 12.6, true], [41, 7.4, true], [55, 8.6], [59.4, 9], [60, 8.6]],
    interior: [[4.4, 9.6, true], [14, 11.5, true], [41, 6.3, true], [55, 7.5], [57.5, 7.5]],
    nivel: 13,
  },
};

const r = (n: number) => Math.round(n * 100) / 100;

/** Pendiente dw/dy en cada nodo: central, plana en los extremos locales (bombés y cinturas). */
function pendientes(nodos: readonly Nodo[]): number[] {
  return nodos.map(([y, w], i) => {
    const antes = nodos[i - 1];
    const despues = nodos[i + 1];
    if (!antes && !despues) return 0;
    if (!antes) return (despues[1] - w) / (despues[0] - y);
    if (!despues) return (w - antes[1]) / (y - antes[0]);
    if ((w - antes[1]) * (despues[1] - w) <= 0) return 0;
    return (despues[1] - antes[1]) / (despues[0] - antes[0]);
  });
}

/** Un costado del perfil, de la boca al pie (lado -1, izquierdo) o del pie a la boca (lado 1). */
function costado(nodos: readonly Nodo[], lado: -1 | 1): string {
  const m = pendientes(nodos);
  const x = (w: number) => r(EJE + lado * w);
  const tramos: string[] = [];
  const indices = nodos.slice(0, -1).map((_, i) => i);
  if (lado === 1) indices.reverse();
  for (const i of indices) {
    const [y0, w0, curvo] = nodos[i];
    const [y1, w1] = nodos[i + 1];
    const h = y1 - y0;
    const [yHasta, wHasta] = lado === -1 ? [y1, w1] : [y0, w0];
    if (!curvo) {
      tramos.push(`L${x(wHasta)} ${r(yHasta)}`);
      continue;
    }
    const c1: [number, number] = [w0 + (m[i] * h) / 3, y0 + h / 3];
    const c2: [number, number] = [w1 - (m[i + 1] * h) / 3, y1 - h / 3];
    const [a, b] = lado === -1 ? [c1, c2] : [c2, c1];
    tramos.push(`C${x(a[0])} ${r(a[1])} ${x(b[0])} ${r(b[1])} ${x(wHasta)} ${r(yHasta)}`);
  }
  return tramos.join("");
}

/** Silueta: boca izquierda → pie → boca derecha. `cerrar` une la boca (para relleno y recorte). */
function silueta(nodos: readonly Nodo[], cerrar: boolean): string {
  const [y0, w0] = nodos[0];
  const [yN, wN] = nodos[nodos.length - 1];
  const fondo = wN > 0.01 ? `A${r(wN)} ${r(wN * Math.sin(16 * Math.PI / 180))} 0 0 0 ${r(EJE + wN)} ${r(yN)}` : "";
  return `M${r(EJE - w0)} ${r(y0)}${costado(nodos, -1)}${fondo}${costado(nodos, 1)}${cerrar ? "Z" : ""}`;
}

/** Medio ancho del perfil a la altura `y` (misma spline que el trazo). */
function anchoEn(nodos: readonly Nodo[], y: number): number {
  const m = pendientes(nodos);
  for (let i = 0; i < nodos.length - 1; i++) {
    const [y0, w0, curvo] = nodos[i];
    const [y1, w1] = nodos[i + 1];
    if (y < y0 || y > y1) continue;
    const t = (y - y0) / (y1 - y0);
    if (!curvo) return w0 + (w1 - w0) * t;
    const h = y1 - y0;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * w0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * w1 + (t3 - t2) * h * m[i + 1];
  }
  return y < nodos[0][0] ? nodos[0][1] : nodos[nodos.length - 1][1];
}

export interface GeometriaVaso {
  /** Contorno cerrado del vidrio (relleno del cuerpo). */
  cuerpo: string;
  /** Contorno abierto por la boca (trazo de tinta). */
  perfil: string;
  /** Hueco interior cerrado (recorte del líquido). */
  hueco: string;
  boca: { cy: number; rx: number; ry: number };
  /** Línea del fondo grueso del vidrio. */
  fondo: string;
  /** Líquido: rectángulo desde el nivel hasta el fondo del hueco (lo recorta el hueco). */
  liquido: { y: number; alto: number };
  /** Crestas de espuma sobre la boca. */
  cabeza: string;
  /** La franja de espuma va del borde al nivel, recortada por el hueco. */
  espumaHasta: number;
  /** Burbujas dentro del líquido (cx, cy, r). */
  burbujas: readonly (readonly [number, number, number])[];
  /** Brillo vertical del vidrio, pegado a la pared izquierda. */
  brillo: string;
  /** Rayado de grabado en la pared en sombra (sobre el vidrio, no sobre el líquido). */
  rayado: string;
  sombra: { rx: number };
}

function construir({ exterior, interior, nivel }: Molde): GeometriaVaso {
  const [yBoca, wBoca] = exterior[0];
  const [yHueco, wHueco] = interior[0];
  const yFondo = interior[interior.length - 1][0];
  const wFondo = interior[interior.length - 1][1];
  // Espuma: crestas redondeadas que asoman sobre la boca; la franja bajo ellas la recorta el hueco.
  const crestas = 3;
  const paso = (wHueco * 2) / crestas;
  const base = yHueco + 0.8;
  let cabeza = `M${r(EJE - wHueco)} ${r(base)}`;
  for (let i = 0; i < crestas; i++) {
    const x0 = EJE - wHueco + paso * i;
    const alto = i === 1 ? 3.4 : 2.6;
    cabeza += `C${r(x0 - 0.3)} ${r(base - alto)} ${r(x0 + paso + 0.3)} ${r(base - alto)} ${r(x0 + paso)} ${r(base)}`;
  }
  cabeza += "Z";
  // Brillo: sigue la pared izquierda, a 2,2 unidades hacia dentro.
  const brilloDesde = yBoca + 3.5;
  const brilloHasta = Math.max(brilloDesde + 6, yFondo - 3);
  const puntosBrillo: string[] = [];
  for (let y = brilloDesde; y <= brilloHasta + 0.01; y += (brilloHasta - brilloDesde) / 8) {
    puntosBrillo.push(`${r(EJE - Math.max(0.6, anchoEn(exterior, y) - 2.4))} ${r(y)}`);
  }
  // Rayado: dos filetes paralelos a la pared derecha, como la sombra de un grabado.
  const rayas = [1.5, 2.7].map((dentro) => {
    const puntos: string[] = [];
    for (let y = yBoca + 5; y <= brilloHasta + 0.01; y += (brilloHasta - yBoca - 5) / 8) {
      puntos.push(`${r(EJE + Math.max(0.4, anchoEn(exterior, y) - dentro))} ${r(y)}`);
    }
    return `M${puntos.join("L")}`;
  });
  const burbujas = ([[0.25, 0.72, 0.55], [-0.15, 0.5, 0.42], [0.1, 0.3, 0.36]] as const)
    .map(([dx, fy, radio]) => {
      const y = nivel + (yFondo - nivel) * fy;
      return [r(EJE + dx * anchoEn(interior, y)), r(y), radio] as const;
    });
  return {
    cuerpo: silueta(exterior, true),
    perfil: silueta(exterior, false),
    hueco: silueta(interior, true),
    boca: { cy: yBoca, rx: wBoca, ry: r(wBoca * Math.sin(16 * Math.PI / 180)) },
    fondo: wFondo > 1 ? `M${r(EJE - wFondo)} ${r(yFondo)}A${r(wFondo)} ${r(wFondo * Math.sin(16 * Math.PI / 180))} 0 0 0 ${r(EJE + wFondo)} ${r(yFondo)}` : "",
    liquido: { y: nivel, alto: r(yFondo - nivel + wFondo * Math.sin(16 * Math.PI / 180) + 1) },
    cabeza,
    espumaHasta: r(nivel + 0.8),
    burbujas,
    brillo: `M${puntosBrillo.join("L")}`,
    rayado: rayas.join(""),
    sombra: { rx: r(exterior[exterior.length - 1][1] + 3) },
  };
}

export const GEOMETRIA_VASOS: Record<FormaVaso, GeometriaVaso> = {
  pilsner: construir(MOLDES.pilsner),
  pinta: construir(MOLDES.pinta),
  nonic: construir(MOLDES.nonic),
  tulipa: construir(MOLDES.tulipa),
  weizen: construir(MOLDES.weizen),
};
