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
