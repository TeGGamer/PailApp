import assert from "node:assert/strict";
import { test } from "node:test";
import {
  borrarInsumoPropio, guardarInsumoPropio, leerCola, leerInsumosPropios,
  operacionesPendientes, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { NOMBRE_BASE } from "../lib/db/base-local";
import { CLAVE_AJUSTES, LIMITES_TEXTO } from "../lib/db/tipos-bd";
import { baseConSinCuenta, type BaseEnMemoria } from "./base-en-memoria";

import { ID_RECETA_INICIAL } from "../lib/brewing/receta-nueva";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  borrarBache, buscarBachesParecidos, cambiarBache, confirmarBacheDistinto, enlazarBacheExistente, leerBaches,
  PosibleDuplicado, registrarBache, type EntradaBache,
} from "../lib/almacen-baches";
import type { ParamsRegistrarBache } from "../lib/db/tipos-bd";

type Contexto = ContextoLocal & { base: BaseEnMemoria };

function contexto(): Contexto {
  return { cerveceria: { id: "", localId: "planta-a", moneda: "COP" }, base: baseConSinCuenta("planta-a") };
}

/** Con un id del servidor solo se escribe en la cuenta abierta (contrato §1.9). */
const abrirCuenta = (base: BaseEnMemoria, activa: string | null) => base.ejecutar(["ajustes"], "readwrite", () =>
  [{ tabla: "ajustes", poner: { clave: CLAVE_AJUSTES, activa, saliendo: false, noSonDe: {} } }]);

const ingrediente = {
  nombre: "Maní", tipo: "libre", fabricante: null, notas: "", parametros: {},
  costoUnitario: "250.50", unidadCosto: "g", moneda: "COP",
  alergenos: { estado: "con_alergenos", codigos: ["mani"], detalleOtros: null },
} as const;

test("repetir una operación no duplica ni restaura una versión pasada, la baja es lógica", async () => {
  const ctx = contexto();
  const r = await guardarInsumoPropio(ctx, ingrediente, "alta");
  assert.equal(r.id, "");
  assert.equal(r.breweryId, "planta-a");
  assert.equal((await guardarInsumoPropio(ctx, ingrediente, "alta")).localId, r.localId);
  await guardarInsumoPropio(ctx, { ...ingrediente, nombre: "x".repeat(200) }, "editar", r.localId);
  await guardarInsumoPropio(ctx, ingrediente, "alta");
  assert.equal((await leerInsumosPropios(ctx))[0].nombre.length, LIMITES_TEXTO.nombreInsumo);
  await borrarInsumoPropio(ctx, r.localId, "baja");
  assert.deepEqual(await leerInsumosPropios(ctx), []);
  assert.ok((await leerInsumosPropios(ctx, true))[0].deletedAt);
  assert.equal((await leerCola(ctx)).length, 3);
});

test("la cervecería activa filtra registros y cola, nunca reasigna una operación", async () => {
  const a = contexto();
  const b = { ...a, cerveceria: { ...a.cerveceria, id: "planta-b", localId: "local-b" } };
  const r = await guardarInsumoPropio(a, ingrediente, "op");
  await abrirCuenta(a.base, "planta-b");
  await assert.rejects(() => guardarInsumoPropio(b, ingrediente, "op"), /otro registro/);
  await assert.rejects(() => borrarInsumoPropio(b, r.localId), /no existe/);
  assert.deepEqual(await leerInsumosPropios(b), []);
  assert.deepEqual(await leerCola(b), []);
  assert.equal((await leerCola(a))[0].breweryId, "planta-a");
});

test("un error se reintenta y una rechazada queda visible con cero reintentos", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, ingrediente, "op");
  await registrarResultado(ctx, "op", { estado: "error", mensaje: "sin red" });
  assert.equal((await operacionesPendientes(ctx)).length, 1);
  await registrarResultado(ctx, "op", { estado: "rechazada", motivo: "sin_permiso", mensaje: "sin acceso" });
  assert.equal(await registrarResultado(ctx, "op", { estado: "pendiente" }), false);
  assert.equal((await operacionesPendientes(ctx)).length, 0);
  assert.equal((await leerCola(ctx))[0].sincronizacion.estado, "rechazada");
  assert.equal((await leerCola(ctx))[0].intentos, 2);
});

