/**
 * Pruebas del lote 1 del paso global: región, moneda e impuestos apagados por defecto.
 * Correr con: npx tsx --test pruebas/region.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { calcularFisicaAltitud, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import { calcularCosteoLote, type ParametrosCosteo } from "../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { RecetaCervecera } from "../lib/brewing/types";
import { costearLoteEnMoneda, escalarDinero, precioSobreEfectivo } from "../lib/regiones/costeo-moneda";
import { factorMotor, formatearDinero, MONEDAS, obtenerMoneda } from "../lib/regiones/monedas";
import { obtenerPais, PAISES, paisSugerido } from "../lib/regiones/paises";
import {
  defectosPlantaRegion,
  dinero,
  leerRegionTexto,
  normalizarRegion,
  quitarPreciosNuevos,
  sinPreciosCatalogo,
  usaPreciosCatalogo,
  type AjustesRegion,
} from "../lib/regiones/region";
import { CalculosPlanta, lecturaSeguraPlanta } from "../components/bitacora/calculos-planta";
import { RegionFija } from "../components/bitacora/region";

const machete = RECETAS_EJEMPLO[0];
const CO_VENDE: AjustesRegion = { pais: "CO", moneda: "COP", vendo: true };
const CO_CASA: AjustesRegion = { pais: "CO", moneda: "COP", vendo: false };
const MX: AjustesRegion = { pais: "MX", moneda: "MXN", vendo: true };
const EC: AjustesRegion = { pais: "EC", moneda: "USD", vendo: true };
const sinEspacios = (t: string) => t.replace(/\s/g, " ");

/* ───────── Monedas y países ───────── */

test("moneda: formato del país, signo menos y decimales", () => {
  assert.equal(sinEspacios(formatearDinero(7421, "COP", "es-CO")), "$ 7.421");
  assert.equal(sinEspacios(formatearDinero(-500, "COP", "es-CO")), "−$ 500");
  assert.equal(formatearDinero(12345.678, "MXN", "es-MX"), "$12,345.68");
  assert.equal(sinEspacios(formatearDinero(15.5, "PEN", "es-PE")), "S/ 15.50");
  assert.equal(sinEspacios(formatearDinero(2.371, "USD", "es-EC")), "$2,37");
  assert.equal(formatearDinero(-0.001, "USD", "es-US"), "$0.00", "un −0.001 no lleva signo");
  assert.equal(sinEspacios(formatearDinero(Number.NaN, "COP", "es-CO")), "$ 0");
});

test("moneda: el factor del motor es entero y deja el redondeo del precio en una cifra natural", () => {
  for (const m of MONEDAS) {
    const f = factorMotor(m.codigo);
    assert.ok(Number.isInteger(f) && f >= 1, `${m.codigo}: ${f}`);
    // Precisión de los costos: al menos la que se muestra
    assert.ok(1 / f <= 10 ** -m.decimales, `${m.codigo} pierde decimales`);
  }
  assert.equal(factorMotor("COP"), 1, "en pesos el motor recibe lo mismo de siempre");
});

test("países: cada uno tiene moneda y su formato funciona", () => {
  for (const p of PAISES) {
    assert.equal(obtenerMoneda(p.moneda).codigo, p.moneda, p.nombre);
    assert.ok(dinero(1234.5, { pais: p.codigo, moneda: p.moneda, vendo: false }).length > 0);
  }
  assert.equal(PAISES.filter((p) => p.paquete === "colombia").length, 1);
});

test("país sugerido por el idioma del navegador", () => {
  assert.equal(paisSugerido(["es-MX", "es"]), "MX");
  assert.equal(paisSugerido(["es_CO"]), "CO");
  assert.equal(paisSugerido(["es", "en"]), null, "sin región no se adivina");
  assert.equal(paisSugerido(["fr-FR"]), null, "fuera de la lista");
  assert.equal(paisSugerido([]), null);
});

/* ───────── Lo guardado ───────── */

