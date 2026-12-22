/**
 * El envío directo a Hola queda apagado en producción y hacia fuera de este equipo, y un
 * 2xx sin movimiento no es un éxito (Deivis, 22-dic). Incluye el servidor simulado.
 * Correr con: npx tsx --test pruebas/puente-hola-envio.test.ts
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { calcularCierreLote } from "../lib/brewing/cierre-lote";
import { calcularCosteoLote } from "../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { REGION_DEFECTO } from "../lib/regiones/region";
import * as H from "../lib/hola/puente-hola";
import { arrancar, atender, crearSimulador, HOST, MODOS, type Modo, type Simulador } from "../scripts/hola-simulado";

const cargarModulo = createRequire(import.meta.url);
const receta = RECETAS_EJEMPLO[0];
const conexion = {
  apiUrl: "http://127.0.0.1:4010", businessId: crypto.randomUUID(), sectionId: crypto.randomUUID(),
  itemIds: { "keg-20l": crypto.randomUUID() },
};
const entrada = {
  receta, conexion, moneda: "COP" as const,
  metricas: { abv: 5, ibuRealAltura: 20, srm: 4, og: 1.05, fg: 1.01 },
  costeo: calcularCosteoLote(receta, ajustesPlantaDe(receta)),
  cierre: calcularCierreLote({ litrosLote: 450, barriles20: 10 }),
};
const token = "solo-en-memoria";
const datos = new Map<string, string>();
const entorno = process.env as Record<string, string | undefined>;
const entornoOriginal = entorno.NODE_ENV;
const conEntorno = (valor: string | undefined) => {
  if (valor === undefined) delete entorno.NODE_ENV;
  else entorno.NODE_ENV = valor;
};

beforeEach(() => {
  datos.clear();
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => { datos.set(k, String(v)); },
  } } });
});
afterEach(() => {
  conEntorno(entornoOriginal);
  Reflect.deleteProperty(globalThis, "window");
});

const operacion = () => H.leerCierresHola()[0].operaciones[0];
const creado = () => Response.json({ movement: { id: "mov-1" } }, { status: 201 });

/* ───────── Cuándo se puede enviar ───────── */

const DE_ESTE_EQUIPO = ["http://127.0.0.1:4010", "http://localhost:4010/pre", "http://[::1]:4010"];
const DE_FUERA = [
  "", "https://api.holatienda.co", "https://api.holanegocios.com", "http://192.168.1.5:4010",
  "https://127.0.0.1.ejemplo.com", "https://localhost.ejemplo.com", "http://u:p@127.0.0.1:4010",
];

test("fuera de producción, solo una URL de este equipo deja enviar", () => {
  for (const valor of ["development", "test", undefined]) {
    conEntorno(valor);
    for (const url of DE_ESTE_EQUIPO) assert.equal(H.envioHolaDisponible(url), true, `${valor} ${url}`);
    for (const url of DE_FUERA) assert.equal(H.envioHolaDisponible(url), false, `${valor} ${url}`);
  }
  conEntorno("production");
  for (const url of [...DE_ESTE_EQUIPO, ...DE_FUERA]) assert.equal(H.envioHolaDisponible(url), false, url);
});

test("una URL de fuera no envía ni marca un intento, tampoco en desarrollo", async () => {
  conEntorno("development");
  const p = await H.prepararCierreHola(entrada);
  const antes = datos.get(H.CLAVE_LOTES_HOLA);
  let llamadas = 0;
  for (const apiUrl of DE_FUERA) {
    const res = await H.enviarPaqueteAHola(p, { ...conexion, apiUrl }, token, async () => { llamadas++; return creado(); });
    assert.deepEqual(res, { ok: false, enviados: 0, errores: [H.ENVIO_HOLA_NO_DISPONIBLE] }, apiUrl);
  }
  assert.equal(llamadas, 0);
  assert.equal(datos.get(H.CLAVE_LOTES_HOLA), antes);
});

