/**
 * Ajuste de G2 (specs/lotec-ajuste-g2.md). Casos de Lupa: revisiones/lotec-g2-interino.md.
 * Correr con: npx tsx --test pruebas/puente-hola-ajuste.test.ts
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { beforeEach, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { calcularCierreLote } from "../lib/brewing/cierre-lote";
import { calcularCosteoLote } from "../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { REGION_DEFECTO } from "../lib/regiones/region";
import * as H from "../lib/hola/puente-hola";

const cargarModulo = createRequire(import.meta.url);
const receta = RECETAS_EJEMPLO[0];
const conexion = {
  apiUrl: "http://127.0.0.1:9", businessId: crypto.randomUUID(), sectionId: crypto.randomUUID(),
  itemIds: { "keg-20l": crypto.randomUUID() },
};
const entrada = {
  receta, conexion, moneda: "COP" as const,
  metricas: { abv: 5, ibuRealAltura: 20, srm: 4, og: 1.05, fg: 1.01 },
  costeo: calcularCosteoLote(receta, ajustesPlantaDe(receta)),
  cierre: calcularCierreLote({ litrosLote: 450, barriles20: 10 }),
};
const token = "solo-en-memoria";
const K = H.CLAVE_LOTES_HOLA;
const D = H.CLAVE_LOTES_HOLA_DANADOS;
const datos = new Map<string, string>();
const ok = () => Response.json({ movement: { id: "mov-1" }, currentStock: "12.000" }, { status: 201 });

beforeEach(() => {
  datos.clear();
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, String(v)); },
  } } });
});

/** Dibuja la pantalla con lo guardado. En el servidor React usaría las listas vacías. */
function pantalla(r = receta) {
  const original = React.useSyncExternalStore;
  Object.assign(React, { useSyncExternalStore: (_: unknown, leer: () => unknown) => leer() });
  const ruta = cargarModulo.resolve("../components/bitacora/cierre-lote-hola.tsx");
  delete cargarModulo.cache[ruta]; // una carga nueva: sin nada en memoria, como al recargar
  try {
    const { CierreLoteHola } = cargarModulo(ruta) as typeof import("../components/bitacora/cierre-lote-hola");
    return renderToStaticMarkup(createElement(CierreLoteHola, {
      receta: r, metricas: entrada.metricas, litrosDisponibles: 450, parametrosCosteoBase: ajustesPlantaDe(r),
      region: REGION_DEFECTO, precioSobreLevaduraCop: null, alCambiarPlanta() {},
    }));
  } finally {
    Object.assign(React, { useSyncExternalStore: original });
  }
}

/** Cambia a mano el primer cierre guardado. */
function retocar(cambio: (r: Record<string, any>) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const lista = JSON.parse(datos.get(K)!);
  cambio(lista[0]);
  datos.set(K, JSON.stringify(lista));
}

/* ───────── Hallazgo 1: un registro dañado no puede tumbar la pantalla ───────── */

const DANOS: [string, Parameters<typeof retocar>[0]][] = [
  ["una línea de inventario null", (r) => { r.paquete.lineasInventario = [null]; }],
  ["una presentación desconocida en una línea", (r) => { r.paquete.lineasInventario[0].presentacionClave = "can-473ml"; }],
  ["una etiqueta que no es texto", (r) => { r.paquete.lineasInventario[0].etiqueta = { es: "Barril" }; }],
  ["una cantidad que no es un número", (r) => { r.paquete.lineasInventario[0].cantidad = { n: 1 }; }],
  ["litros que no son un número", (r) => { r.paquete.lineasInventario[0].litrosTotales = "200"; }],
  ["un costo que no es un número", (r) => { r.paquete.lineasInventario[0].costoUnitario = "caro"; }],
  ["fechaProduccion que no es texto", (r) => { r.fechaProduccion = { dia: 1 }; }],
  ["ultimoError que no es texto", (r) => { r.operaciones[0].ultimoError = { code: 1 }; }],
  ["un stock que no es número ni texto", (r) => { r.operaciones[0].currentStock = { keg: 1 }; }],
  ["confirmadoEn que no es texto", (r) => { r.operaciones[0].confirmadoEn = 5; }],
];

for (const [nombre, romper] of DANOS) {
  test(`${nombre}: cuenta como dañado, se ofrece apartar y la pantalla se dibuja`, async () => {
    const p = await H.prepararCierreHola(entrada);
    await H.enviarPaqueteAHola(p, conexion, token, async () => new Response("", { status: 401 }));
    retocar(romper);
    assert.equal(H.diagnosticarCierresHola().danados, 1);
    for (const r of [receta, RECETAS_EJEMPLO[1]]) assert.match(pantalla(r), /Registro dañado[\s\S]*Apartar y revisar/);
  });
}

