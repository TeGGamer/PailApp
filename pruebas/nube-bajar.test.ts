import assert from "node:assert/strict";
import { test } from "node:test";
import { borrarBache, cambiarBache, leerBaches, registrarBache, type BacheLocal } from "../lib/almacen-baches";
import { salirLocal } from "../lib/cuenta-local";
import { CLAVE_AJUSTES, type AjustesLocales, type CerveceriaLocal } from "../lib/db/tipos-bd";
import { copiaLocal, restaurarLocal } from "../lib/respaldo-local";
import { porReleer, resolver, yaNoEsta } from "../lib/sync-local";
import { baseEnMemoria } from "./base-en-memoria";
import { leerCola } from "../lib/almacen-insumos-propios";
import { ALTA, BAJA, BETO, C1, CLAVE, entrada, equipo, es, OTRA, uuid, type Equipo } from "./equipo-sync";
import { json, nubeFalsa, type Peticion } from "./nube-falsa";

const COMPLETA = { que: "completa" } as const;

const misBaches = (e: Equipo) => e.base.filas<BacheLocal>("baches");
const pideBaches = (p: Peticion) => p.metodo === "GET" && p.ruta.endsWith("/baches");
const porPagina = (p: Peticion) => pideBaches(p) && p.consulta.has("cambio");
const desde = (e: Equipo) => e.nube.peticiones.filter(porPagina).map((p) => p.consulta.get("cambio"));

/** Deja correr algo una sola vez, la primera que se pida lo que dice `cual`. */
function unaVez(e: Equipo, cual: (p: Peticion) => boolean, hacer: (p: Peticion) => Response | undefined) {
  let falta = 1;
  e.nube.interceptar = (p) => (cual(p) && falta-- > 0 ? hacer(p) : undefined);
}

/** Un equipo que ya subió `cuantos` baches, y otro de la misma cervecería todavía vacío. */
async function dosEquipos(cuantos = 1) {
  const a = equipo();
  const ids: string[] = [];
  for (let i = 0; i < cuantos; i++) {
    const operacion = uuid(5 + i);
    const b = await registrarBache(a.ctx, { ...entrada, fechaCoccion: `2026-0${i + 1}-10` }, operacion);
    await a.subida.subir(operacion);
    ids.push(b.localId);
  }
  return { a, b: equipo(a.nube, a.cerveceria), ids, nube: a.nube };
}

/** El otro equipo, ya al día. */
async function alDia(cuantos = 1) {
  const e = await dosEquipos(cuantos);
  assert.deepEqual(await e.b.bajada.bajar(), COMPLETA);
  return e;
}

const restaurar = (nube: ReturnType<typeof nubeFalsa>, respaldo: Parameters<typeof nube.restaurar>[0],
  cerveceria: string, epoca: string) => {
  nube.restaurar(respaldo);
  nube.epocas.set(cerveceria, epoca);
};

/** El servidor entrega las páginas de a `n`: menos de lo pedido, con las líneas enteras. */
function deA(e: Equipo, n: number) {
  e.nube.interceptar = (p) => {
    if (!porPagina(p)) return undefined;
    assert.equal(p.consulta.get("limit"), "200");
    p.consulta.set("limit", String(n));
    return e.nube.normal(p);
  };
}

test("baja todo por páginas hasta una vacía, también los borrados", async () => {
  const { a, b, nube, ids } = await dosEquipos(3);
  await borrarBache(a.ctx, ids[1], BAJA);
  await a.subida.subir(BAJA);
  // Los ids de este equipo no salen de la copia congelada: se piden junto a cada fila.
  nube.recetas[0].local_id = "receta-de-la-nube";
  nube.insumos.push({ id: "i-1", brewery_id: a.cerveceria, local_id: "propio-1" });
  nube.lineas[0].custom_ingredient_id = "i-1";
  deA(b, 2);
  nube.peticiones.length = 0;
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);

  // Dos en la primera página, uno en la segunda y la vacía que dice que ya está.
  assert.equal(desde(b).length, 3);
  assert.equal(misBaches(b).length, 3);
  assert.equal(misBaches(b).filter((f) => f.deletedAt !== null).length, 1);
  assert.equal(b.cuenta().marca, Math.max(...nube.baches.map((f) => Number(f.cambio))));
  assert.deepEqual([b.cuenta().completa, b.cuenta().epoca], [true, "epoca-0"]);
  for (const bache of misBaches(b)) {
    assert.equal(bache.origen!.epoca, "epoca-0");
    assert.equal(bache.recipeLocalId, "receta-de-la-nube");
    assert.equal(bache.insumos.length, nube.lineas.filter((l) => l.batch_id === bache.id).length);
  }
  assert.deepEqual(misBaches(b).flatMap((f) => f.insumos).map((l) => l.customIngredientLocalId).filter(Boolean),
    ["propio-1"]);
});

