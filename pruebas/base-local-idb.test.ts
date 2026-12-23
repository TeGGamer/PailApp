/**
 * El adaptador real de IndexedDB (crearBaseLocal) sobre una base de mentira (pruebas/idb-falso.ts).
 * Cubre lo que un navegador no deja provocar a voluntad: falta de espacio al confirmar y cierres
 * forzados. Correr con: npx tsx --test pruebas/base-local-idb.test.ts
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { cambiarBache, leerBaches, registrarBache, type EntradaBache } from "../lib/almacen-baches";
import { nuevaSinCuenta } from "../lib/almacen-cerveceria";
import { guardarInsumoPropio, leerCola, leerInsumosPropios } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { crearBaseLocal, transaccion } from "../lib/db/base-local";
import { FabricaFalsa, tarea } from "./idb-falso";

const NOMBRE = "prueba";
let fabrica: FabricaFalsa;
beforeEach(async () => {
  fabrica = new FabricaFalsa();
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: fabrica });
  // La fila «sin cuenta», como la deja la app antes de escribir. Los contadores vuelven a cero.
  const previa = crearBaseLocal(NOMBRE);
  await previa.ejecutar(["cervecerias"], "readwrite", () =>
    [{ tabla: "cervecerias", poner: { ...nuevaSinCuenta("COP"), localId: "planta-a" } }]);
  await previa.cerrar();
  fabrica.aperturas = 0;
  fabrica.transacciones = [];
});

const contexto = () => ({
  cerveceria: { id: "", localId: "planta-a", moneda: "COP" as const }, base: crearBaseLocal(NOMBRE),
});
const entrada: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia", volumenFinalLitros: 110 },
  fechaCoccion: "2026-12-31",
  metricas: { og: 1.054, fg: 1.01, ibuRealAltura: 25, srm: 12 },
};
const insumo = {
  nombre: "Cacao", tipo: "libre", fabricante: null, notas: "", parametros: {},
  costoUnitario: "30000", unidadCosto: "kg", moneda: "COP",
} as const;
const filas = () => [fabrica.filas(NOMBRE, "baches"), fabrica.filas(NOMBRE, "cola")];
const vueltas = async (n = 30) => {
  for (let i = 0; i < n; i++) await tarea();
};

test("abre una sola conexión y escribe con durabilidad estricta", async () => {
  const ctx = contexto();
  await Promise.all([leerCola(ctx), leerBaches(ctx), guardarInsumoPropio(ctx, insumo, "i")]);
  assert.equal(fabrica.aperturas, 1);
  assert.deepEqual(fabrica.transacciones.filter((t) => t.modo === "readwrite").map((t) => t.durability), ["strict"]);
});

test("falta de espacio al confirmar: sin_espacio, nada guardado y después se puede seguir", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "i");
  fabrica.fallaConfirmar = "QuotaExceededError";
  await assert.rejects(registrarBache(ctx, entrada, "a"), { name: "ErrorAlmacenLocal", motivo: "sin_espacio" });
  assert.deepEqual(filas(), [0, 1]);
  fabrica.fallaConfirmar = null;
  await registrarBache(ctx, entrada, "a");
  assert.deepEqual(filas(), [1, 2]);
});

test("un put que falla tarde, en la cola: tampoco queda el bache", async () => {
  const ctx = contexto();
  fabrica.fallaPut = (tabla) => (tabla === "cola" ? "QuotaExceededError" : null);
  await assert.rejects(registrarBache(ctx, entrada, "a"), { motivo: "sin_espacio" });
  assert.deepEqual(filas(), [0, 0]);
});

test("la promesa termina con complete, no con el último put", async () => {
  const ctx = contexto();
  let confirmado = false;
  await guardarInsumoPropio(ctx, insumo, "i");
  fabrica.antesDeConfirmar = async () => {
    await vueltas();
    confirmado = true;
  };
  await registrarBache(ctx, entrada, "a");
  assert.equal(confirmado, true);
});

test("si la función falla, sale su error, no se guarda nada y la base sigue viva", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "i");
  await assert.rejects(transaccion(ctx.base, ["insumos"], "readwrite", (f) => {
    f.insumos.length = 0;
    throw new RangeError("propio");
  }), RangeError);
  // Un cambio que la base no puede copiar falla a mitad de los put: el anterior se deshace.
  await assert.rejects(transaccion(ctx.base, ["insumos"], "readwrite", (f) => {
    f.insumos.push({ breweryId: "b", localId: "z" }, { breweryId: "b", localId: "y", f: () => 1 });
  }), { name: "ErrorAlmacenLocal", motivo: "otro" });
  assert.equal((await leerInsumosPropios(ctx)).length, 1);
});

test("abrir: cada error con su motivo, y ninguno queda guardado", async () => {
  const ctx = contexto();
  const casos = [
    ["SecurityError", "no_disponible"], ["InvalidStateError", "no_disponible"],
    ["QuotaExceededError", "sin_espacio"], ["VersionError", "otro"], ["UnknownError", "otro"],
  ];
  for (const [error, motivo] of casos) {
    fabrica.fallaAbrir = error;
    await assert.rejects(leerCola(ctx), { motivo }, error);
  }
  fabrica.fallaAbrir = null;
  assert.deepEqual(await leerCola(ctx), []);
});

test("cierre forzado a mitad: nada a medias y el reintento inmediato reabre", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "i");
  fabrica.antesDeConfirmar = () => {
    fabrica.antesDeConfirmar = null;
    fabrica.conexion(NOMBRE).cerrarALaFuerza();
  };
  await assert.rejects(registrarBache(ctx, entrada, "a"), { name: "ErrorAlmacenLocal", motivo: "otro" });
  assert.deepEqual(filas(), [0, 1]);
  // El aviso `close` todavía no llegó: la conexión guardada ya no sirve.
  await registrarBache(ctx, entrada, "a");
  assert.deepEqual(filas(), [1, 2]);
  assert.equal(fabrica.aperturas, 2);
});

test("cierre forzado: la conexión nueva no la borra el aviso tardío de la vieja", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "i");
  const vieja = fabrica.conexion(NOMBRE);
  vieja.cerrarALaFuerza();
  await leerCola(ctx);
  vieja.onclose?.();
  vieja.onversionchange?.();
  await leerCola(ctx);
  assert.equal(fabrica.aperturas, 2);
});

test("si la conexión nueva tampoco sirve, sale el error: se reabre una sola vez", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "i");
  fabrica.fallaTransaccion = "InvalidStateError";
  await assert.rejects(leerCola(ctx), { motivo: "no_disponible" });
  assert.equal(fabrica.aperturas, 2);
  // Otro error no es una conexión cerrada: no se reabre.
  fabrica.fallaTransaccion = "UnknownError";
  await assert.rejects(leerCola(ctx), { motivo: "otro" });
  assert.equal(fabrica.aperturas, 2);
});

test("versionchange a mitad: lo que estaba en curso termina y lo siguiente reabre", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "i");
  fabrica.antesDeConfirmar = () => {
    fabrica.antesDeConfirmar = null;
    fabrica.conexion(NOMBRE).onversionchange?.();
  };
  await registrarBache(ctx, entrada, "a");
  assert.equal((await leerBaches(ctx)).length, 1);
  assert.equal(fabrica.aperturas, 2);

  let borrada = false;
  const pedido = fabrica.deleteDatabase(NOMBRE);
  pedido.onblocked = () => assert.fail("la conexión no se cerró");
  pedido.onsuccess = () => { borrada = true; };
  await vueltas();
  assert.equal(borrada, true);
  assert.deepEqual(await leerBaches(ctx), []);
});

test("dos pestañas, cada una con su conexión: las dos ediciones quedan", async () => {
  const a = contexto(), b = contexto();
  const bache = await registrarBache(a, entrada, "alta");
  await Promise.all([
    cambiarBache(a, bache.localId, { notasCata: "Seca" }, "c1"),
    cambiarBache(b, bache.localId, { notasProceso: "Lenta" }, "c2"),
  ]);
  const [guardado] = await leerBaches(a);
  assert.deepEqual([guardado.notasCata, guardado.notasProceso], ["Seca", "Lenta"]);
});

test("persist se pide una vez, en la primera escritura", async () => {
  let veces = 0;
  const antes = Object.getOwnPropertyDescriptor(globalThis, "navigator")!;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true, value: { storage: { persist: async () => { veces++; return true; } } },
  });
  try {
    const ctx = contexto();
    await leerCola(ctx);
    assert.equal(veces, 0);
    assert.equal(ctx.base.persistencia(), null);
    await guardarInsumoPropio(ctx, insumo, "i");
    await guardarInsumoPropio(ctx, insumo, "j");
    assert.equal(veces, 1);
    assert.equal(await ctx.base.persistencia(), true);
  } finally {
    Object.defineProperty(globalThis, "navigator", antes);
  }
});

/* ───────── Reglas del simulador que la parte B necesita (revisiones/ola2-almacen-cierre-lupa.md) ───────── */