test("un cierre sano con un costo sin dato no cuenta como dañado", async () => {
  await H.prepararCierreHola(entrada);
  retocar((r) => { r.paquete.lineasInventario[0].costoUnitario = null; });
  assert.equal(H.diagnosticarCierresHola().danados, 0);
  assert.match(pantalla(), /Cierre actual/);
});

/* ───────── Hallazgo 2: el aviso sale de lo guardado ───────── */

test("después de apartar y recargar, la pantalla sigue avisando hasta «Ya lo revisé»", async () => {
  const p = await H.prepararCierreHola(entrada);
  await H.enviarPaqueteAHola(p, conexion, token, async () => ok());
  retocar((r) => { r.operaciones[0].intentos = -1; });
  await H.apartarCierresDanados();
  const aviso = new RegExp(`verifica en Hola qué llegó: (<!-- -->)?${receta.nombre}`);
  for (const r of [receta, RECETAS_EJEMPLO[1]]) assert.match(pantalla(r), aviso);
  assert.match(pantalla(), /Ya lo revisé/);

  const crudo = JSON.parse(datos.get(D)!)[0].crudo;
  await H.marcarApartadosRevisados(H.leerApartadosHola().hasta);
  assert.doesNotMatch(pantalla(), /verifica en Hola qué llegó/);
  const [copia] = JSON.parse(datos.get(D)!);
  assert.equal(copia.crudo, crudo);
  assert.ok(Number.isFinite(Date.parse(copia.revisadoEn)));
});

test("el aviso cuenta los cierres sin receta legible y no repite recetas", async () => {
  await H.prepararCierreHola(entrada);
  retocar((r) => { r.loteId = ""; });
  const danado = datos.get(K)!.slice(1, -1);
  datos.set(K, `[${danado},null,${danado}]`);
  await H.apartarCierresDanados();
  assert.deepEqual(H.leerApartadosHola(), { hasta: 3, recetas: [receta.nombre], sinReceta: 1 });
  assert.match(pantalla(), new RegExp(`${receta.nombre} y 1 cierre sin receta`));
  datos.set(K, "[null,7]");
  await H.apartarCierresDanados();
  assert.match(pantalla(), /y 3 cierres sin receta/);
});

test("«Ya lo revisé» no da por visto lo que se apartó después de mostrar el aviso", async () => {
  datos.set(K, "[null]");
  await H.apartarCierresDanados();
  const { hasta } = H.leerApartadosHola();
  datos.set(K, "[7]");
  await H.apartarCierresDanados();
  await H.marcarApartadosRevisados(hasta);
  assert.deepEqual(H.leerApartadosHola(), { hasta: 2, recetas: [], sinReceta: 1 });
});

/* ───────── Bajos 3 a 7 ───────── */

const op = () => H.leerCierresHola()[0].operaciones[0];
const trabar = (desde: string) => retocar((r) => {
  Object.assign(r.operaciones[0], { estado: "enviando", intentos: 1, enviandoDesde: desde });
});

/** Otra pestaña: su propio estado en memoria y el mismo localStorage. */
function otraPestana(): typeof H {
  const ruta = cargarModulo.resolve("../lib/hola/puente-hola.ts");
  const previo = cargarModulo.cache[ruta];
  delete cargarModulo.cache[ruta];
  try {
    return cargarModulo(ruta) as typeof H;
  } finally {
    if (previo) cargarModulo.cache[ruta] = previo;
    else delete cargarModulo.cache[ruta];
  }
}

test("sin candado: un 201 tardío del mismo intento vale aunque en la otra pestaña dijeran «No llegó»", async (t) => {
  const b = otraPestana();
  const p = await H.prepararCierreHola(entrada);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const res = await H.enviarPaqueteAHola(p, conexion, token, async () => {
    t.mock.timers.tick(66_000);
    await b.recuperarCierresHola();
    await b.confirmarOperacionHola(p.loteId, p.operacionesApiHola[0].operacionId, false);
    return ok();
  });
  assert.equal(res.enviados, 1);
  assert.equal(op().estado, "exito");
  let llamadas = 0;
  await H.enviarPaqueteAHola(p, conexion, token, async () => { llamadas++; return ok(); });
  assert.equal(llamadas, 0);
});

