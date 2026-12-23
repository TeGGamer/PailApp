/**
 * Transacción única y cola local (specs/ola2-indexeddb.md, parte A). Corre contra la base en
 * memoria: cubre la lógica. El adaptador de IndexedDB: base-local-idb.test.ts y el navegador.
 * Correr con: npx tsx --test pruebas/almacen-transacciones.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  borrarBache, cambiarBache, confirmarBacheDistinto, enlazarBacheExistente, leerBaches, PosibleDuplicado,
  registrarBache, type EntradaBache,
} from "../lib/almacen-baches";
import {
  borrarInsumoPropio, guardarInsumoPropio, leerCola, leerInsumosPropios, marcarEnviada,
  operacionesPendientes, registrarResultado, type ContextoLocal,
} from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  crearBaseLocal, errorAlmacen, pedirPersistencia, transaccion,
} from "../lib/db/base-local";
import { CLAVE_AJUSTES, type EstadoSincronizacion, type OperacionCola } from "../lib/db/tipos-bd";
import { baseConSinCuenta, baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";

type Contexto = ContextoLocal & { base: BaseEnMemoria };

function contexto(): Contexto {
  return { cerveceria: { id: "", localId: "planta-a", moneda: "COP" }, base: baseConSinCuenta("planta-a") };
}

const abrirCuenta = (base: BaseEnMemoria, activa: string | null) => base.ejecutar(["ajustes"], "readwrite", () =>
  [{ tabla: "ajustes", poner: { clave: CLAVE_AJUSTES, activa, saliendo: false, noSonDe: {} } }]);

const base: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia", volumenFinalLitros: 110 },
  fechaCoccion: "2026-12-31",
  metricas: { og: 1.054, fg: 1.01, ibuRealAltura: 25, srm: 12 },
};
const otraFecha = { ...base, fechaCoccion: "2026-03-11" };
const insumo = {
  nombre: "Cacao", tipo: "libre", fabricante: null, notas: "", parametros: {},
  costoUnitario: "30000", unidadCosto: "kg", moneda: "COP",
} as const;
const candidato = (batchId: string) => ({
  batchId, numeroBache: 7, nombreReceta: "La misma", fechaCoccion: "2026-12-31", litrosLoteMl: null,
  creadoPorNombre: "Otra persona",
});
const rechazo = { estado: "rechazada", motivo: "sin_permiso", mensaje: "sin acceso" } as const;

const op = async (ctx: Contexto, id: string) => (await leerCola(ctx)).find((o) => o.operacionId === id)!;
const ids = async (ctx: Contexto) => (await leerCola(ctx)).map((o) => o.operacionId);
const idDe = (o: OperacionCola) => (o.payload as { id: string }).id;

async function trabar(ctx: Contexto, operacionId: string) {
  const bache = await registrarBache(ctx, base, operacionId);
  await registrarResultado(ctx, operacionId, { estado: "posible_duplicado", candidatos: [candidato("s1")] });
  return bache;
}

/* ───────── Dos pestañas: los casos de Lupa (revisiones/ola1-almacenes-l3-lupa.md) ───────── */

test("dos pestañas: resolver un duplicado no pierde el alta de la otra", async () => {
  const ctx = contexto();
  await trabar(ctx, "a");
  await Promise.all([confirmarBacheDistinto(ctx, "a"), registrarBache({ ...ctx }, otraFecha, "altaB")]);
  assert.deepEqual(await ids(ctx), ["a", "altaB"]);
  assert.equal((await leerBaches(ctx)).length, 2);
  assert.equal((await op(ctx, "a")).sincronizacion.estado, "pendiente");
});

