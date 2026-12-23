import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
  borrarBache, cambiarBache, leerBaches, registrarBache, type BacheLocal, type EntradaBache,
} from "../lib/almacen-baches";
import { guardarInsumoPropio, leerCola, type ContextoLocal } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { CLAVE_AJUSTES, type AjustesLocales, type CerveceriaLocal, type InsumoPropioGuardado } from "../lib/db/tipos-bd";
import { crearSesion } from "../lib/nube/sesion";
import { crearSubida, YA_NO_ESTA } from "../lib/nube/subir";
import { baseEnMemoria } from "./base-en-memoria";
import { almacenFalso, CONFIG, json, nubeFalsa, vencer, type Peticion } from "./nube-falsa";

const ANA = "ana@ejemplo.co";
const BETO = "beto@ejemplo.co";
const CLAVE = "taphaus_sesion";

// Cada sesión deja el reloj de la librería andando: sin cerrarlas, el proceso tarda en salir.
const sesiones: ReturnType<typeof crearSesion>[] = [];
after(async () => { await Promise.all(sesiones.map((s) => s.cerrarSesion())); });

/** Ana con su cervecería abierta en este equipo, y la nube de mentira. */
function equipo(nube = nubeFalsa(), cerveceria = nube.cerveceria(ANA).id) {
  const almacen = almacenFalso();
  almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(ANA)));
  const base = baseEnMemoria();
  base.retocar<CerveceriaLocal>("cervecerias", (f) => {
    f.push({
      clave: cerveceria, id: cerveceria, localId: cerveceria, nombre: "La Prueba", pais: "CO",
      zonaHoraria: "America/Bogota", moneda: "COP", usuarioId: "u-ana", correo: ANA, archivadaEn: null, marca: 0,
      epoca: null, completa: false,
    });
  });
  base.retocar<AjustesLocales>("ajustes", (f) => {
    f.push({ clave: CLAVE_AJUSTES, activa: cerveceria, saliendo: false, noSonDe: {} });
  });
  const sesion = crearSesion({ config: CONFIG, almacen, fetch: nube.fetch, limiteMs: 2_000 });
  sesiones.push(sesion);
  const subida = crearSubida({ base, sesion, config: CONFIG, fetch: nube.fetch });
  const ctx: ContextoLocal = { base, cerveceria: { id: cerveceria, localId: cerveceria, moneda: "COP" } };
  const bache = async () => (await leerBaches(ctx, true))[0];
  const estados = async () => (await leerCola(ctx)).map((o) => [o.operacionId, o.sincronizacion.estado]);
  const sinc = async (operacionId: string) =>
    (await leerCola(ctx)).find((o) => o.operacionId === operacionId)!.sincronizacion as Record<string, unknown>;
  return { nube, cerveceria, almacen, base, sesion, subida, ctx, bache, estados, sinc };
}

const entrada: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-mia", volumenFinalLitros: 110 }, fechaCoccion: "2026-12-10",
  metricas: { og: 1.052, fg: 1.012, ibuRealAltura: 35.4, srm: 8.1 },
};

const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [ALTA, C1, BAJA, OTRA] = [1, 2, 3, 4].map(uuid);

const datos = (nube: ReturnType<typeof nubeFalsa>) => nube.peticiones.filter((p) => p.ruta.startsWith("/rest/"));
const rutas = (nube: ReturnType<typeof nubeFalsa>) => datos(nube).map((p) => `${p.metodo} ${p.ruta.replace("/rest/v1/", "")}`);
const es = (metodo: string, fin: string) => (p: Peticion) => p.metodo === metodo && p.ruta.endsWith(fin);

/** Un equipo con un bache ya subido. */
async function subido() {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  e.nube.peticiones.length = 0;
  return { ...e, localId: b.localId, id: (await e.bache()).id };
}

/* ───────── El camino bueno ───────── */

