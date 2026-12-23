/**
 * EFICIENCIA MEDIDA Y APRENDIDA (lógica pura).
 *
 * El azúcar se conserva: el hervor la concentra, no la destruye. En cualquier recipiente,
 * «azúcar» = puntos de densidad × litros (puntos-litro). Lo máximo que puede dar el grano es
 * Σ kg × PPG × 8.345 (lb/kg × L/gal), la misma cuenta que usa el motor para la OG.
 *
 *   eficiencia en un punto = puntos × litros (fríos) ÷ potencial del grano
 *
 * - Antes de hervir → eficiencia de macerado (cuánto se sacó del grano).
 * - Al apagar → debería dar lo mismo que antes de hervir; si no, hay un error de medida.
 * - En el fermentador → eficiencia a fermentador (la de la receta).
 * La diferencia entre la olla y el fermentador son litros de mosto que se quedaron (trub, fondo).
 */
import type { ItemFermentableReceta, ModoMacerado } from "./types";

/** Puntos-litro por kg y PPG: 2.20462 lb/kg × 3.78541 L/gal. */
export const PUNTOS_LITRO_POR_KG_PPG = 8.3454;
/** El mosto caliente ocupa ~4 % más que frío (el mismo factor que usa el motor). */
export const FACTOR_CALIENTE_A_FRIO = 0.96;
/** Mientras no haya historial: con lavado ~72 % (la base usual), sin lavado unos puntos menos. */
export const EFICIENCIA_INICIAL: Record<ModoMacerado, number> = { lavado: 72, "sin-lavado": 65 };
/** Cuántas cocciones entran al promedio (las más recientes). */
export const COCCIONES_PROMEDIO = 5;

export const metodoDe = (r: { modoMacerado?: ModoMacerado }): ModoMacerado => r.modoMacerado ?? "lavado";

export function potencialPuntosLitro(fermentables: Pick<ItemFermentableReceta, "kg" | "ppg">[]): number {
  return fermentables.reduce((s, f) => s + Math.max(0, f.kg) * Math.max(0, f.ppg) * PUNTOS_LITRO_POR_KG_PPG, 0);
}

export const puntosDe = (densidad: number) => (densidad - 1) * 1000;

/** Eficiencia (%) de una medición, o null si los datos no alcanzan. Litros ya en frío. */
export function eficienciaMedida(densidad: number, litrosFrios: number, potencial: number): number | null {
  if (!(potencial > 0) || !(densidad > 1) || !(litrosFrios > 0)) return null;
  return (puntosDe(densidad) * litrosFrios * 100) / potencial;
}

export interface MedicionPunto {
  litros: number;
  /** true si se midió en caliente (se pasa a frío con el 4 %). */
  caliente: boolean;
  densidad: number;
}

export const litrosFrios = (m: MedicionPunto) => (m.caliente ? m.litros * FACTOR_CALIENTE_A_FRIO : m.litros);

export type PuntoMedicion = "prehervor" | "apagar" | "fermentador";

/** Una cocción: lo que se midió ese día. Se crea con la primera medición y se puede corregir o borrar. */
export interface CoccionRegistrada {
  /** Propio de cada cocción. Las guardadas antes son `${recetaId}|${fecha}` y siguen valiendo. */
  id: string;
  /** Cuándo se empezó (ms): la actual es la última de hoy. Las guardadas antes no lo tienen. */
  empezada?: number;
  /** YYYY-MM-DD */
  fecha: string;
  recetaId: string;
  recetaNombre: string;
  metodo: ModoMacerado;
  /** Potencial del grano ese día (puntos-litro). */
  potencial: number;
  /** Eficiencia con que estaba la receta. */
  eficienciaPlanPct: number;
  /** OG de la receta, para saber si era una cerveza fuerte. */
  ogPlan: number;
  prehervor?: MedicionPunto;
  apagar?: MedicionPunto;
  fermentador?: MedicionPunto;
}

export function eficienciaDe(c: CoccionRegistrada, punto: PuntoMedicion): number | null {
  const m = c[punto];
  return m ? eficienciaMedida(m.densidad, litrosFrios(m), c.potencial) : null;
}

/** Cuenta para aprender solo si tiene el fermentador y da algo creíble. */
export function eficienciaValida(c: CoccionRegistrada): number | null {
  const e = eficienciaDe(c, "fermentador");
  return e !== null && e >= 35 && e <= 98 ? e : null;
}

