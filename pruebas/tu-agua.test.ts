/**
 * Lote 3 del paso global: «Tu agua» (perfiles propios, formulario guiado, perfiles rápidos) y el
 * arreglo del agua de EPM en la zona «a mano».
 * Correr con: npx tsx --test pruebas/tu-agua.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { aguaOrigenDe } from "../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { RecetaCervecera } from "../lib/brewing/types";
import {
  AGUA_NO_SE,
  balanceIonico,
  eleccionDeReceta,
  guardarAguaEnLista,
  ionesDesdeKit,
  ionesDesdeReporte,
  leerAguasTexto,
  MAX_AGUAS_MIAS,
  nuevoIdAgua,
  plantaConAgua,
  PPM_POR_DH,
  reporteDesdePerfil,
  type EntradaReporte,
} from "../lib/brewing/tu-agua";
import { TuAgua } from "../components/bitacora/tu-agua";
import { RegionFija } from "../components/bitacora/region";
import type { AjustesRegion } from "../lib/regiones/region";

const base = RECETAS_EJEMPLO[0];
const cerca = (real: number, esperado: number, tol: number, nombre: string) =>
  assert.ok(Math.abs(real - esperado) <= tol, `${nombre}: ${real} (esperado ${esperado} ± ${tol})`);
const reporte = (p: Partial<EntradaReporte>): EntradaReporte => ({
  unidad: "mgl", ca: 0, mg: 0, na: 0, so4: 0, cl: 0, alcalinidad: 0, formaAlcalinidad: "caco3", dureza: 0, ph: 7.5, ...p,
});

test("zona «a mano»: ya no usa el agua de EPM sino «No sé»; las zonas de Colombia siguen igual", () => {
  const manual: RecetaCervecera = { ...base, zonaId: "manual", altitudManualM: 2240, planta: undefined };
  assert.equal(aguaOrigenDe(manual).id, "no-se");
  assert.equal(aguaOrigenDe({ ...base, zonaId: "medellin", planta: undefined }).id, "epm-medellin");
  assert.equal(aguaOrigenDe({ ...base, zonaId: "bogota", planta: undefined }).id, "eaab-bogota");
  // «No sé» tiene las cargas balanceadas
  assert.ok(balanceIonico(AGUA_NO_SE).errorPct < 1, String(balanceIonico(AGUA_NO_SE).errorPct));
});

test("reporte en mg/L: alcalinidad como CaCO₃ × 1,22; bicarbonato directo", () => {
  const r = ionesDesdeReporte(reporte({ ca: 40, mg: 8, na: 12, so4: 30, cl: 25, alcalinidad: 100 }));
  assert.deepEqual(r.iones, { ca: 40, mg: 8, na: 12, so4: 30, cl: 25, hco3: 122 });
  assert.deepEqual(r.avisos, []);
  assert.equal(ionesDesdeReporte(reporte({ alcalinidad: 85, formaAlcalinidad: "hco3" })).iones.hco3, 85);
});

test("reporte en meq/L se pasa a mg/L", () => {
  const r = ionesDesdeReporte(reporte({ unidad: "meq", ca: 2, mg: 1, na: 0.5, so4: 1, cl: 1, alcalinidad: 2 }));
  cerca(r.iones.ca, 40.1, 0.1, "Ca");
  cerca(r.iones.mg, 12.2, 0.1, "Mg");
  cerca(r.iones.na, 11.5, 0.1, "Na");
  cerca(r.iones.so4, 48, 0.1, "SO4");
  cerca(r.iones.cl, 35.5, 0.1, "Cl");
  cerca(r.iones.hco3, 122.1, 0.2, "HCO3 (2 meq/L de alcalinidad)");
});

test("dureza total: reparte 70/30 si falta Ca y Mg; completa el que falta", () => {
  const sinCaMg = ionesDesdeReporte(reporte({ dureza: 200 }));
  cerca(sinCaMg.iones.ca, 56.1, 0.1, "Ca de 140 ppm de dureza cálcica");
  cerca(sinCaMg.iones.mg, 14.6, 0.1, "Mg de 60 ppm de dureza magnésica");
  assert.equal(sinCaMg.avisos.length, 1);
  const conCa = ionesDesdeReporte(reporte({ ca: 40, dureza: 150 }));
  cerca(conCa.iones.mg, 12.2, 0.2, "Mg = (150 − 99,9) × 0,243");
  // Con Ca y Mg escritos, la dureza no cambia nada
  assert.deepEqual(ionesDesdeReporte(reporte({ ca: 40, mg: 8, dureza: 500 })).avisos, []);
});

test("kit GH/KH (°dH y ppm): estimado con cargas balanceadas y aviso", () => {
  const dh = ionesDesdeKit(8, 6, "dh");
  cerca(dh.iones.ca, 40, 0.2, "Ca");
  cerca(dh.iones.mg, 10.4, 0.2, "Mg");
  cerca(dh.iones.hco3, 130.6, 0.2, "HCO3");
  assert.ok(balanceIonico(dh.iones).errorPct < 1);
  assert.equal(dh.avisos.length, 1);
  assert.deepEqual(ionesDesdeKit(8 * PPM_POR_DH, 6 * PPM_POR_DH, "ppm").iones, dh.iones);
  // KH mayor que GH: sin sulfato ni cloruro (no hay carga que repartir)
  const alcalina = ionesDesdeKit(2, 10, "dh");
  assert.equal(alcalina.iones.so4, 0);
  assert.equal(alcalina.iones.cl, 0);
});

test("«Mis aguas»: se leen con cuidado, sin repetidos ni basura", () => {
  assert.deepEqual(leerAguasTexto(null), []);
  assert.deepEqual(leerAguasTexto("{roto"), []);
  const lista = leerAguasTexto(
    JSON.stringify([
      { id: "mia-1", nombre: "Casa", ca: 40, mg: 8, na: 9, so4: 20, cl: 15, hco3: 90, phBase: 7.4 },
      { id: "mia-1", nombre: "Repetida" },
      { id: "epm-medellin", nombre: "No es mía" },
      { id: "mia-2", nombre: "", ca: -5, mg: 99999, hco3: "x", phBase: 20 },
      "basura",
    ])
  );
  assert.deepEqual(lista.map((a) => a.id), ["mia-1", "mia-2"]);
  assert.equal(lista[1].nombre, "Mi agua");
  assert.deepEqual([lista[1].ca, lista[1].mg, lista[1].hco3, lista[1].phBase], [0, 1500, 0, 11]);
  // Tope de aguas guardadas
  const muchas = Array.from({ length: 40 }, (_, i) => ({ id: `mia-${i}`, nombre: `A${i}` }));
  assert.equal(leerAguasTexto(JSON.stringify(muchas)).length, MAX_AGUAS_MIAS);
  // Ids nuevos sin choque
  assert.equal(nuevoIdAgua(5, [{ ...AGUA_NO_SE, id: "mia-5" }]), "mia-6");
});

test("elegir agua: la de «Mis aguas» se copia en la receta; editarla después no cambia otras recetas", () => {
  const mia = { ...AGUA_NO_SE, id: "mia-10", nombre: "Casa", ca: 33 };
  const planta = plantaConAgua({ sales: null }, "mia-10", [mia]);
  assert.equal(planta.perfilOrigenId, "propia");
  assert.equal(planta.aguaPropia?.ca, 33);
  assert.equal(planta.sales, null, "lo demás de la planta se conserva");
  assert.equal(eleccionDeReceta(planta), "mia-10");
  const receta: RecetaCervecera = { ...base, planta };
  assert.equal(aguaOrigenDe(receta).ca, 33);
  // Editar «Casa» en la lista no toca la copia de la receta
  const editada = guardarAguaEnLista([mia], { ...mia, ca: 70 });
  assert.equal(editada[0].ca, 70);
  assert.equal(aguaOrigenDe(receta).ca, 33);
  // Catálogo, zona y reporte viejo
  assert.equal(plantaConAgua(planta, "osmosis-inversa", []).perfilOrigenId, "osmosis-inversa");
  assert.equal(plantaConAgua(planta, "", []).perfilOrigenId, null);
  assert.equal(eleccionDeReceta({ perfilOrigenId: "propia", aguaPropia: { ...mia, id: "propia" } }), "propia");
  assert.equal(eleccionDeReceta(undefined), "");
  // Para editar: el formulario arranca con la alcalinidad como CaCO₃
  assert.equal(reporteDesdePerfil({ ...mia, hco3: 122 }).alcalinidad, 100);
});

const pintar = (region: AjustesRegion, receta: RecetaCervecera, modo: "sencillo" | "pro") =>
  renderToStaticMarkup(
    createElement(RegionFija, { region }, createElement(TuAgua, { receta, modo, alCambiarReceta: () => {} }))
  );

test("pantalla: México en zona «a mano» ve «No sé» con aviso y sin acueductos de Colombia", () => {
  const receta: RecetaCervecera = { ...base, zonaId: "manual", altitudManualM: 2240, planta: undefined };
  const html = pintar({ pais: "MX", moneda: "MXN", vendo: false }, receta, "sencillo");
  assert.match(html, /Tu agua/);
  assert.match(html, /Sin elegir: agua moderada/);
  assert.match(html, /data-aviso-agua="true"/);
  assert.match(html, /El pH del macerado sale aproximado/);
  assert.doesNotMatch(html, /Acueductos de Colombia/);
  assert.match(html, /Crear mi agua/);
  assert.doesNotMatch(html, /mg\/L · pH/, "Sencillo no muestra los iones");
});

test("pantalla: Colombia ve sus acueductos; Pro muestra los iones", () => {
  const html = pintar({ pais: "CO", moneda: "COP", vendo: false }, { ...base, planta: undefined }, "pro");
  assert.match(html, /Acueductos de Colombia/);
  assert.match(html, /La de la zona: Medellín/);
  assert.match(html, /Ca 14 · Mg 3 · Na 6 · SO₄ 12 · Cl 10 · HCO₃ 42 mg\/L · pH 7.2/);
});
