/**
 * Cervecerías del equipo (specs/ola2-indexeddb.md, parte B, commit 2).
 * Correr con: npx tsx --test pruebas/almacen-cerveceria.test.ts
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { asegurarSinCuenta, leerCerveceriaVisible, nuevaSinCuenta } from "../lib/almacen-cerveceria";
import { adoptarIdCerveceria, guardarInsumoPropio, leerCola, type ContextoLocal } from "../lib/almacen-insumos-propios";
import { crearBaseLocal, type BaseLocal } from "../lib/db/base-local";
import { CLAVE_AJUSTES, CLAVE_SIN_CUENTA } from "../lib/db/tipos-bd";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";
import { FabricaFalsa } from "./idb-falso";

const activar = (base: BaseEnMemoria, activa: string | null) =>
  base.ejecutar(["ajustes"], "readwrite", () =>
    [{ tabla: "ajustes", poner: { clave: CLAVE_AJUSTES, activa, saliendo: false, noSonDe: {} } }]);
const cuenta = { ...nuevaSinCuenta("MXN"), clave: "c-1", id: "c-1", localId: "c-1", usuarioId: "u", correo: "a@b.co" };
const poner = (base: BaseLocal, fila: object) =>
  base.ejecutar(["cervecerias"], "readwrite", () => [{ tabla: "cervecerias", poner: fila }]);

beforeEach(() => {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new FabricaFalsa() });
});

test("sin nada guardado no hay cervecería visible; la «sin cuenta» se crea una sola vez", async () => {
  const base = baseEnMemoria();
  assert.equal(await leerCerveceriaVisible(base), null);
  const [a, b] = await Promise.all([asegurarSinCuenta(base, "COP"), asegurarSinCuenta(base, "MXN")]);
  assert.deepEqual(a, b);
  assert.deepEqual([a.clave, a.id, a.localId, a.moneda, a.marca, a.epoca, a.completa],
    [CLAVE_SIN_CUENTA, "", CLAVE_SIN_CUENTA, "COP", 0, null, false]);
  assert.equal(base.filas("cervecerias").length, 1);
  assert.deepEqual(await leerCerveceriaVisible(base), a);
});

test("con una activa se ve esa y no la «sin cuenta»; si falta su fila, ninguna", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  await activar(base, "c-1");
  assert.equal(await leerCerveceriaVisible(base), null);
  await poner(base, cuenta);
  assert.deepEqual(await leerCerveceriaVisible(base), cuenta);
  await activar(base, null);
  assert.equal((await leerCerveceriaVisible(base))!.id, "");
});

test("el adaptador real crea las cinco tablas y guarda por clave", async () => {
  const base = crearBaseLocal("prueba");
  await poner(base, cuenta);
  await asegurarSinCuenta(base, "COP");
  await base.ejecutar(["ajustes"], "readwrite", () =>
    [{ tabla: "ajustes", poner: { clave: CLAVE_AJUSTES, activa: "c-1", saliendo: false, noSonDe: {} } }]);
  assert.deepEqual(await leerCerveceriaVisible(base), cuenta);
});

test("adoptar el id de la cervecería no toca cervecerías ni ajustes", async () => {
  const ctx: ContextoLocal & { base: BaseEnMemoria } =
    { cerveceria: { id: "", localId: "planta", moneda: "COP" }, base: baseEnMemoria() };
  await guardarInsumoPropio(ctx, { nombre: "Cacao", tipo: "libre", fabricante: null, notas: "", parametros: {},
    costoUnitario: null, unidadCosto: "kg", moneda: "COP" }, "i");
  const fila = { ...nuevaSinCuenta("COP"), breweryId: "planta" };
  await poner(ctx.base, fila);
  const conId = { ...ctx, cerveceria: { ...ctx.cerveceria, id: "nuevo" } };
  await adoptarIdCerveceria(conId);
  assert.equal((await leerCola(conId))[0].breweryId, "nuevo");
  assert.deepEqual(ctx.base.filas("cervecerias"), [fila]);
});