test("otros exige detalle y un fallo de cola no deja un alta sin operación", async () => {
  const ctx = contexto();
  await assert.rejects(() => guardarInsumoPropio(ctx, {
    ...ingrediente, alergenos: { ...ingrediente.alergenos, codigos: ["otros"] },
  }), /detalle/);
  ctx.base.fallarAlPoner("cola");
  await assert.rejects(() => guardarInsumoPropio(ctx, ingrediente), { motivo: "sin_espacio" });
  assert.deepEqual(await leerInsumosPropios(ctx), []);
  assert.deepEqual(await leerCola(ctx), []);
});

const base: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia", volumenFinalLitros: 110 },
  fechaCoccion: "2026-12-31",
  metricas: { og: 1.054, fg: 1.01, ibuRealAltura: 25, srm: 12 },
};
const libre = {
  id: "linea", nombre: "Texto viejo", insumoPropioLocalId: null, cantidad: 5, unidad: "kg",
  etapa: "maduracion", diaRelativo: 12, nota: "Tostado",
} as const;

test("una línea libre exige una referencia propia y de su cervecería", async () => {
  const ctx = contexto();
  const otro = await guardarInsumoPropio(ctx, ingrediente);
  const b = { ...ctx, cerveceria: { ...ctx.cerveceria, localId: "b" } };
  await abrirCuenta(ctx.base, "b");
  for (const insumoPropioLocalId of [null, otro.localId]) {
    await assert.rejects(() => registrarBache(b, {
      ...base, receta: { ...base.receta, ingredientesLibres: [{ ...libre, insumoPropioLocalId }] },
    }), /insumo propio/);
  }
  assert.deepEqual(await leerCola(b), []);
});

test("registrar_bache copia la línea, sus alérgenos y los identificadores locales una sola vez", async () => {
  const ctx = contexto();
  const propio = await guardarInsumoPropio(ctx, ingrediente);
  const receta = { ...base.receta, levaduraId: "propia",
    levaduraPropia: { nombre: "Casa", familia: "ale" as const, atenuacionPct: 80, tempMinC: 18, tempMaxC: 21 },
    ingredientesLibres: [{ ...libre, insumoPropioLocalId: propio.localId }],
  };
  const entrada = { ...base, receta };
  const bache = await registrarBache(ctx, entrada, "registro");
  assert.equal((await registrarBache(ctx, entrada, "registro")).localId, bache.localId);
  assert.equal((await leerBaches(ctx)).length, 1);
  assert.equal(bache.numeroBache, null);
  assert.equal(bache.id, "");
  const payload = (await leerCola(ctx))[1].payload as ParamsRegistrarBache;
  assert.equal(payload.bache.recipeLocalId, receta.id);
  assert.equal(payload.bache.costoCompleto, false);
  assert.ok(payload.insumos.some((i) => i.tipo === "fermentable"));
  assert.ok(payload.insumos.some((i) => i.tipo === "lupulo"));
  assert.equal(payload.insumos.find((i) => i.nombre === "Casa")?.alergenos.estado, "sin_revisar");
  await guardarInsumoPropio(ctx, { ...ingrediente, nombre: "Otro" }, "editar", propio.localId);
  await borrarInsumoPropio(ctx, propio.localId);
  const linea = (await leerBaches(ctx))[0].insumos.find((i) => i.tipo === "libre")!;
  assert.equal(linea.nombre, "Maní");
  assert.equal(linea.unidad, "kg");
  assert.equal(linea.unidadCosto, "g");
  assert.equal(linea.costoUnitario, "250.50");
  assert.deepEqual(linea.alergenos, ingrediente.alergenos);
  assert.equal(linea.customIngredientLocalId, propio.localId);
  assert.deepEqual(payload.insumos.find((i) => i.tipo === "libre"), linea);
});