test("un alta sube su receta y su bache, y el registro queda con la base de la nube", async () => {
  const e = equipo();
  const local = await registrarBache(e.ctx, entrada, ALTA);
  assert.equal(await e.subida.subirCola(), null);
  assert.deepEqual(rutas(e.nube), ["GET recetas", "POST recetas", "POST rpc/registrar_bache"]);
  const b = await e.bache();
  const [fila] = e.nube.baches;
  assert.deepEqual([b.id, b.version, b.numeroBache, b.codigo, b.origen], [fila.id, 1, 1, "2026-001", {
    epoca: null, revision: fila.revision as string,
  }]);
  assert.equal(b.recipeId, e.nube.recetas[0].id);
  assert.deepEqual(b.insumos, local.insumos);
  assert.equal(e.nube.lineas.length, local.insumos.length);
  assert.deepEqual(await e.estados(), [[ALTA, "sincronizado"]]);
  // Toda petición llevó la llave de Ana.
  const llave = (await e.sesion.obtenerSesion())!.llave;
  assert.ok(datos(e.nube).every((p) => p.cabeceras.get("Authorization") === `Bearer ${llave}`));
});

test("con estilo propio la receta sube con el estilo del bache, no con el de la copia", async () => {
  const e = equipo();
  const receta = { ...entrada.receta, estiloId: "sin-estilo", estiloPropioNombre: "De la casa" };
  await registrarBache(e.ctx, { ...entrada, receta }, ALTA);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  const [subidaReceta] = e.nube.recetas;
  assert.deepEqual([subidaReceta.estilo_id, subidaReceta.estilo_propio_nombre], ["experimental-beer", "De la casa"]);
  assert.equal((subidaReceta.payload as { estiloId: string }).estiloId, "sin-estilo");
  assert.equal(e.nube.baches.length, 1);
});

test("el segundo bache de la misma receta no la vuelve a subir", async () => {
  const e = await subido();
  await registrarBache(e.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
  await e.subida.subirCola();
  assert.deepEqual(rutas(e.nube), ["GET recetas", "POST rpc/registrar_bache"]);
  assert.equal(e.nube.recetas.length, 1);
  assert.equal(e.nube.baches.length, 2);
});

test("la cola sale en orden y los cambios y la baja van con la revisión que se vio", async () => {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  await cambiarBache(e.ctx, b.localId, { notasCata: "a", ogReal: 1.05005, estado: "fermentando" }, C1);
  await borrarBache(e.ctx, b.localId, BAJA);
  assert.equal(await e.subida.subirCola(), null);
  const patches = e.nube.peticiones.filter((p) => p.metodo === "PATCH");
  assert.equal(patches.length, 2);
  assert.match(patches[0].consulta.get("revision")!, /^eq\.rev-/);
  assert.notEqual(patches[0].consulta.get("revision"), patches[1].consulta.get("revision"));
  assert.deepEqual(Object.keys(patches[1].cuerpo!), ["deleted_at", "ultima_operacion_id"]);
  const [fila] = e.nube.baches;
  assert.deepEqual([fila.notas_cata, fila.og_real, fila.estado, fila.ultima_operacion_id], ["a", 1.0501, "fermentando", BAJA]);
  assert.ok(fila.deleted_at);
  assert.deepEqual(await e.estados(), [[ALTA, "sincronizado"], [C1, "sincronizado"], [BAJA, "sincronizado"]]);
  assert.equal((await e.bache()).version, 3);
});

/* ───────── Respuestas perdidas y cortes ───────── */

/** La nube hace la operación y la respuesta no llega. */
function perder(e: ReturnType<typeof equipo>, cual: (p: Peticion) => boolean) {
  let falta = 1;
  e.nube.interceptar = (p) => {
    if (!cual(p) || !falta--) return undefined;
    e.nube.normal(p);
    throw new TypeError("fetch failed");
  };
}

test("con la respuesta perdida, ni el alta ni el cambio ni la baja se repiten", async () => {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  perder(e, es("POST", "registrar_bache"));
  assert.deepEqual(await e.subida.subir(ALTA), { que: "anotada", estado: "error" });
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  assert.equal(e.nube.baches.length, 1);

  await cambiarBache(e.ctx, b.localId, { notasCata: "a" }, C1);
  perder(e, es("PATCH", "baches"));
  assert.equal((await e.subida.subir(C1)).que, "anotada");
  assert.deepEqual(await e.subida.subir(C1), { que: "subida" });
  assert.equal(e.nube.baches[0].version, 2);

  await borrarBache(e.ctx, b.localId, BAJA);
  perder(e, es("PATCH", "baches"));
  await e.subida.subir(BAJA);
  assert.deepEqual(await e.subida.subir(BAJA), { que: "subida" });
  assert.equal(e.nube.baches[0].version, 3);
  assert.equal((await e.bache()).version, 3);
});

test("un corte en cada petición de la subida no repite ni pierde nada", async () => {
  const pasos: [string, (p: Peticion) => boolean][] = [
    ["leer la receta", es("GET", "recetas")], ["subir la receta", es("POST", "recetas")],
    ["registrar", es("POST", "registrar_bache")], ["cambiar", es("PATCH", "baches")],
  ];
  for (const [nombre, cual] of pasos) {
    for (const hecha of [false, true]) {
      const e = equipo();
      const b = await registrarBache(e.ctx, entrada, ALTA);
      await cambiarBache(e.ctx, b.localId, { notasCata: "a" }, C1);
      let falta = 1;
      e.nube.interceptar = (p) => {
        if (!cual(p) || !falta--) return undefined;
        if (hecha) e.nube.normal(p);
        throw new TypeError("fetch failed");
      };
      await e.subida.subirCola();
      await e.subida.subirCola();
      const donde = `${nombre}, ${hecha ? "hecha" : "sin hacer"}`;
      assert.deepEqual([e.nube.recetas.length, e.nube.baches.length, e.nube.baches[0].notas_cata], [1, 1, "a"], donde);
      assert.deepEqual(await e.estados(), [[ALTA, "sincronizado"], [C1, "sincronizado"]], donde);
    }
  }
});

test("un corte al guardar la respuesta deja la operación abierta y el reintento la cierra", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.nube.interceptar = (p) => {
    if (es("POST", "registrar_bache")(p)) e.base.fallarAlPoner("baches");
    return undefined;
  };
  await assert.rejects(() => e.subida.subir(ALTA));
  assert.deepEqual(await e.estados(), [[ALTA, "pendiente"]]);
  assert.equal((await e.bache()).id, "");
  e.base.fallarAlPoner(null);
  e.nube.interceptar = null;
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  assert.equal(e.nube.baches.length, 1);
});

