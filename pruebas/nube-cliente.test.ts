/**
 * Las peticiones a la nube (spec `ola2-cliente-nube` 5a, reglas 5 a 9), con un `fetch` de mentira.
 * Ninguna sale a la red. Correr con: npx tsx --test pruebas/nube-cliente.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearClienteNube, type ClienteNube, type DependenciasNube } from "../lib/nube/cliente";
import { formaFilaBache, formaFilaConId, formaRegistrarBache } from "../lib/nube/respuestas";

const CONFIG = { url: "https://abc.supabase.co", llave: "sb_publishable_inventada" };
const SESION = "llave-de-sesion-inventada";
const BACHE = { id: "b-1", version: 2, revision: "r-2", cambio: 9 };
const DE = { id: "b", breweryId: "c", revision: "r" };
const ALTA = { operacion: "alta" } as const;

interface Salida {
  url: URL;
  init: RequestInit;
  headers: Record<string, string>;
  esto: unknown;
}

function montar(
  responder: (init: RequestInit) => Promise<Response> | Response = () => Response.json([]),
  cambios: Partial<DependenciasNube> = {}
) {
  const salidas: Salida[] = [];
  const falso = async function (this: unknown, url: string | URL | Request, init?: RequestInit) {
    salidas.push({
      url: new URL(String(url)), init: init!, headers: init!.headers as Record<string, string>, esto: this,
    });
    return responder(init!);
  };
  const cliente = crearClienteNube({
    config: CONFIG, fetch: falso as typeof fetch, obtenerLlaveDeSesion: async () => SESION, ...cambios,
  });
  return { cliente, salidas };
}

test("con la nube apagada no sale nada ni se pide la llave", async () => {
  let pedidas = 0;
  const { cliente, salidas } = montar(undefined, {
    config: null, obtenerLlaveDeSesion: async () => { pedidas += 1; return SESION; },
  });
  const r = await cliente.leer("baches", {}, formaFilaBache);
  assert.equal(r.clase === "fallo" && r.codigo, "nube_apagada");
  assert.equal(salidas.length, 0);
  assert.equal(pedidas, 0);
});

test("sin llave de sesión no sale nada", async () => {
  for (const obtenerLlaveDeSesion of [async () => null, async () => ""]) {
    const { cliente, salidas } = montar(undefined, { obtenerLlaveDeSesion });
    for (const r of [
      await cliente.leer("baches", {}, formaFilaBache),
      await cliente.insertar("recetas", { a: 1 }, formaFilaConId),
      await cliente.cambiar("baches", DE, { a: 1 }, formaFilaBache),
      await cliente.rpc("registrar_bache", { a: 1 }, formaRegistrarBache, ALTA),
    ]) {
      assert.equal(r.clase === "fallo" && r.codigo, "sin_sesion");
    }
    assert.equal(salidas.length, 0);
  }
});

test("si pedir la llave falla es falta de red: reintenta, también ya renovada", async () => {
  const obtenerLlaveDeSesion = async () => { throw new Error("sin conexión con la-llave-vieja"); };
  for (const sesionRenovada of [false, true]) {
    const { cliente, salidas } = montar(undefined, { obtenerLlaveDeSesion });
    for (const r of [
      await cliente.leer("baches", {}, formaFilaBache, { sesionRenovada }),
      await cliente.rpc("registrar_bache", {}, formaRegistrarBache, { ...ALTA, sesionRenovada }),
    ]) {
      assert.deepEqual(r, {
        clase: "fallo", estadoCola: "error", sigue: "reintentar", codigo: "sin_red", motivo: null, detalle: null,
      });
    }
    assert.equal(salidas.length, 0);
  }
});

test("cada petición lleva sus llaves y sus opciones", async () => {
  const { cliente, salidas } = montar();
  await cliente.leer("baches", {}, formaFilaBache);
  await cliente.insertar("recetas", { a: 1 }, formaFilaConId);
  await cliente.cambiar("baches", DE, { a: 1 }, formaFilaBache);
  await cliente.rpc("registrar_bache", { a: 1 }, formaRegistrarBache, ALTA);
  assert.equal(salidas.length, 4);
  for (const { init, headers, esto, url } of salidas) {
    assert.equal(url.origin, CONFIG.url);
    assert.equal(headers.apikey, CONFIG.llave);
    assert.equal(headers.Authorization, `Bearer ${SESION}`);
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    // El `fetch` del navegador falla si se llama como método de otro objeto.
    assert.equal(esto, undefined);
  }
});

test("leer: tabla, columnas, filtros, orden y límite", async () => {
  const { cliente, salidas } = montar(() => Response.json([BACHE]));
  const r = await cliente.leer("baches", {
    columnas: "*,bache_insumos(*)",
    filtros: [["brewery_id", "eq", "c-1"], ["cambio", "gt", 7]],
    orden: "cambio.asc",
    limite: 200,
  }, formaFilaBache);
  assert.deepEqual(r, { clase: "ok", datos: [BACHE] });
  const { url, init } = salidas[0];
  assert.equal(init.method, "GET");
  assert.equal(init.body, undefined);
  assert.equal(url.pathname, "/rest/v1/baches");
  assert.deepEqual([...url.searchParams], [
    ["select", "*,bache_insumos(*)"], ["brewery_id", "eq.c-1"], ["cambio", "gt.7"],
    ["order", "cambio.asc"], ["limit", "200"],
  ]);
});

test("un valor con & o = no agrega filtros", async () => {
  const { cliente, salidas } = montar();
  await cliente.leer("baches", { filtros: [["local_id", "eq", "x&brewery_id=eq.otra#y"]] }, formaFilaBache);
  assert.deepEqual([...salidas[0].url.searchParams], [["select", "*"], ["local_id", "eq.x&brewery_id=eq.otra#y"]]);
});

test("insertar y cambiar piden la fila de vuelta; la RPC no", async () => {
  const { cliente, salidas } = montar();
  await cliente.insertar("recetas", { nombre: "Porter" }, formaFilaConId);
  await cliente.cambiar(
    "baches", { id: "b-1", breweryId: "c-1", revision: "r-1" }, { og_real: 1.05 }, formaFilaBache
  );
  await cliente.rpc("registrar_bache", { p_brewery_id: "c-1" }, formaRegistrarBache, ALTA);
  const [alta, cambio, rpc] = salidas;

  assert.equal(alta.init.method, "POST");
  assert.equal(alta.url.pathname, "/rest/v1/recetas");
  assert.equal(alta.headers.Prefer, "return=representation");
  assert.equal(alta.headers["Content-Type"], "application/json");
  assert.equal(alta.init.body, "{\"nombre\":\"Porter\"}");

  assert.equal(cambio.init.method, "PATCH");
  assert.equal(cambio.headers.Prefer, "return=representation");
  assert.deepEqual([...cambio.url.searchParams], [
    ["id", "eq.b-1"], ["brewery_id", "eq.c-1"], ["revision", "eq.r-1"],
  ]);

  assert.equal(rpc.init.method, "POST");
  assert.equal(rpc.url.pathname, "/rest/v1/rpc/registrar_bache");
  assert.equal(rpc.headers.Prefer, undefined);
});

test("cero filas en un cambio es una respuesta válida, no un fallo", async () => {
  const { cliente } = montar(() => Response.json([]));
  const r = await cliente.cambiar("baches", DE, { a: 1 }, formaFilaBache);
  assert.deepEqual(r, { clase: "ok", datos: [] });
});

test("un cambio sin id, brewery_id o revision no sale", async () => {
  const { cliente, salidas } = montar();
  for (const de of [
    { ...DE, id: "" }, { ...DE, breweryId: "" }, { ...DE, revision: "" }, {} as typeof DE,
  ]) {
    await assert.rejects(() => cliente.cambiar("baches", de, { a: 1 }, formaFilaBache), /no se envía/);
  }
  // Sin `revision` el cambio pisaría lo que otro escribió: ni compila ni sale.
  await assert.rejects(
    // @ts-expect-error: falta revision
    () => cliente.cambiar("baches", { id: "b", breweryId: "c" }, { a: 1 }, formaFilaBache),
    /no se envía/
  );
  assert.equal(salidas.length, 0);
});

test("rpc no deja callar la operación (lo comprueba npm run typecheck)", () => {
  const noCompila = (cliente: ClienteNube) => [
    // @ts-expect-error: falta el contexto
    cliente.rpc("registrar_bache", {}, formaRegistrarBache),
    // @ts-expect-error: falta la operación
    cliente.rpc("registrar_bache", {}, formaRegistrarBache, { tieneReceta: true }),
  ];
  assert.equal(typeof noCompila, "function");
});

test("un nombre de tabla o de función no puede cambiar la ruta", async () => {
  const { cliente, salidas } = montar();
  await assert.rejects(() => cliente.leer("baches?x=1", {}, formaFilaBache), /no válido/);
  await assert.rejects(
    () => cliente.leer("baches", { filtros: [["select", "eq", 1], ["a=b", "eq", 1]] }, formaFilaBache),
    /no válido/
  );
  await assert.rejects(() => cliente.insertar("a/b", {}, formaFilaConId), /no válido/);
  await assert.rejects(() => cliente.rpc("../auth", {}, formaRegistrarBache, ALTA), /no válido/);
  assert.equal(salidas.length, 0);
});

test("el contexto del que llama llega a la clasificación", async () => {
  const { cliente } = montar(() => Response.json({ code: "23503", message: "falta" }, { status: 409 }));
  const conReceta = await cliente.rpc("registrar_bache", {}, formaRegistrarBache, {
    operacion: "alta", tieneReceta: true,
  });
  assert.equal(conReceta.clase === "fallo" && conReceta.sigue, "subir_receta");
});

test("no reintenta ni renueva: una sola salida y una sola llave", async () => {
  for (const estado of [401, 429, 500]) {
    let pedidas = 0;
    const { cliente, salidas } = montar(() => new Response("", { status: estado }), {
      obtenerLlaveDeSesion: async () => { pedidas += 1; return SESION; },
    });
    await cliente.leer("baches", {}, formaFilaBache);
    assert.equal(salidas.length, 1, String(estado));
    assert.equal(pedidas, 1, String(estado));
  }
});

test("sin red, redirección o una página en vez de datos: reintenta", async () => {
  for (const responder of [
    () => { throw new TypeError("fetch failed"); },
    () => new Response("<html>Acepta las condiciones</html>", { status: 200 }),
    () => new Response("", { status: 200 }),
  ]) {
    const { cliente } = montar(responder);
    const r = await cliente.leer("baches", {}, formaFilaBache);
    assert.equal(r.clase === "fallo" && r.sigue, "reintentar");
  }
});

/** Una promesa que solo termina cuando se aborta, como un `fetch` colgado. */
const colgada = (senal: AbortSignal) =>
  new Promise<never>((_, rechazar) => senal.addEventListener("abort", () => rechazar(new Error("abortada"))));