test("si las líneas llegan cortadas también al pedir el bache solo, no se guarda la página", async () => {
  const { b, nube } = await dosEquipos();
  nube.limites.maximo = 1;
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "lineas_cortadas" });
  assert.deepEqual([misBaches(b).length, b.cuenta().marca, b.cuenta().completa], [0, 0, false]);
});

test("una página repetida no duplica y una vieja no pisa", async () => {
  const { b, nube } = await dosEquipos();
  let vieja: unknown;
  unaVez(b, porPagina, (p) => {
    const respuesta = nube.normal(p);
    void respuesta.clone().json().then((c) => { vieja = c; });
    return respuesta;
  });
  await b.bajada.bajar();
  nube.tocar(nube.baches[0].id, { notas_cata: "más nueva" });
  await b.bajada.bajar();
  assert.equal(misBaches(b)[0].version, 2);

  b.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].marca = 0; });
  // La vieja y nada más: si la pisara, la siguiente página no puede venir a arreglarlo.
  let paginas = 0;
  b.nube.interceptar = (p) => (porPagina(p) ? json(paginas++ ? [] : vieja) : undefined);
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(misBaches(b).length, 1);
  assert.deepEqual([misBaches(b)[0].version, misBaches(b)[0].notasCata], [2, "más nueva"]);
});

test("se busca primero por el id del servidor: con otro localId no se duplica", async () => {
  const { b, nube } = await alDia();
  b.base.retocar<BacheLocal>("baches", (f) => { f[0].localId = "enlazado"; });
  nube.tocar(nube.baches[0].id, { notas_cata: "cambió" });
  await b.bajada.bajar();
  assert.equal(misBaches(b).length, 1);
  assert.equal(misBaches(b)[0].notasCata, "cambió");
});

test("con algo sin cerrar no se tocan los datos: solo se enciende releer", async () => {
  const { b, nube } = await alDia();
  const [mio] = await leerBaches(b.ctx, true);
  await cambiarBache(b.ctx, mio.localId, { notasCata: "mía" }, C1);
  nube.tocar(nube.baches[0].id, { notas_cata: "de la nube" });

  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  const despues = misBaches(b)[0];
  assert.deepEqual([despues.notasCata, despues.version, despues.releer], ["mía", mio.version, true]);
  assert.equal(b.cuenta().marca, nube.baches[0].cambio);
  assert.deepEqual(await porReleer(b.base), []);
  nube.peticiones.length = 0;
  await b.bajada.releer();
  assert.equal(nube.peticiones.filter(pideBaches).length, 0);
});

test("un alta que ya está en la nube y aquí no tiene id tampoco se pisa ni se duplica", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  unaVez(e, es("POST", "registrar_bache"), (p) => {
    e.nube.normal(p);
    throw new TypeError("fetch failed");
  });
  await e.subida.subir(ALTA);
  e.nube.interceptar = null;

  assert.deepEqual(await e.bajada.bajar(), COMPLETA);
  assert.equal(misBaches(e).length, 1);
  assert.deepEqual([misBaches(e)[0].id, misBaches(e)[0].releer], ["", true]);

  // Cuando la operación cierra, se pide por su id y la marca se apaga.
  await e.subida.subir(ALTA);
  assert.equal(misBaches(e)[0].releer, true);
  assert.deepEqual(await e.bajada.releer(), COMPLETA);
  assert.equal(misBaches(e)[0].releer, undefined);
});

/** Un bache marcado con `releer` y sin nada en cola. */
async function marcado() {
  const e = await alDia();
  e.b.base.retocar<BacheLocal>("baches", (f) => { f[0].releer = true; });
  return e;
}

