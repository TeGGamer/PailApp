/**
 * Salir de un conflicto contra la nube de mentira (contrato §5; §7, 9, 15, 16 y 19).
 * Correr con: npx tsx --test pruebas/nube-conflictos.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  borrarBache, cambiarBache, confirmarBacheDistinto, leerBaches, registrarBache, type BacheLocal,
} from "../lib/almacen-baches";
import { leerCola, type FilaCola } from "../lib/almacen-insumos-propios";
import { opcionesDe, type Eleccion } from "../lib/conflicto";
import { salirLocal } from "../lib/cuenta-local";
import { type AjustesLocales, type CerveceriaLocal } from "../lib/db/tipos-bd";
import type { FilaBache } from "../lib/nube/respuestas";
import { copiaLocal, restaurarLocal } from "../lib/respaldo-local";
import { descartar, enlazar, resolver, volverAIntentar, yaNoEsta } from "../lib/sync-local";
import { baseEnMemoria } from "./base-en-memoria";
import { ALTA, BAJA, C1, entrada, equipo, es, OTRA, uuid, type Equipo } from "./equipo-sync";
import { json, type Peticion } from "./nube-falsa";

const RESUELTA = { que: "resuelta" } as const;
const VOLVER = { que: "volver_a_mostrar" } as const;
const C2 = uuid(5);
const NUEVA = uuid(6);

const parches = (e: Equipo) => e.nube.peticiones.filter(es("PATCH", "baches"));
const misBaches = (e: Equipo) => e.base.filas<BacheLocal>("baches");
const foto = (e: Equipo) => JSON.stringify([misBaches(e), e.base.filas("cola")]);
const abiertas = async (e: Equipo) => (await leerCola(e.ctx)).filter((o) => o.sincronizacion.estado !== "sincronizado");

/** Un bache ya subido y bajado: con época, como en uso. */
async function subido() {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  await e.subida.subir(ALTA);
  await e.bajada.bajar();
  e.nube.peticiones.length = 0;
  return { ...e, localId: b.localId, id: (await e.bache()).id };
}
type Subido = Awaited<ReturnType<typeof subido>>;

/** Lo que la pantalla enseñaría ahora. */
async function visto(e: Subido) {
  const suyas = (await abiertas(e)).filter((o) => o.localId === e.localId);
  const estado = suyas[0]?.sincronizacion;
  return {
    localId: e.localId, operaciones: suyas.map((o) => o.operacionId),
    revision: estado?.estado === "conflicto" ? (estado.nube as BacheLocal).origen!.revision : "",
  };
}

/** Aquí se edita algo, otro edita en la nube y al subir chocan. */
async function chocado(aqui: Parameters<typeof cambiarBache>[2], alla: Record<string, unknown>) {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, aqui, C1);
  e.nube.tocar(e.id, alla);
  assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "conflicto" });
  e.nube.peticiones.length = 0;
  return e;
}

const elegir = async (e: Subido, eleccion: Eleccion, operacionId = NUEVA) =>
  resolver(e.base, await visto(e), eleccion, operacionId);

/* ───────── Elegir ───────── */

test("elegir por dato y juntar notas: sale una operación nueva sobre la fila mostrada", async () => {
  const e = await chocado({ notasCata: "mía", ogReal: 1.05 }, { notas_cata: "suya", fg_real: 1.012 });
  assert.deepEqual(await elegir(e, { notasCata: "juntar", ogReal: "equipo", fgReal: "nube" }), RESUELTA);

  const [op] = await abiertas(e);
  assert.deepEqual([op.operacionId, op.accion, op.sincronizacion.estado, op.absorbidas, op.enviadaEn],
    [NUEVA, "cambio", "pendiente", [C1], null]);
  assert.equal((await leerCola(e.ctx)).filter((o) => o.operacionId === C1).length, 0);
  assert.deepEqual(["origen", "releer"].filter((k) => k in (op.payload as object)), []);
  const bache = await e.bache();
  assert.deepEqual([bache.notasCata, bache.ogReal, bache.fgReal], ["mía\n\nsuya", 1.05, 1.012]);
  assert.equal(bache.origen!.revision, e.nube.baches[0].revision);
  assert.equal(bache.ultimaOperacionId, NUEVA);

  assert.deepEqual(await e.subida.subir(NUEVA), { que: "subida" });
  const [fila] = e.nube.baches;
  assert.deepEqual([fila.notas_cata, fila.og_real, fila.fg_real], ["mía\n\nsuya", 1.05, 1.012]);
});

test("todo de la nube cierra sin enviar", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  assert.deepEqual(await elegir(e, "nube"), RESUELTA);
  assert.deepEqual(await abiertas(e), []);
  assert.equal((await e.bache()).notasCata, "suya");
  assert.equal((await e.sinc(C1)).estado, "sincronizado");
  assert.equal(parches(e).length, 0);
  assert.deepEqual(await e.subida.subirCola(), null);
});

