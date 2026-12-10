/**
 * Tres niveles (Olla, Planta, Laboratorio), 10-dic-2026: el nivel cambia lo que se ve, nunca cómo se
 * calcula. Un ajuste va al Laboratorio solo si, con las 50 recetas del banco, mueve menos de lo que
 * se nota; los que lo pasan se quedan en Planta (y aquí queda escrito por qué).
 * Correr con: npx tsx --test pruebas/niveles.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DISENOS, construir } from "../scripts/qa/banco-recetas";
import { calcularTodoEnTs } from "../lib/brewing/calculos";
import { corregirRefractometro, volumenesCo2EnEquilibrio } from "../lib/brewing/planta";
import {
  desvioMaceradoPorGrano,
  envasableConOtraRetencion,
  RANGO_RAZONABLE,
  strikeConOtroGrano,
  UMBRAL_PERCEPTIBLE,
} from "../lib/brewing/afinar";
import type { RecetaCervecera } from "../lib/brewing/types";
import { CalculadoraMaceracion } from "../components/bitacora/calculadora-maceracion";
import { Curiosidades } from "../components/bitacora/curiosidades";
import { esLaboratorio, esPlanta, NIVELES, type ModoBitacora } from "../components/bitacora/niveles";

const ZONAS = ["nivel-mar", "medellin", "bogota"] as const;
const recetas = ZONAS.flatMap((z) => DISENOS.map((d) => construir(d, z)));

/** Temperatura real del macerado si el agua se calentó según `base` pero las condiciones son las de `real`. */
function maceradoReal(base: RecetaCervecera, real: RecetaCervecera): number {
  const agua = calcularTodoEnTs(base).agua.tempStrikeWaterC;
  let bajo = 40;
  let alto = 85;
  for (let i = 0; i < 40; i++) {
    const medio = (bajo + alto) / 2;
    if (calcularTodoEnTs({ ...real, tempMaceracionObjetivoC: medio }).agua.tempStrikeWaterC < agua) bajo = medio;
    else alto = medio;
  }
  return (bajo + alto) / 2;
}

test("niveles: Olla, Planta y Laboratorio, en ese orden; Laboratorio ve todo lo de Planta", () => {
  assert.deepEqual(NIVELES.map((n) => n.nombre), ["Olla", "Planta", "Laboratorio"]);
  assert.deepEqual(NIVELES.map((n) => esPlanta(n.id)), [false, true, true]);
  assert.deepEqual(NIVELES.map((n) => esLaboratorio(n.id)), [false, false, true]);
});

test("Laboratorio · temperatura del grano: ±5 °C corre el macerado menos de 1 °C (150 recetas, 3 equipos)", () => {
  let peor = 0;
  for (const r of recetas) {
    for (const equipo of ["olla-acero", "nevera-aislada", "keggle"] as const) {
      for (const relacion of [r.relacionEmpasteLkg, 2.5]) {
        const base = { ...r, equipoMacerador: equipo, relacionEmpasteLkg: relacion };
        const zona = calcularTodoEnTs(base).agua;
        for (const d of [-RANGO_RAZONABLE.granoC, RANGO_RAZONABLE.granoC]) {
          const desvio = maceradoReal(base, { ...base, tempGranoPersonalizadaC: zona.tempGranoC + d }) - base.tempMaceracionObjetivoC;
          peor = Math.max(peor, Math.abs(desvio));
          // La fórmula del bloque «Afinar» es la del motor despejada: da lo mismo que buscar el macerado
          const formula = desvioMaceradoPorGrano({
            relacionLkg: zona.relacionEfectivaLkg,
            capacidadMaceradorKcalC: zona.capacidadMaceradorKcalC,
            aguaEmpasteLitros: zona.aguaEmpasteLitros,
            deltaGranoC: d,
          });
          assert.ok(Math.abs(formula - desvio) < 0.1, `${r.id}/${equipo}: fórmula ${formula.toFixed(2)}, motor ${desvio.toFixed(2)}`);
        }
      }
    }
  }
  assert.ok(peor < UMBRAL_PERCEPTIBLE.maceradoC, `peor: ${peor.toFixed(2)} °C`);
});

test("Laboratorio · agua de empaste con otro grano: la misma fórmula del motor", () => {
  for (const r of recetas.slice(0, 20)) {
    const zona = calcularTodoEnTs(r).agua;
    const frio = calcularTodoEnTs({ ...r, tempGranoPersonalizadaC: zona.tempGranoC - 5 }).agua;
    const estimada = strikeConOtroGrano(zona.tempStrikeWaterC, zona.relacionEfectivaLkg, -5);
    assert.ok(Math.abs(estimada - frio.tempStrikeWaterC) <= 0.15, `${r.id}: ${estimada} frente a ${frio.tempStrikeWaterC}`);
  }
});

