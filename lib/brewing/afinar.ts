/**
 * Laboratorio: bloques «Afinar» (10-dic-2026, ver docs/PROPUESTA-niveles-2026-12-10.md).
 *
 * Un ajuste solo va al Laboratorio si, entre su valor por defecto y uno razonable, mueve menos de
 * lo que se nota (UMBRAL_PERCEPTIBLE). La prueba pruebas/niveles.test.ts lo mide con el banco de
 * 50 recetas. Medido el 10-dic:
 * - Temperatura del grano ±5 °C → el macerado se corre ≤0,8 °C: Laboratorio.
 * - Lo que retiene el dry hop 5–15 L/kg → solo cambia los litros envasados: Laboratorio.
 * - Masa del macerador ±50 % o precalentado → 1,8–6 °C de macerado: se queda en Planta.
 * - Factor del refractómetro 1.00–1.08 → hasta 0,6 % de alcohol: se queda en Planta.
 * - Temperatura tras fermentar (lager a 12 °C frente a 20) → 0,23 vol de CO₂: se queda en Planta.
 *
 * Estas funciones no calculan nada nuevo: despejan las mismas fórmulas del motor para decir
 * cuánto cambia el resultado con el dato del cervecero y sin él.
 */

/** Lo menos que se nota en la cerveza o en el proceso. */
export const UMBRAL_PERCEPTIBLE = {
  og: 0.002,
  fg: 0.002,
  ibu: 5,
  srm: 2,
  abv: 0.3,
  ph: 0.1,
  co2Vol: 0.1,
  /** Lo que mide un termómetro casero; ±1 °C de macerado mueve la FG ~0.0005. */
  maceradoC: 1,
} as const;

/** Lo «razonable» con que se mide cada ajuste del Laboratorio. */
export const RANGO_RAZONABLE = {
  /** El grano guardado en otro cuarto o en otra época del año que la temperatura de la zona. */
  granoC: 5,
  /** Pellets: 6–14 L/kg según Barth-Haas. */
  dryHopLkg: [5, 15] as const,
} as const;

/** Constante del agua de empaste de Palmer: Tw = (0.41 / R)·(Tm − Tg) + Tm + ajuste del macerador. */
const K_PALMER = 0.41;

/**
 * Cuánto se correría el macerado (°C) si el grano está `deltaGranoC` más caliente que lo supuesto y
 * el agua se calentó sin saberlo. Despeja Tm de la misma fórmula del agua de empaste:
 * Tm·(1 + k/R + C/L) = Tw + (k/R)·Tg + (C/L)·Tamb  →  ΔTm = (k/R) / (1 + k/R + C/L) · ΔTg.
 */
export function desvioMaceradoPorGrano(params: {
  relacionLkg: number;
  /** Capacidad térmica del macerador (kcal/°C) y litros de empaste: el macerador frío también se lleva calor. */
  capacidadMaceradorKcalC: number;
  aguaEmpasteLitros: number;
  deltaGranoC: number;
}): number {
  const { relacionLkg, capacidadMaceradorKcalC, aguaEmpasteLitros, deltaGranoC } = params;
  if (!(relacionLkg > 0)) return 0;
  const kr = K_PALMER / relacionLkg;
  const cl = aguaEmpasteLitros > 0 ? Math.max(0, capacidadMaceradorKcalC) / aguaEmpasteLitros : 0;
  return (kr / (1 + kr + cl)) * deltaGranoC;
}

/** El agua de empaste con otra temperatura de grano: ΔTw = −(k/R)·ΔTg (misma fórmula). */
export function strikeConOtroGrano(strikeC: number, relacionLkg: number, deltaGranoC: number): number {
  if (!(relacionLkg > 0)) return strikeC;
  return strikeC - (K_PALMER / relacionLkg) * deltaGranoC;
}

/** Litros envasables con otra retención del dry hop (lo demás del lote no cambia). */
export function envasableConOtraRetencion(params: {
  volumenFinalLitros: number;
  gramosDryHop: number;
  retencionLkg: number;
}): number {
  const perdida = Number(((Math.max(0, params.gramosDryHop) / 1000) * Math.max(0, params.retencionLkg)).toFixed(1));
  return Number(Math.max(0, params.volumenFinalLitros - perdida).toFixed(1));
}

export const seNota = (diferencia: number, umbral: number): boolean => Math.abs(diferencia) >= umbral;