const relecturas: [string, (e: Awaited<ReturnType<typeof marcado>>) => void, boolean, string | null][] = [
  ["una más nueva se guarda y apaga", (e) => { e.nube.tocar(e.nube.baches[0].id, { notas_cata: "nueva" }); }, false, "nueva"],
  ["la misma apaga sin cambiar datos", () => {}, false, "de aquí"],
  ["misma versión y otra revisión no apaga", (e) => { e.nube.baches[0].revision = "otra"; }, true, "de aquí"],
  ["una más vieja no apaga", (e) => {
    e.b.base.retocar<BacheLocal>("baches", (f) => {
      Object.assign(f[0], { version: 9, origen: { ...f[0].origen!, revision: "posterior" } });
    });
  }, true, "de aquí"],
  ["sin fila no apaga", (e) => { e.nube.baches.length = 0; }, true, "de aquí"],
];
for (const [nombre, preparar, sigue, notas] of relecturas) {
  test(`releer: ${nombre}`, async () => {
    const e = await marcado();
    e.b.base.retocar<BacheLocal>("baches", (f) => { f[0].notasCata = "de aquí"; });
    preparar(e);
    assert.deepEqual(await e.b.bajada.releer(), COMPLETA);
    const [bache] = misBaches(e.b);
    assert.equal(bache.releer, sigue ? true : undefined);
    assert.equal(bache.notasCata, notas);
  });
}

test("releer no guarda si mientras tanto entró un cambio, ni con otra época", async () => {
  const e = await marcado();
  e.nube.tocar(e.nube.baches[0].id, { notas_cata: "de la nube" });
  e.nube.epocas.set(e.a.cerveceria, "e2");
  await e.b.bajada.releer();
  assert.deepEqual([misBaches(e.b)[0].releer, misBaches(e.b)[0].version], [true, 1]);

  e.nube.epocas.delete(e.a.cerveceria);
  const [mio] = await leerBaches(e.b.ctx, true);
  let cambio: Promise<unknown> | null = null;
  unaVez(e.b, pideBaches, () => { cambio = cambiarBache(e.b.ctx, mio.localId, { notasCata: "mía" }, C1); return undefined; });
  await e.b.bajada.releer();
  await cambio;
  assert.deepEqual([misBaches(e.b)[0].notasCata, misBaches(e.b)[0].releer], ["mía", true]);
});

test("a quien sacaron no se le toca nada", async () => {
  const { a, b, nube } = await alDia();
  const antes = [misBaches(b), b.cuenta()];
  nube.roles.set(`${a.cerveceria} u-ana`, null);
  nube.peticiones.length = 0;
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "sin_acceso" });
  assert.equal(nube.peticiones.filter(pideBaches).length, 0);
  assert.deepEqual([misBaches(b), b.cuenta()], antes);
});

test("si lo sacan a mitad, la nube vacía no se toma como «no queda nada»", async () => {
  const { a, b, nube } = await alDia();
  const antes = [misBaches(b), b.cuenta()];
  unaVez(b, porPagina, () => { nube.roles.set(`${a.cerveceria} u-ana`, null); return undefined; });
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "sin_acceso" });
  assert.deepEqual([misBaches(b), b.cuenta()], antes);
});

test("sin época en la nube donde había una: vuelve a confirmar, pone la marca en 0 y no borra", async () => {
  const { a, b, nube } = await dosEquipos(0);
  const vacia = nube.respaldo();
  const bache = await registrarBache(a.ctx, entrada, ALTA);
  await a.subida.subir(ALTA);
  await b.bajada.bajar();
  nube.restaurar(vacia);
  nube.peticiones.length = 0;

  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(nube.peticiones.filter((p) => p.ruta.endsWith("/cervecerias")).length, 3);
  assert.deepEqual([b.cuenta().epoca, b.cuenta().marca, b.cuenta().completa], [null, 0, true]);
  assert.equal(misBaches(b)[0].localId, bache.localId);
  assert.equal(yaNoEsta(misBaches(b)[0], b.cuenta(), await leerCola(b.ctx)), true);
});

