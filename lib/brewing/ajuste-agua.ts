/**
 * AGUA OBJETIVO Y AJUSTE (lote 4 del paso global).
 *
 * - Dilución con ósmosis: las sales solo suman iones; para bajar uno hay que mezclar tu agua con
 *   agua de ósmosis o destilada. La mezcla es la misma en empaste y lavado y se guarda en
 *   `planta.osmosisPct`. La app la PROPONE (`sugerirDilucion`) y el cervecero la acepta: hace
 *   falta tener esa agua (decisión de Deivis, 25-nov).
 * - «Punto dulce» (`metaPuntoDulce`): el objetivo que recibe el calculador de sales, en este orden:
 *   1. pH del macerado dentro de 5.2–5.6 (lo logran el ácido o el bicarbonato).
 *   2. Calcio de 50 a 150 ppm: si las sales lo pasarían de 150, el sulfato y el cloruro buscados
 *      bajan en la misma proporción.
 *   3. La proporción sulfato/cloruro del objetivo. Con un agua famosa manda la suya; si se aleja de
 *      la del estilo, la interfaz solo avisa (decisión de Deivis, 25-nov).
 *   4. Lo más cerca posible del objetivo sin pasar los máximos (LIMITES_IONES).
 *
 * Funciones puras. Espejo en Rust: motor/src/ajuste_agua.rs, probado con vectores. No se enrutan al
 * WASM: el motor compilado de antes no las conoce y cada llamada fallida contaría como fallo.
 * El calculador de sales (`autocalcularSalesParaObjetivo`) no cambia: recibe esta meta.
 */
import {
  aportesSales,
  CALCIO_MINIMO_PPM,
  EPSOM_MAX_G_L,
  LIMITES_IONES,
  type PresentacionCaCl2,
} from "./agua";
import { aguaOrigenDe, ajustesPlantaDe } from "./ajustes-planta";
import { esAguaFamosa } from "./aguas-famosas";
import { PH_EMPASTE_SANO_MAX, PH_EMPASTE_SANO_MIN } from "./ph";
import type { PerfilIonicoAgua, RecetaCervecera } from "./types";
import { PERFILES_AGUA_ORIGEN } from "./zonas-colombia";

/** Agua de ósmosis o destilada con que se diluye (la del catálogo). */
export const AGUA_OSMOSIS: PerfilIonicoAgua = PERFILES_AGUA_ORIGEN.find((p) => p.id === "osmosis-inversa")!;

/** Calcio máximo del punto dulce: más estorba el sabor y no ayuda a la levadura. */
export const CALCIO_MAXIMO_PPM = 150;
/**
 * Al subir el sulfato y el cloruro para llegar al calcio mínimo se apunta 1 ppm más arriba: las
 * sales se pesan redondeadas a 0.1 g y así el lote no queda en 49.x (con aviso de calcio bajo).
 */
const MARGEN_CALCIO_PESADA = 1;

export type IonAjustable = "ca" | "mg" | "na" | "so4" | "cl";
export const IONES_AJUSTABLES: readonly IonAjustable[] = ["ca", "mg", "na", "so4", "cl"];

const r1 = (x: number) => Math.round(x * 10) / 10;
const acotar = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/* ───────── Dilución ───────── */

/** % de ósmosis guardado → entero de 0 a 100 (lo que no es número, 0). */
export function pctOsmosisValido(x: unknown): number {
  return typeof x === "number" && Number.isFinite(x) ? Math.round(acotar(x, 0, 100)) : 0;
}

/** Tu agua mezclada con `pct` % de ósmosis. Con 0 % devuelve la misma agua. */
export function mezclarConOsmosis(origen: PerfilIonicoAgua, pct: number): PerfilIonicoAgua {
  const p = pctOsmosisValido(pct);
  if (p === 0) return origen;
  const f = p / 100;
  const ro = AGUA_OSMOSIS;
  const mezcla = (a: number, b: number) => r1(a * (1 - f) + b * f);
  return {
    ...origen,
    nombre: `${origen.nombre} + ${p} % de ósmosis`,
    ca: mezcla(origen.ca, ro.ca),
    mg: mezcla(origen.mg, ro.mg),
    na: mezcla(origen.na, ro.na),
    so4: mezcla(origen.so4, ro.so4),
    cl: mezcla(origen.cl, ro.cl),
    hco3: mezcla(origen.hco3, ro.hco3),
    // Diluir no cambia la proporción del carbonato: el pH del agua casi no se mueve
    phBase: p === 100 ? ro.phBase : origen.phBase,
  };
}