test("Laboratorio · lo que retiene el dry hop: la cerveza es idéntica, solo cambian los litros envasados", () => {
  for (const r of recetas) {
    const base = calcularTodoEnTs(r);
    for (const retencion of RANGO_RAZONABLE.dryHopLkg) {
      const otra = calcularTodoEnTs({ ...r, absorcionDryHopLkg: retencion });
      for (const k of ["og", "fg", "abv", "ibuRealAltura", "srm"] as const) assert.equal(otra.metricas[k], base.metricas[k], `${r.id}: ${k}`);
      const estimado = envasableConOtraRetencion({
        volumenFinalLitros: r.volumenFinalLitros,
        gramosDryHop: base.agua.gramosDryHop,
        retencionLkg: retencion,
      });
      assert.equal(estimado, otra.agua.volumenEnvasableLitros, r.id);
    }
  }
});

test("Planta · la masa del macerador y si entra precalentado sí corren el macerado más de 1 °C: se quedan", () => {
  let peor = 0;
  for (const r of recetas) {
    const keggle = { ...r, equipoMacerador: "keggle" as const };
    peor = Math.max(peor, Math.abs(maceradoReal({ ...keggle, maceradorPrecalentado: true }, keggle) - r.tempMaceracionObjetivoC));
    peor = Math.max(peor, Math.abs(maceradoReal(keggle, { ...keggle, masaMaceradorKg: 15 }) - r.tempMaceracionObjetivoC));
  }
  assert.ok(peor >= UMBRAL_PERCEPTIBLE.maceradoC, `peor: ${peor.toFixed(2)} °C`);
});

test("Planta · el factor del refractómetro (1.00–1.08) mueve el alcohol más de 0,3 %: se queda", () => {
  let peor = 0;
  for (let brix = 10; brix <= 18; brix += 1) {
    const base = corregirRefractometro(brix, brix * 0.45, 1.04);
    for (const wcf of [1.0, 1.08]) peor = Math.max(peor, Math.abs(corregirRefractometro(brix, brix * 0.45, wcf).abvReal - base.abvReal));
  }
  assert.ok(peor >= UMBRAL_PERCEPTIBLE.abv, `peor: ${peor.toFixed(2)} %`);
});

test("Planta · la temperatura tras fermentar (lager a 12 °C frente a 20) mueve el CO₂ más de 0,1 vol: se queda", () => {
  const psi = calcularTodoEnTs(recetas[0]).fisica.presionPsiAbs;
  assert.ok(volumenesCo2EnEquilibrio(psi, 12) - volumenesCo2EnEquilibrio(psi, 20) >= UMBRAL_PERCEPTIBLE.co2Vol);
});

const receta = construir(DISENOS.find((d) => d.estilo === "american-wheat-beer")!, "medellin");
const pintarMacerado = (modo: ModoBitacora, r: RecetaCervecera = receta) => {
  const { fisica, agua, metricas } = calcularTodoEnTs(r);
  return renderToStaticMarkup(
    createElement(CalculadoraMaceracion, { receta: r, fisica, agua, metricas, modo, alCambiarReceta: () => {} })
  );
};

test("pantalla: la temperatura del grano se llena solo en Laboratorio; Planta dice cuál se usó", () => {
  assert.doesNotMatch(pintarMacerado("sencillo"), /input-temp-grano/);
  const planta = pintarMacerado("pro");
  assert.doesNotMatch(planta, /input-temp-grano/);
  assert.match(planta, /data-grano-supuesto/);
  assert.match(planta, /la temperatura de la zona/);
  const lab = pintarMacerado("laboratorio");
  assert.match(lab, /data-afinar="grano"/);
  assert.match(lab, /id="input-temp-grano"/);
  assert.match(lab, /Afina la predicción; tu cerveza es la misma/);
  assert.match(lab, /el macerado se corre ±0\.\d °C: no se nota/);
});

test("pantalla: con tu temperatura del grano, el Laboratorio dice cuánto habría errado sin ella", () => {
  const { agua } = calcularTodoEnTs(receta);
  const conDato = { ...receta, tempGranoPersonalizadaC: agua.tempGranoC - 8 };
  const lab = pintarMacerado("laboratorio", conDato);
  assert.match(lab, /Con tu dato: agua de empaste a [\d.]+ → [\d.]+ °C/);
  assert.match(lab, /habría quedado a [\d.]+ °C en vez de/);
  assert.match(pintarMacerado("pro", conDato), /lo pusiste en Laboratorio/);
});

test("pantalla: Curiosidades muestra °Plato, las dos fórmulas de alcohol y la atenuación real, sin campos", () => {
  const { fisica, agua, metricas } = calcularTodoEnTs(receta);
  const html = renderToStaticMarkup(createElement(Curiosidades, { receta, fisica, agua, metricas }));
  assert.match(html, /Nada de esto cambia tu cerveza/);
  assert.match(html, /°P/);
  assert.match(html, /Balling\/Hall/);
  assert.match(html, /Real \(sin el engaño del alcohol\)/);
  assert.match(html, /Hierve a/);
  assert.doesNotMatch(html, /<input/);
});