// Lupa, lote C: un 2xx es señal de que pudo llegar; un 4xx, de que no.
for (const [caso, respuesta, esperado, posts] of [
  ["201 sin movimiento", () => Response.json({ currentStock: "12.000" }, { status: 201 }), "dudosa", 0],
  ["401", () => new Response("", { status: 401 }), "pendiente", 1],
  ["400", () => new Response("", { status: 400 }), "pendiente", 1],
  ["sin respuesta", () => { throw new Error("corte"); }, "pendiente", 1],
] as const) {
  test(`sin candado: un ${caso} tardío del mismo intento sobre «No llegó» queda ${esperado}`, async (t) => {
    const b = otraPestana();
    const p = await H.prepararCierreHola(entrada);
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    await H.enviarPaqueteAHola(p, conexion, token, async () => {
      t.mock.timers.tick(66_000);
      await b.recuperarCierresHola();
      await b.confirmarOperacionHola(p.loteId, p.operacionesApiHola[0].operacionId, false);
      return respuesta();
    });
    assert.equal(op().estado, esperado);
    let llamadas = 0;
    await H.enviarPaqueteAHola(p, conexion, token, async () => { llamadas++; return ok(); });
    assert.equal(llamadas, posts);
  });
}

test("sin candado: la pantalla abierta vuelve a revisar al cumplirse los 65 s", async (t) => {
  await H.prepararCierreHola(entrada);
  trabar(new Date().toISOString());
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  t.mock.timers.tick(10_000);
  let avisos = 0;
  await H.recuperarCierresHola(() => { avisos++; });
  t.mock.timers.tick(54_000);
  assert.equal(op().estado, "enviando");
  t.mock.timers.tick(2_000);
  await new Promise((r) => setImmediate(r));
  assert.equal(op().estado, "dudosa");
  assert.equal(avisos, 1);
});

test("sin candado: si al cumplirse los 65 s esta pestaña está escribiendo, se revisa después", async (t) => {
  await H.prepararCierreHola(entrada);
  trabar(new Date().toISOString());
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  await H.recuperarCierresHola();
  let soltar = () => {};
  const otro = { ...entrada, receta: RECETAS_EJEMPLO[1] };
  const p = await H.prepararCierreHola(otro);
  const envio = H.enviarPaqueteAHola(p, conexion, token, () => new Promise((r) => { soltar = () => r(ok()); }));
  t.mock.timers.tick(66_000);
  await new Promise((r) => setImmediate(r));
  soltar();
  await envio;
  t.mock.timers.tick(2_000);
  await new Promise((r) => setImmediate(r));
  const trabada = H.leerCierresHola().find((r) => r.paquete.cerveza.recetaId === receta.id)!;
  assert.equal(trabada.operaciones[0].estado, "dudosa");
});

test("reloj corregido hacia atrás: una operación enviando no queda trabada", async () => {
  await H.prepararCierreHola(entrada);
  trabar(new Date(Date.now() + 3_600_000).toISOString());
  await H.recuperarCierresHola();
  assert.equal(op().estado, "dudosa");
});

test("si la copia de dañados no se puede leer, se guarda como una entrada más", async () => {
  await H.prepararCierreHola(entrada);
  datos.set(K, `[null,${datos.get(K)!.slice(1)}`);
  for (const vieja of ["{roto", '{"no":"es una lista"}']) {
    datos.set(D, vieja);
    assert.equal(H.leerApartadosHola().sinReceta, 1, "se avisa aunque no se pueda leer");
    await H.apartarCierresDanados();
    assert.deepEqual(JSON.parse(datos.get(D)!).map((x: { crudo: string }) => x.crudo), [vieja, "null"]);
    assert.equal(H.diagnosticarCierresHola().danados, 0);
    datos.set(K, `[null,${datos.get(K)!.slice(1)}`);
  }
  datos.set(D, "{roto");
  await H.marcarApartadosRevisados(H.leerApartadosHola().hasta);
  assert.equal(JSON.parse(datos.get(D)!)[0].crudo, "{roto");
  assert.equal(H.leerApartadosHola().sinReceta, 0);
});

test("con una URL a medias se guardan los demás datos y se conserva la última URL válida", () => {
  assert.equal(H.guardarConexionHola(conexion), true);
  const guardo = H.guardarConexionHola({ ...conexion, apiUrl: "http://192.168.1.5:3000", sectionId: "nueva" });
  assert.equal(guardo, false);
  assert.equal(H.leerConexionHola().sectionId, "nueva");
  assert.equal(H.leerConexionHola().apiUrl, conexion.apiUrl);
});