test("lo que la base rechazaría no se guarda y nada cambia", async () => {
  const e = await chocado({ notasProceso: "mía" }, { notas_cata: "x", estado: "cerrado", merma_envasado_ml: 0 });
  const antes = foto(e);
  assert.deepEqual(await elegir(e, { estado: "nube", notasProceso: "equipo", notasCata: "nube" }),
    { que: "no_se_puede", motivo: "El bache está cerrado en la nube: solo cambian las notas de cata." });
  assert.equal(foto(e), antes);
});

test("con dos pestañas: si la otra guardó algo, no se resuelve y se vuelve a mostrar", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  const mostrado = await visto(e);
  await cambiarBache(e.ctx, e.localId, { notasProceso: "otra pestaña" }, C2);
  const antes = foto(e);
  assert.deepEqual(await resolver(e.base, mostrado, "nube"), VOLVER);
  assert.deepEqual(await resolver(e.base, { ...await visto(e), revision: "otra" }, "nube"), VOLVER);
  assert.equal(foto(e), antes);
  assert.deepEqual(await elegir(e, "nube"), RESUELTA);
});

test("si no hay conflicto, o el bache ya no está, se vuelve a mostrar", async () => {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "mía" }, C1);
  const antes = foto(e);
  assert.deepEqual(await elegir(e, "nube"), VOLVER);
  assert.deepEqual(await resolver(e.base, { localId: "no", operaciones: [], revision: "" }, "nube"), VOLVER);
  assert.deepEqual(await resolver(e.base, { localId: e.localId, operaciones: [], revision: "" }, "nube"), VOLVER);
  assert.equal(foto(e), antes);
});

test("un segundo conflicto: la nube cambió mientras se elegía", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  e.nube.tocar(e.id, { notas_cata: "tercera" });
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  assert.deepEqual(await e.subida.subir(NUEVA), { que: "anotada", estado: "conflicto" });
  assert.equal(e.nube.baches[0].notas_cata, "tercera");
  assert.equal((await e.bache()).notasCata, "mía");
  assert.deepEqual(await elegir(e, "equipo", OTRA), RESUELTA);
  assert.deepEqual(await e.subida.subir(OTRA), { que: "subida" });
  assert.equal(e.nube.baches[0].notas_cata, "mía");
});

test("la respuesta tardía del primer envío no cierra la elección", async () => {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "mía" }, C1);
  let soltar = () => {};
  const tarde = new Promise<void>((r) => { soltar = r; });
  let primero = true;
  let salio = () => {};
  const enviado = new Promise<void>((r) => { salio = r; });
  e.nube.interceptar = (p: Peticion) => {
    if (!es("PATCH", "baches")(p) || !primero) return undefined;
    primero = false;
    const respuesta = e.nube.normal(p);
    salio();
    return tarde.then(() => respuesta) as never;
  };
  const vieja = e.subida.subir(C1);
  await enviado;
  e.nube.tocar(e.id, { notas_cata: "otro" });
  assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "conflicto" });
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  soltar();
  assert.deepEqual(await vieja, { que: "nada" });
  assert.deepEqual((await abiertas(e)).map((o) => [o.operacionId, o.sincronizacion.estado]), [[NUEVA, "pendiente"]]);
});

test("elegir la de la nube después de que la bajada se saltó una versión termina en la última", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  e.nube.tocar(e.id, { notas_cata: "última" });
  await e.bajada.bajar();
  assert.equal((await e.bache()).releer, true);
  assert.deepEqual(await elegir(e, "nube"), RESUELTA);
  assert.deepEqual([(await e.bache()).notasCata, (await e.bache()).releer], ["suya", true]);
  await e.bajada.releer();
  assert.deepEqual([(await e.bache()).notasCata, (await e.bache()).releer], ["última", undefined]);
});

/* ───────── Borrados ───────── */

const borrado = { deleted_at: "2026-12-12T00:00:00+00:00" };

test("borrado en la nube: recuperarlo con mis datos, aunque después se vuelva a editar", async () => {
  const e = await chocado({ notasCata: "mía" }, borrado);
  const [{ sincronizacion }] = await abiertas(e);
  assert.ok(sincronizacion.estado === "conflicto");
  assert.equal(opcionesDe(await e.bache(), sincronizacion.nube as BacheLocal).borrado, "en_la_nube");
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  assert.equal((await e.bache()).deletedAt, null);
  // La edición siguiente se junta con la de recuperar.
  await cambiarBache(e.ctx, e.localId, { notasProceso: "más" }, C2);
  assert.equal((await abiertas(e)).length, 1);
  assert.deepEqual(await e.subida.subir(C2), { que: "subida" });
  const [fila] = e.nube.baches;
  assert.deepEqual([fila.deleted_at, fila.notas_cata, fila.notas_proceso], [null, "mía", "más"]);
  assert.equal((await e.bache()).deletedAt, null);
});

test("borrado en la nube: dejarlo borrado no envía nada", async () => {
  const e = await chocado({ notasCata: "mía" }, borrado);
  assert.deepEqual(await elegir(e, "nube"), RESUELTA);
  assert.equal((await e.bache()).deletedAt, borrado.deleted_at);
  assert.deepEqual(await abiertas(e), []);
  assert.equal(parches(e).length, 0);
});

