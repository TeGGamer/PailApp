import assert from "node:assert/strict";
import { test } from "node:test";
import {
  borrarInsumoPropio, guardarInsumoPropio, leerCola, leerInsumosPropios,
  operacionesPendientes, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { CLAVES_LOCALES, LIMITES_TEXTO } from "../lib/db/tipos-bd";

function contexto(): ContextoLocal {
  const mapa = new Map<string, string>();
  return {
    cerveceria: { id: "", localId: "planta-a", moneda: "COP" },
    almacen: {
      getItem: (k) => mapa.get(k) ?? null,
      setItem: (k, v) => mapa.set(k, v),
      removeItem: (k) => mapa.delete(k),
    },
  };
}

const ingrediente = {
  nombre: "Maní", tipo: "libre", fabricante: null, notas: "", parametros: {},
  costoUnitario: "250.50", unidadCosto: "g", moneda: "COP",
  alergenos: { estado: "con_alergenos", codigos: ["mani"], detalleOtros: null },
} as const;

test("repetir una operación no duplica ni restaura una versión pasada, la baja es lógica", () => {
  const ctx = contexto();
  const r = guardarInsumoPropio(ctx, ingrediente, "alta");
  assert.equal(r.id, "");
  assert.equal(r.breweryId, "planta-a");
  assert.equal(guardarInsumoPropio(ctx, ingrediente, "alta").localId, r.localId);
  guardarInsumoPropio(ctx, { ...ingrediente, nombre: "x".repeat(200) }, "editar", r.localId);
  guardarInsumoPropio(ctx, ingrediente, "alta");
  assert.equal(leerInsumosPropios(ctx)[0].nombre.length, LIMITES_TEXTO.nombreInsumo);
  borrarInsumoPropio(ctx, r.localId, "baja");
  assert.deepEqual(leerInsumosPropios(ctx), []);
  assert.ok(leerInsumosPropios(ctx, true)[0].deletedAt);
  assert.equal(leerCola(ctx).length, 3);
});

test("la cervecería activa filtra registros y cola, nunca reasigna una operación", () => {
  const a = contexto();
  const b = { ...a, cerveceria: { ...a.cerveceria, id: "planta-b", localId: "local-b" } };
  const r = guardarInsumoPropio(a, ingrediente, "op");
  assert.throws(() => guardarInsumoPropio(b, ingrediente, "op"));
  assert.throws(() => borrarInsumoPropio(b, r.localId));
  assert.deepEqual(leerInsumosPropios(b), []);
  assert.deepEqual(leerCola(b), []);
  assert.equal(leerCola(a)[0].breweryId, "planta-a");
});

test("un error se reintenta y una rechazada queda visible con cero reintentos", () => {
  const ctx = contexto();
  guardarInsumoPropio(ctx, ingrediente, "op");
  registrarResultado(ctx, "op", { estado: "error", mensaje: "sin red" });
  assert.equal(operacionesPendientes(ctx).length, 1);
  registrarResultado(ctx, "op", { estado: "rechazada", motivo: "sin_permiso", mensaje: "sin acceso" });
  assert.equal(registrarResultado(ctx, "op", { estado: "pendiente" }), false);
  assert.equal(operacionesPendientes(ctx).length, 0);
  assert.equal(leerCola(ctx)[0].sincronizacion.estado, "rechazada");
  assert.equal(leerCola(ctx)[0].intentos, 2);
});

test("otros exige detalle y un fallo de cola no deja un alta sin operación", () => {
  const ctx = contexto();
  assert.throws(() => guardarInsumoPropio(ctx, {
    ...ingrediente, alergenos: { ...ingrediente.alergenos, codigos: ["otros"] },
  }), /detalle/);
  const guardar = ctx.almacen.setItem;
  ctx.almacen.setItem = (k, v) => {
    if (k === CLAVES_LOCALES.cola) throw new Error("Sin espacio");
    guardar(k, v);
  };
  assert.throws(() => guardarInsumoPropio(ctx, ingrediente), /Sin espacio/);
  assert.deepEqual(leerInsumosPropios(ctx), []);
  assert.deepEqual(leerCola(ctx), []);
});