test("dos pestañas: dos altas a la vez no repiten número ni se saltan el aviso de duplicado", async () => {
  const ctx = contexto();
  const [a, b] = await Promise.all([registrarBache(ctx, base, "a"), registrarBache({ ...ctx }, otraFecha, "b")]);
  assert.deepEqual([a.numeroProvisional, b.numeroProvisional], ["2026-#1", "2026-#2"]);

  const otro = contexto();
  const dobles = await Promise.allSettled([registrarBache(otro, base, "a"), registrarBache({ ...otro }, base, "b")]);
  assert.deepEqual(dobles.map((r) => r.status), ["fulfilled", "rejected"]);
  assert.ok((dobles[1] as PromiseRejectedResult).reason instanceof PosibleDuplicado);
  assert.equal((await leerBaches(otro)).length, 1);
});

test("dos pestañas: un rechazo no se reactiva mientras la otra enlaza", async () => {
  for (const rechazoPrimero of [false, true]) {
    const ctx = contexto();
    const bache = await trabar(ctx, "a");
    await cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "c");
    const enlazar = () => enlazarBacheExistente(ctx, "a", "s1");
    const rechazar = () => registrarResultado({ ...ctx }, "c", rechazo);
    await Promise.all(rechazoPrimero ? [rechazar(), enlazar()] : [enlazar(), rechazar()]);
    const c = await op(ctx, "c");
    assert.equal(c.sincronizacion.estado, "rechazada", `rechazo primero: ${rechazoPrimero}`);
    assert.equal(idDe(c), "s1");
    assert.deepEqual(await operacionesPendientes(ctx), []);
  }
});

test("dos pestañas: de dos decisiones sobre el mismo duplicado vale una sola", async () => {
  for (const enlazarPrimero of [false, true]) {
    const ctx = contexto();
    const bache = await trabar(ctx, "a");
    const confirmar = () => confirmarBacheDistinto(ctx, "a");
    const enlazar = () => enlazarBacheExistente({ ...ctx }, "a", "s1");
    const hechas = await Promise.allSettled(enlazarPrimero ? [enlazar(), confirmar()] : [confirmar(), enlazar()]);
    assert.deepEqual(hechas.map((r) => r.status), ["fulfilled", "rejected"]);
    await borrarBache(ctx, bache.localId, "baja");
    // Si el alta sigue viva, la baja no puede apuntar al bache de otra persona.
    assert.equal(idDe(await op(ctx, "baja")), enlazarPrimero ? "s1" : "");
    assert.equal((await op(ctx, "a")).sincronizacion.estado, enlazarPrimero ? "sincronizado" : "pendiente");
  }
});

test("dos pestañas: dos ediciones a la vez del mismo bache quedan las dos", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, bache.localId, { ogReal: 1.04 }, "c1");
  await Promise.all([
    cambiarBache(ctx, bache.localId, { notasCata: "Seca" }, "c2"),
    cambiarBache({ ...ctx }, bache.localId, { notasProceso: "Lenta" }, "c3"),
  ]);
  const [guardado] = await leerBaches(ctx);
  assert.deepEqual([guardado.ogReal, guardado.notasCata, guardado.notasProceso], [1.04, "Seca", "Lenta"]);
  assert.deepEqual((await op(ctx, "c3")).absorbidas, ["c1", "c2"]);
});

test("editar un bache entre varios escribe solo las filas que cambiaron", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "a");
  const otro = await registrarBache(ctx, otraFecha, "b");
  const escrito: string[] = [];
  const espia: Contexto = {
    ...ctx,
    base: {
      ...ctx.base,
      ejecutar: (tablas, modo, trabajo) => ctx.base.ejecutar(tablas, modo, (filas) => {
        const cambios = trabajo(filas);
        for (const c of cambios) {
          const fila = ("poner" in c ? c.poner : {}) as { localId?: string; operacionId?: string };
          escrito.push(`${c.tabla} ${"borrar" in c ? "borrar" : fila.operacionId ?? fila.localId}`);
        }
        return cambios;
      }),
    },
  };
  await cambiarBache(espia, otro.localId, { notasCata: "Seca" }, "c");
  assert.deepEqual(escrito, [`baches ${otro.localId}`, "cola c"]);
  assert.notEqual(otro.localId, bache.localId);
});

