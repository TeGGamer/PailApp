/**
 * El envío directo a Hola queda apagado fuera de `next dev` con un servidor de este equipo, y un
 * 2xx sin movimiento no es un éxito (Deivis, 22-dic). Incluye el servidor simulado.
 * Correr con: npx tsx --test pruebas/puente-hola-envio.test.ts
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, beforeEach, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { calcularCierreLote } from "../lib/brewing/cierre-lote";
import { calcularCosteoLote } from "../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { REGION_DEFECTO } from "../lib/regiones/region";
import * as H from "../lib/hola/puente-hola";
import { arrancar, atender, HOST, MODOS, type Modo } from "../scripts/hola-simulado";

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

/* ───────── Cuándo se puede enviar ───────── */

const DE_ESTE_EQUIPO = ["http://127.0.0.1:4010", "http://localhost:4010/pre", "http://[::1]:4010"];
const DE_FUERA = [
  "", "https://api.holatienda.co", "https://api.holanegocios.com", "http://192.168.1.5:4010",
  "https://127.0.0.1.ejemplo.com", "https://localhost.ejemplo.com", "http://u:p@127.0.0.1:4010",
];

test("solo `next dev` con una URL de este equipo deja enviar", () => {
  for (const url of DE_ESTE_EQUIPO) assert.equal(H.envioHolaDisponible(url, "development"), true, url);
  for (const url of DE_FUERA) assert.equal(H.envioHolaDisponible(url, "development"), false, url);
  for (const otro of ["production", "test", ""]) {
    for (const url of DE_ESTE_EQUIPO) assert.equal(H.envioHolaDisponible(url, otro), false, `${otro} ${url}`);
  }
});

test("la versión compilada no envía ni marca un intento", async () => {
  conEntorno("production");
  const p = await H.prepararCierreHola(entrada);
  let llamadas = 0;
  for (const apiUrl of [conexion.apiUrl, "https://api.holanegocios.com"]) {
    const res = await H.enviarPaqueteAHola(p, { ...conexion, apiUrl }, token, async () => {
      llamadas++;
      return Response.json({ movement: { id: "mov-1" } }, { status: 201 });
    });
    assert.deepEqual(res, { ok: false, enviados: 0, errores: [H.ENVIO_HOLA_NO_DISPONIBLE] });
  }
  assert.equal(llamadas, 0);
  assert.equal(operacion().intentos, 0);
  assert.equal(operacion().estado, "pendiente");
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

test("la pantalla solo enciende el botón en `next dev` con el servidor de este equipo", () => {
  const CASOS: [string | undefined, string, boolean][] = [
    ["development", conexion.apiUrl, false],
    ["development", "https://api.holatienda.co", true],   // guardada antes en el navegador
    ["development", "", true],
    ["production", conexion.apiUrl, true],
    [undefined, conexion.apiUrl, true],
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

/** Le entrega el pedido al simulador sin abrir ningún puerto. */
function pedirAlSimulador(modo: Modo, metodo: string, url: string, origen = "http://localhost:3002") {
  const c: Contestado = { estado: 0, cabeceras: {}, cuerpo: "", cortado: false };
  const res = {
    setHeader(k: string, v: string) { c.cabeceras[k.toLowerCase()] = v; },
    writeHead(estado: number, cabeceras: Record<string, string> = {}) {
      c.estado = estado;
      for (const [k, v] of Object.entries(cabeceras)) c.cabeceras[k.toLowerCase()] = v;
      return res;
    },
    end(cuerpo = "") { c.cuerpo = cuerpo; },
  };
  atender(modo, { method: metodo, url, headers: { origin: origen }, socket: { destroy() { c.cortado = true; } } }, res);
  return c;
}

const simulado = (modo: Modo): typeof fetch => async (url, init) => {
  const c = pedirAlSimulador(modo, init!.method!, new URL(String(url)).pathname);
  if (c.cortado) throw new TypeError("fetch failed");
  return new Response(c.cuerpo || null, { status: c.estado, headers: c.cabeceras });
};

const ESPERADO: Record<Modo, string> = {
  exito: "exito", "sin-id": "dudosa", "401": "pendiente", "429": "pendiente", "sin-respuesta": "dudosa",
};

test("cada modo del simulador deja la operación como lo haría Hola", async () => {
  assert.deepEqual([...MODOS].sort(), Object.keys(ESPERADO).sort());
  for (const modo of MODOS) {
    datos.clear();
    const p = await H.prepararCierreHola(entrada);
    await H.enviarPaqueteAHola(p, conexion, token, simulado(modo));
    assert.equal(operacion().estado, ESPERADO[modo], modo);
    assert.equal(operacion().reintentarDesde !== undefined, modo === "429", modo);
  }
});

test("el simulador contesta CORS a la app de este equipo y a nadie más", () => {
  const ruta = "/business/a/sections/b/inventory/adjust";
  const previa = pedirAlSimulador("sin-respuesta", "OPTIONS", ruta);
  assert.equal(previa.estado, 204);
  assert.equal(previa.cortado, false);
  assert.equal(previa.cabeceras["access-control-allow-origin"], "http://localhost:3002");
  assert.match(previa.cabeceras["access-control-allow-headers"], /Authorization/);
  assert.match(previa.cabeceras["access-control-allow-methods"], /POST/);
  // Sin esto el navegador no deja leer la espera del 429.
  assert.equal(pedirAlSimulador("429", "POST", ruta).cabeceras["access-control-expose-headers"], "Retry-After");
  for (const origen of ["https://ejemplo.com", "http://localhost.ejemplo.com", "null"]) {
    assert.equal(pedirAlSimulador("exito", "OPTIONS", ruta, origen).cabeceras["access-control-allow-origin"], undefined);
  }
  assert.equal(pedirAlSimulador("exito", "GET", ruta).estado, 404);
  assert.equal(pedirAlSimulador("exito", "POST", "/otra").estado, 404);
});

test("el simulador escucha solo en 127.0.0.1", () => {
  const pedidos: unknown[][] = [];
  arrancar({ listen: (...args: unknown[]) => { pedidos.push(args); } }, 4010);
  assert.equal(HOST, "127.0.0.1");
  assert.deepEqual(pedidos.map((a) => a.slice(0, 2)), [[4010, "127.0.0.1"]]);
});