test("borrado en la nube y cerrado: se recupera solo con mis notas de cata", async () => {
  const e = await chocado({ notasCata: "mía", notasProceso: "no sube" },
    { ...borrado, estado: "cerrado", merma_envasado_ml: 0 });
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  assert.deepEqual(await e.subida.subir(NUEVA), { que: "subida" });
  const [fila] = e.nube.baches;
  assert.deepEqual([fila.deleted_at, fila.notas_cata, fila.notas_proceso, fila.estado], [null, "mía", "", "cerrado"]);
});

/** Aquí se borra y en la nube alguien lo edita. */
async function bajaChocada(alla: Record<string, unknown> = { notas_cata: "suya" }) {
  const e = await subido();
  await borrarBache(e.ctx, e.localId, BAJA);
  e.nube.tocar(e.id, alla);
  assert.deepEqual(await e.subida.subir(BAJA), { que: "anotada", estado: "conflicto" });
  return e;
}

test("borrado aquí: borrarlo manda una baja nueva", async () => {
  const e = await bajaChocada();
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  const [op] = await abiertas(e);
  assert.deepEqual([op.operacionId, op.accion, op.absorbidas], [NUEVA, "baja", [BAJA]]);
  assert.deepEqual(await e.subida.subir(NUEVA), { que: "subida" });
  assert.ok(e.nube.baches[0].deleted_at);
  assert.equal(e.nube.baches[0].notas_cata, "suya");
});

test("borrado aquí: conservarlo toma la fila de la nube", async () => {
  const e = await bajaChocada();
  assert.deepEqual(await elegir(e, "nube"), RESUELTA);
  assert.deepEqual([(await e.bache()).deletedAt, (await e.bache()).notasCata], [null, "suya"]);
  assert.deepEqual(await abiertas(e), []);
});

/* ───────── Se cierra solo ───────── */

test("si los dos escribieron lo mismo, se cierra solo", async () => {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "igual" }, C1);
  // Nunca salió: la segunda edición se junta con la primera.
  await cambiarBache(e.ctx, e.localId, { ogReal: 1.01115 }, C2);
  e.nube.tocar(e.id, { notas_cata: "igual", og_real: 1.0112 });
  assert.deepEqual(await e.subida.subir(C2), { que: "subida" });
  assert.deepEqual(await abiertas(e), []);
  assert.equal(parches(e).length, 1);
  assert.equal((await e.bache()).origen!.revision, e.nube.baches[0].revision);
});

test("si los dos lo borraron, se cierra solo", async () => {
  const e = await subido();
  await borrarBache(e.ctx, e.localId, BAJA);
  e.nube.tocar(e.id, { ...borrado, notas_cata: "otra" });
  assert.deepEqual(await e.subida.subir(BAJA), { que: "subida" });
  assert.deepEqual(await abiertas(e), []);
});

test("al cerrarse solo se cierran todas las operaciones del bache", async () => {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "igual" }, C1);
  e.nube.caida = true;
  await e.subida.subir(C1);
  e.nube.caida = false;
  await cambiarBache(e.ctx, e.localId, { notasProceso: "también" }, C2);
  assert.equal((await abiertas(e)).length, 2);
  e.nube.tocar(e.id, { notas_cata: "igual", notas_proceso: "también" });
  assert.deepEqual(await e.subida.subir(C1), { que: "subida" });
  assert.deepEqual(await abiertas(e), []);
});

test("recuperar con los mismos datos también se envía", async () => {
  const e = await chocado({ notasCata: "igual" }, { ...borrado, notas_cata: "igual" });
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  assert.deepEqual(await e.subida.subir(NUEVA), { que: "subida" });
  assert.equal(e.nube.baches[0].deleted_at, null);
});

test("una baja pendiente no se cierra porque los datos coincidan, ni al revés", async () => {
  const baja = await bajaChocada({ resumen_agente: "otro" });
  assert.equal((await abiertas(baja)).length, 1);

  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "igual" }, C1);
  e.nube.tocar(e.id, { ...borrado, notas_cata: "igual" });
  assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "conflicto" });
});

test("un alta que ya estaba y dice lo mismo que la cola se cierra entera", async () => {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  let primero = true;
  e.nube.interceptar = (p) => {
    if (!es("POST", "registrar_bache")(p) || !primero) return undefined;
    primero = false;
    e.nube.normal(p);
    throw new TypeError("fetch failed");
  };
  await e.subida.subir(ALTA);
  await cambiarBache(e.ctx, b.localId, { notasCata: "igual" }, C1);
  e.nube.tocar(e.nube.baches[0].id, { notas_cata: "igual" });
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  assert.deepEqual(await abiertas(e), []);
});

/* ───────── Descartar ───────── */

/** La nube rechaza el cambio y detrás hay otro. */
async function rechazado() {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "mala" }, C1);
  e.nube.interceptar = (p) => (es("PATCH", "baches")(p) ? json({ code: "23514", message: "no" }, 400) : undefined);
  await e.subida.subir(C1);
  e.nube.interceptar = null;
  assert.equal((await e.sinc(C1)).estado, "rechazada");
  await cambiarBache(e.ctx, e.localId, { notasProceso: "detrás" }, C2);
  return e;
}

