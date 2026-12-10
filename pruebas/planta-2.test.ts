/**
 * Pruebas de la ronda 2 del área planta (auditoría del 2026-11-22):
 * R-04/R-05 (pantalla de planta e impresión con datos raros), PP3 (litros del balde), PP9
 * (etiqueta con dry hop), PP11 (costos por lote ↔ por litro), bar propio con impuesto al consumo
 * del 8 %, rescate con °Brix y U25.
 * Correr con: npx tsx --test pruebas/planta-2.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  calcularFisicaAltitud,
  calcularMetricasReceta,
  calcularTermodinamicaYAgua,
} from "../lib/brewing/calculos";
import {
  calcularCosteoLote,
  densidadDesdeBrix,
  desglosarPrecioPublico,
  precioPublicoSugerido,
  type ParametrosCosteo,
} from "../lib/brewing/planta";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { AjustesPlanta, RecetaCervecera } from "../lib/brewing/types";
import {
  CalculosPlanta,
  convertirCostosOperativos,
  lecturaSeguraPlanta,
  revisarLitrosBalde,
} from "../components/bitacora/calculos-planta";
import { AlquimistaIA } from "../components/bitacora/alquimista-ia";
import { RegionFija } from "../components/bitacora/region";
import type { AjustesRegion } from "../lib/regiones/region";

const machete = RECETAS_EJEMPLO[0]; // 50 L con dry hop
const cerca = (real: number, esperado: number, tol: number, nombre: string) =>
  assert.ok(Math.abs(real - esperado) <= tol, `${nombre}: ${real} (esperado ${esperado} ± ${tol})`);

const conPlanta = (receta: RecetaCervecera, planta: Record<string, unknown>): RecetaCervecera => ({
  ...receta,
  planta: { ...receta.planta, ...planta } as Partial<AjustesPlanta>,
});

/**
 * Lo que pinta la pestaña de planta (y la hoja impresa, que usa el mismo componente).
 * Por defecto, una cervecería de Colombia que vende (así se ven también los impuestos).
 */
function pintar(receta: RecetaCervecera, region: AjustesRegion = { pais: "CO", moneda: "COP", vendo: true }): string {
  const fisica = calcularFisicaAltitud(receta);
  const agua = calcularTermodinamicaYAgua(receta, fisica);
  return renderToStaticMarkup(
    createElement(RegionFija, { region }, createElement(CalculosPlanta, { receta, fisica, agua, alCambiarReceta: () => {} }))
  );
}
const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|\s+/g, " ");

/* ───────── R-04: enums desconocidos no tumban la pantalla ni la impresión ───────── */

test("R-04: azúcar, tubo, modo, formato y canal desconocidos caen al defecto sin caerse", () => {
  const rara = conPlanta(machete, {
    azucarPriming: "melaza",
    tuboChopera: "cobre",
    modoCostosOperativos: "mes",
    formatoLevadura: "barril",
    canalVenta: "discoteca",
  });
  const html = texto(pintar(rara)); // antes: «Cannot read properties of undefined (reading 'toLowerCase')»
  assert.ok(!html.includes("NaN"), "sin NaN");
  assert.match(html, /Azúcar blanca para/);
  assert.match(html, /Algunos valores guardados no se podían usar/);
  const { p, ajustes } = lecturaSeguraPlanta(rara);
  assert.equal(p.azucarPriming, "sacarosa");
  assert.equal(p.tuboChopera, "vinilo-3-16");
  assert.equal(p.modoCostosOperativos, "lote");
  assert.equal(p.formatoLevadura, "sobre");
  assert.equal(p.canalVenta, "taproom");
  assert.equal(ajustes.length, 5);
});

/* ───────── R-05: números como texto, NaN y absurdos ───────── */

test("R-05: «1,5» en la altura del grifo se lee como 1.5 m y nunca sale «NaN m»", () => {
  const rara = conPlanta(machete, { alturaGrifoM: "1,5", tempBotellaC: "abc", precioCo2KgCop: "abc", litrosEmbotellar: -10 });
  const html = texto(pintar(rara));
  assert.ok(!html.includes("NaN"), html.slice(0, 300));
  const { p } = lecturaSeguraPlanta(rara);
  assert.equal(p.alturaGrifoM, 1.5);
  assert.equal(p.tempBotellaC, null, "texto ilegible → automático");
  assert.equal(p.precioCo2KgCop, 10000, "ilegible → defecto");
  assert.equal(p.litrosEmbotellar, 0.5, "negativo → mínimo del campo");
});