test("parecidos incluye un día y 10 %, con numeración anual provisional y bajas lógicas", async () => {
  const ctx = contexto();
  const a = await registrarBache(ctx, base);
  const datos = { recipeLocalId: base.receta.id, nombreReceta: base.receta.nombre,
    fechaCoccion: "2027-01-01", litrosPlanMl: 100000 };
  assert.equal((await buscarBachesParecidos(ctx, datos)).length, 1);
  assert.equal((await buscarBachesParecidos(ctx, { ...datos, litrosPlanMl: 99999 })).length, 0);
  assert.equal((await buscarBachesParecidos(ctx, { ...datos, fechaCoccion: "2027-01-02" })).length, 0);
  await assert.rejects(() => registrarBache(ctx, base), PosibleDuplicado);
  const b = await registrarBache(ctx, { ...base, confirmadoDistinto: true });
  assert.equal(b.numeroProvisional, "2026-#2");
  assert.equal((await registrarBache(ctx, { ...base, fechaCoccion: "2027-01-02" })).numeroProvisional, "2027-#1");
  await cambiarBache(ctx, a.localId, { notasCata: "Seca" });
  await borrarBache(ctx, a.localId);
  assert.equal((await leerBaches(ctx)).length, 2);
  assert.equal((await leerBaches(ctx, true)).find((x) => x.localId === a.localId)?.notasCata, "Seca");
  assert.ok(NOMBRE_BASE.startsWith("taphaus_bitacora_"));
});

test("con el id del servidor se sigue viendo lo guardado con el localId, sin duplicar", async () => {
  const local = contexto();
  const propio = await guardarInsumoPropio(local, ingrediente, "alta");
  await registrarBache(local, base, "bache");
  const otro = { ...local, cerveceria: { ...local.cerveceria, localId: "local-b" } };
  await abrirCuenta(local.base, "local-b");
  await guardarInsumoPropio(otro, ingrediente, "otra");
  const remoto = { ...local, cerveceria: { ...local.cerveceria, id: "servidor-a" } };
  await abrirCuenta(local.base, "servidor-a");
  assert.equal((await leerInsumosPropios(remoto))[0].localId, propio.localId);
  assert.equal((await leerBaches(remoto)).length, 1);
  assert.equal((await guardarInsumoPropio(remoto, ingrediente, "alta")).localId, propio.localId);
  assert.deepEqual((await operacionesPendientes(remoto)).map((o) => o.operacionId), ["alta", "bache"]);
});

const candidato = (batchId: string) => ({
  batchId, numeroBache: 7, nombreReceta: "La misma", fechaCoccion: "2026-12-31", litrosLoteMl: null,
  creadoPorNombre: "Otra persona",
});

/** Deja en la cola un alta a la que el servidor respondió «posible duplicado». */
async function trabar(ctx: Contexto, operacionId: string, ...ids: string[]) {
  const bache = await registrarBache(ctx, { ...base, confirmadoDistinto: true }, operacionId);
  await registrarResultado(ctx, operacionId, { estado: "posible_duplicado", candidatos: ids.map(candidato) });
  return bache;
}

const claves = (ctx: Contexto) => [ctx.base.filas("baches"), ctx.base.filas("cola")];

const operacion = async (ctx: Contexto, id: string) => (await leerCola(ctx)).find((o) => o.operacionId === id)!;

test("es otro reenvía con el mismo operacionId y suma los candidatos sin repetir", async () => {
  const ctx = contexto();
  const previo = await registrarBache(ctx, base, "primero");
  const bache = await trabar(ctx, "alta", "s1", "s2", "s1");
  assert.deepEqual(bache.confirmadoDistintoDe, [previo.localId]);
  await confirmarBacheDistinto(ctx, "alta");
  const op = await operacion(ctx, "alta");
  assert.deepEqual((await operacionesPendientes(ctx)).map((o) => o.operacionId), ["primero", "alta"]);
  assert.equal((await leerCola(ctx)).length, 2);
  assert.equal(op.intentos, 1);
  const payload = op.payload as ParamsRegistrarBache;
  assert.equal(payload.operacionId, "alta");
  assert.equal(payload.confirmadoDistinto, true);
  assert.deepEqual(payload.bache.confirmadoDistintoDe, [previo.localId, "s1", "s2"]);
  const registro = (await leerBaches(ctx)).find((b) => b.localId === bache.localId)!;
  assert.deepEqual(registro, { ...bache, confirmadoDistintoDe: [previo.localId, "s1", "s2"] });
  await assert.rejects(() => confirmarBacheDistinto(ctx, "alta"), /duplicado/);
});