test("descartar tira lo mostrado y la relectura trae la nube, aunque la versión sea la misma", async () => {
  const e = await rechazado();
  assert.deepEqual(await descartar(e.base, await visto(e)), RESUELTA);
  assert.deepEqual(await abiertas(e), []);
  // Sin red se sigue viendo lo local.
  assert.deepEqual([(await e.bache()).notasCata, (await e.bache()).releer], ["mala", true]);
  await e.bajada.releer();
  const bache = await e.bache();
  assert.deepEqual([bache.notasCata, bache.notasProceso, bache.releer], ["", "", undefined]);
  assert.ok(bache.origen);
});

test("descartar una baja rechazada devuelve el bache", async () => {
  const e = await subido();
  await borrarBache(e.ctx, e.localId, BAJA);
  e.nube.interceptar = (p) => (es("PATCH", "baches")(p) ? json({ code: "23514", message: "no" }, 400) : undefined);
  await e.subida.subir(BAJA);
  e.nube.interceptar = null;
  assert.deepEqual(await descartar(e.base, await visto(e)), RESUELTA);
  await e.bajada.releer();
  assert.equal((await e.bache()).deletedAt, null);
});

test("descartar no hace nada si la cola ya no es la mostrada o no está rechazada", async () => {
  const e = await rechazado();
  const mostrado = await visto(e);
  const antes = foto(e);
  assert.deepEqual(await descartar(e.base, { ...mostrado, operaciones: [C1] }), VOLVER);
  assert.equal(foto(e), antes);

  const otro = await subido();
  await cambiarBache(otro.ctx, otro.localId, { notasCata: "mía" }, C1);
  assert.deepEqual(await descartar(otro.base, await visto(otro)), VOLVER);
  assert.equal((await abiertas(otro)).length, 1);
});

test("un alta rechazada no se descarta nunca: es la única copia", async () => {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  e.base.retocar<FilaCola>("cola", (f) => {
    f[0].sincronizacion = { estado: "rechazada", motivo: "invalida", mensaje: "no" };
  });
  const antes = foto(e);
  await assert.rejects(() => descartar(e.base, { localId: b.localId, operaciones: [ALTA] }), /única copia/);
  assert.equal(foto(e), antes);
});

/* ───────── «Es este» ───────── */

type Cambios = Partial<Parameters<typeof registrarBache>[1]>;

/** Otro equipo ya subió el bache; aquí se registró uno parecido y la nube preguntó. */
async function duplicado(mio: Cambios = {}) {
  const otro = await subido();
  const e = equipo(otro.nube, otro.cerveceria);
  const b = await registrarBache(e.ctx, { ...entrada, ...mio }, OTRA);
  assert.deepEqual(await e.subida.subir(OTRA), { que: "anotada", estado: "posible_duplicado" });
  e.nube.peticiones.length = 0;
  return { ...e, localId: b.localId, id: otro.id, suyo: otro.localId, otro };
}

for (const bajado of [false, true]) {
  const como = bajado ? "ya bajado" : "sin bajar";

  test(`es este, ${como}, con los datos iguales: queda el de la nube y se quita el local`, async () => {
    const e = await duplicado();
    if (bajado) await e.bajada.bajar();
    assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "enlazado" });
    const [bache, ...demas] = misBaches(e);
    assert.equal(demas.length, 0);
    assert.deepEqual([bache.id, bache.localId], [e.id, e.suyo]);
    assert.deepEqual([bache.origen!.epoca, e.cuenta().epoca], ["epoca-0", "epoca-0"]);
    assert.equal(bache.insumos.length, e.nube.lineas.filter((l) => l.batch_id === e.id).length);
    assert.deepEqual(await abiertas(e), []);
    // No vuelve a subir ni se duplica al bajar.
    assert.equal(await e.subida.subirCola(), null);
    await e.bajada.bajar();
    assert.equal(misBaches(e).length, 1);
    assert.equal(e.nube.baches.length, 1);
  });

  test(`es este, ${como}, con una nota escrita al crear: queda en conflicto y no se pierde`, async () => {
    const e = await duplicado({ notasCata: "escrita al crear" });
    if (bajado) await e.bajada.bajar();
    assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "en_conflicto" });
    const [bache, ...demas] = misBaches(e);
    assert.equal(demas.length, 0);
    assert.deepEqual([bache.id, bache.localId, bache.notasCata], [e.id, e.suyo, "escrita al crear"]);
    const [op] = await abiertas(e);
    assert.deepEqual([op.accion, op.localId, op.sincronizacion.estado, op.absorbidas],
      ["cambio", e.suyo, "conflicto", [OTRA]]);
    const enElOtro = { ...e, localId: e.suyo };
    assert.deepEqual(await elegir(enElOtro, "equipo"), RESUELTA);
    assert.deepEqual(await e.subida.subir(NUEVA), { que: "subida" });
    assert.equal(e.nube.baches[0].notas_cata, "escrita al crear");
  });
}

test("es este encuentra el candidato ya bajado por su id, aunque aquí tenga otro localId", async () => {
  const e = await duplicado();
  await e.bajada.bajar();
  e.base.retocar<BacheLocal>("baches", (f) => { f.find((b) => b.id === e.id)!.localId = "enlazado-antes"; });
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "enlazado" });
  assert.deepEqual(misBaches(e).map((b) => [b.id, b.localId]), [[e.id, "enlazado-antes"]]);
});