const fila = (operacionId: string, extra: object = {}) =>
  ({ tabla: "cola" as const, poner: { operacionId, breweryId: "planta-a", ...extra } });

test("la cola no acepta dos filas con el mismo operacionId: el índice se pide único", async () => {
  const { base } = contexto();
  await base.ejecutar(["cola"], "readwrite", () => [fila("z")]);
  await assert.rejects(base.ejecutar(["cola"], "readwrite", () => [fila("z")]));
  assert.equal(fabrica.filas(NOMBRE, "cola"), 1);
});

test("simulador: un número null no es una clave válida", async () => {
  const { base } = contexto();
  await assert.rejects(base.ejecutar(["cola"], "readwrite", () => [fila("z", { numero: null })]));
  assert.equal(fabrica.filas(NOMBRE, "cola"), 0);
});

test("simulador: borrar la base espera a cada conexión por sus propias transacciones", async () => {
  const a = contexto();
  const b = contexto();
  await guardarInsumoPropio(a, insumo, "a");
  await leerCola(b);
  const escribiendo = guardarInsumoPropio(b, insumo, "b");
  await null;
  await null;
  let fin = false;
  fabrica.deleteDatabase(NOMBRE).onsuccess = () => { fin = true; };
  await escribiendo;
  await vueltas(200);
  assert.equal(fin, true);
});

test("simulador: el cierre forzado de una conexión no aborta a la otra", async () => {
  const a = contexto();
  const b = contexto();
  await guardarInsumoPropio(a, insumo, "a");
  const deA = fabrica.conexion(NOMBRE);
  await leerCola(b);
  fabrica.antesDeConfirmar = () => {
    fabrica.antesDeConfirmar = null;
    deA.cerrarALaFuerza();
  };
  await guardarInsumoPropio(b, insumo, "b");
  assert.equal(fabrica.filas(NOMBRE, "insumos"), 2);
});