test("es este no se reenvía, queda en la cola y conserva notas y mediciones", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, { ...base, notasProceso: "Hervor largo", notasCata: "Seca" }, "alta");
  await registrarResultado(ctx, "alta", { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  await enlazarBacheExistente(ctx, "alta", "s1");
  assert.deepEqual(await operacionesPendientes(ctx), []);
  assert.equal((await operacion(ctx, "alta")).sincronizacion.estado, "sincronizado");
  assert.deepEqual(await leerBaches(ctx), [{ ...bache, id: "s1" }]);
  assert.equal(await registrarResultado(ctx, "alta", { estado: "pendiente" }), false);
  await assert.rejects(() => enlazarBacheExistente(ctx, "alta", "s1"), /duplicado/);
});

test("es este rechaza un batchId que no está entre los candidatos", async () => {
  const ctx = contexto();
  await trabar(ctx, "alta", "s1");
  const antes = claves(ctx);
  for (const batchId of ["ajeno", ""]) {
    await assert.rejects(() => enlazarBacheExistente(ctx, "alta", batchId), /candidatos/);
  }
  assert.deepEqual(claves(ctx), antes);
});

test("es este nunca apunta dos baches locales al mismo del servidor, tampoco uno dado de baja", async () => {
  const ctx = contexto();
  const a = await trabar(ctx, "a", "s1");
  await enlazarBacheExistente(ctx, "a", "s1");
  await trabar(ctx, "b", "s1");
  let antes = claves(ctx);
  await assert.rejects(() => enlazarBacheExistente(ctx, "b", "s1"), /otro bache/);
  assert.deepEqual(claves(ctx), antes);
  await borrarBache(ctx, a.localId);
  antes = claves(ctx);
  await assert.rejects(() => enlazarBacheExistente(ctx, "b", "s1"), /otro bache/);
  assert.deepEqual(claves(ctx), antes);
});

test("es este no enlaza un registro dado de baja: la baja en cola no llega al bache ajeno", async () => {
  const ctx = contexto();
  const bache = await trabar(ctx, "alta", "s1");
  await borrarBache(ctx, bache.localId, "baja");
  const antes = claves(ctx);
  await assert.rejects(() => enlazarBacheExistente(ctx, "alta", "s1"), /baja/);
  assert.deepEqual(claves(ctx), antes);
  assert.equal(((await operacion(ctx, "baja")).payload as { id: string }).id, "");
  // «Es otro» sí vale: sube el alta y después su propia baja.
  await confirmarBacheDistinto(ctx, "alta");
  assert.deepEqual((await operacionesPendientes(ctx)).map((o) => o.operacionId), ["alta", "baja"]);
  assert.ok((await leerBaches(ctx, true))[0].deletedAt);
});