test("región guardada: se lee con cuidado", () => {
  assert.deepEqual(normalizarRegion({ pais: "PE", moneda: "PEN", vendo: true }), { pais: "PE", moneda: "PEN", vendo: true });
  assert.deepEqual(normalizarRegion({ pais: "PE", moneda: "XYZ" }), { pais: "PE", moneda: "PEN", vendo: false });
  assert.deepEqual(normalizarRegion({ pais: "CO", vendo: "sí" }), { pais: "CO", moneda: "COP", vendo: false });
  assert.equal(normalizarRegion({ pais: "ZZ" }), null);
  assert.equal(normalizarRegion(null), null);
  assert.equal(leerRegionTexto("{roto"), null);
  assert.equal(leerRegionTexto(null), null);
});

/* ───────── Paquete Colombia ───────── */

test("precios del catálogo solo en Colombia y en pesos", () => {
  assert.equal(usaPreciosCatalogo(CO_VENDE), true);
  assert.equal(usaPreciosCatalogo({ pais: "CO", moneda: "USD", vendo: false }), false);
  assert.equal(usaPreciosCatalogo(MX), false);
});

test("defectos de planta: Colombia trae sus valores; los demás arrancan en 0", () => {
  const co = defectosPlantaRegion(CO_VENDE);
  assert.equal(co.costoGasEnergiaCop, 32000);
  assert.equal(co.impuestoConsumoPct, 48);
  assert.equal(co.ivaPct, 19);
  assert.equal(co.impuestoBarPct, 8);
  const mx = defectosPlantaRegion(MX);
  for (const campo of ["costoGasEnergiaCop", "costoInsumosVariosCop", "costoEmpaqueUnidad330Cop", "precioLadrillo500gCop", "precioCo2KgCop", "precioAzucarPrimingKgCop", "impuestoConsumoPct", "ivaPct", "impuestoBarPct"] as const) {
    assert.equal(mx[campo], 0, campo);
  }
  // Colombia con dólares: sin precios, pero con las tarifas colombianas
  const coUsd = defectosPlantaRegion({ pais: "CO", moneda: "USD", vendo: true });
  assert.equal(coUsd.costoGasEnergiaCop, 0);
  assert.equal(coUsd.impuestoConsumoPct, 48);
});

test("lectura de planta: lo escrito se respeta; lo vacío toma el defecto de la región", () => {
  const vacia: RecetaCervecera = { ...machete, planta: undefined };
  assert.equal(lecturaSeguraPlanta(vacia).p.costoGasEnergiaCop, 32000, "sin región: como antes");
  assert.equal(lecturaSeguraPlanta(vacia, MX).p.costoGasEnergiaCop, 0);
  assert.equal(lecturaSeguraPlanta(vacia, MX).p.impuestoConsumoPct, 0);
  const escrita: RecetaCervecera = { ...machete, planta: { costoGasEnergiaCop: 45.5, ivaPct: 16 } as RecetaCervecera["planta"] };
  assert.equal(lecturaSeguraPlanta(escrita, MX).p.costoGasEnergiaCop, 45.5);
  assert.equal(lecturaSeguraPlanta(escrita, MX).p.ivaPct, 16);
  assert.equal(lecturaSeguraPlanta(vacia, MX).p.precioSobreLevaduraCop, null);
});

test("ejemplos, plantillas y BeerXML llegan sin precios fuera de Colombia", () => {
  const limpia = sinPreciosCatalogo(machete);
  assert.ok(machete.fermentables.some((f) => f.costoKgCop > 0), "el ejemplo sí trae precios");
  assert.ok(limpia.fermentables.every((f) => f.costoKgCop === 0));
  assert.ok(limpia.lupulos.every((l) => l.costoKgCop === 0));
  assert.deepEqual({ ...limpia, fermentables: [], lupulos: [] }, { ...machete, fermentables: [], lupulos: [] }, "lo demás no cambia");
});

