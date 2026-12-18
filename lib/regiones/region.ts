/**
 * Región del cervecero: país, moneda y si vende su cerveza. Es de la cervecería, no de cada
 * receta: se guarda una vez por dispositivo y la comparten Sencillo y Pro.
 *
 * - Colombia (con pesos) activa el paquete Colombia: precios de referencia del catálogo y valores
 *   de ejemplo de planta. Fuera de Colombia, o con otra moneda, no hay precios: cada quien pone
 *   los suyos.
 * - Los impuestos van apagados hasta que se marca «Vendo mi cerveza». En Colombia arrancan con
 *   las tarifas colombianas; en los demás países, en 0 % para que cada quien ponga las suyas.
 *
 * Los campos de plata siguen llamándose «…Cop» (costoKgCop, costoSobreCop…) en el motor y en lo
 * guardado: desde esta versión quieren decir «en la moneda elegida». Cambiar de moneda no
 * convierte los precios ya escritos.
 */
import type { AjustesPlanta, RecetaCervecera } from "../brewing/types";
import { CAMPOS_PRECIO_PLANTA, PAQUETE_COLOMBIA } from "./colombia";
import { esCodigoMoneda, formatearDinero, obtenerMoneda, type CodigoMoneda, type Moneda } from "./monedas";
import { esCodigoPais, obtenerPais, type CodigoPais, type Pais } from "./paises";

export const CLAVE_STORAGE_REGION = "taphaus_bitacora_region_v1";

export interface AjustesRegion {
  pais: CodigoPais;
  moneda: CodigoMoneda;
  /** Vende su cerveza: se calculan impuestos y precio al público. */
  vendo: boolean;
}

/** Mientras el cervecero no elige (y en el servidor): Colombia con pesos, sin impuestos. */
export const REGION_DEFECTO: AjustesRegion = { pais: "CO", moneda: "COP", vendo: false };

/** Lee una región guardada (de otra versión o editada a mano). null si no sirve. */
export function normalizarRegion(x: unknown): AjustesRegion | null {
  if (typeof x !== "object" || x === null) return null;
  const r = x as Record<string, unknown>;
  if (!esCodigoPais(r.pais)) return null;
  return {
    pais: r.pais,
    moneda: esCodigoMoneda(r.moneda) ? r.moneda : obtenerPais(r.pais).moneda,
    vendo: r.vendo === true,
  };
}

export function leerRegionTexto(texto: string | null): AjustesRegion | null {
  if (!texto) return null;
  try {
    return normalizarRegion(JSON.parse(texto));
  } catch {
    return null;
  }
}

export const paisDe = (r: AjustesRegion): Pais => obtenerPais(r.pais);
export const monedaDe = (r: AjustesRegion): Moneda => obtenerMoneda(r.moneda);
export const esColombia = (r: AjustesRegion): boolean => paisDe(r).paquete === "colombia";

/** El catálogo y los valores de ejemplo traen precios solo en Colombia y en pesos. */
export function usaPreciosCatalogo(r: AjustesRegion): boolean {
  return esColombia(r) && r.moneda === PAQUETE_COLOMBIA.monedaPrecios;
}

/** Plata con el formato del país y la moneda elegidos. */
export function dinero(n: number, r: AjustesRegion): string {
  return formatearDinero(n, r.moneda, paisDe(r).locale);
}

/** Tarifas con que arrancan los impuestos al marcar «Vendo mi cerveza». */
export function impuestosDefectoRegion(
  r: AjustesRegion
): Pick<AjustesPlanta, "impuestoConsumoPct" | "ivaPct" | "impuestoBarPct"> {
  return esColombia(r)
    ? { ...PAQUETE_COLOMBIA.impuestos }
    : { impuestoConsumoPct: 0, ivaPct: 0, impuestoBarPct: 0 };
}

/**
 * Defectos de plata e impuestos de planta según la región (lo que no está aquí no cambia).
 * Fuera del paquete Colombia los precios de ejemplo quedan en 0.
 */
export function defectosPlantaRegion(r: AjustesRegion): Partial<AjustesPlanta> {
  const precios = usaPreciosCatalogo(r)
    ? { ...PAQUETE_COLOMBIA.preciosPlanta }
    : Object.fromEntries(CAMPOS_PRECIO_PLANTA.map((c) => [c, 0]));
  return { ...precios, ...impuestosDefectoRegion(r) };
}

/** Receta sin los precios del catálogo en maltas y lúpulos (para ejemplos, plantillas y BeerXML). */
export function sinPreciosCatalogo(receta: RecetaCervecera): RecetaCervecera {
  return {
    ...receta,
    fermentables: receta.fermentables.map((f) => (f.costoKgCop === 0 ? f : { ...f, costoKgCop: 0 })),
    lupulos: receta.lupulos.map((l) => (l.costoKgCop === 0 ? l : { ...l, costoKgCop: 0 })),
  };
}

/**
 * Fuera del paquete Colombia, una fila de malta o lúpulo que entra a la receta desde el catálogo
 * (agregar, cambiar por otra, consejo, sustitución) llega con el precio colombiano de referencia:
 * aquí se deja en 0. Las filas que ya estaban y no cambiaron de insumo conservan el precio que
 * escribió el cervecero.
 */
export function quitarPreciosNuevos(antes: RecetaCervecera, despues: RecetaCervecera): RecetaCervecera {
  type Fila = { id: string; insumoId?: string; costoKgCop: number };
  const limpiar = <T extends Fila>(previas: readonly T[], filas: readonly T[]): T[] => {
    const porId = new Map(previas.map((f) => [f.id, f]));
    return filas.map((f) => {
      const previa = porId.get(f.id);
      const entraDelCatalogo = Boolean(f.insumoId) && (!previa || previa.insumoId !== f.insumoId);
      return entraDelCatalogo && f.costoKgCop !== 0 ? { ...f, costoKgCop: 0 } : f;
    });
  };
  const fermentables =
    despues.fermentables === antes.fermentables ? despues.fermentables : limpiar(antes.fermentables, despues.fermentables);
  const lupulos = despues.lupulos === antes.lupulos ? despues.lupulos : limpiar(antes.lupulos, despues.lupulos);
  if (fermentables === despues.fermentables && lupulos === despues.lupulos) return despues;
  return { ...despues, fermentables, lupulos };
}
