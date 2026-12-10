/**
 * Vectores de equivalencia TS → Rust.
 * Cada área escribe motor/pruebas/vectores/<area>.json con casos { caso, funcion, entrada, salida }
 * calculados con el motor TS. Las pruebas de Rust (motor/tests/<area>.rs) recalculan y comparan.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Vector {
  caso: string;
  funcion: string;
  entrada: unknown;
  salida: unknown;
}

/** Quita undefined y convierte -0 en 0 para que el JSON sea estable. */
function limpio(v: unknown): unknown {
  return JSON.parse(JSON.stringify(v, (_k, x) => (Object.is(x, -0) ? 0 : x)));
}

export function escribirVectores(area: string, vectores: Vector[]) {
  const destino = join(__dirname, "..", "..", "motor", "pruebas", "vectores");
  mkdirSync(destino, { recursive: true });
  const archivo = join(destino, `${area}.json`);
  writeFileSync(archivo, JSON.stringify(vectores.map((x) => limpio(x)), null, 1) + "\n");
  console.log(`${area}: ${vectores.length} vectores → ${archivo}`);
}