test("es este absorbe el alta y las ediciones que venían detrás", async () => {
  const e = await duplicado();
  await cambiarBache(e.ctx, e.localId, { notasCata: "después" }, C1);
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "en_conflicto" });
  const [op, ...demas] = await abiertas(e);
  assert.equal(demas.length, 0);
  assert.deepEqual(op.absorbidas, [OTRA, C1]);
  assert.equal(misBaches(e)[0].notasCata, "después");
});

test("es este no enlaza si el candidato tiene cambios sin subir", async () => {
  const e = await duplicado({ notasCata: "mía" });
  await e.bajada.bajar();
  await cambiarBache(e.ctx, e.suyo, { notasProceso: "pendiente" }, C1);
  const antes = foto(e);
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "cambios_sin_subir" });
  assert.equal(foto(e), antes);
});

test("es este no enlaza un bache dado de baja: solo es otro o dejarlo borrado", async () => {
  const e = await duplicado();
  await borrarBache(e.ctx, e.localId, BAJA);
  const antes = foto(e);
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "local_borrado" });
  assert.equal(foto(e), antes);
});

const desaparece: [string, (e: Awaited<ReturnType<typeof duplicado>>) => void][] = [
  ["otro equipo lo borró", (e) => { e.nube.tocar(e.id, borrado); }],
  ["ya no está", (e) => { e.nube.baches.length = 0; }],
];
for (const [nombre, hacer] of desaparece) {
  test(`es este, pero ${nombre}: el local se queda y el alta vuelve a la cola con su id`, async () => {
    const e = await duplicado();
    hacer(e);
    assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "ya_no_esta" });
    assert.deepEqual((await abiertas(e)).map((o) => [o.operacionId, o.sincronizacion.estado]), [[OTRA, "pendiente"]]);
    assert.equal(misBaches(e).length, 1);
    assert.deepEqual(await e.subida.subir(OTRA), { que: "subida" });
  });
}

test("es este confirma que sigue siendo miembro antes de decir que no aparece", async () => {
  const e = await duplicado();
  e.nube.roles.set(`${e.cerveceria} u-ana`, null);
  const antes = foto(e);
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "parar", motivo: "sin_acceso" });
  assert.equal(foto(e), antes);
});

test("es este sin red, con líneas cortadas o a mitad de cambiar de cuenta no toca nada", async () => {
  const e = await duplicado();
  const antes = foto(e);
  e.nube.caida = true;
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "parar", motivo: "sin_red" });
  e.nube.caida = false;
  e.nube.limites.maximo = 1;
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "parar", motivo: "lineas_cortadas" });
  e.nube.limites.maximo = 1000;
  assert.equal(foto(e), antes);

  e.nube.interceptar = (p) => {
    if (p.ruta.endsWith("cerveceria_cambios")) {
      e.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; });
    }
    return undefined;
  };
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "parar", motivo: "cambio_cuenta" });
  assert.equal(foto(e), antes);
});

test("es este solo vale para un alta en posible duplicado y un candidato de su lista", async () => {
  const e = await duplicado();
  const antes = foto(e);
  assert.deepEqual(await e.bajada.esEste(OTRA, "ajeno"), VOLVER);
  assert.deepEqual(await e.bajada.esEste(C1, e.id), VOLVER);
  assert.equal(foto(e), antes);
  await confirmarBacheDistinto(e.ctx, OTRA);
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), VOLVER);
});

test("de dos decisiones sobre el mismo duplicado vale una sola", async () => {
  const e = await duplicado();
  await e.bajada.esEste(OTRA, e.id);
  await assert.rejects(() => confirmarBacheDistinto(e.ctx, OTRA), /duplicado/);
});

test("enlazar no guarda con otra cuenta ni otra época", async () => {
  const e = await duplicado();
  const antes = foto(e);
  const sello = { activa: e.cerveceria, epoca: e.cuenta().epoca };
  assert.equal(await enlazar(e.base, { ...sello, activa: "otra" }, OTRA, e.id, null), "cambio");
  assert.equal(await enlazar(e.base, { ...sello, epoca: "otra" }, OTRA, e.id, null), "movida");
  assert.equal(foto(e), antes);
});

test("si falla la escritura, «es este» no deja nada a medias", async () => {
  const e = await duplicado({ notasCata: "mía" });
  await e.bajada.bajar();
  const antes = foto(e);
  e.base.fallarAlPoner("cola");
  await assert.rejects(() => e.bajada.esEste(OTRA, e.id), { motivo: "sin_espacio" });
  assert.equal(foto(e), antes);
});

test("un segundo duplicado del mismo bache se junta en el mismo registro", async () => {
  const e = await duplicado();
  await e.bajada.esEste(OTRA, e.id);
  await registrarBache(e.ctx, { ...entrada, confirmadoDistinto: true }, C2);
  e.base.retocar<FilaCola>("cola", (f) => {
    const alta = f.find((o) => o.operacionId === C2)!;
    alta.sincronizacion = { estado: "posible_duplicado", candidatos: [{
      batchId: e.id, numeroBache: 1, nombreReceta: "x", fechaCoccion: "2026-12-10", litrosLoteMl: null,
      creadoPorNombre: "y",
    }] };
  });
  assert.deepEqual(await e.bajada.esEste(C2, e.id), { que: "enlazado" });
  assert.equal((await leerBaches(e.ctx, true)).filter((b) => b.id === e.id).length, 1);
  assert.equal(misBaches(e).length, 1);
});

