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
  apiUrl: "https://hola.invalid", businessId: crypto.randomUUID(), sectionId: crypto.randomUUID(),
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