/* ───────── «Existente» no quiere decir «es la mía» ───────── */

async function altaPerdida() {
  const e = equipo();
  const b = await registrarBache(e.ctx, entrada, ALTA);
  perder(e, es("POST", "registrar_bache"));
  await e.subida.subir(ALTA);
  e.nube.interceptar = null;
  return { ...e, localId: b.localId, lineas: b.insumos };
}

for (const conBaja of [false, true]) {
  test(`alta repetida: la FG que otro anotó sigue ahí, con ${conBaja ? "una baja" : "una nota"} en cola`, async () => {
    const e = await altaPerdida();
    if (conBaja) await borrarBache(e.ctx, e.localId, BAJA);
    else await cambiarBache(e.ctx, e.localId, { notasCata: "mía" }, C1);
    e.nube.tocar(e.nube.baches[0].id, { fg_real: 1.01, ultima_operacion_id: OTRA });
    assert.equal(await e.subida.subirCola(), null);
    assert.equal(e.nube.baches[0].fg_real, 1.01);
    assert.equal(e.nube.baches[0].deleted_at, null);
    assert.equal(e.nube.peticiones.filter((p) => p.metodo === "PATCH").length, 0);
    const b = await e.bache();
    assert.equal(b.id, e.nube.baches[0].id);
    assert.equal(b.fgReal, null);
    assert.deepEqual(b.insumos, e.lineas);
    assert.deepEqual(await e.estados(), [[ALTA, "sincronizado"], [conBaja ? BAJA : C1, "conflicto"]]);
  });
}