test("registrar un bache con un insumo dado de baja falla y no guarda nada", async () => {
  const ctx = contexto();
  const propio = await guardarInsumoPropio(ctx, insumo, "i");
  await borrarInsumoPropio(ctx, propio.localId, "x");
  const receta = {
    ...base.receta,
    ingredientesLibres: [{
      id: "linea", nombre: "Cacao", insumoPropioLocalId: propio.localId, cantidad: 1, unidad: "kg",
      etapa: "maduracion", diaRelativo: 1, nota: "",
    } as const],
  };
  await assert.rejects(() => registrarBache(ctx, { ...base, receta }, "b"), /Falta el insumo propio/);
  assert.deepEqual(await leerBaches(ctx), []);
  assert.deepEqual(await ids(ctx), ["i", "x"]);
});

test("un fallo al escribir la cola no deja el bache guardado", async () => {
  const ctx = contexto();
  ctx.base.fallarAlPoner("cola");
  await assert.rejects(() => registrarBache(ctx, base), { name: "ErrorAlmacenLocal", motivo: "sin_espacio" });
  assert.deepEqual([ctx.base.filas("baches"), ctx.base.filas("cola")], [[], []]);
});

/* ───────── Juntar ediciones ───────── */

test("tres ediciones seguidas dejan una con dos absorbidas y ningún reintento se aplica otra vez", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  for (const n of ["1", "2", "3"]) await cambiarBache(ctx, bache.localId, { notasCata: n }, `c${n}`);
  assert.deepEqual(await ids(ctx), ["alta", "c3"]);
  assert.deepEqual((await op(ctx, "c3")).absorbidas, ["c1", "c2"]);
  assert.equal(((await op(ctx, "c3")).payload as { notasCata: string }).notasCata, "3");
  assert.equal((await leerBaches(ctx))[0].ultimaOperacionId, "c3");

  const antes = [ctx.base.filas("baches"), ctx.base.filas("cola")];
  for (const n of ["1", "2", "3"]) {
    const devuelto = await cambiarBache(ctx, bache.localId, { notasCata: n }, `c${n}`);
    assert.equal(devuelto.notasCata, "3");
  }
  assert.deepEqual([ctx.base.filas("baches"), ctx.base.filas("cola")], antes);
});

/** Deja un alta y una edición «c1», le aplica `antes` y dice si «c2» se juntó con ella. */
async function seJunto(antes: (ctx: Contexto, localId: string) => Promise<unknown> | void) {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, bache.localId, { notasCata: "1" }, "c1");
  await antes(ctx, bache.localId);
  await cambiarBache(ctx, bache.localId, { notasCata: "2" }, "c2");
  return !(await ids(ctx)).includes("c1");
}

const retocarC1 = (cambio: Partial<OperacionCola>) => (ctx: Contexto) =>
  ctx.base.retocar<OperacionCola>("cola", (filas) => Object.assign(filas.find((o) => o.operacionId === "c1")!, cambio));

test("cada condición para juntar cuenta por sí sola", async () => {
  assert.equal(await seJunto(() => {}), true);
  const estados: EstadoSincronizacion[] = [
    { estado: "error", mensaje: "x" }, { estado: "conflicto", versionLocal: 1, versionServidor: 2, nube: {} as never },
    { estado: "posible_duplicado", candidatos: [] }, rechazo, { estado: "sincronizado" },
  ];
  for (const sincronizacion of estados) {
    assert.equal(await seJunto(retocarC1({ sincronizacion })), false, sincronizacion.estado);
  }
  assert.equal(await seJunto(retocarC1({ enviadaEn: "2026-12-22T00:00:00.000Z" })), false, "enviada");
  assert.equal(await seJunto(retocarC1({ intentos: 1 })), false, "con intentos");
  for (const accion of ["alta", "baja", "rpc"] as const) {
    assert.equal(await seJunto(retocarC1({ accion })), false, accion);
  }
  assert.equal(await seJunto(retocarC1({ entidad: "insumo_propio" })), false, "otra entidad");
});

