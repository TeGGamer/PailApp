/**
 * Historial de cocciones guardado en el navegador: lee con cuidado, anota, borra y deshace.
 * Usa un localStorage de mentira: el módulo lee `window` la primera vez y guarda en caché.
 * Correr con: npx tsx --test pruebas/historial-cocciones.test.ts
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { RecetaCervecera } from "../lib/brewing/types";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";

const CLAVE = "taphaus_bitacora_cocciones_v1";
const datos = new Map<string, string>();
let lleno = false;
const almacen = {
  getItem: (k: string) => datos.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (lleno) throw new Error("QuotaExceededError");
    datos.set(k, v);
  },
};
(globalThis as unknown as { window: unknown }).window = { localStorage: almacen };

const buena = {
  id: "r|2026-11-20",
  fecha: "2026-11-20",
  recetaId: "r",
  recetaNombre: "Buena",
  metodo: "lavado",
  potencial: 1544,
  eficienciaPlanPct: 72,
  ogPlan: 1.05,
  fermentador: { litros: 20, caliente: false, densidad: 1.05 },
};
datos.set(
  CLAVE,
  JSON.stringify([
    buena,
    { ...buena, id: 7 }, // id que no es texto
    { ...buena, id: "x", potencial: "mucho" }, // potencial que no es número
    { ...buena, id: "y", apagar: { litros: 20, densidad: 1.05 } }, // medición sin «caliente»
    null,
    "basura",
  ])
);

// Se importa después de preparar `window` (el módulo lo lee al cargar la primera vez)
let h: typeof import("../lib/historial-cocciones");
before(async () => {
  h = await import("../lib/historial-cocciones");
});
const receta: RecetaCervecera = { ...RECETAS_EJEMPLO[0], id: "prueba", nombre: "  " };

test("al leer descarta lo dañado y conserva lo bueno", () => {
  const lista = h.obtenerCocciones();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].id, "r|2026-11-20");
});

test("anotar crea la cocción de hoy con la foto de la receta; sin nombre queda «Sin nombre»", () => {
  const medicion = { litros: 24, densidad: 1.042, caliente: true };
  assert.equal(h.anotarMedicion(receta, 1.05, "prehervor", medicion), true);
  const hoy = h.obtenerCocciones().find((c) => c.id === h.idCoccionDeHoy("prueba"));
  assert.ok(hoy);
  assert.deepEqual(hoy.prehervor, medicion);
  assert.equal(hoy.recetaNombre, "Sin nombre");
  assert.equal(hoy.ogPlan, 1.05);
  assert.equal(hoy.eficienciaPlanPct, receta.eficienciaBrewhousePct);
  // Queda guardada en el navegador
  assert.ok(JSON.parse(datos.get(CLAVE)!).some((c: { id: string }) => c.id === hoy.id));
});

test("otra medición del mismo día se suma a la misma cocción", () => {
  h.anotarMedicion(receta, 1.05, "fermentador", { litros: 20, densidad: 1.05, caliente: false });
  const deHoy = h.obtenerCocciones().filter((c) => c.recetaId === "prueba");
  assert.equal(deHoy.length, 1);
  assert.ok(deHoy[0].prehervor && deHoy[0].fermentador);
});

test("borrar todas las mediciones quita la cocción", () => {
  h.anotarMedicion(receta, 1.05, "prehervor", null);
  h.anotarMedicion(receta, 1.05, "fermentador", null);
  assert.ok(!h.obtenerCocciones().some((c) => c.recetaId === "prueba"));
});

test("borrar y deshacer", () => {
  const antes = h.obtenerCocciones()[0];
  h.borrarCoccion(antes.id);
  assert.equal(h.obtenerCocciones().length, 0);
  h.restaurarCoccion(antes);
  assert.deepEqual(h.obtenerCocciones()[0], antes);
});

test("con el almacenamiento lleno avisa (false) pero no se cae y la lista en memoria sigue", () => {
  lleno = true;
  const ok = h.anotarMedicion(receta, 1.05, "apagar", { litros: 21, densidad: 1.05, caliente: true });
  lleno = false;
  assert.equal(ok, false);
  assert.ok(h.obtenerCocciones().some((c) => c.recetaId === "prueba"));
});