for (const [que, cambios] of [
  ["otra operación la tocó", { fg_real: 1.01, ultima_operacion_id: OTRA }],
  ["un dato cambió sin operación nueva", { fg_real: 1.01 }],
  ["otra operación la tocó sin cambiar los 8 datos", { ultima_operacion_id: OTRA }],
  ["está borrada", { deleted_at: "2026-12-11T00:00:00+00:00" }],
] as const) {
  test(`alta repetida sin nada detrás y ${que}: manda la nube y se vuelve a leer`, async () => {
    const e = await altaPerdida();
    e.nube.tocar(e.nube.baches[0].id, cambios);
    await e.subida.subir(ALTA);
    const b = await e.bache();
    assert.equal(b.releer, true);
    assert.equal(b.origen!.revision, e.nube.baches[0].revision);
    assert.deepEqual([b.fgReal, b.deletedAt], [e.nube.baches[0].fg_real, e.nube.baches[0].deleted_at]);
    assert.deepEqual(b.insumos, e.lineas);
    assert.deepEqual(await e.estados(), [[ALTA, "sincronizado"]]);
  });
}

test("alta repetida que nadie tocó, con una nota detrás: se acepta y la nota sube", async () => {
  const e = await altaPerdida();
  await cambiarBache(e.ctx, e.localId, { notasCata: "mía" }, C1);
  assert.equal(await e.subida.subirCola(), null);
  assert.equal(e.nube.baches[0].notas_cata, "mía");
  assert.equal((await e.bache()).releer, undefined);
});

/* ───────── Cero filas ───────── */

async function conNota() {
  const e = await subido();
  await cambiarBache(e.ctx, e.localId, { notasCata: "mía" }, C1);
  return e;
}

test("otro la cambió: conflicto, sin pisar su dato ni tocar el registro", async () => {
  const e = await conNota();
  e.nube.tocar(e.id, { fg_real: 1.01 });
  const antes = await e.bache();
  assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "conflicto" });
  assert.deepEqual([e.nube.baches[0].fg_real, e.nube.baches[0].notas_cata], [1.01, ""]);
  assert.deepEqual(await e.bache(), antes);
  assert.equal(((await e.sinc(C1)).nube as BacheLocal).fgReal, 1.01);
});

for (const [que, preparar, motivo] of [
  ["rol de lectura", (e: ReturnType<typeof equipo>) => e.nube.roles.set(`${e.cerveceria} u-ana`, "lectura"), "sin_permiso"],
  ["ya no es miembro", (e: ReturnType<typeof equipo>) => e.nube.roles.set(`${e.cerveceria} u-ana`, null), "sin_permiso"],
  ["cervecería archivada", (e: ReturnType<typeof equipo>) => { e.nube.cervecerias[0].archivada_en = "2026-12-20"; }, "archivada"],
] as const) {
  test(`cero filas por ${que}: rechazada como ${motivo}, y nada se quita`, async () => {
    const e = await conNota();
    preparar(e);
    assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "rechazada" });
    assert.equal((await e.sinc(C1)).motivo, motivo);
    assert.equal((await e.bache()).notasCata, "mía");
  });
}

test("ya no está en la nube y sigue siendo miembro: queda en error con ese aviso, sin descartarse", async () => {
  const e = await conNota();
  e.nube.baches.length = 0;
  assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "error" });
  assert.equal((await e.sinc(C1)).mensaje, YA_NO_ESTA);
  assert.equal((await e.bache()).notasCata, "mía");
  assert.equal(e.nube.baches.length, 0);
});

test("si no se puede leer qué pasó, es un error que se reintenta, nunca un rechazo", async () => {
  for (const respuesta of [json({ code: "42501", message: "no" }, 403), json({}, 503), new Response("<html>portal</html>")]) {
    const e = await conNota();
    e.nube.tocar(e.id, { fg_real: 1.01 });
    e.nube.interceptar = (p) => (es("GET", "baches")(p) ? respuesta : undefined);
    assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "error" });
  }
});

test("un registro con id y sin base no se envía: primero se lee su fila", async () => {
  const sinBase = async (otroCambio: boolean) => {
    const e = await conNota();
    e.base.retocar<BacheLocal>("baches", (f) => { delete f[0].origen; });
    if (otroCambio) e.nube.tocar(e.id, { fg_real: 1.01 });
    const r = await e.subida.subir(C1);
    assert.equal(e.nube.peticiones.filter((p) => p.metodo === "PATCH").length, 0);
    return { r, e };
  };
  assert.deepEqual((await sinBase(false)).r, { que: "anotada", estado: "conflicto" });
  assert.deepEqual((await sinBase(true)).r, { que: "anotada", estado: "conflicto" });
});