test("no se junta con un alta ni una baja, ni si hay otra operación de la cervecería en medio", async () => {
  const ctx = contexto();
  const a = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, a.localId, { notasCata: "1" }, "c1");   // no se junta con el alta
  await guardarInsumoPropio(ctx, insumo, "insumo");
  await cambiarBache(ctx, a.localId, { notasCata: "2" }, "c2");   // hay un insumo en medio
  await borrarBache(ctx, a.localId, "baja");                      // la baja no reemplaza la edición
  assert.deepEqual(await ids(ctx), ["alta", "c1", "insumo", "c2", "baja"]);
});

test("lo de otra cervecería no estorba, y las dos claves de la cervecería son la misma", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, bache.localId, { notasCata: "1" }, "c1");
  const otra = { ...ctx, cerveceria: { ...ctx.cerveceria, localId: "local-b" } };
  await abrirCuenta(ctx.base, "local-b");
  await guardarInsumoPropio(otra, insumo, "ajena");
  const remoto = { ...ctx, cerveceria: { ...ctx.cerveceria, id: "servidor-a" } };
  await abrirCuenta(ctx.base, "servidor-a");
  await cambiarBache(remoto, bache.localId, { notasCata: "2" }, "c2");
  assert.deepEqual(await ids(remoto), ["alta", "c2"]);
  assert.deepEqual((await leerCola(remoto))[1].absorbidas, ["c1"]);
  // El registro pasó a la clave del servidor sin quedar duplicado.
  assert.equal(ctx.base.filas("baches").length, 1);
  assert.equal((await leerBaches(remoto))[0].breweryId, "servidor-a");
});

test("también se juntan las ediciones de un insumo, y la que quedó conserva el lugar en la cola", async () => {
  const ctx = contexto();
  const propio = await guardarInsumoPropio(ctx, insumo, "alta");
  await guardarInsumoPropio(ctx, { ...insumo, nombre: "Cacao 2" }, "c1", propio.localId);
  const otra = { ...ctx, cerveceria: { ...ctx.cerveceria, localId: "local-b" } };
  await abrirCuenta(ctx.base, "local-b");
  await guardarInsumoPropio(otra, insumo, "ajena");
  await abrirCuenta(ctx.base, null);
  await guardarInsumoPropio(ctx, { ...insumo, nombre: "Cacao 3" }, "c2", propio.localId);
  assert.deepEqual(ctx.base.filas<OperacionCola>("cola").map((o) => o.operacionId), ["alta", "c2", "ajena"]);
  await borrarInsumoPropio(ctx, propio.localId, "baja");
  assert.equal((await leerInsumosPropios(ctx)).length, 0);
});

/* ───────── Enviar y limpiar ───────── */

test("un corte después de marcarEnviada no junta y reenvía la misma operación", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, bache.localId, { notasCata: "1" }, "c1");
  // Mientras el alta siga abierta, el cambio no puede salir (contrato §3, punto 3).
  assert.equal(await marcarEnviada(ctx, "c1"), null);
  await registrarResultado(ctx, "alta", { estado: "sincronizado" });
  const primera = await marcarEnviada(ctx, "c1");
  assert.ok(primera?.enviadaEn);
  assert.equal(primera.intentos, 0);
  assert.equal("numero" in primera, false);
  await cambiarBache(ctx, bache.localId, { notasCata: "2" }, "c2");
  assert.deepEqual(await ids(ctx), ["alta", "c1", "c2"]);
  assert.deepEqual((await operacionesPendientes(ctx)).map((o) => o.operacionId), ["c1", "c2"]);
  assert.equal((await marcarEnviada(ctx, "c1"))?.enviadaEn, primera.enviadaEn);
});