test("una copia de seguridad con un conflicto de «es este» o ya resuelto se restaura entera", async () => {
  const e = await duplicado({ notasCata: "mía" });
  await e.bajada.esEste(OTRA, e.id);
  for (const resuelto of [false, true]) {
    if (resuelto) await elegir({ ...e, localId: e.suyo }, "equipo");
    const otra = baseEnMemoria();
    const r = await restaurarLocal(otra, JSON.parse(JSON.stringify((await copiaLocal(e.base)).copia)));
    assert.deepEqual([r.descartados, r.entraron.baches], [[], 1], `resuelto: ${resuelto}`);
  }
});

/* ───────── Los de la revisión de la 6c ───────── */

test("borrado en los dos con el conflicto ya abierto: elegir «lo de este equipo» no lo revive", async () => {
  const e = await chocado({ notasCata: "mía" }, borrado);
  await borrarBache(e.ctx, e.localId, BAJA);
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  assert.deepEqual(await abiertas(e), []);
  assert.notEqual((await leerBaches(e.ctx, true))[0].deletedAt, null);
  assert.equal(await e.subida.subirCola(), null);
  assert.equal(parches(e).length, 0);
});

test("es este no enlaza con un candidato que aquí ya se bajó como borrado, aunque la lectura sea de antes", async () => {
  const e = await duplicado();
  await e.bajada.bajar();
  const [fila] = e.nube.baches;
  const vieja = structuredClone(fila) as unknown as FilaBache;
  vieja.bache_insumos = [];
  // Otra pestaña baja el borrado entre la lectura de la fila y el enlace.
  e.base.retocar<BacheLocal>("baches", (f) => {
    Object.assign(f.find((b) => b.id === e.id)!, { deletedAt: borrado.deleted_at, version: vieja.version + 1 });
  });
  const antes = misBaches(e).length;
  const sello = { activa: e.cerveceria, epoca: e.cuenta().epoca };
  assert.equal(await enlazar(e.base, sello, OTRA, e.id, vieja, NUEVA), "ya_no_esta");
  assert.equal(misBaches(e).length, antes);
  assert.equal((await e.sinc(OTRA)).estado, "pendiente");
});

test("descartado y la nube restaurada sin él antes de releer: avisa que ya no está y no se quita", async () => {
  const e = await rechazado();
  await descartar(e.base, await visto(e));
  e.nube.baches.length = 0;
  e.nube.epocas.set(e.cerveceria, "e2");
  assert.deepEqual(await e.bajada.bajar(), { que: "completa" });
  assert.equal(yaNoEsta(misBaches(e)[0], e.cuenta(), await leerCola(e.ctx)), true);
});

test("descartado y sin releer: salir no lo quita y la copia de seguridad lo admite", async () => {
  const e = await rechazado();
  await descartar(e.base, await visto(e));
  const copia = JSON.parse(JSON.stringify((await copiaLocal(e.base)).copia));
  const restaurado = await restaurarLocal(baseEnMemoria(), copia);
  assert.deepEqual([restaurado.descartados, restaurado.entraron.baches], [[], 1]);
  assert.deepEqual(await salirLocal(e.base, e.cerveceria, e.cuenta().epoca), { quitados: 0, ocultos: 1 });
});

test("descartado, la bajada pisa el registro aunque la versión sea la misma", async () => {
  const e = await rechazado();
  await descartar(e.base, await visto(e));
  e.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].marca = 0; });
  await e.bajada.bajar();
  assert.equal((await e.bache()).notasCata, "");
});

test("si cambió una operación y no la cantidad, se vuelve a mostrar", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  await cambiarBache(e.ctx, e.localId, { notasProceso: "uno" }, C2);
  const mostrado = await visto(e);
  await cambiarBache(e.ctx, e.localId, { notasProceso: "dos" }, uuid(7));
  assert.equal((await visto(e)).operaciones.length, mostrado.operaciones.length);
  const antes = foto(e);
  assert.deepEqual(await resolver(e.base, mostrado, "nube"), VOLVER);
  assert.equal(foto(e), antes);
});

test("es este con los datos iguales cierra también lo que venía detrás", async () => {
  const e = await duplicado();
  await cambiarBache(e.ctx, e.localId, { notasCata: "" }, C1);
  assert.equal((await abiertas(e)).length, 2);
  assert.deepEqual(await e.bajada.esEste(OTRA, e.id), { que: "enlazado" });
  assert.deepEqual(await abiertas(e), []);
});

/* ───────── «Volver a intentar» un alta rechazada (spec 6e, 3) ───────── */

/** En la nube y, como tras una bajada, en la cuenta del equipo. */
function archivar(e: Equipo, fecha: string | null) {
  e.nube.cervecerias[0].archivada_en = fecha;
  e.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].archivadaEn = fecha; });
}