test("restaurada: baja todo, acepta versiones menores, no borra ni toca lo que tiene algo sin cerrar", async () => {
  const { a, b, nube, ids } = await dosEquipos(2);
  const respaldo = nube.respaldo();
  const nuevo = await registrarBache(a.ctx, { ...entrada, fechaCoccion: "2026-06-10" }, ALTA);
  await a.subida.subir(ALTA);
  for (const f of [...nube.baches]) nube.tocar(f.id, { notas_cata: "después del respaldo" });
  await b.bajada.bajar();
  await cambiarBache(b.ctx, ids[1], { notasCata: "mía" }, C1);
  restaurar(nube, respaldo, a.cerveceria, "e2");

  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  const de = (localId: string) => misBaches(b).find((f) => f.localId === localId)!;
  assert.deepEqual([de(ids[0]).version, de(ids[0]).notasCata, de(ids[0]).origen!.epoca], [1, "", "e2"]);
  assert.deepEqual([de(ids[1]).version, de(ids[1]).notasCata, de(ids[1]).releer], [2, "mía", true]);
  assert.equal(de(nuevo.localId).notasCata, "después del respaldo");
  const cola = await leerCola(b.ctx);
  assert.deepEqual([ids[0], ids[1], nuevo.localId].map((id) => yaNoEsta(de(id), b.cuenta(), cola)),
    [false, false, true]);

  // Restaurar otra vez el mismo respaldo también se nota.
  restaurar(nube, respaldo, a.cerveceria, "e3");
  nube.peticiones.length = 0;
  await b.bajada.bajar();
  assert.equal(desde(b)[0], "gt.0");
  assert.equal(de(ids[0]).origen!.epoca, "e3");
});

test("la primera época no cuenta como restauración", async () => {
  const { b } = await dosEquipos();
  b.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].marca = 50; });
  await b.bajada.bajar();
  assert.deepEqual(desde(b), ["gt.50"]);
  assert.deepEqual([b.cuenta().marca, b.cuenta().epoca], [50, "epoca-0"]);
});

test("tras restaurar, una versión que coincide por casualidad sale como conflicto y no pisa", async () => {
  const { a, b, nube, ids } = await alDia();
  const respaldo = nube.respaldo();
  await cambiarBache(b.ctx, ids[0], { notasCata: "mía" }, C1);
  restaurar(nube, respaldo, a.cerveceria, "e2");
  nube.tocar(nube.baches[0].id, { fg_real: 1.02 });

  await b.bajada.bajar();
  assert.deepEqual(await b.subida.subir(C1), { que: "anotada", estado: "conflicto" });
  assert.equal(nube.baches[0].notas_cata, "");
  assert.equal(misBaches(b)[0].notasCata, "mía");
});

test("un corte a mitad sigue donde iba y no salta nada", async () => {
  const { b, nube } = await dosEquipos(3);
  unaVez(b, porPagina, (p) => {
    const tres = nube.normal(p);
    nube.caida = true;
    return tres;
  });
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "sin_red" });
  assert.equal(misBaches(b).length, 0);        // la época no se pudo leer después: la página no se guarda
  nube.caida = false;
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(misBaches(b).length, 3);
});

test("restaurar con la bajada cortada: se edita, se sube y se sale sin perder nada", async () => {
  const { a, b, nube, ids } = await dosEquipos(3);
  const respaldo = nube.respaldo();
  const solo = await registrarBache(a.ctx, { ...entrada, fechaCoccion: "2026-06-10" }, ALTA);
  await a.subida.subir(ALTA);
  await b.bajada.bajar();
  restaurar(nube, respaldo, a.cerveceria, "e2");
  let paginas = 0;
  b.nube.interceptar = (p) => {
    if (!porPagina(p)) return undefined;
    if (++paginas > 1) throw new TypeError("fetch failed");
    p.consulta.set("limit", "2");
    return nube.normal(p);
  };
  assert.equal((await b.bajada.bajar()).que, "parar");
  assert.equal(b.cuenta().completa, false);
  nube.interceptar = null;

  await cambiarBache(b.ctx, ids[2], { notasCata: "editado" }, C1);
  await b.subida.subir(C1);
  await salirLocal(b.base, a.cerveceria, "e2");
  // Se van los que la nube tiene de seguro; se quedan el que ya no está y el que no se volvió a bajar.
  const quedan = misBaches(b).map((f) => f.localId);
  assert.ok(quedan.includes(solo.localId));
  assert.ok(!quedan.includes(ids[0]) && !quedan.includes(ids[1]));
});

