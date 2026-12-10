/**
 * Costeo del lote en la moneda del cervecero, sin tocar el motor (TS ni Rust).
 *
 * 1. Moneda: el motor redondea la plata a unidades enteras y sube el precio sugerido al múltiplo
 *    de 500. Se le pasan los campos «…Cop» multiplicados por `factorMotor` y la respuesta se
 *    divide por el mismo factor (ver monedas.ts). En pesos colombianos el factor es 1: da
 *    exactamente lo mismo que antes.
 * 2. Levadura: el motor toma el precio del sobre del catálogo colombiano. Si el cervecero puso
 *    su precio (o no hay paquete Colombia), se costea como ladrillo con el precio por gramo
 *    equivalente: sobres × 11.5 g × (P × 500 / 11.5) / 500 = sobres × P.
 * 3. Impuestos: sin «Vendo mi cerveza» van en 0 %.
 */
import {
  calcularCosteoLote,
  GRAMOS_POR_LADRILLO_LEVADURA,
  GRAMOS_POR_SOBRE_LEVADURA,
  type ParametrosCosteo,
  type ResultadoCosteoLote,
} from "../brewing/planta";
import type { RecetaCervecera } from "../brewing/types";
import { factorMotor } from "./monedas";
import { usaPreciosCatalogo, type AjustesRegion } from "./region";

const esCampoDinero = (clave: string) => clave.endsWith("Cop");

/**
 * Copia del objeto con cada número de un campo «…Cop» (a cualquier profundidad) multiplicado
 * por `f` (o dividido, para volver del motor: dividir da 2.371 exacto donde × 0.001 no).
 */
export function escalarDinero<T>(valor: T, f: number, dividir = false): T {
  if (f === 1) return valor;
  const recorrer = (x: unknown, clave: string): unknown => {
    if (typeof x === "number") return esCampoDinero(clave) && Number.isFinite(x) ? (dividir ? x / f : x * f) : x;
    if (Array.isArray(x)) return x.map((v) => recorrer(v, ""));
    if (x !== null && typeof x === "object") {
      return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, recorrer(v, k)]));
    }
    return x;
  };
  return recorrer(valor, "") as T;
}

/** Precio del sobre que se usa: el escrito, el del catálogo (null) o 0 si no hay paquete Colombia. */
export function precioSobreEfectivo(precioEscrito: number | null | undefined, region: AjustesRegion): number | null {
  if (typeof precioEscrito === "number" && Number.isFinite(precioEscrito) && precioEscrito >= 0) return precioEscrito;
  return usaPreciosCatalogo(region) ? null : 0;
}

export function costearLoteEnMoneda(
  receta: RecetaCervecera,
  parametros: ParametrosCosteo,
  region: AjustesRegion,
  precioSobreLevadura: number | null = null
): ResultadoCosteoLote {
  let p: ParametrosCosteo = { ...parametros };
  if (!region.vendo) p = { ...p, impuestoConsumoPct: 0, ivaPct: 0, impuestoBarPct: 0 };

  const sobre = precioSobreEfectivo(precioSobreLevadura, region);
  if (sobre !== null && p.formatoLevadura !== "ladrillo") {
    p = {
      ...p,
      formatoLevadura: "ladrillo",
      precioLadrillo500gCop: (sobre * GRAMOS_POR_LADRILLO_LEVADURA) / GRAMOS_POR_SOBRE_LEVADURA,
    };
  }

  const f = factorMotor(region.moneda);
  const resultado = calcularCosteoLote(escalarDinero(receta, f), escalarDinero(p, f));
  return escalarDinero(resultado, f, true);
}