test("un cambio de un registro sin id no se envía y queda anotado", async () => {
  const e = await conNota();
  e.base.retocar<{ id: string }>("baches", (f) => { f[0].id = ""; });
  assert.deepEqual(await e.subida.subir(C1), { que: "anotada", estado: "error" });
  assert.equal(datos(e.nube).length, 0);
});

test("de un bache cerrado solo suben las notas de cata y la baja", async () => {
  const e = await subido();
  const fila = e.nube.tocar(e.id, { estado: "cerrado", merma_envasado_ml: 0 });
  e.base.retocar<BacheLocal>("baches", (f) => {
    Object.assign(f[0], { estado: "fermentando", origen: { epoca: null, revision: fila.revision } });
  });
  await cambiarBache(e.ctx, e.localId, { notasCata: "final" }, C1);
  e.base.retocar<{ operacionId: string; payload: BacheLocal }>("cola", (f) => { f[f.length - 1].payload.estado = "cerrado"; });
  assert.deepEqual(await e.subida.subir(C1), { que: "subida" });
  assert.deepEqual(Object.keys(e.nube.peticiones.find((p) => p.metodo === "PATCH")!.cuerpo!),
    ["notas_cata", "ultima_operacion_id"]);
});

/* ───────── La tabla de respuestas ───────── */

const fallaDe = (codigo: string, estado = 400) => () => json({ code: codigo, message: `dice ${codigo}` }, estado);

for (const [nombre, respuesta, estado, extra, sigue] of [
  ["sin red", () => { throw new TypeError("fetch failed"); }, "error", { mensaje: "sin_red" }, true],
  ["408", fallaDe("", 408), "error", { mensaje: "408" }, true],
  ["429", fallaDe("", 429), "error", { mensaje: "429" }, true],
  ["503", () => new Response("caído", { status: 503 }), "error", { mensaje: "503" }, true],
  ["un portal de wifi", () => new Response("<html></html>"), "error", { mensaje: "respuesta_inesperada" }, true],
  ["40001", fallaDe("40001"), "error", { mensaje: "40001" }, true],
  ["40P01", fallaDe("40P01"), "error", { mensaje: "40P01" }, true],
  ["55P03", fallaDe("55P03"), "error", { mensaje: "55P03" }, true],
  ["57014", fallaDe("57014"), "error", { mensaje: "57014" }, true],
  ["23505 en un alta", fallaDe("23505", 409), "error", { mensaje: "23505" }, true],
  ["42501", fallaDe("42501", 403), "rechazada", { motivo: "sin_permiso", mensaje: "dice 42501" }, true],
  ["23514", fallaDe("23514"), "rechazada", { motivo: "invalida" }, true],
  ["23502", fallaDe("23502"), "rechazada", { motivo: "invalida" }, true],
  ["22023", fallaDe("22023"), "rechazada", { motivo: "invalida" }, true],
  ["cualquier otra", fallaDe("P0001"), "error", { mensaje: "P0001" }, false],
] as const) {
  test(`respuesta ${nombre}: queda ${estado} y ${sigue ? "las demás siguen" : "se para la cola"}`, async () => {
    const e = equipo();
    await registrarBache(e.ctx, entrada, ALTA);
    await registrarBache(e.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
    let falta = 1;
    e.nube.interceptar = (p) => (es("POST", "registrar_bache")(p) && falta-- ? respuesta() : undefined);
    const parada = await e.subida.subirCola();
    assert.equal(parada?.motivo ?? null, sigue ? null : "cola");
    const escrito = await e.sinc(ALTA);
    assert.equal(escrito.estado, estado);
    for (const [clave, valor] of Object.entries(extra)) assert.equal(escrito[clave], valor, clave);
    assert.equal((await e.sinc(OTRA)).estado, sigue ? "sincronizado" : "pendiente");
    assert.equal((await leerBaches(e.ctx)).length, 2);
  });
}

test("posible duplicado: queda con sus candidatos y no frena a los demás", async () => {
  const e = equipo();
  const otroEquipo = equipo(e.nube, e.cerveceria);
  await registrarBache(otroEquipo.ctx, entrada, OTRA);
  await otroEquipo.subida.subirCola();
  await registrarBache(e.ctx, entrada, ALTA);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "anotada", estado: "posible_duplicado" });
  assert.equal((await e.sinc(ALTA) as { candidatos: unknown[] }).candidatos.length, 1);
  assert.equal(e.nube.baches.length, 1);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "nada" });
});

