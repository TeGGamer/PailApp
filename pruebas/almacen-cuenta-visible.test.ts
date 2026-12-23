/**
 * Contrato §1.9: toda escritura comprueba la cuenta visible dentro de su transacción, así una
 * pestaña vieja no guarda en la cervecería equivocada (contrato §7, 11).
 * Correr con: npx tsx --test pruebas/almacen-cuenta-visible.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  borrarBache, cambiarBache, confirmarBacheDistinto, enlazarBacheExistente, registrarBache, type EntradaBache,
} from "../lib/almacen-baches";
import { asegurarSinCuenta, CambioDeCuenta, nuevaSinCuenta } from "../lib/almacen-cerveceria";
import {
  borrarInsumoPropio, guardarInsumoPropio, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { CLAVE_AJUSTES } from "../lib/db/tipos-bd";
import { borrarTodoLocal } from "../lib/respaldo-local";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";

const activar = (base: BaseEnMemoria, activa: string | null) => base.ejecutar(["ajustes"], "readwrite", () =>
  [{ tabla: "ajustes", poner: { clave: CLAVE_AJUSTES, activa, saliendo: false, noSonDe: {} } }]);
const sinCuenta = (base: BaseEnMemoria): ContextoLocal =>
  ({ base, cerveceria: { id: "", localId: "sin-cuenta", moneda: "COP" } });
const deCuenta = (base: BaseEnMemoria, id = "c-1"): ContextoLocal =>
  ({ base, cerveceria: { id, localId: id, moneda: "COP" } });

const entrada = (fechaCoccion = "2026-12-01"): EntradaBache => ({
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia" }, fechaCoccion, metricas: { og: 1.05, fg: 1.01, ibuRealAltura: 25, srm: 12 },
});
const cacao = {
  nombre: "Cacao", tipo: "libre" as const, fabricante: null, notas: "", parametros: {},
  costoUnitario: null, unidadCosto: "kg" as const, moneda: "COP" as const,
};
const foto = (base: BaseEnMemoria) =>
  JSON.stringify([base.filas("insumos"), base.filas("baches"), base.filas("cola")]);

/** Todas las escrituras de la pantalla, sobre registros que ya existen. */
async function todasFallan(ctx: ContextoLocal, bache: string, insumo: string, base: BaseEnMemoria) {
  const antes = foto(base);
  for (const escribir of [
    () => registrarBache(ctx, entrada("2026-12-20")),
    () => cambiarBache(ctx, bache, { notasCata: "vieja" }),
    () => borrarBache(ctx, bache),
    () => guardarInsumoPropio(ctx, cacao),
    () => guardarInsumoPropio(ctx, cacao, "op-n", insumo),
    () => borrarInsumoPropio(ctx, insumo),
  ]) {
    await assert.rejects(escribir, CambioDeCuenta);
  }
  assert.equal(foto(base), antes);
}

test("una pestaña «sin cuenta» no guarda con una cuenta ya abierta", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  const vieja = sinCuenta(base);
  const bache = await registrarBache(vieja, entrada());
  const insumo = await guardarInsumoPropio(vieja, cacao);
  await activar(base, "c-1");
  await todasFallan(vieja, bache.localId, insumo.localId, base);
});

test("una pestaña de la cuenta no guarda después de salir, ni con otra cuenta abierta", async () => {
  const base = baseEnMemoria();
  await activar(base, "c-1");
  const vieja = deCuenta(base);
  const bache = await registrarBache(vieja, entrada());
  const insumo = await guardarInsumoPropio(vieja, cacao);
  for (const activa of [null, "c-2"]) {
    await activar(base, activa);
    await todasFallan(vieja, bache.localId, insumo.localId, base);
  }
});

test("sin fila de ajustes (recién borrado todo) un contexto de cuenta no guarda", async () => {
  const base = baseEnMemoria();
  await assert.rejects(() => registrarBache(deCuenta(base), entrada()), CambioDeCuenta);
  await assert.rejects(() => guardarInsumoPropio(deCuenta(base), cacao), CambioDeCuenta);
  assert.equal(foto(base), "[[],[],[]]");
});

test("sin cuenta abierta, solo guarda la «sin cuenta» de este equipo", async () => {
  const base = baseEnMemoria();
  await base.ejecutar(["cervecerias"], "readwrite", () =>
    [{ tabla: "cervecerias", poner: nuevaSinCuenta("COP") }]);
  await assert.rejects(
    () => guardarInsumoPropio({ base, cerveceria: { id: "", localId: "otra", moneda: "COP" } }, cacao),
    CambioDeCuenta
  );
  await guardarInsumoPropio(sinCuenta(base), cacao);
  assert.equal(base.filas("insumos").length, 1);
});

test("sin cuenta y sin la fila «sin cuenta», como tras «Borrar todo», no guarda", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  const vieja = sinCuenta(base);
  await registrarBache(vieja, entrada());
  const vacio = { length: 0, key: () => null, removeItem() {} } as unknown as Storage;
  await borrarTodoLocal(base, vacio);
  await assert.rejects(() => registrarBache(vieja, entrada("2026-12-20")), CambioDeCuenta);
  await assert.rejects(() => guardarInsumoPropio(vieja, cacao), CambioDeCuenta);
  assert.equal(foto(base), "[[],[],[]]");
  // Al volver a cargar, la app la crea otra vez y se puede seguir.
  await asegurarSinCuenta(base, "COP");
  await registrarBache(vieja, entrada("2026-12-20"));
});

test("sin cuenta abierta, un contexto con id no guarda aunque apunte a la «sin cuenta»", async () => {
  const base = baseEnMemoria();
  await asegurarSinCuenta(base, "COP");
  await assert.rejects(
    () => guardarInsumoPropio({ base, cerveceria: { id: "c-1", localId: "sin-cuenta", moneda: "COP" } }, cacao),
    CambioDeCuenta
  );
});

test("las dos respuestas a un posible duplicado también lo comprueban", async () => {
  const base = baseEnMemoria();
  await activar(base, "c-1");
  const ctx = deCuenta(base);
  await registrarBache(ctx, entrada(), "alta");
  await registrarResultado(ctx, "alta", { estado: "posible_duplicado", candidatos: [{
    batchId: "s-1", numeroBache: 1, nombreReceta: "x", fechaCoccion: "2026-12-01",
    litrosLoteMl: null, creadoPorNombre: "y",
  }] });
  await activar(base, "c-2");
  const antes = foto(base);
  await assert.rejects(() => confirmarBacheDistinto(ctx, "alta"), CambioDeCuenta);
  await assert.rejects(() => enlazarBacheExistente(ctx, "alta", "s-1"), CambioDeCuenta);
  assert.equal(foto(base), antes);
});
