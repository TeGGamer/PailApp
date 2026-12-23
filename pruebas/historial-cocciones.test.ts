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
  const [hoy] = h.coccionesDeHoy(h.obtenerCocciones(), "prueba");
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

/* ───────── Dos cocciones de la misma receta en un día ───────── */

const doble: RecetaCervecera = { ...RECETAS_EJEMPLO[0], id: "doble", nombre: "Doble" };
const hoyMismo = () => h.coccionesDeHoy(h.obtenerCocciones(), "doble");
const actual = () => hoyMismo().at(-1)!;
const medida = (litros: number) => ({ litros, densidad: 1.05, caliente: false });

test("empezar otra cocción no pisa la primera: cada una con su id y sus mediciones", () => {
  h.anotarMedicion(doble, 1.05, "fermentador", medida(20));
  assert.equal(h.empezarCoccion(doble, 1.05), true);
  h.anotarMedicion(doble, 1.05, "fermentador", medida(18));
  const [una, otra] = hoyMismo();
  assert.deepEqual([una.fermentador!.litros, otra.fermentador!.litros], [20, 18]);
  assert.notEqual(una.id, otra.id);
  for (const { id, fecha } of [una, otra]) assert.ok(!id.includes("doble") && !id.includes(fecha) && id.length <= 100, id);
});

test("queda creada aunque no tenga mediciones, y guardada en el navegador", () => {
  h.empezarCoccion(doble, 1.05);
  assert.equal(hoyMismo().length, 3);
  assert.deepEqual([actual().prehervor, actual().apagar, actual().fermentador], [undefined, undefined, undefined]);
  assert.ok(JSON.parse(datos.get(CLAVE)!).some((c: { id: string }) => c.id === actual().id));
});

test("corregir la otra, o borrarla y deshacer, no cambia cuál es la actual", () => {
  const [primera] = hoyMismo();
  const laDeAhora = actual().id;
  h.anotarMedicion(doble, 1.05, "fermentador", medida(21), primera.id);
  assert.equal(actual().id, laDeAhora);
  assert.equal(hoyMismo()[0].fermentador!.litros, 21);
  const corregida = hoyMismo()[0];
  h.borrarCoccion(corregida.id);
  h.restaurarCoccion(corregida);
  assert.equal(actual().id, laDeAhora);
  assert.deepEqual(hoyMismo().map((c) => c.id)[0], primera.id);
});

test("sin decir cuál, se anota en la actual", () => {
  const laDeAhora = actual().id;
  h.anotarMedicion(doble, 1.05, "apagar", medida(19));
  assert.equal(actual().id, laDeAhora);
  assert.equal(actual().apagar!.litros, 19);
});

test("quitar la última medición de una, habiendo otras hoy, no la borra", () => {
  const laDeAhora = actual().id;
  h.anotarMedicion(doble, 1.05, "apagar", null);
  assert.equal(actual().id, laDeAhora);
  assert.equal(hoyMismo().length, 3);
});

test("una guardada hoy con el id de antes es la actual, y se corrige sin convertirla", () => {
  const vieja: RecetaCervecera = { ...doble, id: "vieja" };
  const fecha = actual().fecha;
  h.restaurarCoccion({ ...actual(), id: `vieja|${fecha}`, recetaId: "vieja", empezada: undefined });
  h.anotarMedicion(vieja, 1.05, "fermentador", medida(17));
  const suyas = h.coccionesDeHoy(h.obtenerCocciones(), "vieja");
  assert.deepEqual(suyas.map((c) => [c.id, c.fermentador!.litros]), [[`vieja|${fecha}`, 17]]);
  h.empezarCoccion(vieja, 1.05);
  assert.equal(h.coccionesDeHoy(h.obtenerCocciones(), "vieja").at(-1)!.id !== `vieja|${fecha}`, true);
});

test("las de otro día no son de hoy", () => {
  h.restaurarCoccion({ ...actual(), id: "ayer", fecha: "2026-01-01" });
  assert.ok(!hoyMismo().some((c) => c.id === "ayer"));
});

test("cambiar de cocción deja los campos en blanco; crear la primera no", () => {
  assert.equal(h.turnoDeCampos({ id: undefined, turno: 3 }, "a").turno, 3);
  assert.equal(h.turnoDeCampos({ id: "a", turno: 3 }, "b").turno, 4);
  assert.equal(h.turnoDeCampos({ id: "a", turno: 3 }, undefined).turno, 4);
  assert.deepEqual(h.turnoDeCampos({ id: "a", turno: 3 }, "a"), { id: "a", turno: 3 });
});