const ROTAS = [
  ["archivada", (e: Equipo) => archivar(e, "2026-12-20"), (e: Equipo) => archivar(e, null)],
  ["sin_permiso", (e: Equipo) => { e.nube.roles.set(`${e.cerveceria} u-ana`, "lectura"); },
    (e: Equipo) => { e.nube.roles.clear(); }],
] as const;

/** Lo que la pantalla enseñaría del único bache del equipo. */
async function suyo(e: Equipo) {
  return { localId: (await e.bache()).localId, operaciones: (await abiertas(e)).map((o) => o.operacionId) };
}

async function rechazada(motivo: "archivada" | "sin_permiso" = "sin_permiso") {
  const e = equipo();
  const [, romper, arreglar] = ROTAS.find(([m]) => m === motivo)!;
  await registrarBache(e.ctx, entrada, ALTA);
  romper(e);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "anotada", estado: "rechazada" });
  return { ...e, romper: () => romper(e), arreglar: () => arreglar(e) };
}

for (const [motivo] of ROTAS) {
  test(`rechazada por ${motivo}: se arregla en la nube y el mismo envío sube`, async () => {
    const e = await rechazada(motivo);
    assert.equal((await e.sinc(ALTA)).motivo, motivo);
    e.arreglar();
    // Sola no vuelve a salir.
    await e.subida.subirCola();
    assert.equal(e.nube.baches.length, 0);
    const antes = { op: (await abiertas(e))[0], baches: misBaches(e) };
    assert.deepEqual(await volverAIntentar(e.base, await suyo(e)), RESUELTA);
    // Mismo id, mismos datos, `enviadaEn` e `intentos`: solo cambia el estado.
    assert.deepEqual((await abiertas(e))[0], { ...antes.op, sincronizacion: { estado: "pendiente" } });
    assert.deepEqual(misBaches(e), antes.baches);
    await e.subida.subirCola();
    assert.equal(e.nube.baches.length, 1);
    assert.equal(e.nube.baches[0].ultima_operacion_id, ALTA);
    assert.deepEqual(await abiertas(e), []);
  });
}

test("si la nube la rechaza otra vez, vuelve a rechazada con el motivo nuevo y el bache sigue aquí", async () => {
  const e = await rechazada("sin_permiso");
  e.arreglar();
  archivar(e, "2026-12-20");
  await volverAIntentar(e.base, await suyo(e));
  await e.subida.subirCola();
  assert.equal((await e.sinc(ALTA)).motivo, "archivada");
  assert.equal(misBaches(e).length, 1);
  assert.equal(e.nube.baches.length, 0);
});

for (const detras of ["una edición", "una baja"] as const) {
  test(`con ${detras} detrás: no se toca, y sale después del alta`, async () => {
    const e = await rechazada();
    const { localId } = await e.bache();
    if (detras === "una baja") await borrarBache(e.ctx, localId, BAJA);
    else await cambiarBache(e.ctx, localId, { notasCata: "después" }, C1);
    const antes = (await abiertas(e)).slice(1);
    assert.equal(antes.length, 1);
    e.arreglar();
    assert.deepEqual(await volverAIntentar(e.base, await suyo(e)), RESUELTA);
    assert.deepEqual((await abiertas(e)).slice(1), antes);
    await e.subida.subirCola();
    const [fila] = e.nube.baches as { notas_cata: string; deleted_at: string | null }[];
    assert.equal(e.nube.baches.length, 1);
    if (detras === "una baja") assert.ok(fila.deleted_at);
    else assert.equal(fila.notas_cata, "después");
    assert.deepEqual(await abiertas(e), []);
  });
}

test("tras una respuesta perdida y un rechazo, sigue habiendo un solo bache en la nube", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.nube.interceptar = (p) => {
    if (!es("POST", "registrar_bache")(p)) return undefined;
    e.nube.normal(p);
    throw new TypeError("fetch failed");
  };
  await e.subida.subir(ALTA);
  e.nube.interceptar = null;
  assert.equal(e.nube.baches.length, 1);
  e.nube.cervecerias[0].archivada_en = "2026-12-20";
  await e.subida.subir(ALTA);
  assert.equal((await e.sinc(ALTA)).estado, "rechazada");
  e.nube.cervecerias[0].archivada_en = null;
  await volverAIntentar(e.base, await suyo(e));
  await e.subida.subirCola();
  assert.equal(e.nube.baches.length, 1);
  assert.deepEqual(await abiertas(e), []);
});

test("dos toques seguidos: el segundo vuelve a mostrar", async () => {
  const e = await rechazada();
  const mostrado = await suyo(e);
  assert.deepEqual(await volverAIntentar(e.base, mostrado), RESUELTA);
  const antes = foto(e);
  assert.deepEqual(await volverAIntentar(e.base, mostrado), VOLVER);
  assert.equal(foto(e), antes);
});