/** El agua con que se cocina la receta: la tuya con su ósmosis. */
export function aguaDeLoteDe(receta: RecetaCervecera): PerfilIonicoAgua {
  return mezclarConOsmosis(aguaOrigenDe(receta), ajustesPlantaDe(receta).osmosisPct ?? 0);
}

/* ───────── Iones tras las sales (mismo reparto que autocalcularSalesParaObjetivo) ───────── */

interface IonesSales {
  ca: number;
  mg: number;
  so4: number;
  cl: number;
  /** Calcio con el yeso y el cloruro buscados, antes de completar hasta 50. */
  caSinCompletar: number;
}

/**
 * Lo que dejan las sales sugeridas, en ppm y sin redondear las pesadas: cloruro de calcio por el
 * cloruro, Epsom por el magnesio (tope 0.8 g/L), yeso por el sulfato y el calcio hasta 50.
 * Es el mismo reparto de autocalcularSalesParaObjetivo, sin los litros (se cancelan).
 */
function ionesConSales(
  agua: PerfilIonicoAgua,
  meta: Pick<PerfilIonicoAgua, "mg" | "so4" | "cl">,
  presentacion?: PresentacionCaCl2
): IonesSales {
  const k = aportesSales(presentacion);
  let clMas = Math.max(0, meta.cl - agua.cl);
  const mgMas = Math.min(EPSOM_MAX_G_L * 10 * k.epsom.mg, Math.max(0, meta.mg - agua.mg));
  const so4Epsom = (mgMas * k.epsom.so4) / k.epsom.mg;
  let so4Mas = Math.max(0, meta.so4 - agua.so4 - so4Epsom);
  const caYeso = (so4Mas * k.yeso.ca) / k.yeso.so4;
  const caCloruro = (clMas * k.cacl2.ca) / k.cacl2.cl;
  const caSinCompletar = agua.ca + caYeso + caCloruro;
  let ca = caSinCompletar;
  const faltaCa = CALCIO_MINIMO_PPM - ca;
  if (faltaCa > 0) {
    const suma = caYeso + caCloruro;
    const pYeso = suma > 0 ? caYeso / suma : 0.5;
    so4Mas += (faltaCa * pYeso * k.yeso.so4) / k.yeso.ca;
    clMas += (faltaCa * (1 - pYeso) * k.cacl2.cl) / k.cacl2.ca;
    ca = CALCIO_MINIMO_PPM;
  }
  return { ca, mg: agua.mg + mgMas, so4: agua.so4 + so4Epsom + so4Mas, cl: agua.cl + clMas, caSinCompletar };
}

/* ───────── Punto dulce ───────── */

export type MotivoRecorte =
  /** El ion pasaba su máximo sano. */
  | "maximo"
  /** Bajó con el otro ion del par para no cambiar la proporción sulfato/cloruro. */
  | "proporcion"
  /** Bajó para que las sales no pasen el calcio de 150 ppm. */
  | "calcio"
  /** Tu agua ya trae más de 150 ppm de calcio: no se echan sales de calcio. */
  | "calcio-agua"
  /** Subió (con el otro ion del par) para llegar a 50 ppm de calcio. */
  | "calcio-minimo"
  /** Fuera de rango: calcio de 50 a 150, pH de 5.2 a 5.6. */
  | "rango";

export interface RecortePuntoDulce {
  ion: IonAjustable | "ph";
  /** Lo que pide el objetivo. */
  pide: number;
  /** Lo que se busca. */
  queda: number;
  motivo: MotivoRecorte;
}

export interface ResultadoPuntoDulce {
  /** Objetivo para el calculador de sales (mismo id y nombre que el pedido). */
  meta: PerfilIonicoAgua;
  recortes: RecortePuntoDulce[];
}

export interface EntradaPuntoDulce {
  /** Lo que pide la receta (aguaObjetivoDe). */
  objetivo: PerfilIonicoAgua;
  /** El agua del lote, ya con su ósmosis. */
  agua: PerfilIonicoAgua;
  presentacionCaCl2?: PresentacionCaCl2;
}