test("la pantalla muestra el error junto al campo cuando la URL no es válida", () => {
  const error = /Usa una URL HTTPS[\s\S]*id="hola-bearer-token"/;
  datos.set(H.CLAVE_CONEXION_HOLA, JSON.stringify({ ...conexion, apiUrl: "http://192.168.1.5" }));
  assert.match(pantalla(), error);
  datos.set(H.CLAVE_CONEXION_HOLA, JSON.stringify(conexion));
  assert.doesNotMatch(pantalla(), error);
});

test("la descarga se revoca a los 60 s, no en el acto", (t) => {
  const { descargarTexto } = cargarModulo("../components/bitacora/cierre-lote-hola.tsx") as
    typeof import("../components/bitacora/cierre-lote-hola");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const revocadas: string[] = [];
  t.mock.method(URL, "createObjectURL", () => "blob:copia");
  t.mock.method(URL, "revokeObjectURL", (url: string) => { revocadas.push(url); });
  const enlace = { href: "", download: "", click() {}, remove() {} };
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => enlace, body: { appendChild() {} },
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, "document"); });
  Object.assign(globalThis.window, { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
  descargarTexto("{}", "copia.json");
  assert.equal(enlace.download, "copia.json");
  t.mock.timers.tick(59_999);
  assert.deepEqual(revocadas, []);
  t.mock.timers.tick(1);
  assert.deepEqual(revocadas, ["blob:copia"]);
});

/* ───────── Hallazgo 8: reglas que no tenían prueba ───────── */

test("la respuesta de un intento viejo no se aplica a uno nuevo", async (t) => {
  const b = otraPestana();
  const p = await H.prepararCierreHola(entrada);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  let responderNuevo = () => {};
  let nuevo: Promise<unknown> = Promise.resolve();
  const res = await H.enviarPaqueteAHola(p, conexion, token, async () => {
    t.mock.timers.tick(66_000);
    await b.recuperarCierresHola();
    await b.confirmarOperacionHola(p.loteId, p.operacionesApiHola[0].operacionId, false);
    await new Promise<void>((enVuelo) => {
      nuevo = b.enviarPaqueteAHola(p, conexion, token, () => new Promise((r) => {
        responderNuevo = () => r(new Response("", { status: 503 }));
        enVuelo();
      }));
    });
    return ok();
  });
  assert.equal(res.enviados, 0);
  assert.match(res.errores.join(" "), /el intento cambió/);
  assert.deepEqual([op().estado, op().intentos, op().holaMovimientoId], ["enviando", 2, null]);
  responderNuevo();
  await nuevo;
  assert.equal(op().estado, "dudosa");
});

test("un 429 sin Retry-After espera 60 s", async (t) => {
  const p = await H.prepararCierreHola(entrada);
  const ahora = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now: ahora });
  await H.enviarPaqueteAHola(p, conexion, token, async () => new Response("", { status: 429 }));
  assert.equal(op().reintentarDesde, ahora + 60_000);
});

test("apartar se rechaza si el historial cambió después de confirmar", async () => {
  datos.set(K, "[null]");
  const visto = H.leerTextoCierresHola();
  datos.set(K, "[null,7]");
  await assert.rejects(H.apartarCierresDanados(visto), /El historial cambió/);
  assert.equal(datos.get(K), "[null,7]");
  assert.equal(datos.has(D), false);
});

test("un estado, un número de intentos o un loteId no válidos cuentan como dañados", async () => {
  await H.prepararCierreHola(entrada);
  const sano = datos.get(K)!;
  const danos: Parameters<typeof retocar>[0][] = [
    (r) => { r.operaciones[0].estado = "listo"; },
    (r) => { r.operaciones[0].intentos = -1; },
    (r) => { r.operaciones[0].intentos = 1.5; },
    (r) => { r.loteId = ""; },
    (r) => { r.loteId = 7; },
  ];
  for (const romper of danos) {
    datos.set(K, sano);
    retocar(romper);
    assert.equal(H.diagnosticarCierresHola().danados, 1, romper.toString());
  }
});

test("con Web Locks la reapertura no espera los 65 s", async () => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {
    locks: { request: async (_: string, __: unknown, hacer: (candado: object) => unknown) => hacer({}) },
  } });
  await H.prepararCierreHola(entrada);
  trabar(new Date().toISOString());
  await H.recuperarCierresHola();
  assert.equal(op().estado, "dudosa");
});