test("401: renueva una vez y repite; si sigue, se para toda la cola sin tocar la operación", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  const vieja = (await e.sesion.obtenerSesion())!.llave;
  e.nube.revocar(vieja);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  assert.equal(e.nube.a("/token").length, 1);

  const f = equipo();
  await registrarBache(f.ctx, entrada, ALTA);
  await registrarBache(f.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
  f.nube.interceptar = (p) => (p.ruta.startsWith("/rest/") ? json({ code: "PGRST301" }, 401) : undefined);
  assert.equal((await f.subida.subirCola())!.motivo, "sin_sesion");
  assert.equal(f.nube.a("/token").length, 1);
  assert.deepEqual(await f.estados(), [[ALTA, "pendiente"], [OTRA, "pendiente"]]);
  assert.equal((await leerCola(f.ctx))[0].intentos, 0);
});

test("con la cervecería archivada, el alta queda rechazada como archivada", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.nube.cervecerias[0].archivada_en = "2026-12-20";
  e.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].archivadaEn = "2026-12-20"; });
  assert.deepEqual(await e.subida.subir(ALTA), { que: "anotada", estado: "rechazada" });
  assert.equal((await e.sinc(ALTA)).motivo, "archivada");
  assert.equal(e.nube.baches.length, 0);
});

test("23503 por la receta: la sube y repite una vez; si sigue, rechazada", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.nube.interceptar = (p) => (es("POST", "registrar_bache")(p) ? json({ code: "23503" }, 409) : undefined);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "anotada", estado: "rechazada" });
  assert.equal(e.nube.a("registrar_bache").length, 2);
  assert.equal(e.nube.recetas.length, 1);
});

test("23505 al subir la receta: otro la creó, se lee y se sigue", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  let falta = 1;
  e.nube.interceptar = (p) => {
    if (!es("POST", "recetas")(p) || !falta--) return undefined;
    e.nube.normal(p);   // la crea «otro equipo» justo antes
    return undefined;
  };
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  assert.equal(e.nube.recetas.length, 1);
});

test("una receta que la base rechaza deja el alta rechazada y no la registra", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.nube.interceptar = (p) => (es("POST", "recetas")(p) ? json({ code: "23514", message: "no" }, 400) : undefined);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "anotada", estado: "rechazada" });
  assert.equal(e.nube.a("registrar_bache").length, 0);
});

test("un bache con un insumo propio espera, y los demás suben", async () => {
  const e = equipo();
  const propio = await guardarInsumoPropio(e.ctx, {
    nombre: "Cacao", tipo: "libre", fabricante: null, notas: "", parametros: {}, costoUnitario: null,
    unidadCosto: "g", moneda: "COP",
  }, uuid(9));
  await registrarBache(e.ctx, { ...entrada, receta: { ...entrada.receta, ingredientesLibres: [{
    id: "l", insumoPropioLocalId: propio.localId, nombre: "Cacao", cantidad: 1, unidad: "kg", etapa: "hervor",
    diaRelativo: null, nota: null,
  }] } }, ALTA);
  await registrarBache(e.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
  assert.equal(await e.subida.subirCola(), null);
  assert.deepEqual(await e.estados(), [[uuid(9), "pendiente"], [ALTA, "pendiente"], [OTRA, "sincronizado"]]);
  assert.equal(e.nube.baches.length, 1);
  // Arriba el insumo, ya sale.
  e.nube.insumos.push({ id: "i-1", brewery_id: e.cerveceria, local_id: propio.localId });
  e.base.retocar<InsumoPropioGuardado>("insumos", (f) => { Object.assign(f[0], { id: "i-1" }); });
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
});

/* ───────── Quién envía y a dónde ───────── */

test("con la sesión de otra persona no sale nada, y lo de Ana sube cuando vuelve", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.almacen.setItem(CLAVE, JSON.stringify(e.nube.sesionPara(BETO)));
  assert.equal((await e.subida.subirCola())!.motivo, "otro_usuario");
  assert.equal(datos(e.nube).length, 0);
  assert.deepEqual(await e.estados(), [[ALTA, "pendiente"]]);
  e.almacen.setItem(CLAVE, JSON.stringify(e.nube.sesionPara(ANA)));
  assert.equal(await e.subida.subirCola(), null);
  assert.equal(e.nube.baches.length, 1);
});