export interface EficienciaAprendida {
  pct: number;
  /** Cocciones que entraron al promedio. */
  n: number;
  confiable: boolean;
}

/**
 * Tu eficiencia: promedio de las últimas 5 cocciones del mismo método, pesando más las recientes
 * (5, 4, 3, 2, 1); en una misma fecha, la que se empezó después. Con 3 o más, se descarta la que se aleje más de 10 puntos de la mediana: una
 * medida mal tomada no daña el promedio. Confiable desde 3 cocciones.
 */
export function eficienciaAprendida(historial: CoccionRegistrada[], metodo: ModoMacerado): EficienciaAprendida | null {
  const validas = historial
    .filter((c) => c.metodo === metodo)
    .map((c) => ({ c, e: eficienciaValida(c) }))
    .filter((x): x is { c: CoccionRegistrada; e: number } => x.e !== null)
    .sort((a, b) => (a.c.fecha < b.c.fecha ? 1 : a.c.fecha > b.c.fecha ? -1 : (b.c.empezada ?? 0) - (a.c.empezada ?? 0)))
    .slice(0, COCCIONES_PROMEDIO);
  if (validas.length === 0) return null;
  let usadas = validas;
  if (validas.length >= 3) {
    const orden = validas.map((x) => x.e).sort((a, b) => a - b);
    const mediana = orden[Math.floor(orden.length / 2)];
    usadas = validas.filter((x) => Math.abs(x.e - mediana) <= 10);
  }
  let suma = 0;
  let pesos = 0;
  usadas.forEach((x) => {
    const peso = COCCIONES_PROMEDIO - validas.indexOf(x);
    suma += x.e * peso;
    pesos += peso;
  });
  return { pct: Math.round(suma / pesos), n: usadas.length, confiable: usadas.length >= 3 };
}

/** Lo que se aprende de una cocción, dicho para el cervecero. */
export function diagnosticoCoccion(c: CoccionRegistrada): string[] {
  const notas: string[] = [];
  const pre = eficienciaDe(c, "prehervor");
  const apagar = eficienciaDe(c, "apagar");
  const ferm = eficienciaDe(c, "fermentador");
  if (pre !== null && apagar !== null && Math.abs(pre - apagar) > 4) {
    notas.push(
      "Antes de hervir y al apagar no cuadran: el hervor no se lleva azúcar. Revisa cómo mides los litros (marcas de la olla, caliente o frío) y la temperatura de la muestra."
    );
  }
  const olla = apagar ?? pre;
  if (olla !== null && ferm !== null && c.fermentador) {
    const perdidos = ((olla - ferm) / 100) * c.potencial / puntosDe(c.fermentador.densidad);
    if (perdidos >= 1) {
      notas.push(
        `Entre la olla y el fermentador se quedaron unos ${perdidos.toFixed(1)} L de mosto (trub, fondo, enfriador). Inclinar la olla o un whirlpool más largo ayuda.`
      );
    }
  }
  if (pre !== null && pre < 68) {
    notas.push("El macerado rindió poco: revisa la molienda (más fina), el pH del empaste y el lavado.");
  } else if (pre !== null && pre >= 78) {
    notas.push("El macerado rindió bien.");
  }
  if (ferm !== null && Math.abs(ferm - c.eficienciaPlanPct) >= 3) {
    notas.push(
      `La receta suponía ${Math.round(c.eficienciaPlanPct)} % y te dio ${Math.round(ferm)} %: por eso la densidad salió ${ferm > c.eficienciaPlanPct ? "más alta" : "más baja"} de lo previsto.`
    );
  }
  return notas;
}

/**
 * Cambiar de método (con / sin lavado). Si la eficiencia seguía en la base del método anterior,
 * pasa a la del nuevo; si el cervecero ya la ajustó, se respeta.
 */
export function cambioDeMetodo(
  receta: { modoMacerado?: ModoMacerado; eficienciaBrewhousePct: number },
  nuevo: ModoMacerado
): { modoMacerado: ModoMacerado; eficienciaBrewhousePct?: number } {
  const antes = metodoDe(receta);
  if (antes !== nuevo && receta.eficienciaBrewhousePct === EFICIENCIA_INICIAL[antes]) {
    return { modoMacerado: nuevo, eficienciaBrewhousePct: EFICIENCIA_INICIAL[nuevo] };
  }
  return { modoMacerado: nuevo };
}