for (const [donde, responder] of [
  ["sin respuesta", (init: RequestInit) => colgada(init.signal!)],
  ["con el cuerpo a medias", (init: RequestInit) =>
    ({ status: 200, text: () => colgada(init.signal!) }) as unknown as Response],
] as const) {
  test(`a los 20 s se corta, también ${donde}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { cliente, salidas } = montar(responder);
    const pendiente = cliente.leer("baches", {}, formaFilaBache);
    await new Promise((listo) => setImmediate(listo));
    t.mock.timers.tick(19_999);
    assert.equal(salidas[0].init.signal!.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(salidas[0].init.signal!.aborted, true);
    const r = await pendiente;
    assert.equal(r.clase === "fallo" && r.codigo, "sin_red");
  });
}

test("ni la consola ni el resultado llevan llaves, aunque la base las repita", async (t) => {
  const escrito: unknown[] = [];
  for (const metodo of ["log", "info", "warn", "error", "debug"] as const) {
    t.mock.method(console, metodo, (...args: unknown[]) => escrito.push(args));
  }
  const repetido = `token ${SESION} con ${CONFIG.llave} y otra vez ${SESION}`;
  for (const responder of [
    () => Response.json({ code: "23514", message: repetido }, { status: 400 }),
    () => { throw new TypeError(repetido); },
  ]) {
    const { cliente } = montar(responder);
    const texto = JSON.stringify(await cliente.leer("baches", {}, formaFilaBache));
    assert.ok(!texto.includes(SESION), texto);
    assert.ok(!texto.includes(CONFIG.llave), texto);
  }
  assert.deepEqual(escrito, []);
});
