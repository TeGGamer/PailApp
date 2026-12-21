/**
 * Conversión de volúmenes para la base de datos de Paila (Fase 0, contrato congelado).
 *
 * La base guarda los volúmenes en mililitros enteros, para que el balance de envasado sea una
 * igualdad exacta. Este es el único punto donde los litros pasan a ml (decisión 13): nadie
 * multiplica por 1000 en otro lado.
 */

/**
 * Pasa litros a mililitros enteros con `Math.round(litros × 1000)`.
 * Rechaza negativos, NaN, infinitos y resultados que no son enteros seguros.
 */
export function litrosAMl(litros: number): number {
  if (typeof litros !== "number" || !Number.isFinite(litros)) {
    throw new RangeError("Los litros tienen que ser un número finito.");
  }
  if (litros < 0) throw new RangeError("Los litros no pueden ser negativos.");
  const ml = Math.round(litros * 1000) + 0; // + 0 convierte -0 en 0
  if (!Number.isSafeInteger(ml)) throw new RangeError("El volumen es demasiado grande.");
  return ml;
}

/** Tipos de unidad que cuenta la vista `bache_envases_neto` (una caja se cuenta por sus unidades). */
export type TipoUnidadEnvase = "barril" | "botella" | "lata";

/**
 * Clave canónica de una presentación: `<tipoUnidad>-<volumenMl>ml` (p. ej. `barril-20000ml`).
 * Es la que usan `envios_hola.presentacion_clave` y la regla de «neto ≠ 0 en Hola» (E-025, M4).
 */
export function clavePresentacion(tipoUnidad: TipoUnidadEnvase, volumenMl: number): string {
  if (!["barril", "botella", "lata"].includes(tipoUnidad)) {
    throw new RangeError("Tipo de unidad desconocido.");
  }
  if (!Number.isSafeInteger(volumenMl) || volumenMl <= 0) {
    throw new RangeError("El volumen tiene que ser un entero positivo en ml.");
  }
  return `${tipoUnidad}-${volumenMl}ml`;
}

/** Traducción fija de las claves del Lote C (formato v1.1) a la clave canónica. Solo crece. */
export const CLAVE_PRESENTACION_DESDE_LOTE_C: Readonly<Record<string, string>> = {
  "keg-20l": "barril-20000ml",
  "keg-30l": "barril-30000ml",
  "keg-50l": "barril-50000ml",
  "keg-60l": "barril-60000ml",
  "bottle-330ml": "botella-330ml",
  "bottle-750ml": "botella-750ml",
};