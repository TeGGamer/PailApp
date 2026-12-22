import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adoptarIdCerveceria, borrarInsumoPropio, guardarInsumoPropio, leerCola, leerInsumosPropios,
  operacionesPendientes, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { CLAVES_LOCALES, LIMITES_TEXTO } from "../lib/db/tipos-bd";

import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  borrarBache, buscarBachesParecidos, cambiarBache, confirmarBacheDistinto, enlazarBacheExistente, leerBaches,
  PosibleDuplicado, registrarBache, type EntradaBache,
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
  assert.equal(linea.unidad, "kg");
  assert.equal(linea.unidadCosto, "g");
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

const candidato = (batchId: string) => ({
  batchId, numeroBache: 7, nombreReceta: "La misma", fechaCoccion: "2026-12-31", litrosLoteMl: null,
  creadoPorNombre: "Otra persona",
});

/** Deja en la cola un alta a la que el servidor respondió «posible duplicado». */
function trabar(ctx: ContextoLocal, operacionId: string, ...ids: string[]) {
  const bache = registrarBache(ctx, { ...base, confirmadoDistinto: true }, operacionId);
  registrarResultado(ctx, operacionId, { estado: "posible_duplicado", candidatos: ids.map(candidato) });
  return bache;
}

const claves = (ctx: ContextoLocal) =>
  [CLAVES_LOCALES.baches, CLAVES_LOCALES.cola].map((k) => ctx.almacen.getItem(k));

const operacion = (ctx: ContextoLocal, id: string) => leerCola(ctx).find((o) => o.operacionId === id)!;

test("es otro reenvía con el mismo operacionId y suma los candidatos sin repetir", () => {
  const ctx = contexto();
  const previo = registrarBache(ctx, base, "primero");
  const bache = trabar(ctx, "alta", "s1", "s2", "s1");
  assert.deepEqual(bache.confirmadoDistintoDe, [previo.localId]);
  confirmarBacheDistinto(ctx, "alta");
  const op = operacion(ctx, "alta");
  assert.deepEqual(operacionesPendientes(ctx).map((o) => o.operacionId), ["primero", "alta"]);
  assert.equal(leerCola(ctx).length, 2);
  assert.equal(op.intentos, 1);
  const payload = op.payload as ParamsRegistrarBache;
  assert.equal(payload.operacionId, "alta");
  assert.equal(payload.confirmadoDistinto, true);
  assert.deepEqual(payload.bache.confirmadoDistintoDe, [previo.localId, "s1", "s2"]);
  const registro = leerBaches(ctx).find((b) => b.localId === bache.localId)!;
  assert.deepEqual(registro, { ...bache, confirmadoDistintoDe: [previo.localId, "s1", "s2"] });
  assert.throws(() => confirmarBacheDistinto(ctx, "alta"), /duplicado/);
});