test("R-05: IVA de 1e9 % se acota y la pinta sugerida no pasa de un precio de este mundo", () => {
  const rara = conPlanta(machete, { ivaPct: 1e9, impuestoConsumoPct: -100, pctCostoObjetivo: 0 });
  const html = texto(pintar(rara));
  assert.ok(!/\$1\d{2}\.\d{3}\.\d{3}/.test(html), "sin pintas de cientos de millones");
  assert.match(html, /IVA \(1000000000 → 50 %\)/);
  const { p } = lecturaSeguraPlanta(rara);
  assert.equal(p.ivaPct, 50);
  assert.equal(p.impuestoConsumoPct, 0);
  assert.equal(p.pctCostoObjetivo, 5);
  // El motor también acota (por si otra pantalla le pasa el valor crudo): máximo 100 %
  const d = desglosarPrecioPublico(16000, 3000, { impuestoConsumoPct: 48, ivaPct: 1e9 });
  cerca(d.ingresoNetoCop, 16000 / 2.48, 1, "neto con IVA acotado a 100 %");
  assert.ok(precioPublicoSugerido(3000, 24, { impuestoConsumoPct: 48, ivaPct: 1e9 }) < 40000);
});

/* ───────── PP3: litros del balde que no cuadran con el lote ───────── */

test("PP3: 900 L en el balde de un lote de 20 L avisan en rojo y no dan gramos de azúcar", () => {
  const lote20 = conPlanta({ ...machete, volumenFinalLitros: 20, lupulos: machete.lupulos.filter((l) => l.uso !== "dryhop") }, { litrosEmbotellar: 900 });
  assert.equal(revisarLitrosBalde(900, 18.4), "fuera");
  assert.equal(revisarLitrosBalde(19, 18.4), "manual", "dentro del 5 %");
  assert.equal(revisarLitrosBalde(null, 18.4), "auto");
  // Se compara con lo que sale del fermentador, no con el neto tras la merma estimada:
  // 20 L medidos en un lote de 20 L ya no bloquean el priming (antes «unas 1 veces la dosis»)
  assert.equal(revisarLitrosBalde(20, 20), "manual");
  assert.equal(revisarLitrosBalde(21.2, 20), "fuera");
  const html = texto(pintar(lote20));
  assert.match(html, /Revisa los litros del balde/);
  assert.ok(!html.includes("para 900.0 L en el balde"), "no calcula priming para 900 L");
  assert.match(html, /Usar 18\.4 L del lote/);
  assert.match(html, /sobre 18\.4 L vendibles/, "el costeo usa los litros del lote");
});

test("PP3: con litros del balde válidos, el costeo usa esos mismos litros", () => {
  const html = texto(pintar(conPlanta({ ...machete, volumenFinalLitros: 20, lupulos: machete.lupulos.filter((l) => l.uso !== "dryhop") }, { litrosEmbotellar: 17 })));
  assert.match(html, /para 17\.0 L en el balde/);
  assert.match(html, /sobre 17\.0 L vendibles \(los del balde\)/);
  const p: ParametrosCosteo = { ...ajustesPlantaDe(machete), litrosEnvasadosMedidos: 17 };
  assert.equal(calcularCosteoLote(machete, p).litrosEnvasados, 17);
  assert.equal(calcularCosteoLote(machete, { ...p, litrosEnvasadosMedidos: 900 }).litrosEnvasados, 50, "tope: el lote");
});

/* ───────── PP9: la etiqueta del balde nombra el dry hop ───────── */

test("PP9: la etiqueta del balde resta el dry hop además de la merma", () => {
  const fisica = calcularFisicaAltitud(machete);
  const agua = calcularTermodinamicaYAgua(machete, fisica);
  const dh = machete.volumenFinalLitros - agua.volumenEnvasableLitros;
  assert.ok(dh > 0, "Machete tiene dry hop");
  const html = texto(pintar(machete));
  assert.match(html, new RegExp(`Lote de 50 L − ${dh.toFixed(1).replace(".", "\\.")} L de dry hop − 8 % de merma`));
});

/* ───────── PP11: lote ↔ litro sin perder precisión ───────── */