export function metaPuntoDulce(e: EntradaPuntoDulce): ResultadoPuntoDulce {
  const { objetivo, agua } = e;
  const lim = LIMITES_IONES;
  const recortes: RecortePuntoDulce[] = [];
  const recortar = (ion: RecortePuntoDulce["ion"], pide: number, queda: number, motivo: MotivoRecorte) => {
    if (r1(queda) !== r1(pide)) recortes.push({ ion, pide: r1(pide), queda: r1(queda), motivo });
  };

  // 1. pH del macerado dentro del rango sano
  const ph = acotar(objetivo.phBase, PH_EMPASTE_SANO_MIN, PH_EMPASTE_SANO_MAX);
  if (ph !== objetivo.phBase) recortes.push({ ion: "ph", pide: objetivo.phBase, queda: ph, motivo: "rango" });

  // 2. Calcio de 50 a 150 (las sales lo dejan en 50 como mínimo)
  const ca = acotar(objetivo.ca, CALCIO_MINIMO_PPM, CALCIO_MAXIMO_PPM);
  recortar("ca", objetivo.ca, ca, "rango");

  // 4. Máximos sanos. Sulfato y cloruro bajan juntos para no cambiar su proporción (3)
  const mg = Math.min(objetivo.mg, lim.mgMax);
  recortar("mg", objetivo.mg, mg, "maximo");
  const na = Math.min(objetivo.na, lim.naMax);
  recortar("na", objetivo.na, na, "maximo");
  const kSo4 = objetivo.so4 > lim.so4Max ? lim.so4Max / objetivo.so4 : 1;
  const kCl = objetivo.cl > lim.clMax ? lim.clMax / objetivo.cl : 1;
  const kMax = Math.min(kSo4, kCl);
  let so4 = objetivo.so4 * kMax;
  let cl = objetivo.cl * kMax;
  recortar("so4", objetivo.so4, so4, kSo4 <= kCl ? "maximo" : "proporcion");
  recortar("cl", objetivo.cl, cl, kCl <= kSo4 ? "maximo" : "proporcion");

  // 2. Calcio de 50 a 150 con las sales, moviendo el sulfato y el cloruro juntos (misma proporción, 3)
  const caCon = (s: number) => ionesConSales(agua, { mg, so4: so4 * s, cl: cl * s }, e.presentacionCaCl2).ca;
  const caSinRepartir = (s: number) =>
    ionesConSales(agua, { mg, so4: so4 * s, cl: cl * s }, e.presentacionCaCl2).caSinCompletar;
  if (caSinRepartir(1) < CALCIO_MINIMO_PPM && so4 + cl > 0) {
    // Con un objetivo muy blando las sales no llegan a 50 de calcio: suben el sulfato y el cloruro
    // en la proporción del objetivo (sin esto el calculador completaría con lo que más echaba)
    const sMax = Math.min(so4 > 0 ? lim.so4Max / so4 : Infinity, cl > 0 ? lim.clMax / cl : Infinity);
    let s = 1;
    let alto = sMax;
    const caMeta = CALCIO_MINIMO_PPM + MARGEN_CALCIO_PESADA;
    if (caSinRepartir(sMax) >= caMeta) {
      for (let i = 0; i < 50; i++) {
        const medio = (s + alto) / 2;
        if (caSinRepartir(medio) >= caMeta) alto = medio;
        else s = medio;
      }
      s = alto;
    } else {
      s = sMax;
    }
    const so4Antes = so4;
    const clAntes = cl;
    so4 *= s;
    cl *= s;
    recortar("so4", so4Antes, so4, "calcio-minimo");
    recortar("cl", clAntes, cl, "calcio-minimo");
  } else if (caCon(1) > CALCIO_MAXIMO_PPM) {
    // Las sales pasarían el calcio de 150: bajan el sulfato y el cloruro buscados
    let s = 0;
    if (caCon(0) > CALCIO_MAXIMO_PPM) {
      recortes.push({ ion: "ca", pide: objetivo.ca, queda: r1(agua.ca), motivo: "calcio-agua" });
    } else {
      let alto = 1;
      for (let i = 0; i < 50; i++) {
        const medio = (s + alto) / 2;
        if (caCon(medio) > CALCIO_MAXIMO_PPM) alto = medio;
        else s = medio;
      }
    }
    const so4Antes = so4;
    const clAntes = cl;
    so4 *= s;
    cl *= s;
    // Con s = 0 no se echa yeso ni cloruro: la meta no baja de lo que ya trae el agua
    if (s === 0) {
      so4 = Math.min(so4Antes, agua.so4);
      cl = Math.min(clAntes, agua.cl);
    } else {
      recortar("so4", so4Antes, so4, "calcio");
      recortar("cl", clAntes, cl, "calcio");
    }
  }

  return {
    meta: { ...objetivo, ca, mg: r1(mg), na: r1(na), so4: r1(so4), cl: r1(cl), phBase: ph },
    recortes,
  };
}