test("solo se resuelve una operación de bache en posible_duplicado y de esta cervecería", async () => {
  const ctx = contexto();
  const b = { ...ctx, cerveceria: { ...ctx.cerveceria, localId: "local-b" } };
  const rechazada = { estado: "rechazada", motivo: "invalida", mensaje: "no" } as const;
  await guardarInsumoPropio(ctx, ingrediente, "insumo");
  await registrarResultado(ctx, "insumo", { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  await registrarBache(ctx, base, "pendiente");
  await registrarBache(ctx, { ...base, confirmadoDistinto: true }, "error");
  await registrarResultado(ctx, "error", { estado: "error", mensaje: "sin red" });
  await trabar(ctx, "rechazada", "s1");
  // Una respuesta tardía no la saca de posible_duplicado; se arma la rechazada desde la cola.
  assert.equal(await registrarResultado(ctx, "rechazada", rechazada), false);
  ctx.base.retocar("cola", (filas) => { filas.at(-1)!.sincronizacion = rechazada; });
  await trabar(ctx, "de-a", "s1");

  const antes = claves(ctx);
  for (const [quien, id] of [
    [ctx, "insumo"], [ctx, "pendiente"], [ctx, "error"], [ctx, "rechazada"], [ctx, "no-existe"], [b, "de-a"],
  ] as const) {
    await abrirCuenta(ctx.base, quien === b ? "local-b" : null);
    await assert.rejects(() => confirmarBacheDistinto(quien, id), /duplicado/, `es otro ${id}`);
    await assert.rejects(() => enlazarBacheExistente(quien, id, "s1"), /duplicado/, `es este ${id}`);
  }
  assert.deepEqual(claves(ctx), antes);
});

test("es este pasa el id a los cambios posteriores del mismo bache, que siguen pendientes", async () => {
  const ctx = contexto();
  const otro = await registrarBache(ctx, base, "otro-alta");
  await cambiarBache(ctx, otro.localId, { notasCata: "Otro" }, "otro-cambio");
  const bache = await trabar(ctx, "alta", "s1");
  await cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  await cambiarBache(ctx, otro.localId, { notasCata: "Otro más" }, "otro-despues");
  await enlazarBacheExistente(ctx, "alta", "s1");
  assert.equal(((await operacion(ctx, "otro-despues")).payload as { id: string }).id, "");
  assert.equal(((await operacion(ctx, "cambio")).payload as { id: string }).id, "s1");
  assert.equal((await operacion(ctx, "cambio")).sincronizacion.estado, "pendiente");
  assert.equal(((await operacion(ctx, "otro-cambio")).payload as { id: string }).id, "");
  const registro = (await leerBaches(ctx)).find((x) => x.localId === bache.localId)!;
  assert.equal(registro.id, "s1");
  assert.equal(registro.notasCata, "Seca");
});

test("si falla la segunda escritura, las dos tablas quedan como estaban", async () => {
  const ctx = contexto();
  await trabar(ctx, "alta", "s1");
  const antes = claves(ctx);
  ctx.base.fallarAlPoner("cola");
  await assert.rejects(() => confirmarBacheDistinto(ctx, "alta"), { motivo: "sin_espacio" });
  assert.deepEqual(claves(ctx), antes);
  await assert.rejects(() => enlazarBacheExistente(ctx, "alta", "s1"), { motivo: "sin_espacio" });
  assert.deepEqual(claves(ctx), antes);
});

test("cada línea dice en qué unidad está su costo, sin convertir cantidad ni precio", async () => {
  const ctx = contexto();
  const porKg = await guardarInsumoPropio(ctx, { ...ingrediente, costoUnitario: "30000", unidadCosto: "kg" });
  const sinCosto = await guardarInsumoPropio(ctx, { ...ingrediente, nombre: "Flor", costoUnitario: null });
  const bache = await registrarBache(ctx, { ...base, receta: {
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

test("sin costo de levadura en otra moneda, tampoco hay unidad de costo", async () => {
  const ctx = contexto();
  ctx.cerveceria.moneda = "USD";
  const levadura = (await registrarBache(ctx, base)).insumos.find((i) => i.tipo === "levadura")!;
  assert.deepEqual([levadura.costoUnitario, levadura.unidadCosto], [null, null]);
});

test("una nota del bache de 20000 caracteres se guarda entera, en el alta y en el cambio", async () => {
  const ctx = contexto();
  // Un emoji cuenta como un carácter, igual que en `recortar` y en el CHECK del SQL.
  const larga = "🍺".repeat(LIMITES_TEXTO.notasBache);
  const bache = await registrarBache(ctx, { ...base, notasProceso: `  ${larga}  `, notasCata: larga });
  assert.equal(bache.notasProceso, larga);
  assert.equal(bache.notasCata, larga);
  const otra = "x".repeat(LIMITES_TEXTO.notasBache);
  const cambiado = await cambiarBache(ctx, bache.localId, { notasProceso: otra, notasCata: `${otra}  ` });
  assert.equal(cambiado.notasProceso, otra);
  assert.equal(cambiado.notasCata, otra);
});

test("una nota de 20001 caracteres da error, dice cuál y no guarda nada", async () => {
  const ctx = contexto();
  const larga = "x".repeat(LIMITES_TEXTO.notasBache + 1);
  for (const [campo, nombre] of [["notasProceso", /proceso.*20000/], ["notasCata", /cata.*20000/]] as const) {
    await assert.rejects(() => registrarBache(ctx, { ...base, [campo]: larga }), nombre);
  }
  assert.deepEqual(claves(ctx), [[], []]);
  const bache = await registrarBache(ctx, base);
  const antes = claves(ctx);
  for (const [campo, nombre] of [["notasProceso", /proceso.*20000/], ["notasCata", /cata.*20000/]] as const) {
    await assert.rejects(() => cambiarBache(ctx, bache.localId, { [campo]: larga }), nombre);
  }
  assert.deepEqual(claves(ctx), antes);
});

/** Cambia a mano la cola o los baches: estados que solo produciría una sincronización futura. */
type Fila = { id: string; operacionId: string; payload: { id: string } };

function retocar(ctx: Contexto, tabla: "cola" | "baches", cambio: (filas: Fila[]) => void) {
  ctx.base.retocar<Fila>(tabla, cambio);
}

async function rechazaLasDos(ctx: Contexto, operacionId: string, batchId: string) {
  const antes = claves(ctx);
  await assert.rejects(() => confirmarBacheDistinto(ctx, operacionId), /alta/);
  await assert.rejects(() => enlazarBacheExistente(ctx, operacionId, batchId), /alta/);
  assert.deepEqual(claves(ctx), antes);
}

test("un cambio en posible_duplicado no se resuelve como si fuera el alta", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  await registrarResultado(ctx, "cambio", { estado: "posible_duplicado", candidatos: [candidato("s2")] });
  await rechazaLasDos(ctx, "cambio", "s2");
});

test("después de enlazar, un cambio en posible_duplicado no mueve el bache a otro", async () => {
  const ctx = contexto();
  const bache = await trabar(ctx, "alta", "s1");
  await enlazarBacheExistente(ctx, "alta", "s1");
  await cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  await registrarResultado(ctx, "cambio", { estado: "posible_duplicado", candidatos: [candidato("s2")] });
  await rechazaLasDos(ctx, "cambio", "s2");
});

test("un alta cuyo registro ya tiene id del servidor no se vuelve a resolver", async () => {
  const ctx = contexto();
  await trabar(ctx, "alta", "s2");
  retocar(ctx, "baches", (filas) => { filas[0].id = "s1"; });
  await rechazaLasDos(ctx, "alta", "s2");
});

test("es otro marca confirmadoDistinto en un alta normal, sin candidatos locales", async () => {
  const ctx = contexto();
  await registrarBache(ctx, base, "alta");
  assert.equal(((await operacion(ctx, "alta")).payload as ParamsRegistrarBache).confirmadoDistinto, undefined);
  await registrarResultado(ctx, "alta", { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  await confirmarBacheDistinto(ctx, "alta");
  assert.equal(((await operacion(ctx, "alta")).payload as ParamsRegistrarBache).confirmadoDistinto, true);
});

test("es este no pisa el id de una operación posterior que ya lo trae", async () => {
  const ctx = contexto();
  const bache = await trabar(ctx, "alta", "s1");
  await cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "cambio");
  retocar(ctx, "cola", (filas) => { filas.find((o) => o.operacionId === "cambio")!.payload.id = "previo"; });
  await enlazarBacheExistente(ctx, "alta", "s1");
  assert.equal(((await operacion(ctx, "cambio")).payload as { id: string }).id, "previo");
});

test("cultivos, libres y adiciones copian solo sus campos: un costo de más no llega a la línea", async () => {
  const ctx = contexto();
  const propio = await guardarInsumoPropio(ctx, ingrediente);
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
  const bache = await registrarBache(ctx, { ...base, receta: {
    ...base.receta, cultivosAdicionales: [cultivo], ingredientesLibres: [conExtra], adicionesHervor: [adicion],
  } }, "alta");
  const enCola = ((await operacion(ctx, "alta")).payload as ParamsRegistrarBache).insumos;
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

test("una cantidad que a 4 decimales da 0 se rechaza; 0,00005 pasa y el 0 se sigue saltando", async () => {
  const propio = contexto();
  const insumo = await guardarInsumoPropio(propio, ingrediente, "i");
  // Cada tipo de línea, con su cantidad.
  const casos: Record<string, (n: number) => object> = {
    fermentable: (n) => ({ fermentables: [{ ...base.receta.fermentables[0], kg: n }] }),
    lupulo: (n) => ({ lupulos: [{ ...base.receta.lupulos[0], gramos: n }] }),
    libre: (n) => ({ ingredientesLibres: [{ ...libre, insumoPropioLocalId: insumo.localId, cantidad: n }] }),
    adicion: (n) => ({ adicionesHervor: [{ id: "a", nombre: "Irlandés", cantidad: n, unidad: "g", minutos: 10 }] }),
    sal: (n) => ({ planta: { ...base.receta.planta, sales: { caso4: n } } }),
  };
  const registrar = (ctx: Contexto, cambios: object, id: string) =>
    registrarBache(ctx, { ...base, receta: { ...base.receta, ...cambios }, confirmadoDistinto: true }, id);
  for (const [tipo, con] of Object.entries(casos)) {
    await assert.rejects(registrar(propio, con(0.00004), `no-${tipo}`), /Cantidad, unidad/, tipo);
    const si = await registrar(propio, con(0.00005), `si-${tipo}`);
    assert.equal(si.insumos.find((l) => l.tipo === tipo)?.cantidad, 0.00005, tipo);
    if (tipo === "libre") continue;
    const cero = await registrar(propio, con(0), `cero-${tipo}`);
    assert.ok(!cero.insumos.some((l) => l.tipo === tipo && l.cantidad === 0), tipo);
  }
  assert.ok(!(await leerCola(propio)).some((o) => o.operacionId.startsWith("no-")));
});

test("la receta en blanco y las de ejemplo no registran bache: su id se repite en todos los equipos", async () => {
  const ctx = contexto();
  for (const id of [ID_RECETA_INICIAL, ...RECETAS_EJEMPLO.map((r) => r.id)]) {
    await assert.rejects(() => registrarBache(ctx, { ...base, receta: { ...base.receta, id } }), /como tuya/);
  }
  assert.deepEqual([await leerBaches(ctx), await leerCola(ctx)], [[], []]);
});

const cocida = (litros: number, id = base.receta.id) => ({
  id: `${id}|${base.fechaCoccion}`, recetaId: id, recetaNombre: "", fecha: base.fechaCoccion, potencial: 4500,
  eficienciaPlanPct: 72, fermentador: { densidad: 1.05, litros, caliente: false },
});

test("una eficiencia medida fuera de 0 a 100 queda vacía en el bache: la base no la recibe", async () => {
  const dentro = await registrarBache(contexto(), { ...base, coccion: cocida(60) as never });
  assert.ok(dentro.eficienciaRealPct! > 0 && dentro.eficienciaRealPct! <= 100);
  const fuera = await registrarBache(contexto(), { ...base, coccion: cocida(100) as never });
  assert.equal(fuera.eficienciaRealPct, null);
});

test("el id de la receta tiene el tope de la base: 100, y 89 si hay cocción", async () => {
  const con = (largo: number, conCoccion: boolean) => {
    const id = "r".repeat(largo);
    return registrarBache(contexto(), {
      ...base, receta: { ...base.receta, id }, ...(conCoccion && { coccion: cocida(60, id) as never }),
    });
  };
  await con(100, false);
  await con(89, true);
  await assert.rejects(() => con(101, false), /identificador de la receta/);
  await assert.rejects(() => con(90, true), /identificador de la receta/);
});