test("una página pedida antes de restaurar y que llega después se descarta", async () => {
  const { a, b, nube } = await dosEquipos();
  unaVez(b, porPagina, (p) => {
    const vieja = nube.normal(p);
    nube.tocar(nube.baches[0].id, { notas_cata: "restaurada" });
    nube.epocas.set(a.cerveceria, "e2");
    return vieja;
  });
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.deepEqual([misBaches(b)[0].notasCata, misBaches(b)[0].origen!.epoca], ["restaurada", "e2"]);
  assert.deepEqual(desde(b).slice(0, 2), ["gt.0", "gt.0"]);
});

test("restaurada entre leer la época y pedir las filas: la página se descarta", async () => {
  const { a, b, nube } = await alDia();
  const respaldo = nube.respaldo();
  nube.tocar(nube.baches[0].id, { notas_cata: "después" });
  b.nube.peticiones.length = 0;
  unaVez(b, porPagina, () => { restaurar(nube, respaldo, a.cerveceria, "e2"); return undefined; });
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  // La primera respuesta era vacía para esa marca: guardarla habría dejado `completa` con la época vieja.
  assert.deepEqual(desde(b), [desde(b)[0], "gt.0", desde(b)[2]]);
  assert.equal(misBaches(b)[0].origen!.epoca, "e2");
});

test("si otra pestaña movió la marca, la página no se guarda", async () => {
  const { b } = await dosEquipos();
  unaVez(b, porPagina, () => {
    b.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].marca = 500; });
    return undefined;
  });
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(misBaches(b).length, 0);
  assert.deepEqual(desde(b), ["gt.0", "gt.500"]);
});

const cerrar = (e: Equipo) => e.base.retocar<AjustesLocales>("ajustes", (f) => {
  f[0] = { clave: CLAVE_AJUSTES, activa: null, saliendo: false, noSonDe: {} };
});

/** Hace algo cuando ya llegó la primera página y se está releyendo la época: justo antes de guardar. */
function antesDeGuardar(e: Equipo, hacer: () => void) {
  let paginas = 0;
  e.nube.interceptar = (p) => {
    if (porPagina(p) && ++paginas > 1) throw new TypeError("fetch failed");
    if (paginas === 1 && p.ruta.endsWith("/cerveceria_cambios")) hacer();
    return undefined;
  };
}

test("si la cuenta se cierra justo antes de guardar, la página no entra", async () => {
  const { b } = await dosEquipos();
  antesDeGuardar(b, () => cerrar(b));
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "cambio_cuenta" });
  assert.deepEqual([misBaches(b).length, b.cuenta().marca], [0, 0]);
});

test("si otra pestaña cambió la época justo antes de guardar, la página no entra", async () => {
  const { b } = await dosEquipos();
  let una = false;
  antesDeGuardar(b, () => {
    if (una) return;
    una = true;
    b.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].epoca = "la-de-otra-pestana"; });
  });
  await b.bajada.bajar();
  assert.equal(misBaches(b).length, 0);
});

test("si la cuenta cambia a mitad, no se escribe nada ni se pide más", async () => {
  const { b, nube } = await dosEquipos();
  unaVez(b, porPagina, () => { cerrar(b); return undefined; });
  nube.peticiones.length = 0;
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "cambio_cuenta" });
  assert.equal(misBaches(b).length, 0);
  assert.ok(pideBaches(nube.peticiones.at(-1)!));
  assert.deepEqual(await b.bajada.bajar(), { que: "sin_cuenta" });
});

test("con la llave de otra persona no se pide nada", async () => {
  const { b, nube } = await dosEquipos();
  b.almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(BETO)));
  nube.peticiones.length = 0;
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "otro_usuario" });
  assert.equal(nube.peticiones.filter((p) => p.ruta.startsWith("/rest/")).length, 0);
});

test("un fallo del servidor para la bajada y dice cuál", async () => {
  const { b } = await dosEquipos();
  unaVez(b, porPagina, () => json({ code: "XX000", message: "boom" }, 500));
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "nube", codigo: "XX000", pasajero: true });
});

test("una respuesta sin la cuenta de líneas no se guarda", async () => {
  const { b, nube } = await dosEquipos();
  unaVez(b, porPagina, () => json(nube.baches.map((f) => ({ ...f, bache_insumos: [] }))));
  assert.equal((await b.bajada.bajar()).que, "parar");
  assert.equal(misBaches(b).length, 0);
});

