/**
 * Cierre de lote (20/30/50/60 L -> botellas 330/750 ml), costeo 60 L + 750 ml y puente limpio hacia Hola Negocios.
 * Correr con: npx tsx --test pruebas/cierre-lote-hola.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { calcularCierreLote } from "../lib/brewing/cierre-lote";
import { calcularCosteoLote } from "../lib/brewing/planta";
import { normalizarReceta } from "../lib/brewing/normalizar";
import { crearRecetaNueva } from "../lib/brewing/receta-nueva";
import { ajustesPlantaDe, COSTO_EMPAQUE_750_DEFECTO_COP } from "../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import { costearLoteEnMoneda } from "../lib/regiones/costeo-moneda";
import { defectosPlantaRegion, REGION_DEFECTO } from "../lib/regiones/region";
import {
  prepararCierreHola,
  enviarPaqueteAHola,
  FORMATO_PAILA_HOLA,
  type ConexionHola,
} from "../lib/hola/puente-hola";
import { CierreLoteHola } from "../components/bitacora/cierre-lote-hola";

const recetaBase = RECETAS_EJEMPLO[0];

test("cierre de lote: caso real de 450 L (10x20 L + 7x30 L = 410 L, pérdida 40 L) y paso a botellas", () => {
  const est330 = calcularCierreLote({
    litrosLote: 450,
    barriles20: 10,
    barriles30: 7,
    usados20: 2,
    mermaLlenadoPct: 8,
    formatoEstimado: "330",
  });
  assert.equal(est330.litrosEmbarrilados, 410);
  assert.equal(est330.mermaFermentadorLitros, 40);
  assert.equal(est330.mermaFermentadorPct, 8.89);
  assert.equal(est330.barriles20Netos, 8);
  assert.equal(est330.barriles30Netos, 7);
  assert.equal(est330.litrosAEnvase, 40);
  assert.equal(est330.botellas330Estimadas, 111);
  assert.equal(est330.botellas750Estimadas, 49);
  assert.equal(est330.botellas330Netas, 111);
  assert.equal(est330.validoParaHola, true);

  const real750 = calcularCierreLote({
    litrosLote: 450,
    barriles20: 10,
    barriles30: 7,
    usados20: 2,
    botellas750Reales: 48,
  });
  assert.equal(real750.modoConteo, "real");
  assert.equal(real750.botellas750Netas, 48);
  assert.equal(real750.litrosEmbotellados, 36);
  assert.equal(real750.mermaEnvasadoLitros, 4);
  assert.equal(real750.mermaEnvasadoPct, 10);
  assert.equal(real750.litrosBarrilNetos, 370);
  assert.equal(real750.litrosVendiblesTotales, 406);
  assert.equal(real750.validoParaHola, true);
});

test("cierre de lote: barril de 60 L y validaciones de exceso bloquean subida a Hola", () => {
  const con60 = calcularCierreLote({
    litrosLote: 600,
    barriles60: 5,
    barriles30: 8,
    usados60: 1,
    mermaLlenadoPct: 8,
    formatoEstimado: "330",
  });
  assert.equal(con60.litrosEmbarrilados, 540);
  assert.equal(con60.barriles60Netos, 4);
  assert.equal(con60.litrosAEnvase, 60);
  assert.equal(con60.botellas330Estimadas, 167);
  assert.equal(con60.validoParaHola, true);

  const excesoEmb = calcularCierreLote({ litrosLote: 100, barriles60: 2 });
  assert.equal(excesoEmb.excesoEmbarrilado, true);
  assert.equal(excesoEmb.validoParaHola, false);

  const excesoUsados = calcularCierreLote({ litrosLote: 200, barriles60: 1, usados60: 2 });
  assert.equal(excesoUsados.excesoBarrilesUsados, true);
  assert.equal(excesoUsados.validoParaHola, false);

  const excesoBotellas = calcularCierreLote({
    litrosLote: 200,
    barriles20: 3,
    usados20: 1,
    botellas330Reales: 70,
  });
  assert.equal(excesoBotellas.excesoBotellas, true);
  assert.equal(excesoBotellas.validoParaHola, false);
});

test("costeo incluye barril de 60 L y botella de 750 ml en COP y USD", () => {
  const p = { ...ajustesPlantaDe(recetaBase), costoEmpaqueUnidad750Cop: COSTO_EMPAQUE_750_DEFECTO_COP };
  const cop = calcularCosteoLote(recetaBase, p);
  assert.equal(cop.costoBarril60LCop, cop.costoBarril30LCop * 2);
  assert.ok(cop.costoBotella750Cop > cop.costoBotella330Cop);
  assert.ok(cop.precioSugeridoBotella750PublicoCop > cop.precioSugeridoBotellaPublicoCop);

  const co = costearLoteEnMoneda(recetaBase, p, { ...REGION_DEFECTO, vendo: true }, 17500);
  const usd = costearLoteEnMoneda(
    {
      ...recetaBase,
      fermentables: recetaBase.fermentables.map((f) => ({ ...f, costoKgCop: f.costoKgCop / 1000 })),
      lupulos: recetaBase.lupulos.map((l) => ({ ...l, costoKgCop: l.costoKgCop / 1000 })),
    },
    {
      ...p,
      costoGasEnergiaCop: p.costoGasEnergiaCop / 1000,
      costoInsumosVariosCop: p.costoInsumosVariosCop / 1000,
      costoEmpaqueUnidad330Cop: p.costoEmpaqueUnidad330Cop / 1000,
      costoEmpaqueUnidad750Cop: COSTO_EMPAQUE_750_DEFECTO_COP / 1000,
      precioCo2KgCop: (p.precioCo2KgCop ?? 10000) / 1000,
      precioAzucarPrimingKgCop: (p.precioAzucarPrimingKgCop ?? 4500) / 1000,
    },
    { pais: "US", moneda: "USD", vendo: true },
    17.5
  );
  assert.ok(Math.abs(usd.costoBarril60LCop * 1000 - co.costoBarril60LCop) <= 1000);
  assert.ok(Math.abs(usd.costoBotella750Cop * 1000 - co.costoBotella750Cop) <= 1000);

  const mx = defectosPlantaRegion({ pais: "MX", moneda: "MXN", vendo: false });
  assert.equal(mx.costoEmpaqueUnidad750Cop, 0);
});

test("normalización y receta nueva manejan los campos de cierre y empaque 750 ml", () => {
  const conCierre = {
    ...recetaBase,
    planta: {
      ...recetaBase.planta,
      costoEmpaqueUnidad750Cop: 3100,
      cierreBarriles60: "4" as unknown as number,
      cierreUsados60: 1.8,
      cierreFormatoEstimado: "750" as const,
      cierreBotellas750Reales: 72.4,
    },
  };
  const { receta } = normalizarReceta(conCierre);
  assert.ok(receta);
  assert.equal(receta.planta?.costoEmpaqueUnidad750Cop, 3100);
  assert.equal(receta.planta?.cierreBarriles60, 4);
  assert.equal(receta.planta?.cierreUsados60, 2);
  assert.equal(receta.planta?.cierreFormatoEstimado, "750");
  assert.equal(receta.planta?.cierreBotellas750Reales, 72);

  const nueva = crearRecetaNueva(receta, { conservarEquipo: true, id: "nueva-1", fecha: "2026-12-16" });
  assert.equal(nueva.planta?.costoEmpaqueUnidad750Cop, 3100, "conserva costo fijo de planta");
  assert.equal(nueva.planta?.cierreBarriles60, undefined, "no hereda contadores del lote");
  assert.equal(nueva.planta?.cierreBotellas750Reales, undefined);
});

test("puente Hola: genera paquete paila.produccion.hola.v1, notas <= 400 y envía a inventory/adjust", async (t) => {
  const fisica = calcularFisicaAltitud(recetaBase);
  const agua = calcularTermodinamicaYAgua(recetaBase, fisica);
  const metricas = calcularMetricasReceta(recetaBase, fisica, agua);
  const cierre = calcularCierreLote({
    litrosLote: 450,
    barriles20: 10,
    barriles30: 7,
    barriles60: 1,
    usados20: 2,
    botellas750Reales: 48,
  });
  const costeo = calcularCosteoLote(recetaBase, {
    ...ajustesPlantaDe(recetaBase),
    costoEmpaqueUnidad750Cop: 2900,
  });

  const conexion: ConexionHola = {
    apiUrl: "https://api.holatienda.co/",
    businessId: "11111111-1111-4111-8111-111111111111",
    sectionId: "22222222-2222-4222-8222-222222222222",
    itemIds: {
      "keg-20l": "33333333-3333-4333-8333-333333333331",
      "keg-30l": "33333333-3333-4333-8333-333333333332",
      "keg-60l": "33333333-3333-4333-8333-333333333333",
      "bottle-750ml": "33333333-3333-4333-8333-333333333334",
    },
  };

  const datos = new Map<string, string>();
  const localStorage = {
    getItem: (clave: string) => datos.get(clave) ?? null,
    setItem: (clave: string, valor: string) => datos.set(clave, valor),
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage } });
  const quitarVentana = () => { Reflect.deleteProperty(globalThis, "window"); };
  t.after(quitarVentana);

  const paquete = await prepararCierreHola({
    receta: recetaBase,
    metricas,
    cierre,
    costeo,
    moneda: "COP",
    conexion,
    loteId: "lote-prueba-1",
    fechaProduccion: "2026-12-16",
    cerradoEn: "2026-12-16T08:00:00.000Z",
  });

  assert.equal(paquete.formato, FORMATO_PAILA_HOLA);
  assert.equal(paquete.lineasInventario.length, 4);
  assert.equal(paquete.operacionesApiHola.length, 4);
  for (const op of paquete.operacionesApiHola) {
    assert.equal(op.body.movementType, "production");
    assert.ok(op.body.notes.length <= 400);
    assert.ok(op.body.quantityDelta > 0);
  }

  const llamadas: Array<{ url: string; method?: string; body?: string }> = [];
  const res = await enviarPaqueteAHola(paquete, conexion, "token-jwt-prueba", (async (url, init) => {
    llamadas.push({ url: String(url), method: init?.method, body: String(init?.body ?? "") });
    return new Response(JSON.stringify({ movement: { id: "mov-1" } }), { status: 201 });
  }) as typeof fetch);

  assert.equal(res.ok, true);
  assert.equal(res.enviados, 4);
  assert.equal(llamadas.length, 4);
  assert.equal(
    llamadas[0].url,
    "https://api.holatienda.co/business/11111111-1111-4111-8111-111111111111/sections/22222222-2222-4222-8222-222222222222/inventory/adjust"
  );

  quitarVentana();
  // Render SSR del componente sin fallar
  const html = renderToStaticMarkup(
    createElement(CierreLoteHola, {
      receta: recetaBase,
      metricas,
      litrosDisponibles: 450,
      parametrosCosteoBase: ajustesPlantaDe(recetaBase),
      region: REGION_DEFECTO,
      precioSobreLevaduraCop: null,
      alCambiarPlanta: () => {},
    })
  );
  assert.ok(html.includes("Barriles de 60 L"));
  assert.ok(html.includes("Cierre de lote e inventario para Hola Negocios"));
});