test("solo un alta rechazada y tal como se mostró: lo demás no cambia nada", async () => {
  // Pendiente.
  const pendiente = equipo();
  await registrarBache(pendiente.ctx, entrada, ALTA);
  // Un cambio rechazado, no un alta.
  const cambio = await subido();
  await cambiarBache(cambio.ctx, cambio.localId, { notasCata: "x" }, C1);
  cambio.nube.roles.set(`${cambio.cerveceria} u-ana`, "lectura");
  await cambio.subida.subir(C1);
  assert.equal((await cambio.sinc(C1)).estado, "rechazada");
  // Mientras se miraba, otra pestaña guardó algo.
  const movida = await rechazada();
  const viejo = await suyo(movida);
  await cambiarBache(movida.ctx, viejo.localId, { notasCata: "y" }, C1);
  for (const [e, mostrado] of [
    [pendiente, await suyo(pendiente)], [cambio, await visto(cambio)], [movida, viejo],
  ] as const) {
    const antes = foto(e);
    assert.deepEqual(await volverAIntentar(e.base, mostrado), VOLVER);
    assert.equal(foto(e), antes);
  }
});

/* ───────── La `nube` de un conflicto dañada o ajena (Astra, 6e) ───────── */

const DANADAS: [string, (nube: BacheLocal) => unknown][] = [
  ["de otra cervecería", (n) => ({ ...n, breweryId: uuid(90) })],
  ["de otro bache", (n) => ({ ...n, localId: uuid(91) })],
  ["a medias", ({ breweryId, localId, origen }) => ({ breweryId, localId, origen })],
  ["vacía", () => ({})],
  // Sin revisión, resolver diría siempre «vuelve a mostrar».
  ["sin origen", (n) => ({ ...n, origen: undefined })],
  ["sin receta", (n) => ({ ...n, recetaCongelada: undefined })],
  ["sin líneas", (n) => ({ ...n, insumos: undefined })],
  ["sin revisión", (n) => ({ ...n, origen: { epoca: n.origen!.epoca, revision: "" } })],
];

/** Cambia la `nube` del conflicto abierto, como lo traería un archivo retocado. */
const retocarNube = (e: Subido, cambio: (nube: BacheLocal) => unknown) =>
  e.base.retocar<FilaCola>("cola", (cola) => {
    for (const o of cola) {
      if (o.sincronizacion.estado === "conflicto") o.sincronizacion.nube = cambio(o.sincronizacion.nube as BacheLocal) as never;
    }
  });

const copiaDe = async (e: Subido) => JSON.parse(JSON.stringify((await copiaLocal(e.base)).copia));

/** Como tras borrar los datos: queda la cuenta y ni un bache. */
function vaciar(e: Subido) {
  e.base.retocar("baches", (f) => { f.length = 0; });
  e.base.retocar("cola", (f) => { f.length = 0; });
}

for (const [que, cambio] of DANADAS) {
  test(`una copia con una nube ${que} no entra, y la base queda igual`, async () => {
    const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
    retocarNube(e, cambio);
    const copia = await copiaDe(e);
    vaciar(e);
    const antes = foto(e);
    const r = await restaurarLocal(e.base, copia);
    assert.deepEqual(r.descartados, ["«" + entrada.receta.nombre + "»: sus cambios están dañados"]);
    assert.equal(foto(e), antes);
  });

  test(`una nube ${que} no se puede resolver, y la base queda igual`, async () => {
    const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
    const mostrado = await visto(e);
    retocarNube(e, cambio);
    const antes = foto(e);
    for (const eleccion of ["equipo", "nube"] as const) {
      assert.equal((await resolver(e.base, mostrado, eleccion, NUEVA)).que, "no_se_puede");
    }
    assert.equal(foto(e), antes);
  });
}

// Filas que el SQL admite (`001_base.sql`) y la copia de seguridad no: ya en el equipo, se resuelven.
for (const [que, cambio] of [
  ["una moneda que esta app no conoce", (n: BacheLocal) => ({ ...n, moneda: "XXX" })],
  ["un resumen de 25.000 letras", (n: BacheLocal) => ({ ...n, resumenAgente: "x".repeat(25_000) })],
] as const) {
  test(`una nube con ${que} se puede resolver`, async () => {
    const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
    retocarNube(e, cambio);
    assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  });
}

test("al restaurar, además, la nube tiene que ser un bache entero", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  retocarNube(e, (n) => ({ ...n, estado: "perdido" as never }));
  const copia = await copiaDe(e);
  vaciar(e);
  assert.equal((await restaurarLocal(e.base, copia)).descartados.length, 1);
});

test("el resumen de la nube puede medir lo que admite la base", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  retocarNube(e, (n) => ({ ...n, resumenAgente: "x".repeat(5_000) }));
  const copia = await copiaDe(e);
  vaciar(e);
  assert.deepEqual((await restaurarLocal(e.base, copia)).descartados, []);
});

test("una copia con un conflicto normal entra y después se resuelve", async () => {
  const e = await chocado({ notasCata: "mía" }, { notas_cata: "suya" });
  const copia = await copiaDe(e);
  vaciar(e);
  assert.deepEqual((await restaurarLocal(e.base, copia)).descartados, []);
  assert.deepEqual(await elegir(e, "equipo"), RESUELTA);
  await e.subida.subirCola();
  assert.equal(e.nube.baches[0].notas_cata, "mía");
});