test("PP11: pasar costos por lote a por litro y volver deja los mismos pesos", () => {
  const original = { costoGasEnergiaCop: 32000, costoInsumosVariosCop: 18000, costoManoObraCop: 333333 };
  const porLitro = convertirCostosOperativos(original, "lote", "litro", 800);
  assert.equal(porLitro.costoInsumosVariosCop, 22.5, "sin redondear a 23");
  assert.deepEqual(convertirCostosOperativos(porLitro, "litro", "lote", 800), original);
  // Con 4 decimales (lo que guarda el campo por litro) la vuelta sigue exacta al peso
  const cuatro = { ...porLitro, costoManoObraCop: Number(porLitro.costoManoObraCop.toFixed(4)) };
  assert.equal(convertirCostosOperativos(cuatro, "litro", "lote", 800).costoManoObraCop, 333333);
});

/* ───────── Bar propio: impuesto nacional al consumo del 8 % en lugar del IVA ───────── */

test("bar propio: sin IVA, 8 % sobre el valor del consumo (neto + impuesto de cerveza)", () => {
  const p: ParametrosCosteo = { ...ajustesPlantaDe(machete), precioPintaPublicoCop: 16000, canalVenta: "bar" };
  const r = calcularCosteoLote(machete, p);
  const neto = 16000 / (1.48 * 1.08);
  assert.equal(r.pinta.ivaCop, 0);
  cerca(r.pinta.ingresoNetoCop, neto, 1, "neto");
  cerca(r.pinta.impuestoBarCop, neto * 1.48 * 0.08, 1, "consumo de bar");
  cerca(r.pinta.ingresoNetoCop + r.pinta.impuestoConsumoCop + r.pinta.impuestoBarCop, 16000, 2, "suma");
  // Editable: 10 %
  const r10 = calcularCosteoLote(machete, { ...p, impuestoBarPct: 10 });
  cerca(r10.pinta.ingresoNetoCop, 16000 / (1.48 * 1.1), 1, "10 %");
  // En taproom no aplica aunque esté guardado
  const t = calcularCosteoLote(machete, { ...p, canalVenta: "taproom", impuestoBarPct: 8 });
  assert.equal(t.pinta.impuestoBarCop, 0);
  cerca(t.pinta.ingresoNetoCop, 16000 / 1.67, 1, "taproom con IVA");
  const html = texto(pintar(conPlanta(machete, { canalVenta: "bar" })));
  assert.match(html, /512-11/);
  assert.match(html, /contador/);
  assert.match(html, /consumo bar \$/);
});

/* ───────── Rescate con refractómetro y WCF ───────── */

test("rescate: °Brix ÷ WCF → densidad (13.5 °Bx con 1.04 ≈ 1.053, como el refractómetro)", () => {
  assert.equal(densidadDesdeBrix(13.5, 1.04), 1.053);
  assert.equal(densidadDesdeBrix(13.5, 1.0), 1.055);
  assert.equal(densidadDesdeBrix(13.5), 1.053, "WCF por defecto 1.04");
  assert.equal(densidadDesdeBrix(0, 1.04), 1);
  assert.ok(Number.isFinite(densidadDesdeBrix(1e6, 1.04)), "absurdo acotado");
});

test("rescate: la pantalla ofrece leer con refractómetro", () => {
  const fisica = calcularFisicaAltitud(machete);
  const agua = calcularTermodinamicaYAgua(machete, fisica);
  const metricas = calcularMetricasReceta(machete, fisica, agua);
  const html = texto(
    renderToStaticMarkup(
      createElement(AlquimistaIA, { receta: machete, fisica, agua, metricas, busquedaInicial: "", alCambiarReceta: () => {} })
    )
  );
  assert.match(html, /Refractómetro \(°Brix\)/);
});

/* ───────── U25 y novato: textos de la pestaña ───────── */

test("U25/N8/N13: atenuación en su propia casilla, WCF explicado, priming y sobres claros", () => {
  const html = pintar({ ...machete, sobresLevadura: 1 });
  assert.match(html, /th-dato-etiqueta">Atenuación</);
  const t = texto(html);
  assert.match(t, /suele estar entre 1\.02 y 1\.06/);
  assert.match(t, /Levadura \(1 sobre = 11\.5 g\)/);
  assert.match(t, /\d+\.\d g\/L · \d+\.\d g por botella de 330 ml/);
});