test("marcarEnviada devuelve null si ya no se puede enviar", async () => {
  const ctx = contexto();
  await registrarBache(ctx, base, "alta");
  await registrarResultado(ctx, "alta", rechazo);
  const antes = ctx.base.filas("cola");
  assert.equal(await marcarEnviada(ctx, "alta"), null);
  assert.equal(await marcarEnviada(ctx, "no-existe"), null);
  assert.deepEqual(ctx.base.filas("cola"), antes);
});

test("registrar un resultado deja la operación como enviada", async () => {
  const ctx = contexto();
  await registrarBache(ctx, base, "alta");
  assert.equal((await op(ctx, "alta")).enviadaEn, null);
  await registrarResultado(ctx, "alta", { estado: "error", mensaje: "sin red" });
  assert.ok((await op(ctx, "alta")).enviadaEn);
});

test("al sincronizar se borra el payload, se conserva la fila y reintentar no crea otro", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await registrarResultado(ctx, "alta", { estado: "sincronizado" });
  const fila = await op(ctx, "alta");
  assert.equal(fila.payload, null);
  assert.deepEqual([fila.operacionId, fila.entidad, fila.localId, fila.breweryId, fila.accion],
    ["alta", "bache", bache.localId, "planta-a", "rpc"]);
  assert.equal((await registrarBache(ctx, base, "alta")).localId, bache.localId);
  assert.equal((await leerBaches(ctx)).length, 1);
  assert.equal((await leerCola(ctx)).length, 1);
});

test("reintentar una edición absorbida y ya sincronizada no la aplica otra vez", async () => {
  const ctx = contexto();
  const bache = await registrarBache(ctx, base, "alta");
  await cambiarBache(ctx, bache.localId, { notasCata: "1" }, "c1");
  await cambiarBache(ctx, bache.localId, { notasCata: "2" }, "c2");
  await registrarResultado(ctx, "c2", { estado: "sincronizado" });
  assert.equal((await cambiarBache(ctx, bache.localId, { notasCata: "1" }, "c1")).notasCata, "2");
  assert.deepEqual(await ids(ctx), ["alta", "c2"]);
});

test("«es este» funciona con operaciones posteriores sin payload y limpia el alta", async () => {
  const ctx = contexto();
  const bache = await trabar(ctx, "alta");
  await cambiarBache(ctx, bache.localId, { notasCata: "1" }, "c1");
  await registrarResultado(ctx, "c1", { estado: "sincronizado" });
  await cambiarBache(ctx, bache.localId, { notasCata: "2" }, "c2");
  await enlazarBacheExistente(ctx, "alta", "s1");
  assert.equal((await op(ctx, "alta")).payload, null);
  assert.equal((await op(ctx, "c1")).payload, null);
  assert.equal(idDe(await op(ctx, "c2")), "s1");
});

/* ───────── La transacción, los errores y el navegador ───────── */

test("dos registros que acaban con la misma clave: no se guarda nada", async () => {
  const memoria = baseEnMemoria();
  const fila = (breweryId: string, nota: string) => ({ breweryId, localId: "x", nota });
  await transaccion(memoria, ["baches"], "readwrite", (f) => { f.baches.push(fila("sin-cuenta", "uno"), fila("c-a", "dos")); });
  const antes = memoria.filas("baches");
  await assert.rejects(() => transaccion(memoria, ["baches"], "readwrite", (f) => {
    for (const x of f.baches as { breweryId: string }[]) x.breweryId = "c-a";
  }), /misma clave/);
  assert.deepEqual(memoria.filas("baches"), antes);
});

test("los borrados van antes que los puestos: una fila puede cambiar de lugar", async () => {
  const ctx = contexto();
  await guardarInsumoPropio(ctx, insumo, "alta");
  await transaccion(ctx.base, ["cola"], "readwrite", (filas) => {
    const vieja = { ...filas.cola.pop() } as { numero?: number };
    delete vieja.numero;
    filas.cola.push(vieja);
  });
  assert.deepEqual(await ids(ctx), ["alta"]);
});