test("una malta o lúpulo que entra del catálogo llega sin precio; lo que ya estaba se respeta", () => {
  const base = sinPreciosCatalogo(machete);
  const conMiPrecio: RecetaCervecera = {
    ...base,
    fermentables: base.fermentables.map((f, i) => (i === 0 ? { ...f, costoKgCop: 2.5 } : f)),
  };
  // Agregar una fila (con el precio colombiano del catálogo)
  const nueva = { ...machete.fermentables[1], id: "fila-nueva", costoKgCop: 11200 };
  const agregada = quitarPreciosNuevos(conMiPrecio, { ...conMiPrecio, fermentables: [...conMiPrecio.fermentables, nueva] });
  assert.equal(agregada.fermentables.at(-1)?.costoKgCop, 0, "fila nueva");
  assert.equal(agregada.fermentables[0].costoKgCop, 2.5, "mi precio se queda");
  // Cambiar la malta de una fila (consejo o sustitución)
  const otra = { ...conMiPrecio.fermentables[0], insumoId: "otra-malta", costoKgCop: 13600 };
  const cambiada = quitarPreciosNuevos(conMiPrecio, { ...conMiPrecio, fermentables: [otra, ...conMiPrecio.fermentables.slice(1)] });
  assert.equal(cambiada.fermentables[0].costoKgCop, 0, "insumo distinto");
  // Escribir el precio de una fila existente sí se guarda
  const escrito = { ...conMiPrecio, lupulos: conMiPrecio.lupulos.map((l, i) => (i === 0 ? { ...l, costoKgCop: 40 } : l)) };
  assert.equal(quitarPreciosNuevos(conMiPrecio, escrito).lupulos[0].costoKgCop, 40);
  // Sin cambios en las filas, devuelve el mismo objeto
  const otraCosa = { ...conMiPrecio, nombre: "Otra" };
  assert.equal(quitarPreciosNuevos(conMiPrecio, otraCosa), otraCosa);
});

/* ───────── Costeo en la moneda elegida ───────── */

const parametrosDe = (r: RecetaCervecera): ParametrosCosteo => ajustesPlantaDe(r);

test("costeo en pesos: da exactamente lo mismo que el motor de siempre", () => {
  const p = parametrosDe(machete);
  assert.deepEqual(costearLoteEnMoneda(machete, p, CO_VENDE), calcularCosteoLote(machete, p));
  const fijado = { ...p, precioPintaPublicoCop: 16000, canalVenta: "bar" as const };
  assert.deepEqual(costearLoteEnMoneda(machete, fijado, CO_VENDE), calcularCosteoLote(machete, fijado));
});

test("sin «Vendo mi cerveza» los impuestos van en 0 %", () => {
  const r = costearLoteEnMoneda(machete, parametrosDe(machete), CO_CASA);
  assert.equal(r.pinta.impuestoConsumoCop, 0);
  assert.equal(r.pinta.ivaCop, 0);
  assert.equal(r.pinta.ingresoNetoCop, r.pinta.precioPublicoCop);
  const conImpuestos = costearLoteEnMoneda(machete, parametrosDe(machete), CO_VENDE);
  assert.equal(r.costoTotalLoteCop, conImpuestos.costoTotalLoteCop, "el costo no depende de vender");
  assert.ok(conImpuestos.pinta.impuestoConsumoCop > 0);
});

test("costeo en dólares: mismos números que en pesos con precios ÷ 1000, sin perder centavos", () => {
  // Precios del ejemplo en «dólares» = pesos ÷ 1000 (el factor del dólar es 1000): todo debe dar ÷ 1000 exacto
  const pCop = parametrosDe(machete);
  const recetaUsd = escalarDinero(machete, 1000, true);
  const pUsd = escalarDinero(pCop, 1000, true);
  const cop = costearLoteEnMoneda(machete, pCop, CO_VENDE, 19500);
  const usd = costearLoteEnMoneda(recetaUsd, pUsd, EC, 19.5);
  const comparar = (a: number, b: number, nombre: string) =>
    assert.ok(Math.abs(a * 1000 - b) < 1e-6, `${nombre}: ${a} USD contra ${b} COP`);
  comparar(usd.costoTotalLoteCop, cop.costoTotalLoteCop, "lote");
  comparar(usd.costoPorLitroCop, cop.costoPorLitroCop, "litro");
  comparar(usd.costoBotella330Cop, cop.costoBotella330Cop, "botella");
  comparar(usd.precioSugeridoPintaPublicoCop, cop.precioSugeridoPintaPublicoCop, "pinta sugerida");
  comparar(usd.pinta.margenCop, cop.pinta.margenCop, "margen");
  assert.equal(usd.litrosEnvasados, cop.litrosEnvasados, "los litros no se tocan");
  assert.equal(usd.pinta.pctCostoSobreNeto, cop.pinta.pctCostoSobreNeto, "los % no se tocan");
  // Con centavos: 3.909 COP → 3.909 USD, no 4
  assert.ok(!Number.isInteger(usd.costoBotella330Cop));
  // El precio sugerido sube de 0.50 en 0.50 USD
  assert.equal((usd.precioSugeridoPintaPublicoCop * 2) % 1, 0);
});