test("si entra otra persona entre dos peticiones, no sale ninguna más", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.nube.interceptar = (p) => {
    if (es("GET", "recetas")(p)) e.almacen.setItem(CLAVE, JSON.stringify(e.nube.sesionPara(BETO)));
    return undefined;
  };
  assert.equal((await e.subida.subirCola())!.motivo, "otro_usuario");
  assert.deepEqual(rutas(e.nube), ["GET recetas"]);
});

test("sin sesión o sin poder saberlo no sale nada", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.almacen.removeItem(CLAVE);
  assert.equal((await e.subida.subirCola())!.motivo, "sin_sesion");
  const f = equipo();
  await registrarBache(f.ctx, entrada, ALTA);
  vencer(f.almacen);
  f.nube.caida = true;
  assert.equal((await f.subida.subirCola())!.motivo, "sin_red");
  assert.equal(datos(f.nube).length, 0);
  // Con la red de vuelta la librería deja de reintentar y el proceso puede salir.
  f.nube.caida = false;
});

test("lo de otra cuenta que está en el equipo no se envía", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f.push({ ...f[0], clave: "c-b", id: "c-b", localId: "c-b" }); });
  e.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = "c-b"; });
  assert.equal(await e.subida.subirCola(), null);
  assert.deepEqual(await e.subida.subir(ALTA), { que: "nada" });
  assert.equal(datos(e.nube).length, 0);
});

for (const [que, cambio] of [
  ["se salió de la cuenta", (e: ReturnType<typeof equipo>) =>
    e.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; })],
  ["cambió la época", (e: ReturnType<typeof equipo>) =>
    e.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].epoca = "e-2"; })],
] as const) {
  test(`si ${que} mientras la petición iba, la respuesta se descarta y la operación sigue abierta`, async () => {
    const casos = [
      [es("GET", "recetas"), ["GET recetas"]],
      [es("POST", "registrar_bache"), ["GET recetas", "POST recetas", "POST rpc/registrar_bache"]],
    ] as const;
    for (const [paso, salieron] of casos) {
      const e = equipo();
      await registrarBache(e.ctx, entrada, ALTA);
      await registrarBache(e.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
      e.nube.interceptar = (p) => { if (paso(p)) cambio(e); return undefined; };
      assert.equal((await e.subida.subirCola())!.motivo, "cambio_cuenta");
      assert.equal((await e.bache()).id, "");
      assert.equal((await e.sinc(ALTA)).estado, "pendiente");
      // Ni una petición más después del cambio.
      assert.deepEqual(rutas(e.nube), salieron);
    }
  });
}

test("la época que queda en el registro es la del envío", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].epoca = "e-1"; });
  await e.subida.subir(ALTA);
  assert.equal((await e.bache()).origen!.epoca, "e-1");
});

test("un bache que venía de «sin cuenta» sube a la cervecería activa", async () => {
  const e = equipo();
  await registrarBache(e.ctx, entrada, ALTA);
  e.base.retocar<{ payload: { breweryId: string } }>("cola", (f) => { f[0].payload.breweryId = "sin-cuenta"; });
  assert.deepEqual(await e.subida.subir(ALTA), { que: "subida" });
  assert.equal(e.nube.baches[0].brewery_id, e.cerveceria);
});
