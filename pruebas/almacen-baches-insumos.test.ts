import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adoptarIdCerveceria, borrarInsumoPropio, guardarInsumoPropio, leerCola, leerInsumosPropios,
  operacionesPendientes, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { CLAVES_LOCALES, LIMITES_TEXTO } from "../lib/db/tipos-bd";

import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  borrarBache, buscarBachesParecidos, cambiarBache, leerBaches, PosibleDuplicado,
  registrarBache, type EntradaBache,
} from "../lib/almacen-baches";
import type { ParamsRegistrarBache } from "../lib/db/tipos-bd";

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

const base: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], volumenFinalLitros: 110 },
  fechaCoccion: "2026-12-31",
  metricas: { og: 1.054, fg: 1.01, ibuRealAltura: 25, srm: 12 },
};
const libre = {
  id: "linea", nombre: "Texto viejo", insumoPropioLocalId: null, cantidad: 5, unidad: "kg",
  etapa: "maduracion", diaRelativo: 12, nota: "Tostado",
} as const;

test("una línea libre exige una referencia propia y de su cervecería", () => {
  const ctx = contexto();
  const otro = guardarInsumoPropio(ctx, ingrediente);
  const b = { ...ctx, cerveceria: { ...ctx.cerveceria, localId: "b" } };
  for (const insumoPropioLocalId of [null, otro.localId]) {
    assert.throws(() => registrarBache(b, {
      ...base, receta: { ...base.receta, ingredientesLibres: [{ ...libre, insumoPropioLocalId }] },
    }), /insumo propio/);
  }
  assert.deepEqual(leerCola(b), []);
});

test("registrar_bache copia la línea, sus alérgenos y los identificadores locales una sola vez", () => {
  const ctx = contexto();
  const propio = guardarInsumoPropio(ctx, ingrediente);
  const receta = { ...base.receta, levaduraId: "propia",
    levaduraPropia: { nombre: "Casa", familia: "ale" as const, atenuacionPct: 80, tempMinC: 18, tempMaxC: 21 },
    ingredientesLibres: [{ ...libre, insumoPropioLocalId: propio.localId }],
  };
  const entrada = { ...base, receta };
  const bache = registrarBache(ctx, entrada, "registro");
  assert.equal(registrarBache(ctx, entrada, "registro").localId, bache.localId);
  assert.equal(leerBaches(ctx).length, 1);
  assert.equal(bache.numeroBache, null);
  assert.equal(bache.id, "");
  const payload = leerCola(ctx)[1].payload as ParamsRegistrarBache;
  assert.equal(payload.bache.recipeLocalId, receta.id);
  assert.equal(payload.bache.costoCompleto, false);
  assert.ok(payload.insumos.some((i) => i.tipo === "fermentable"));
  assert.ok(payload.insumos.some((i) => i.tipo === "lupulo"));
  assert.equal(payload.insumos.find((i) => i.nombre === "Casa")?.alergenos.estado, "sin_revisar");
  guardarInsumoPropio(ctx, { ...ingrediente, nombre: "Otro" }, "editar", propio.localId);
  borrarInsumoPropio(ctx, propio.localId);
  const linea = leerBaches(ctx)[0].insumos.find((i) => i.tipo === "libre")!;
  assert.equal(linea.nombre, "Maní");
  assert.equal(linea.unidad, "g");
  assert.equal(linea.costoUnitario, "250.50");
  assert.deepEqual(linea.alergenos, ingrediente.alergenos);
  assert.equal(linea.customIngredientLocalId, propio.localId);
  assert.deepEqual(payload.insumos.find((i) => i.tipo === "libre"), linea);
});

test("parecidos incluye un día y 10 %, con numeración anual provisional y bajas lógicas", () => {
  const ctx = contexto();
  const a = registrarBache(ctx, base);
  const datos = { recipeLocalId: base.receta.id, nombreReceta: base.receta.nombre,
    fechaCoccion: "2027-01-01", litrosPlanMl: 100000 };
  assert.equal(buscarBachesParecidos(ctx, datos).length, 1);
  assert.equal(buscarBachesParecidos(ctx, { ...datos, litrosPlanMl: 99999 }).length, 0);
  assert.equal(buscarBachesParecidos(ctx, { ...datos, fechaCoccion: "2027-01-02" }).length, 0);
  assert.throws(() => registrarBache(ctx, base), PosibleDuplicado);
  const b = registrarBache(ctx, { ...base, confirmadoDistinto: true });
  assert.equal(b.numeroProvisional, "2026-#2");
  assert.equal(registrarBache(ctx, { ...base, fechaCoccion: "2027-01-02" }).numeroProvisional, "2027-#1");
  cambiarBache(ctx, a.localId, { notasCata: "Seca" });
  borrarBache(ctx, a.localId);
  assert.equal(leerBaches(ctx).length, 2);
  assert.equal(leerBaches(ctx, true).find((x) => x.localId === a.localId)?.notasCata, "Seca");
  assert.ok(Object.values(CLAVES_LOCALES).every((k) => k.startsWith("taphaus_bitacora_")));
});

test("recibir el id del servidor conserva la vista y adoptar dos veces no duplica ni cambia operaciones", () => {
  const local = contexto();
  const propio = guardarInsumoPropio(local, ingrediente, "alta");
  registrarBache(local, base, "bache");
  const otro = { ...local, cerveceria: { ...local.cerveceria, localId: "local-b" } };
  guardarInsumoPropio(otro, ingrediente, "otra");
  const remoto = { ...local, cerveceria: { ...local.cerveceria, id: "servidor-a" } };
  assert.equal(leerInsumosPropios(remoto)[0].localId, propio.localId);
  assert.equal(leerBaches(remoto).length, 1);
  assert.equal(guardarInsumoPropio(remoto, ingrediente, "alta").localId, propio.localId);
  assert.deepEqual(operacionesPendientes(remoto).map((o) => o.operacionId), ["alta", "bache"]);
  adoptarIdCerveceria(remoto);
  adoptarIdCerveceria(remoto);
  assert.equal(leerInsumosPropios(remoto)[0].breweryId, "servidor-a");
  assert.equal(leerBaches(remoto)[0].breweryId, "servidor-a");
  const cola = operacionesPendientes(remoto);
  assert.deepEqual(cola.map((o) => o.operacionId), ["alta", "bache"]);
  for (const op of cola) {
    assert.equal(op.breweryId, "servidor-a");
    assert.equal((op.payload as { breweryId: string }).breweryId, "servidor-a");
  }
  assert.equal(leerCola(otro)[0].breweryId, "local-b");
});