test("la función de la transacción es síncrona y en modo lectura no se escribe", async () => {
  const ctx = contexto();
  await registrarBache(ctx, base, "alta");
  const antes = ctx.base.filas("cola");
  await assert.rejects(() => transaccion(ctx.base, ["cola"], "readwrite", async () => {}), /síncrona/);
  await transaccion(ctx.base, ["cola"], "readonly", (filas) => { filas.cola.length = 0; });
  assert.deepEqual(ctx.base.filas("cola"), antes);
});

test("el doble no deja repetir un operacionId ni reutiliza números", async () => {
  const memoria = baseEnMemoria();
  const poner = (fila: object) => memoria.ejecutar(["cola"], "readwrite", () => [{ tabla: "cola", poner: fila }]);
  await poner({ operacionId: "a" });
  await assert.rejects(() => poner({ operacionId: "a" }), { name: "ConstraintError" });
  await memoria.ejecutar(["cola"], "readwrite", () => [{ tabla: "cola", borrar: 1 }]);
  await poner({ operacionId: "b" });
  assert.deepEqual(memoria.filas("cola").map((f) => f.numero), [2]);
});

test("los errores de la base salen con su motivo", () => {
  const motivo = (name: string) => errorAlmacen({ name }).motivo;
  assert.equal(motivo("QuotaExceededError"), "sin_espacio");
  assert.equal(motivo("SecurityError"), "no_disponible");
  assert.equal(motivo("InvalidStateError"), "no_disponible");
  assert.equal(motivo("ConstraintError"), "otro");
});

test("sin IndexedDB la base real dice que no está disponible", async () => {
  assert.equal(typeof globalThis.indexedDB, "undefined");
  const ctx: ContextoLocal = { cerveceria: { id: "", localId: "planta-a", moneda: "COP" }, base: crearBaseLocal() };
  await assert.rejects(() => registrarBache(ctx, base), { motivo: "no_disponible" });
  await assert.rejects(() => leerBaches(ctx), { motivo: "no_disponible" });
});

test("pedir almacenamiento persistente nunca falla", async () => {
  assert.equal(await pedirPersistencia({ persist: async () => true }), true);
  assert.equal(await pedirPersistencia({ persist: async () => false }), false);
  assert.equal(await pedirPersistencia({ persist: async () => { throw new Error("no"); } }), false);
  assert.equal(await pedirPersistencia(undefined), false);
});

/* ───────── Editar no borra lo que solo vive en el equipo ───────── */

const deLaNube = { origen: { epoca: "e1", revision: "r1" }, releer: true };

test("editar un insumo conserva origen y releer, y no los manda en la operación", async () => {
  const ctx = contexto();
  const creado = await guardarInsumoPropio(ctx, insumo, "a");
  ctx.base.retocar<Record<string, unknown>>("insumos", (filas) => Object.assign(filas[0], deLaNube));
  await guardarInsumoPropio(ctx, { ...insumo, notas: "otra" }, "b", creado.localId);
  const [editado] = await leerInsumosPropios(ctx);
  assert.deepEqual([editado.origen, editado.releer], [deLaNube.origen, true]);
  const enviado = (await op(ctx, "b")).payload as object;
  assert.ok(!("origen" in enviado) && !("releer" in enviado));
});

test("editar un bache conserva origen y releer, y no los manda en la operación", async () => {
  const ctx = contexto();
  const creado = await registrarBache(ctx, base, "a");
  ctx.base.retocar<Record<string, unknown>>("baches", (filas) => Object.assign(filas[0], deLaNube));
  await cambiarBache(ctx, creado.localId, { notasCata: "x" }, "b");
  const [editado] = await leerBaches(ctx);
  assert.deepEqual([editado.origen, editado.releer, editado.notasCata], [deLaNube.origen, true, "x"]);
  const enviado = (await op(ctx, "b")).payload as object;
  assert.ok(!("origen" in enviado) && !("releer" in enviado));
});