test("una fila que no pasa de la marca para, en vez de pedir para siempre", async () => {
  const { b, nube } = await dosEquipos();
  b.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].marca = 500; });
  nube.interceptar = (p) => (porPagina(p)
    ? json(nube.baches.map((f) => ({ ...f, bache_insumos: [], total: [{ count: 0 }] })))
    : undefined);
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "nube", codigo: "respuesta_inesperada" });
  assert.equal(misBaches(b).length, 0);
});

test("si la época no deja de cambiar, se deja para después", async () => {
  const { a, b, nube } = await dosEquipos();
  let n = 0;
  nube.interceptar = (p) => { if (porPagina(p)) nube.epocas.set(a.cerveceria, `e${++n}`); return undefined; };
  assert.deepEqual(await b.bajada.bajar(), { que: "parar", motivo: "nube", codigo: "no_se_asienta", pasajero: true });
  assert.equal(misBaches(b).length, 0);
});

/** La página llega sin una línea; la lectura del bache solo, completa. */
function cortarPagina(e: Equipo) {
  unaVez(e, porPagina, () => json(e.nube.baches.map((f) => {
    const lineas = e.nube.lineas.filter((l) => l.batch_id === f.id);
    return { ...f, bache_insumos: lineas.slice(1), total: [{ count: lineas.length }] };
  })));
}

test("a un bache que llega sin todas sus líneas se le pide solo, sin adelantar la marca", async () => {
  const { b, nube } = await dosEquipos();
  const lineas = nube.lineas.length;
  assert.ok(lineas > 1);
  const marca = nube.baches[0].cambio;
  cortarPagina(b);
  const pagina = b.nube.interceptar!;
  b.nube.interceptar = (p) => {
    // Cambió entre la página y la lectura sola: su `cambio` nuevo no puede ser la marca.
    if (pideBaches(p) && p.consulta.has("id")) nube.tocar(nube.baches[0].id, { notas_cata: "después" });
    return pagina(p);
  };
  nube.peticiones.length = 0;
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(misBaches(b)[0].insumos.length, lineas);
  assert.deepEqual(desde(b), ["gt.0", `gt.${marca}`, `gt.${nube.baches[0].cambio}`]);
});

test("al releer, un bache con líneas cortadas no se guarda y sigue marcado", async () => {
  const e = await marcado();
  e.nube.tocar(e.nube.baches[0].id, { notas_cata: "nueva" });
  e.nube.limites.maximo = 1;
  assert.deepEqual(await e.b.bajada.releer(), { que: "parar", motivo: "lineas_cortadas" });
  assert.deepEqual([misBaches(e.b)[0].releer, misBaches(e.b)[0].version], [true, 1]);
});

test("al confirmar que es miembro se guarda si la cervecería está archivada", async () => {
  const { b, nube } = await dosEquipos();
  nube.cervecerias[0].archivada_en = "2026-12-22T10:00:00+00:00";
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(b.cuenta().archivadaEn, "2026-12-22T10:00:00+00:00");
  assert.equal(misBaches(b).length, 1);
});

test("«ya no está» solo lo dice cuando se sabe", async () => {
  const { a, b } = await alDia();
  const [bache] = misBaches(b);
  const cuenta = { ...b.cuenta(), epoca: "e2", completa: true };
  assert.equal(yaNoEsta(bache, cuenta, []), true);
  assert.equal(yaNoEsta(bache, { ...cuenta, completa: false }, []), false);
  assert.equal(yaNoEsta(bache, { ...cuenta, epoca: bache.origen!.epoca }, []), false);
  assert.equal(yaNoEsta({ ...bache, origen: undefined }, cuenta, []), false);
  assert.equal(yaNoEsta(bache, { ...cuenta, clave: "otra" }, []), false);

  await cambiarBache(b.ctx, bache.localId, { notasCata: "mía" }, OTRA);
  assert.equal(yaNoEsta(bache, cuenta, await leerCola(b.ctx)), false);
  a.nube.baches.length = 0;                      // al subirlo no estaba
  await b.subida.subir(OTRA);
  assert.equal(yaNoEsta(bache, { ...cuenta, completa: false }, await leerCola(b.ctx)), true);
});

