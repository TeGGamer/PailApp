/**
 * Anotar una medición (spec `coccion-fallos` 4): los campos empiezan vacíos, lo esperado va al lado y
 * no se anota lo que nadie escribió.
 * Correr con: npx tsx --test pruebas/coccion-mediciones.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { CampoNumero, valorAlSalir, valorEscrito } from "../components/bitacora/campo-numero";
import { MedicionesLote } from "../components/bitacora/mediciones-lote";

const receta = { ...RECETAS_EJEMPLO[0], id: "mia" };
const agua = calcularTermodinamicaYAgua(receta, calcularFisicaAltitud(receta));
const metricas = calcularMetricasReceta(receta, calcularFisicaAltitud(receta), agua);
const entradas = (html: string) => html.match(/<input[^>]*inputMode="decimal"[^>]*>/gi) ?? [];
const botones = (html: string, texto: RegExp) =>
  (html.match(/<button[^>]*>.*?<\/button>/g) ?? []).filter((b) => texto.test(b));
const apagado = (boton: string) => / disabled=""/.test(boton);

test("sin medición previa los campos salen vacíos, con lo esperado al lado y «Anotar» apagado", () => {
  const html = renderToStaticMarkup(
    createElement(MedicionesLote, { receta, agua, metricas, alCambiarReceta: () => {} }));
  const campos = entradas(html);
  assert.equal(campos.length, 6);
  for (const campo of campos) assert.match(campo, /value=""/);
  const litros = agua.volumenPreHervorLitros.toFixed(1).replace(".", ",");
  assert.ok(html.includes(`Esperado: ${litros} L`), litros);
  assert.ok(html.includes(`Esperado: ${metricas.densidadPreHervor.toFixed(3)}`));
  const anotar = botones(html, /Anotar/);
  assert.equal(anotar.length, 3);
  assert.ok(anotar.every(apagado));
  assert.ok(html.includes("Falta escribir los litros y la densidad."));
  // − y + no pueden inventar una medida.
  const pasos = botones(html, />[−+]</);
  assert.equal(pasos.length, 12);
  assert.ok(pasos.every(apagado));
});

test("donde no se pide vacío, el campo y sus botones siguen como antes", () => {
  const html = renderToStaticMarkup(createElement(CampoNumero,
    { etiqueta: "Litros", valor: 20, alCambiar: () => {}, pasoBoton: 1 }));
  assert.match(entradas(html)[0]!, /value="20"/);
  assert.ok(!botones(html, />[−+]</).some(apagado));
});

test("vaciar un campo lo deja vacío; donde no se admite, no pasa nada hasta que haya un número", () => {
  assert.equal(valorEscrito("", true, densidad), null);
  assert.equal(valorEscrito("  ", true, densidad), null);
  assert.equal(valorEscrito("", false, densidad), undefined);
  assert.equal(valorEscrito("1.0524", true, densidad), 1.052);
});

const densidad = { min: 1, max: 1.2, decimales: 3 };
const litros = { min: 1, max: 5000, decimales: 1 };

test("en una medición, lo que no se entiende o no cabe deja el campo vacío, también mientras se escribe", () => {
  for (const texto of ["1,,052", "1..052", "1.0.52", "1052", "0.5", "12", "abc", "-1"]) {
    assert.equal(valorEscrito(texto, true, densidad), null, texto);
    assert.equal(valorAlSalir(texto, true, densidad).valor, null, texto);
    assert.notEqual(valorAlSalir(texto, true, densidad).fallo, null, texto);
  }
  assert.equal(valorEscrito("0,5", true, litros), null);
  assert.deepEqual(valorAlSalir("0,5", true, litros), { valor: null, fallo: "bajo" });
  assert.deepEqual(valorAlSalir("1052", true, densidad), { valor: null, fallo: "alto" });
  assert.deepEqual(valorAlSalir("1,,052", true, densidad), { valor: null, fallo: "ilegible" });
  // Los límites sí son medidas.
  assert.deepEqual(valorAlSalir("1", true, densidad), { valor: 1, fallo: null });
  assert.deepEqual(valorAlSalir("1,2", true, densidad), { valor: 1.2, fallo: null });
  assert.deepEqual(valorAlSalir("", true, densidad), { valor: null, fallo: null });
});

test("donde no se pide vacío, al escribir y al salir pasa lo de siempre", () => {
  for (const texto of ["", "abc", "1,,052", "2", "0,5"]) assert.equal(valorEscrito(texto, false, densidad), undefined, texto);
  assert.deepEqual(valorAlSalir("", false, densidad), { valor: undefined, fallo: null });
  assert.deepEqual(valorAlSalir("abc", false, densidad), { valor: undefined, fallo: null });
  assert.deepEqual(valorAlSalir("1052", false, densidad), { valor: 1.2, fallo: "alto" });
  assert.deepEqual(valorAlSalir("0,5", false, densidad), { valor: 1, fallo: "bajo" });
  assert.deepEqual(valorAlSalir("1.0524", false, densidad), { valor: 1.052, fallo: null });
});