test("levadura: precio escrito, el del catálogo, o 0 fuera de Colombia", () => {
  const p = parametrosDe(machete);
  const catalogo = costearLoteEnMoneda(machete, p, CO_VENDE);
  assert.equal(catalogo.costoLevaduraCop, 3 * 17500, "3 sobres de US-05 a precio de Distrines");
  assert.equal(costearLoteEnMoneda(machete, p, CO_VENDE, 25000).costoLevaduraCop, 3 * 25000);
  assert.equal(costearLoteEnMoneda(machete, { ...p, usosLevadura: 3 }, CO_VENDE, 25000).costoLevaduraCop, 25000, "reinoculada");
  assert.equal(costearLoteEnMoneda(machete, p, MX).costoLevaduraCop, 0, "sin precio fuera de Colombia");
  assert.equal(costearLoteEnMoneda(machete, p, MX, 95.5).costoLevaduraCop, 3 * 95.5);
  // En ladrillo manda el precio del ladrillo
  const ladrillo = { ...p, formatoLevadura: "ladrillo" as const, precioLadrillo500gCop: 380000 };
  assert.equal(costearLoteEnMoneda(machete, ladrillo, CO_VENDE, 25000).costoLevaduraCop, Math.round((34.5 * 380000) / 500));
  assert.equal(precioSobreEfectivo(null, CO_VENDE), null);
  assert.equal(precioSobreEfectivo(undefined, MX), 0);
  assert.equal(precioSobreEfectivo(-3, MX), 0, "un negativo guardado no cuenta");
});

/* ───────── Pantalla de costos ───────── */

function pintar(receta: RecetaCervecera, region: AjustesRegion): string {
  const fisica = calcularFisicaAltitud(receta);
  const agua = calcularTermodinamicaYAgua(receta, fisica);
  const html = renderToStaticMarkup(
    createElement(RegionFija, { region }, createElement(CalculosPlanta, { receta, fisica, agua, alCambiarReceta: () => {} }))
  );
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|\s+/g, " ");
}

test("pantalla: sin vender no hay impuestos; con Colombia sí, con sus tarifas y su ley", () => {
  const casa = pintar(machete, CO_CASA);
  assert.match(casa, /Vendo mi cerveza/);
  assert.doesNotMatch(casa, /Ley 223/);
  assert.match(casa, /COP/);
  const vende = pintar(machete, CO_VENDE);
  assert.match(vende, /Ley 223/);
  assert.match(vende, /Bar propio/);
  assert.match(vende, /No vendo: quitar impuestos/);
});

test("pantalla en México: pesos mexicanos, sin precios de Colombia ni bar propio", () => {
  const html = pintar(sinPreciosCatalogo(machete), MX);
  assert.match(html, /MXN/);
  assert.doesNotMatch(html, /COP/);
  assert.doesNotMatch(html, /Bar propio/);
  assert.doesNotMatch(html, /Ley 223/);
  assert.match(html, /Impuesto a la cerveza/);
  assert.match(html, /El catálogo no trae precios en MXN/);
  assert.match(html, /Lote completo \$0\.00 MXN/);
  assert.equal(obtenerPais("MX").locale, "es-MX");
});