test("un corte en cualquier petición no pierde ni repite: la vuelta siguiente termina", async () => {
  let cortes = 0;
  for (let corte = 1; ; corte++) {
    const { b, nube } = await dosEquipos(2);
    deA(b, 1);
    const entregar = b.nube.interceptar!;
    let n = 0;
    b.nube.interceptar = (p) => {
      if (p.ruta.startsWith("/rest/") && ++n === corte) throw new TypeError("fetch failed");
      return entregar(p);
    };
    const primera = await b.bajada.bajar();
    if (primera.que === "completa") break;
    cortes++;
    assert.deepEqual(primera, { que: "parar", motivo: "sin_red" }, `corte ${corte}`);
    assert.equal(b.cuenta().completa, false);
    deA(b, 1);
    assert.deepEqual(await b.bajada.bajar(), COMPLETA);
    assert.deepEqual(misBaches(b).map((f) => f.id).sort(), nube.baches.map((f) => f.id).sort());
  }
  // Membresía, época, y por cada página (dos con filas y la vacía) las filas y la época.
  assert.equal(cortes, 8);
});

test("con la primera época se vuelve a pedir todo antes de decir que algo ya no está", async () => {
  const { a, nube } = await dosEquipos(0);
  await a.bajada.bajar();                        // cervecería nueva: vacía, sin época
  assert.deepEqual([a.cuenta().epoca, a.cuenta().completa], [null, true]);
  await registrarBache(a.ctx, entrada, ALTA);
  await a.subida.subir(ALTA);

  a.nube.interceptar = (p) => { if (porPagina(p)) throw new TypeError("fetch failed"); return undefined; };
  assert.equal((await a.bajada.bajar()).que, "parar");
  assert.deepEqual([a.cuenta().epoca, a.cuenta().completa], ["epoca-0", false]);
  assert.equal(yaNoEsta(misBaches(a)[0], a.cuenta(), await leerCola(a.ctx)), false);
  assert.equal(nube.baches.length, 1);
});

test("si otro equipo volvió a subirlo con otro id, el que tiene cambios toma el nuevo y no los pierde", async () => {
  const { a, b, nube, ids } = await alDia();
  await cambiarBache(b.ctx, ids[0], { notasCata: "mía" }, C1);
  const viejo = String(nube.baches[0].id);
  for (const linea of nube.lineas) linea.batch_id = "s-nuevo";
  nube.baches[0].id = "s-nuevo";
  nube.tocar("s-nuevo", {});
  nube.epocas.set(a.cerveceria, "e2");

  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  const [bache] = misBaches(b);
  assert.deepEqual([bache.id, bache.notasCata, bache.releer], ["s-nuevo", "mía", true]);
  assert.notEqual(bache.id, viejo);
  assert.equal(((await leerCola(b.ctx))[0].payload as { id: string }).id, "s-nuevo");
  // La copia de seguridad no lo da por dañado.
  const copia = JSON.parse(JSON.stringify((await copiaLocal(b.base)).copia));
  const restaurado = await restaurarLocal(baseEnMemoria(), copia);
  assert.deepEqual([restaurado.descartados, restaurado.entraron.baches], [[], 1]);
  assert.deepEqual(await b.subida.subir(C1), { que: "anotada", estado: "conflicto" });
  // Y lo elegido después sale sobre la fila nueva.
  const [op] = await leerCola(b.ctx);
  const estado = op.sincronizacion as unknown as { nube: BacheLocal };
  b.base.retocar<{ sincronizacion: { nube: BacheLocal } }>("cola", (f) => {
    f[0].sincronizacion.nube = { ...estado.nube, id: viejo };
  });
  await resolver(b.base, { localId: ids[0], operaciones: [C1], revision: estado.nube.origen!.revision }, "equipo", OTRA);
  assert.deepEqual(await b.subida.subir(OTRA), { que: "subida" });
  assert.equal(nube.baches[0].notas_cata, "mía");
});

test("las páginas descartadas se cuentan seguidas, no en total", async () => {
  const { b, nube } = await dosEquipos(5);
  let n = 0;
  b.nube.interceptar = (p) => {
    if (!porPagina(p)) return undefined;
    // Una de cada dos: otra pestaña movió la marca sin saltarse nada.
    if (++n % 2) b.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].marca += 0.5; });
    p.consulta.set("limit", "1");
    return nube.normal(p);
  };
  assert.deepEqual(await b.bajada.bajar(), COMPLETA);
  assert.equal(misBaches(b).length, 5);
});
