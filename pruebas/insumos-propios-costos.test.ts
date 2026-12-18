/**
 * Lúpulos y levaduras propios (fuera del catálogo), precio opcional y auditoría de costos/ganancia.
 * Correr con: npx tsx --test pruebas/insumos-propios-costos.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { auditarPreciosReceta } from "../lib/brewing/auditoria-costos";
import { calcularCierreLote } from "../lib/brewing/cierre-lote";
import { calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua, escalarReceta } from "../lib/brewing/calculos";
import { calcularCosteoLote } from "../lib/brewing/planta";
import { normalizarReceta } from "../lib/brewing/normalizar";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { ID_LEVADURA_PROPIA, type RecetaCervecera } from "../lib/brewing/types";
import { construirPaqueteHola } from "../lib/hola/puente-hola";
import { costearLoteEnMoneda } from "../lib/regiones/costeo-moneda";
import { quitarPreciosNuevos, REGION_DEFECTO, type AjustesRegion } from "../lib/regiones/region";
import { BuscadorInsumo } from "../components/bitacora/buscador-insumo";
import { CalculosPlanta } from "../components/bitacora/calculos-planta";
import { RegionFija } from "../components/bitacora/region";

const base = RECETAS_EJEMPLO[0];
const MX_VENDE: AjustesRegion = { pais: "MX", moneda: "MXN", vendo: true };

test("levadura propia cambia FG/ABV y su costo es 0 si no se ingresa precio", () => {
  const conUs05 = { ...base, levaduraId: "us-05" };
  const conPropiaSinPrecio: RecetaCervecera = {
    ...base,
    levaduraId: ID_LEVADURA_PROPIA,
    levaduraPropia: {
      nombre: "Lallemand Belle Saison",
      familia: "ale",
      atenuacionPct: 88,
      tempMinC: 18,
      tempMaxC: 28,
    },
  };

  const fis0 = calcularFisicaAltitud(conUs05);
  const ag0 = calcularTermodinamicaYAgua(conUs05, fis0);
  const mUs05 = calcularMetricasReceta(conUs05, fis0, ag0);

  const fis1 = calcularFisicaAltitud(conPropiaSinPrecio);
  const ag1 = calcularTermodinamicaYAgua(conPropiaSinPrecio, fis1);
  const mPropia = calcularMetricasReceta(conPropiaSinPrecio, fis1, ag1);

  assert.ok(mPropia.fg < mUs05.fg, "mayor atenuación baja la FG");
  assert.ok(mPropia.abv > mUs05.abv, "mayor atenuación sube el ABV");

  const costeoSinPrecio = costearLoteEnMoneda(
    conPropiaSinPrecio,
    ajustesPlantaDe(conPropiaSinPrecio),
    { ...REGION_DEFECTO, vendo: true },
    null
  );
  assert.equal(costeoSinPrecio.costoLevaduraCop, 0, "no cobra US-05 si no indicó precio");

  const costeoConPrecio = costearLoteEnMoneda(
    conPropiaSinPrecio,
    ajustesPlantaDe(conPropiaSinPrecio),
    { ...REGION_DEFECTO, vendo: true },
    22000
  );
  assert.equal(costeoConPrecio.costoLevaduraCop, conPropiaSinPrecio.sobresLevadura * 22000);
});

test("lúpulo propio sin precio calcula IBU y con precio se conserva fuera de Colombia", () => {
  const lupuloPropio = {
    id: "lup-propio-1",
    insumoId: "",
    nombre: "Nectaron",
    gramos: 50,
    alfaAcidos: 11.2,
    minutos: 15,
    uso: "hervor" as const,
    costoKgCop: 0,
  };
  const conLupuloGratis: RecetaCervecera = { ...base, lupulos: [...base.lupulos, lupuloPropio] };
  const fisica = calcularFisicaAltitud(conLupuloGratis);
  const agua = calcularTermodinamicaYAgua(conLupuloGratis, fisica);
  const m = calcularMetricasReceta(conLupuloGratis, fisica, agua);
  assert.ok((m.ibusPorAdicion["lup-propio-1"] ?? 0) > 0, "el lúpulo propio aporta IBU aun sin precio");

  const conLupuloConPrecio: RecetaCervecera = {
    ...base,
    lupulos: [...base.lupulos, { ...lupuloPropio, costoKgCop: 180000 }],
  };
  const trasLimpiar = quitarPreciosNuevos(base, conLupuloConPrecio);
  assert.equal(trasLimpiar.lupulos.at(-1)?.costoKgCop, 180000, "conserva precio propio en región neutra");

  const costeo = calcularCosteoLote(conLupuloConPrecio, ajustesPlantaDe(conLupuloConPrecio));
  const costeoGratis = calcularCosteoLote(conLupuloGratis, ajustesPlantaDe(conLupuloGratis));
  assert.equal(costeo.costoLupulosCop - costeoGratis.costoLupulosCop, 9000);
});

test("normalizarReceta y escalarReceta preservan levaduraPropia y lúpulo propio", () => {
  const cruda = {
    ...base,
    levaduraId: ID_LEVADURA_PROPIA,
    levaduraPropia: {
      nombre: "  Nottingham  ",
      familia: "ale",
      atenuacionPct: 82.4,
      tempMinC: 14,
      tempMaxC: 21,
    },
    lupulos: [
      ...base.lupulos,
      { id: "lup-propio", insumoId: "", nombre: "Sabro", gramos: 30, alfaAcidos: 14, minutos: 5, uso: "hervor", costoKgCop: 0 },
    ],
  };

  const { receta } = normalizarReceta(cruda);
  assert.ok(receta);
  assert.equal(receta.levaduraId, ID_LEVADURA_PROPIA);
  assert.equal(receta.levaduraPropia?.nombre, "Nottingham");
  assert.equal(receta.levaduraPropia?.atenuacionPct, 82);

  const escalada = escalarReceta(receta, receta.volumenFinalLitros * 2, { escalarEquipo: false });
  assert.equal(escalada.levaduraId, ID_LEVADURA_PROPIA);
  assert.equal(escalada.levaduraPropia?.nombre, "Nottingham");
  assert.equal(escalada.lupulos.at(-1)?.nombre, "Sabro");
});

test("auditarPreciosReceta detecta faltantes para ganancia y UI renderiza aviso sin filtrar COP en MXN", () => {
  const recetaPendiente: RecetaCervecera = {
    ...base,
    levaduraId: ID_LEVADURA_PROPIA,
    levaduraPropia: {
      nombre: "Kveik Voss propia",
      familia: "kveik",
      atenuacionPct: 79,
      tempMinC: 25,
      tempMaxC: 38,
    },
    lupulos: [
      ...base.lupulos,
      { id: "lup-cero", insumoId: "", nombre: "Lúpulo de finca", gramos: 45, alfaAcidos: 9, minutos: 10, uso: "hervor", costoKgCop: 0 },
    ],
  };

  const faltantes = auditarPreciosReceta(recetaPendiente, { ...REGION_DEFECTO, vendo: true });
  assert.equal(faltantes.length, 2);
  assert.deepEqual(
    faltantes.map((f) => f.nombre),
    ["Lúpulo de finca", "Kveik Voss propia"]
  );

  const fisica = calcularFisicaAltitud(recetaPendiente);
  const agua = calcularTermodinamicaYAgua(recetaPendiente, fisica);
  const metricas = calcularMetricasReceta(recetaPendiente, fisica, agua);

  const recetaCompleta: RecetaCervecera = {
    ...recetaPendiente,
    lupulos: recetaPendiente.lupulos.map((l) => (l.id === "lup-cero" ? { ...l, costoKgCop: 150000 } : l)),
    planta: { ...recetaPendiente.planta, precioSobreLevaduraCop: 24000 },
  };
  assert.equal(auditarPreciosReceta(recetaCompleta, { ...REGION_DEFECTO, vendo: true }).length, 0);

  const cierre = calcularCierreLote({ litrosLote: 20, barriles20: 1 });
  const costeo = calcularCosteoLote(recetaPendiente, ajustesPlantaDe(recetaPendiente));
  const paquete = construirPaqueteHola({
    receta: recetaPendiente,
    metricas,
    cierre,
    costeo,
    moneda: "COP",
  });
  assert.equal(paquete.cerveza.levaduraNombre, "Kveik Voss propia");

  const htmlPlantaMx = renderToStaticMarkup(
    createElement(
      RegionFija,
      { region: MX_VENDE },
      createElement(CalculosPlanta, { receta: recetaPendiente, fisica, agua, alCambiarReceta: () => {} })
    )
  ).replace(/<[^>]+>/g, " ");
  assert.doesNotMatch(htmlPlantaMx, /COP/);
  assert.match(htmlPlantaMx, /Lúpulo de finca/);
  assert.match(htmlPlantaMx, /Kveik Voss propia/);
  assert.match(htmlPlantaMx, /Para saber cuánto vas ganando realmente/);

  const htmlBuscador = renderToStaticMarkup(
    createElement(
      RegionFija,
      { region: REGION_DEFECTO },
      createElement(BuscadorInsumo, {
        tipo: "lupulo",
        alElegir: () => {},
        alAgregarPropio: () => {},
      })
    )
  ).replace(/<[^>]+>/g, " ");
  assert.match(htmlBuscador, /Agregar lúpulo que no está en la lista/);
});