test("«Deshacer» vuelve a traer a los campos lo guardado, y crear la primera no borra lo escrito", () => {
  const sola: RecetaCervecera = { ...doble, id: "sola" };
  const guardada = () => h.coccionesDeHoy(h.obtenerCocciones(), "sola").at(-1);
  // «Al apagar» se mide en caliente por defecto; el fermentador, en frío.
  const leer = (campos: ReturnType<typeof h.camposDe>, punto: "apagar" | "fermentador") =>
    h.releerCampos(campos, guardada()?.[punto], punto === "apagar");
  let fermentador = h.camposDe(undefined, false);
  // Escrito en «Al apagar», todavía sin anotar.
  const apagar = { ...h.camposDe(undefined, true), litros: 22 };
  h.anotarMedicion(sola, 1.05, "fermentador", medida(20));
  fermentador = leer(fermentador, "fermentador");
  assert.deepEqual([fermentador.litros, fermentador.densidad], [20, 1.05]);
  assert.equal(leer(apagar, "apagar"), apagar);
  const borrada = guardada()!;
  h.borrarCoccion(borrada.id);
  fermentador = leer(fermentador, "fermentador");
  assert.deepEqual([fermentador.litros, fermentador.densidad, fermentador.caliente], [null, null, false]);
  h.restaurarCoccion(borrada);
  fermentador = leer(fermentador, "fermentador");
  assert.deepEqual([fermentador.litros, fermentador.densidad], [20, 1.05]);
});

test("«Anotar» y «Quitar» van a la cocción que se está viendo, no a la actual", () => {
  const dos: RecetaCervecera = { ...doble, id: "vista" };
  const suyas = () => h.coccionesDeHoy(h.obtenerCocciones(), "vista");
  const litros = () => suyas().map((c) => c.fermentador?.litros ?? null);
  h.anotarEnCoccion(dos, 1.05, "fermentador", undefined, medida(20));
  h.empezarCoccion(dos, 1.05);
  h.anotarEnCoccion(dos, 1.05, "fermentador", suyas()[1], medida(18));
  assert.equal(h.anotarEnCoccion(dos, 1.05, "fermentador", suyas()[0], medida(21)), true);
  assert.deepEqual(litros(), [21, 18]);
  h.anotarEnCoccion(dos, 1.05, "fermentador", suyas()[0], null);
  assert.deepEqual(litros(), [null, 18]);
});

test("lo que no se pudo guardar deja de avisarse cuando un guardado posterior sale bien", () => {
  const otra: RecetaCervecera = { ...doble, id: "llena" };
  h.anotarMedicion(otra, 1.05, "fermentador", medida(20));
  const antes = h.vecesGuardado();
  lleno = true;
  assert.equal(h.empezarCoccion(otra, 1.05), false);
  // Un fallo no cuenta: el aviso de ese momento sigue vigente.
  assert.equal(h.vecesGuardado(), antes);
  lleno = false;
  // Se corrige otra: la lista entera queda guardada, también la que había fallado.
  h.anotarMedicion(otra, 1.05, "fermentador", medida(21), h.coccionesDeHoy(h.obtenerCocciones(), "llena")[0].id);
  assert.equal(h.vecesGuardado(), antes + 1);
  assert.equal(JSON.parse(datos.get(CLAVE)!).filter((c: { recetaId: string }) => c.recetaId === "llena").length, 2);
});

test("dos del mismo día y receta llevan número, también las de otro día", () => {
  const base = h.coccionesDeHoy(h.obtenerCocciones(), "llena")[0];
  const de = (id: string, fecha: string, empezada: number, recetaId = "r") => ({ ...base, id, fecha, empezada, recetaId });
  const lista = [de("b", "2026-01-02", 2), de("a", "2026-01-02", 1), de("sola", "2026-01-03", 3), de("ajena", "2026-01-02", 4, "s")];
  assert.deepEqual(lista.map((c) => h.numeroEnSuDia(lista, c)), [2, 1, null, null]);
});

test("deshacer no pisa la cocción que ya volvió y se corrigió", () => {
  const otra: RecetaCervecera = { ...doble, id: "vuelve" };
  h.anotarMedicion(otra, 1.05, "fermentador", medida(20));
  const [vieja] = h.coccionesDeHoy(h.obtenerCocciones(), "vuelve");
  h.borrarCoccion(vieja.id);
  lleno = true;
  assert.equal(h.restaurarCoccion(vieja), false);
  lleno = false;
  h.anotarMedicion(otra, 1.05, "fermentador", medida(21), vieja.id);
  assert.equal(h.restaurarCoccion(vieja), true);
  const suyas = h.coccionesDeHoy(h.obtenerCocciones(), "vuelve");
  assert.deepEqual(suyas.map((c) => c.fermentador?.litros), [21]);
});
