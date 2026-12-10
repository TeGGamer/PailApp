/**
 * Pruebas de los estilos: datos completos, coherentes y fieles al BJCP 2021.
 * Correr con: npx tsx --test pruebas/estilos-bjcp.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ESTILOS_BJCP } from "../lib/brewing/estilos-bjcp";
import { PERFILES_AGUA_OBJETIVO } from "../lib/brewing/zonas-colombia";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";

const CAMPOS = ["og", "fg", "ibu", "srm", "abv"] as const;

test("ids únicos y el «sin estilo» de primero", () => {
  const ids = ESTILOS_BJCP.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ESTILOS_BJCP[0].id, "sin-estilo");
  assert.ok(ESTILOS_BJCP.length >= 130, `solo hay ${ESTILOS_BJCP.length} estilos`);
});

test("cada rango tiene mínimo ≤ máximo y valores físicos posibles", () => {
  for (const e of ESTILOS_BJCP) {
    for (const k of CAMPOS) {
      assert.ok(e[`${k}Min`] <= e[`${k}Max`], `${e.id}: ${k} mínimo mayor que el máximo`);
    }
    if (e.sinRangos) continue;
    assert.ok(e.ogMin > 1 && e.ogMax < 1.2, `${e.id}: OG fuera de lo posible`);
    assert.ok(e.fgMin >= 0.99 && e.fgMax < e.ogMax, `${e.id}: FG fuera de lo posible`);
    assert.ok(e.srmMin >= 0 && e.srmMax <= 80, `${e.id}: SRM fuera de lo posible`);
    assert.ok(e.ibuMin >= 0 && e.ibuMax <= 150, `${e.id}: IBU fuera de lo posible`);
  }
});

test("el ABV del estilo cuadra con su OG y FG (salvo Eisbock y Gueuze, que el BJCP define así)", () => {
  const excepciones = new Set(["eisbock", "gueuze"]);
  for (const e of ESTILOS_BJCP) {
    if (e.sinRangos || excepciones.has(e.id)) continue;
    const posible = (e.ogMax - e.fgMin) * 131.25;
    assert.ok(e.abvMax <= posible + 0.6, `${e.id}: ABV máximo ${e.abvMax} y la OG/FG dan ${posible.toFixed(1)}`);
  }
});

test("el agua objetivo de cada estilo existe", () => {
  const objetivos = new Set(PERFILES_AGUA_OBJETIVO.map((p) => p.id));
  for (const e of ESTILOS_BJCP) assert.ok(objetivos.has(e.perfilAguaObjetivoId), `${e.id}: ${e.perfilAguaObjetivoId}`);
});

test("las recetas de ejemplo apuntan a estilos que existen", () => {
  const ids = new Set(ESTILOS_BJCP.map((e) => e.id));
  for (const r of RECETAS_EJEMPLO) assert.ok(ids.has(r.estiloId), `${r.nombre}: ${r.estiloId}`);
});

test("contra la guía BJCP 2021: ocho estilos de familias distintas", () => {
  // [og, fg, ibu, srm, abv] tal como los publica el BJCP 2021
  const guia: Record<string, number[][]> = {
    "german-pils": [[1.044, 1.05], [1.008, 1.013], [22, 40], [2, 4], [4.4, 5.2]],
    kolsch: [[1.044, 1.05], [1.007, 1.011], [18, 30], [3.5, 5], [4.4, 5.2]],
    weissbier: [[1.044, 1.053], [1.008, 1.014], [8, 15], [2, 6], [4.3, 5.6]],
    "irish-stout": [[1.036, 1.044], [1.007, 1.011], [25, 45], [25, 40], [3.8, 5]],
    "american-pale-ale": [[1.045, 1.06], [1.01, 1.015], [30, 50], [5, 10], [4.5, 6.2]],
    "american-ipa": [[1.056, 1.07], [1.008, 1.014], [40, 70], [6, 14], [5.5, 7.5]],
    "belgian-tripel": [[1.075, 1.085], [1.008, 1.014], [20, 40], [4.5, 7], [7.5, 9.5]],
    "american-light-lager": [[1.028, 1.04], [0.998, 1.008], [8, 12], [2, 3], [2.8, 4.2]],
  };
  for (const [id, valores] of Object.entries(guia)) {
    const e = ESTILOS_BJCP.find((x) => x.id === id);
    assert.ok(e, `falta ${id}`);
    CAMPOS.forEach((k, i) => {
      assert.deepEqual([e[`${k}Min`], e[`${k}Max`]], valores[i], `${id}: ${k}`);
    });
  }
});