/* ───────── Sugerencia de dilución ───────── */

export interface SugerenciaDilucion {
  /** % de ósmosis sugerido (múltiplo de 5). 0 = no hace falta. */
  pct: number;
  /** El ion que más obliga a diluir. */
  ion: IonAjustable | null;
  /** Lo que trae tu agua de ese ion. */
  tuya: number;
  /** Hasta dónde hay que bajarlo. */
  hasta: number;
}

export interface EntradaDilucion {
  /** Tu agua, sin diluir. */
  agua: PerfilIonicoAgua;
  /** Lo que pide la receta (aguaObjetivoDe). */
  objetivo: PerfilIonicoAgua;
  presentacionCaCl2?: PresentacionCaCl2;
}

/**
 * Ósmosis para que tu agua no pase lo que buscas en ningún ion (las sales no bajan nada):
 * - Calcio, magnesio y sodio: solo si pasan su máximo (150, 35 y 100 ppm).
 * - Sulfato y cloruro: si pasan lo que dejaría el punto dulce con ósmosis pura, con una holgura de
 *   10 ppm, el 15 % de ese ion o el 20 % del otro del par (se juzgan juntos: un poco de cloruro no
 *   importa junto a 350 de sulfato).
 * Devuelve el ion que más pide, redondeado hacia arriba a múltiplos de 5 %.
 */
export function sugerirDilucion(e: EntradaDilucion): SugerenciaDilucion {
  const ro = AGUA_OSMOSIS;
  const metaRo = metaPuntoDulce({ objetivo: e.objetivo, agua: ro, presentacionCaCl2: e.presentacionCaCl2 }).meta;
  const piso = ionesConSales(ro, metaRo, e.presentacionCaCl2);
  const so4 = Math.max(metaRo.so4, piso.so4);
  const cl = Math.max(metaRo.cl, piso.cl);
  const topes: Record<IonAjustable, { hasta: number; holgura: number }> = {
    ca: { hasta: CALCIO_MAXIMO_PPM, holgura: 0 },
    mg: { hasta: LIMITES_IONES.mgMax, holgura: 0 },
    na: { hasta: LIMITES_IONES.naMax, holgura: 0 },
    so4: { hasta: so4, holgura: Math.max(10, 0.15 * so4, 0.2 * cl) },
    cl: { hasta: cl, holgura: Math.max(10, 0.15 * cl, 0.2 * so4) },
  };
  let mejor: SugerenciaDilucion = { pct: 0, ion: null, tuya: 0, hasta: 0 };
  for (const ion of IONES_AJUSTABLES) {
    const o = e.agua[ion];
    const { hasta, holgura } = topes[ion];
    if (!(o > hasta + holgura) || !(o > ro[ion])) continue;
    const f = (o - hasta) / (o - ro[ion]);
    const pct = Math.min(100, Math.ceil(f * 20 - 1e-9) * 5);
    if (pct > mejor.pct) mejor = { pct, ion, tuya: o, hasta: r1(hasta) };
  }
  return mejor;
}

/* ───────── Proporción sulfato/cloruro ───────── */

export function proporcionSo4Cl(p: Pick<PerfilIonicoAgua, "so4" | "cl">): number | null {
  return p.cl > 0 ? p.so4 / p.cl : null;
}

/**
 * Con un agua famosa se respeta su proporción sulfato/cloruro. Si está a más del doble (o menos de
 * la mitad) de la del estilo, se avisa. null = sin aviso.
 */
export function avisoProporcion(
  objetivo: PerfilIonicoAgua,
  delEstilo: PerfilIonicoAgua
): { objetivo: number; estilo: number } | null {
  if (!esAguaFamosa(objetivo.id)) return null;
  const r = proporcionSo4Cl(objetivo);
  const re = proporcionSo4Cl(delEstilo);
  if (r === null || re === null) return null;
  return r > re * 2 || r < re / 2 ? { objetivo: r, estilo: re } : null;
}

/** «3:1», «1:2», «51:1»: la proporción como se dice en cervecería. */
export function fmtProporcion(r: number | null): string {
  if (r === null || !Number.isFinite(r)) return "—";
  if (r >= 1) return `${r >= 10 ? Math.round(r) : (Math.round(r * 10) / 10).toString()}:1`;
  const inv = 1 / r;
  return `1:${inv >= 10 ? Math.round(inv) : (Math.round(inv * 10) / 10).toString()}`;
}