/** El módulo compilado como lo compila una versión publicada. */
function compilado(): typeof H {
  const { outputFiles } = buildSync({
    entryPoints: [fileURLToPath(new URL("../lib/hola/puente-hola.ts", import.meta.url))],
    bundle: true, write: false, minify: true, format: "cjs", platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const modulo = { exports: {} };
  new Function("module", "exports", outputFiles[0].text)(modulo, modulo.exports);
  return modulo.exports as typeof H;
}

test("la versión compilada no envía: ni a este equipo, ni a Hola, ni a la URL guardada", async () => {
  const publicado = compilado();
  const p = await H.prepararCierreHola(entrada);
  const antes = datos.get(H.CLAVE_LOTES_HOLA);
  let llamadas = 0;
  const transporte = async () => { llamadas++; return creado(); };
  datos.set(H.CLAVE_CONEXION_HOLA, JSON.stringify({ ...conexion, apiUrl: "https://api.holatienda.co" }));
  for (const destino of [
    conexion, { ...conexion, apiUrl: "http://localhost:4010" },
    { ...conexion, apiUrl: "https://api.holanegocios.com" }, publicado.leerConexionHola(),
  ]) {
    assert.equal(publicado.envioHolaDisponible(destino.apiUrl), false, destino.apiUrl);
    const res = await publicado.enviarPaqueteAHola(p, destino, token, transporte);
    assert.deepEqual(res, { ok: false, enviados: 0, errores: [H.ENVIO_HOLA_NO_DISPONIBLE] }, destino.apiUrl);
  }
  assert.equal(llamadas, 0);
  assert.equal(datos.get(H.CLAVE_LOTES_HOLA), antes);
});

/** Dibuja la pantalla con lo guardado. */
function pantalla() {
  const original = React.useSyncExternalStore;
  Object.assign(React, { useSyncExternalStore: (_: unknown, leer: () => unknown) => leer() });
  const ruta = cargarModulo.resolve("../components/bitacora/cierre-lote-hola.tsx");
  delete cargarModulo.cache[ruta];
  try {
    const { CierreLoteHola } = cargarModulo(ruta) as typeof import("../components/bitacora/cierre-lote-hola");
    return renderToStaticMarkup(createElement(CierreLoteHola, {
      receta, metricas: entrada.metricas, litrosDisponibles: 450, parametrosCosteoBase: ajustesPlantaDe(receta),
      region: REGION_DEFECTO, precioSobreLevaduraCop: null, alCambiarPlanta() {},
    }));
  } finally {
    Object.assign(React, { useSyncExternalStore: original });
  }
}

const boton = (html: string, texto: string) => {
  const hallado = html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${texto}`))?.[0];
  assert.ok(hallado, `falta el botón «${texto}»`);
  return hallado;
};
const apagado = (html: string, texto: string) => boton(html, texto).includes('disabled=""');
const avisos = (html: string) => html.split(H.ENVIO_HOLA_NO_DISPONIBLE).length - 1;
const guardarUrl = (apiUrl: string) =>
  datos.set(H.CLAVE_CONEXION_HOLA, JSON.stringify({ ...conexion, apiUrl }));

test("la pantalla solo enciende el botón fuera de producción y con el servidor de este equipo", () => {
  const CASOS: [string | undefined, string, boolean][] = [
    ["development", conexion.apiUrl, false],
    ["development", "https://api.holatienda.co", true],   // guardada antes en el navegador
    ["development", "", true],
    ["production", conexion.apiUrl, true],
  ];
  for (const [valor, url, esperado] of CASOS) {
    conEntorno(valor);
    guardarUrl(url);
    const html = pantalla();
    assert.equal(apagado(html, "Subir producción a Hola Negocios"), esperado, `${valor} ${url}`);
    assert.equal(avisos(html), esperado ? 1 : 0, `${valor} ${url}`);
  }
});

test("el botón de un cierre anterior con pendientes sigue la misma regla", async () => {
  await H.prepararCierreHola(entrada);
  const lista = JSON.parse(datos.get(H.CLAVE_LOTES_HOLA)!);
  lista.push({ ...structuredClone(lista[0]), loteId: "anterior" });
  lista[1].paquete.loteId = "anterior";
  datos.set(H.CLAVE_LOTES_HOLA, JSON.stringify(lista));
  const pendientes = "Enviar pendientes de este cierre";

  conEntorno("development");
  guardarUrl(conexion.apiUrl);
  assert.equal(apagado(pantalla(), pendientes), false);
  conEntorno("production");
  const html = pantalla();
  assert.equal(apagado(html, pendientes), true);
  assert.equal(avisos(html), 2);
});

test("sin URL guardada no hay dirección por defecto ni aviso de URL mala", () => {
  assert.equal(H.URL_API_HOLA_DEFECTO, "");
  assert.equal(H.leerConexionHola().apiUrl, "");
  const html = pantalla();
  assert.ok(!html.includes("holatienda"));
  assert.ok(!html.includes(H.URL_HOLA_NO_VALIDA));
  assert.ok(!html.includes("Hola Negocios API ()"));
});

test("la URL se puede borrar", () => {
  assert.equal(H.guardarConexionHola(conexion), true);
  assert.equal(H.guardarConexionHola({ ...conexion, apiUrl: "  " }), true);
  assert.equal(H.leerConexionHola().apiUrl, "");
});

/* ───────── B: un 2xx sin movimiento no es un éxito ───────── */

const SIN_MOVIMIENTO: [string, () => Response][] = [
  ["sin movement", () => Response.json({ currentStock: "12.000" }, { status: 201 })],
  ["movement sin id", () => Response.json({ movement: {} }, { status: 200 })],
  ["id vacío", () => Response.json({ movement: { id: "  " } }, { status: 201 })],
  ["id que no es texto", () => Response.json({ movement: { id: 7 } }, { status: 201 })],
  ["id con el token", () => Response.json({ movement: { id: `x-${token}` } }, { status: 201 })],
  ["cuerpo que no es JSON", () => new Response("<html>portal del wifi</html>", { status: 200 })],
  ["cuerpo vacío", () => new Response(null, { status: 204 })],
];

for (const [nombre, respuesta] of SIN_MOVIMIENTO) {
  test(`2xx ${nombre}: queda dudosa, sin confirmar`, async () => {
    const p = await H.prepararCierreHola(entrada);
    const res = await H.enviarPaqueteAHola(p, conexion, token, async () => respuesta());
    assert.equal(res.ok, false);
    assert.equal(res.enviados, 0);
    assert.equal(operacion().estado, "dudosa");
    assert.ok(!operacion().confirmadoEn);
    assert.ok(!operacion().holaMovimientoId);
    assert.ok(!datos.get(H.CLAVE_LOTES_HOLA)!.includes(token));
  });
}

test("el envío no sigue redirecciones", async () => {
  const p = await H.prepararCierreHola(entrada);
  let pedido: RequestInit | undefined;
  await H.enviarPaqueteAHola(p, conexion, token, async (_, init) => {
    pedido = init;
    return Response.json({ movement: { id: "mov-1" } }, { status: 201 });
  });
  assert.equal(pedido?.redirect, "error");
});

/* ───────── Servidor simulado ───────── */

interface Contestado { estado: number; cabeceras: Record<string, string>; cuerpo: string; cortado: boolean }

const RUTA = "/business/a/sections/b/inventory/adjust";

/** Le entrega el pedido al simulador sin abrir ningún puerto. */
function pedir(sim: Simulador, metodo: string, url: string, cuerpo = "", origen = "http://localhost:3002") {
  const c: Contestado = { estado: 0, cabeceras: {}, cuerpo: "", cortado: false };
  const res = {
    setHeader(k: string, v: string) { c.cabeceras[k.toLowerCase()] = v; },
    writeHead(estado: number, cabeceras: Record<string, string> = {}) {
      c.estado = estado;
      for (const [k, v] of Object.entries(cabeceras)) c.cabeceras[k.toLowerCase()] = v;
      return res;
    },
    end(texto = "") { c.cuerpo = texto; },
  };
  const req = {
    method: metodo, url, headers: { origin: origen, authorization: `Bearer ${token}` },
    socket: { destroy() { c.cortado = true; } },
  };
  atender(sim, req, res, cuerpo);
  return c;
}

const simulado = (sim: Simulador): typeof fetch => async (url, init) => {
  const c = pedir(sim, init!.method!, new URL(String(url)).pathname, String(init!.body));
  if (c.cortado) throw new TypeError("fetch failed");
  return new Response(c.cuerpo || null, { status: c.estado, headers: c.cabeceras });
};

const ESPERADO: Record<Modo, [string, number]> = {   // estado de la operación y movimientos recibidos
  exito: ["exito", 1], "sin-id": ["dudosa", 1], "401": ["pendiente", 0], "429": ["pendiente", 0],
  "sin-respuesta": ["dudosa", 1],
};

test("cada modo del simulador deja la operación como lo haría Hola", async () => {
  assert.deepEqual([...MODOS].sort(), Object.keys(ESPERADO).sort());
  for (const modo of MODOS) {
    datos.clear();
    const sim = crearSimulador(modo);
    const p = await H.prepararCierreHola(entrada);
    await H.enviarPaqueteAHola(p, conexion, token, simulado(sim));
    assert.deepEqual([operacion().estado, sim.movimientos.length], ESPERADO[modo], modo);
    assert.equal(operacion().reintentarDesde !== undefined, modo === "429", modo);
  }
});

test("el modo se cambia desde la página, sin cambiar la dirección de la API", async () => {
  const sim = crearSimulador("401");
  const p = await H.prepararCierreHola(entrada);
  await H.enviarPaqueteAHola(p, conexion, token, simulado(sim));
  assert.equal(operacion().estado, "pendiente");
  const cambio = pedir(sim, "GET", "/modo/exito");
  assert.deepEqual([cambio.estado, cambio.cabeceras.location, sim.modo], [303, "/", "exito"]);
  await H.enviarPaqueteAHola(p, conexion, token, simulado(sim));
  assert.equal(operacion().estado, "exito");
  assert.equal(pedir(sim, "GET", "/modo/otro").estado, 404);
  assert.equal(sim.modo, "exito");
});

test("la página muestra los modos y lo recibido, escapado y sin el token", () => {
  const sim = crearSimulador();
  pedir(sim, "POST", RUTA, JSON.stringify({ itemId: "i-1", quantityDelta: 7, notes: "<script>x</script>" }));
  const pagina = pedir(sim, "GET", "/");
  assert.equal(pagina.estado, 200);
  for (const modo of MODOS) assert.ok(pagina.cuerpo.includes(`href="/modo/${modo}"`), modo);
  assert.ok(pagina.cuerpo.includes("&lt;script&gt;x&lt;/script&gt;"));
  assert.ok(!pagina.cuerpo.includes("<script>"));
  assert.match(pagina.cuerpo, />7</);
  assert.ok(!pagina.cuerpo.includes(token));
  assert.ok(!JSON.stringify(sim).includes(token));
});

test("el simulador contesta CORS solo a la app en el puerto 3002", () => {
  const sim = crearSimulador("sin-respuesta");
  for (const origen of ["http://localhost:3002", "http://127.0.0.1:3002"]) {
    const previa = pedir(sim, "OPTIONS", RUTA, "", origen);
    assert.deepEqual([previa.estado, previa.cortado], [204, false]);
    assert.equal(previa.cabeceras["access-control-allow-origin"], origen);
    assert.match(previa.cabeceras["access-control-allow-headers"], /Authorization/);
    assert.match(previa.cabeceras["access-control-allow-methods"], /POST/);
  }
  sim.modo = "429";
  // Sin esto el navegador no deja leer la espera del 429.
  assert.equal(pedir(sim, "POST", RUTA).cabeceras["access-control-expose-headers"], "Retry-After");
  for (const origen of ["https://ejemplo.com", "http://localhost:3000", "http://localhost.ejemplo.com:3002", "null"]) {
    assert.equal(pedir(sim, "OPTIONS", RUTA, "", origen).cabeceras["access-control-allow-origin"], undefined, origen);
  }
  assert.equal(pedir(sim, "GET", RUTA).estado, 404);
  assert.equal(pedir(sim, "POST", "/otra").estado, 404);
});

test("toda respuesta cierra la conexión, para que el navegador no reenvíe el POST cortado", () => {
  const CASOS: [Modo, string, string][] = [
    ...MODOS.filter((m) => m !== "sin-respuesta").map((m): [Modo, string, string] => [m, "POST", RUTA]),
    ["sin-respuesta", "OPTIONS", RUTA], ["exito", "GET", "/"], ["exito", "GET", "/modo/429"],
    ["exito", "GET", "/otra"], ["exito", "PUT", RUTA],
  ];
  for (const [modo, metodo, ruta] of CASOS) {
    const c = pedir(crearSimulador(modo), metodo, ruta);
    assert.equal(c.cabeceras.connection, "close", `${modo} ${metodo} ${ruta}`);
  }
});

test("el simulador escucha solo en 127.0.0.1", () => {
  const pedidos: unknown[][] = [];
  arrancar({ listen: (...args: unknown[]) => { pedidos.push(args); } }, 4010);
  assert.equal(HOST, "127.0.0.1");
  assert.deepEqual(pedidos.map((a) => a.slice(0, 2)), [[4010, "127.0.0.1"]]);
});