test("es este no se reenvía, queda en la cola y conserva notas y mediciones", () => {
  const ctx = contexto();
  const bache = registrarBache(ctx, { ...base, notasProceso: "Hervor largo", notasCata: "Seca" }, "alta");
  registrarResultado(ctx, "alta", { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  enlazarBacheExistente(ctx, "alta", "s1");
  assert.deepEqual(operacionesPendientes(ctx), []);
  assert.equal(operacion(ctx, "alta").sincronizacion.estado, "sincronizado");
  assert.deepEqual(leerBaches(ctx), [{ ...bache, id: "s1" }]);
  assert.equal(registrarResultado(ctx, "alta", { estado: "pendiente" }), false);
  assert.throws(() => enlazarBacheExistente(ctx, "alta", "s1"), /duplicado/);
});

test("es este rechaza un batchId que no está entre los candidatos", () => {
  const ctx = contexto();
  trabar(ctx, "alta", "s1");
  const antes = claves(ctx);
  for (const batchId of ["ajeno", ""]) {
    assert.throws(() => enlazarBacheExistente(ctx, "alta", batchId), /candidatos/);
  }
  assert.deepEqual(claves(ctx), antes);
});

test("es este nunca apunta dos baches locales al mismo del servidor, tampoco uno dado de baja", () => {
  const ctx = contexto();
  const a = trabar(ctx, "a", "s1");
  enlazarBacheExistente(ctx, "a", "s1");
  trabar(ctx, "b", "s1");
  let antes = claves(ctx);
  assert.throws(() => enlazarBacheExistente(ctx, "b", "s1"), /otro bache/);
  assert.deepEqual(claves(ctx), antes);
  borrarBache(ctx, a.localId);
  antes = claves(ctx);
  assert.throws(() => enlazarBacheExistente(ctx, "b", "s1"), /otro bache/);
  assert.deepEqual(claves(ctx), antes);
});

test("es este no enlaza un registro dado de baja: la baja en cola no llega al bache ajeno", () => {
  const ctx = contexto();
  const bache = trabar(ctx, "alta", "s1");
  borrarBache(ctx, bache.localId, "baja");
  const antes = claves(ctx);
  assert.throws(() => enlazarBacheExistente(ctx, "alta", "s1"), /baja/);
  assert.deepEqual(claves(ctx), antes);
  assert.equal((operacion(ctx, "baja").payload as { id: string }).id, "");
  // «Es otro» sí vale: sube el alta y después su propia baja.
  confirmarBacheDistinto(ctx, "alta");
  assert.deepEqual(operacionesPendientes(ctx).map((o) => o.operacionId), ["alta", "baja"]);
  assert.ok(leerBaches(ctx, true)[0].deletedAt);
});

test("solo se resuelve una operación de bache en posible_duplicado y de esta cervecería", () => {
  const ctx = contexto();
  const b = { ...ctx, cerveceria: { ...ctx.cerveceria, localId: "local-b" } };
  const rechazada = { estado: "rechazada", motivo: "invalida", mensaje: "no" } as const;
  guardarInsumoPropio(ctx, ingrediente, "insumo");
  registrarResultado(ctx, "insumo", { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  registrarBache(ctx, base, "pendiente");
  registrarBache(ctx, { ...base, confirmadoDistinto: true }, "error");
  registrarResultado(ctx, "error", { estado: "error", mensaje: "sin red" });
  trabar(ctx, "rechazada", "s1");
  // Una respuesta tardía no la saca de posible_duplicado; se arma la rechazada desde la cola.
  assert.equal(registrarResultado(ctx, "rechazada", rechazada), false);
  const cola = JSON.parse(ctx.almacen.getItem(CLAVES_LOCALES.cola)!);
  cola.at(-1).sincronizacion = rechazada;
  ctx.almacen.setItem(CLAVES_LOCALES.cola, JSON.stringify(cola));
  trabar(ctx, "de-a", "s1");

  const antes = claves(ctx);
  for (const [quien, id] of [
    [ctx, "insumo"], [ctx, "pendiente"], [ctx, "error"], [ctx, "rechazada"], [ctx, "no-existe"], [b, "de-a"],
  ] as const) {
    assert.throws(() => confirmarBacheDistinto(quien, id), /duplicado/, `es otro ${id}`);
    assert.throws(() => enlazarBacheExistente(quien, id, "s1"), /duplicado/, `es este ${id}`);
  }
  assert.deepEqual(claves(ctx), antes);
});

test("es este pasa el id a los cambios posteriores del mismo bache, que siguen pendientes", () => {
  const ctx = contexto();
  const otro = registrarBache(ctx, base, "otro-alta");
  cambiarBache(ctx, otro.localId, { notasCata: "Otro" }, "otro-cambio");
  const bache = trabar(ctx, "alta", "s1");
  cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  cambiarBache(ctx, otro.localId, { notasCata: "Otro más" }, "otro-despues");
  enlazarBacheExistente(ctx, "alta", "s1");
  assert.equal((operacion(ctx, "otro-despues").payload as { id: string }).id, "");
  assert.equal((operacion(ctx, "cambio").payload as { id: string }).id, "s1");
  assert.equal(operacion(ctx, "cambio").sincronizacion.estado, "pendiente");
  assert.equal((operacion(ctx, "otro-cambio").payload as { id: string }).id, "");
  const registro = leerBaches(ctx).find((x) => x.localId === bache.localId)!;
  assert.equal(registro.id, "s1");
  assert.equal(registro.notasCata, "Seca");
});

test("si falla la segunda escritura, las dos claves quedan como estaban", () => {
  const ctx = contexto();
  trabar(ctx, "alta", "s1");
  const antes = claves(ctx);
  const guardar = ctx.almacen.setItem;
  ctx.almacen.setItem = (k, v) => {
    if (k === CLAVES_LOCALES.cola) throw new Error("Sin espacio");
    guardar(k, v);
  };
  assert.throws(() => confirmarBacheDistinto(ctx, "alta"), /Sin espacio/);
  assert.deepEqual(claves(ctx), antes);
  assert.throws(() => enlazarBacheExistente(ctx, "alta", "s1"), /Sin espacio/);
  assert.deepEqual(claves(ctx), antes);
});

test("cada línea dice en qué unidad está su costo, sin convertir cantidad ni precio", () => {
  const ctx = contexto();
  const porKg = guardarInsumoPropio(ctx, { ...ingrediente, costoUnitario: "30000", unidadCosto: "kg" });
  const sinCosto = guardarInsumoPropio(ctx, { ...ingrediente, nombre: "Flor", costoUnitario: null });
  const bache = registrarBache(ctx, { ...base, receta: {
    ...base.receta,
    lupulos: [{ ...base.receta.lupulos[0], gramos: 55, costoKgCop: 165000 }],
    ingredientesLibres: [
      { ...libre, insumoPropioLocalId: porKg.localId, cantidad: 40, unidad: "g" },
      { ...libre, id: "flor", insumoPropioLocalId: sinCosto.localId },
    ],
    adicionesHervor: [{ id: "a", nombre: "Irish moss", cantidad: 3, unidad: "g", minutos: 15 }],
  } });
  const linea = (tipo: string, nombre?: string) =>
    bache.insumos.find((i) => i.tipo === tipo && (!nombre || i.nombre === nombre))!;
  const par = ({ cantidad, unidad, costoUnitario, unidadCosto }: (typeof bache.insumos)[number]) =>
    [cantidad, unidad, costoUnitario, unidadCosto];
  assert.deepEqual(par(linea("lupulo")), [55, "g", "165000", "kg"]);
  assert.equal(linea("fermentable").unidadCosto, "kg");
  assert.equal(linea("levadura").unidadCosto, "sobre");
  // 40 g a precio por kg siguen siendo 40 g.
  assert.deepEqual(par(linea("libre", "Maní")), [40, "g", "30000", "kg"]);
  assert.equal(linea("libre", "Flor").unidad, "kg");
  assert.deepEqual(par(linea("libre", "Flor")).slice(2), [null, null]);
  assert.deepEqual(par(linea("adicion")).slice(2), [null, null]);
  for (const i of bache.insumos) assert.equal(i.costoUnitario === null, i.unidadCosto === null);
});

test("sin costo de levadura en otra moneda, tampoco hay unidad de costo", () => {
  const ctx = contexto();
  ctx.cerveceria.moneda = "USD";
  const levadura = registrarBache(ctx, base).insumos.find((i) => i.tipo === "levadura")!;
  assert.deepEqual([levadura.costoUnitario, levadura.unidadCosto], [null, null]);
});

test("una nota del bache de 20000 caracteres se guarda entera, en el alta y en el cambio", () => {
  const ctx = contexto();
  // Un emoji cuenta como un carácter, igual que en `recortar` y en el CHECK del SQL.
  const larga = "🍺".repeat(LIMITES_TEXTO.notasBache);
  const bache = registrarBache(ctx, { ...base, notasProceso: `  ${larga}  `, notasCata: larga });
  assert.equal(bache.notasProceso, larga);
  assert.equal(bache.notasCata, larga);
  const otra = "x".repeat(LIMITES_TEXTO.notasBache);
  const cambiado = cambiarBache(ctx, bache.localId, { notasProceso: otra, notasCata: `${otra}  ` });
  assert.equal(cambiado.notasProceso, otra);
  assert.equal(cambiado.notasCata, otra);
});

test("una nota de 20001 caracteres da error, dice cuál y no guarda nada", () => {
  const ctx = contexto();
  const larga = "x".repeat(LIMITES_TEXTO.notasBache + 1);
  for (const [campo, nombre] of [["notasProceso", /proceso.*20000/], ["notasCata", /cata.*20000/]] as const) {
    assert.throws(() => registrarBache(ctx, { ...base, [campo]: larga }), nombre);
  }
  assert.deepEqual(claves(ctx), [null, null]);
  const bache = registrarBache(ctx, base);
  const antes = claves(ctx);
  for (const [campo, nombre] of [["notasProceso", /proceso.*20000/], ["notasCata", /cata.*20000/]] as const) {
    assert.throws(() => cambiarBache(ctx, bache.localId, { [campo]: larga }), nombre);
  }
  assert.deepEqual(claves(ctx), antes);
});

/** Cambia a mano la cola o los baches: estados que solo produciría una sincronización futura. */
type Fila = { id: string; operacionId: string; payload: { id: string } };

function retocar(ctx: ContextoLocal, clave: "cola" | "baches", cambio: (filas: Fila[]) => void) {
  const filas: Fila[] = JSON.parse(ctx.almacen.getItem(CLAVES_LOCALES[clave])!);
  cambio(filas);
  ctx.almacen.setItem(CLAVES_LOCALES[clave], JSON.stringify(filas));
}

function rechazaLasDos(ctx: ContextoLocal, operacionId: string, batchId: string) {
  const antes = claves(ctx);
  assert.throws(() => confirmarBacheDistinto(ctx, operacionId), /alta/);
  assert.throws(() => enlazarBacheExistente(ctx, operacionId, batchId), /alta/);
  assert.deepEqual(claves(ctx), antes);
}

test("un cambio en posible_duplicado no se resuelve como si fuera el alta", () => {
  const ctx = contexto();
  const bache = registrarBache(ctx, base, "alta");
  cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  registrarResultado(ctx, "cambio", { estado: "posible_duplicado", candidatos: [candidato("s2")] });
  rechazaLasDos(ctx, "cambio", "s2");
});

test("después de enlazar, un cambio en posible_duplicado no mueve el bache a otro", () => {
  const ctx = contexto();
  const bache = trabar(ctx, "alta", "s1");
  enlazarBacheExistente(ctx, "alta", "s1");
  cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  registrarResultado(ctx, "cambio", { estado: "posible_duplicado", candidatos: [candidato("s2")] });
  rechazaLasDos(ctx, "cambio", "s2");
});

test("un alta cuyo registro ya tiene id del servidor no se vuelve a resolver", () => {
  const ctx = contexto();
  trabar(ctx, "alta", "s2");
  retocar(ctx, "baches", (filas) => { filas[0].id = "s1"; });
  rechazaLasDos(ctx, "alta", "s2");
});

test("es otro marca confirmadoDistinto en un alta normal, sin candidatos locales", () => {
  const ctx = contexto();
  registrarBache(ctx, base, "alta");
  assert.equal((operacion(ctx, "alta").payload as ParamsRegistrarBache).confirmadoDistinto, undefined);
  registrarResultado(ctx, "alta", { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  confirmarBacheDistinto(ctx, "alta");
  assert.equal((operacion(ctx, "alta").payload as ParamsRegistrarBache).confirmadoDistinto, true);
});

test("es este no pisa el id de una operación posterior que ya lo trae", () => {
  const ctx = contexto();
  const bache = trabar(ctx, "alta", "s1");
  cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  retocar(ctx, "cola", (filas) => { filas.find((o) => o.operacionId === "cambio")!.payload.id = "previo"; });
  enlazarBacheExistente(ctx, "alta", "s1");
  assert.equal((operacion(ctx, "cambio").payload as { id: string }).id, "previo");
});

test("cultivos, libres y adiciones copian solo sus campos: un costo de más no llega a la línea", () => {
  const ctx = contexto();
  const propio = guardarInsumoPropio(ctx, ingrediente);
  // Objetos con campos que sus interfaces no tienen, como podría traerlos una receta guardada.
  const extra = { uso: "dryhop", lovibond: 9, alfaAcidos: 5 } as const;
  const cultivo = {
    id: "c", nombre: "Brett de la casa", insumoCatalogoId: null, insumoPropioLocalId: null, tipo: "brett",
    papel: "secundaria", cantidad: 2, unidad: "ml", atenuacionPct: 80, etapa: "maduracion", diaRelativo: 3,
    costoUnitario: "7", ...extra,
  } as const;
  const conExtra = { ...libre, insumoPropioLocalId: propio.localId, minutos: 40, ...extra };
  const adicion = { id: "a", nombre: "Irish moss", cantidad: 3, unidad: "g", minutos: 15, costoUnitario: "10",
    ...extra } as const;
  const bache = registrarBache(ctx, { ...base, receta: {
    ...base.receta, cultivosAdicionales: [cultivo], ingredientesLibres: [conExtra], adicionesHervor: [adicion],
  } }, "alta");
  const enCola = (operacion(ctx, "alta").payload as ParamsRegistrarBache).insumos;
  for (const lineas of [bache.insumos, enCola]) {
    const c = lineas.find((i) => i.nombre === "Brett de la casa")!;
    const l = lineas.find((i) => i.tipo === "libre")!;
    const a = lineas.find((i) => i.tipo === "adicion")!;
    assert.deepEqual([c.costoUnitario, c.unidadCosto, a.costoUnitario, a.unidadCosto], [null, null, null, null]);
    for (const i of [c, l, a]) assert.deepEqual([i.lovibond, i.alfaAcidos], [null, null]);
    assert.deepEqual([c.uso, l.uso, a.uso], [null, null, "hervor"]);
    assert.deepEqual([c.cantidad, c.unidad, c.etapa, c.diaRelativo, c.cultivoTipo, c.cultivoPapel, c.atenuacionPct],
      [2, "ml", "maduracion", 3, "brett", "secundaria", 80]);
    assert.deepEqual([l.cantidad, l.unidad, l.etapa, l.diaRelativo, l.nota, l.minutos],
      [5, "kg", "maduracion", 12, "Tostado", null]);
    assert.deepEqual([a.cantidad, a.unidad, a.etapa, a.minutos], [3, "g", "hervor", 15]);
  }
});
