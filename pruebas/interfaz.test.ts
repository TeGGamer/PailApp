/**
 * Pruebas del área de interfaz: normalización de recetas (U1, R3, U19, U11), campo numérico
 * en formato colombiano (R4, U10) y lógica del cronómetro de hervor (U4, U5, U6).
 * Correr con: npx tsx --test pruebas/interfaz.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  interpretarArchivoImportado,
  normalizarListaRecetas,
  normalizarReceta,
  reponerEjemplos,
} from "../lib/brewing/normalizar";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import {
  calcularFisicaAltitud,
  calcularMetricasReceta,
  calcularTermodinamicaYAgua,
} from "../lib/brewing/calculos";
import type { RecetaCervecera } from "../lib/brewing/types";
import { interpretarNumero, textoEnReposo } from "../components/bitacora/campo-numero";
import {
  ajustarHervor,
  alarmasNativasDe,
  arrancarHervor,
  eventosDeHervor,
  HERVOR_DETENIDO,
  marcarEchado,
  pausarHervor,
  pendientes,
  porAnunciar,
  seguirHervor,
} from "../components/bitacora/cronometro-hervor";

const machete = RECETAS_EJEMPLO[0];

/** Corre los tres cálculos de la app: con la receta vieja sin normalizar, esto lanzaba. */
function calcularTodo(r: RecetaCervecera) {
  const fisica = calcularFisicaAltitud(r);
  const agua = calcularTermodinamicaYAgua(r, fisica);
  const m = calcularMetricasReceta(r, fisica, agua);
  // La cabecera usa toFixed sobre estos valores
  return [m.og.toFixed(3), m.ibuRealAltura.toFixed(0), m.srm.toFixed(0), m.abv.toFixed(1), agua.tempStrikeWaterC.toFixed(1)];
}

/* ───────── U1 / R3: recetas mal formadas ───────── */

test("U1: fermentable con kg como texto y lúpulo sin gramos se reparan, no tumban los cálculos", () => {
  const mala = { ...machete, fermentables: [{ nombre: "Pale", kg: "5" }], lupulos: [{ nombre: "Citra" }] };
  const { receta, avisos } = normalizarReceta(mala);
  assert.ok(receta);
  assert.equal(receta.fermentables[0].kg, 5);
  assert.equal(typeof receta.fermentables[0].ppg, "number");
  assert.equal(receta.lupulos.length, 0, "el lúpulo sin gramos se quita");
  assert.ok(avisos.some((a) => a.includes("Citra")));
  for (const v of calcularTodo(receta)) assert.ok(!v.includes("NaN"), v);
});

test("R3: número escrito como texto (perdidaTrubLitros: \"2\") se convierte", () => {
  const { receta } = normalizarReceta({ ...machete, perdidaTrubLitros: "2", volumenFinalLitros: "50" });
  assert.ok(receta);
  assert.equal(receta.perdidaTrubLitros, 2);
  assert.equal(receta.volumenFinalLitros, 50);
  calcularTodo(receta);
});

test("R3: valores imposibles se ajustan al rango de la interfaz (volumen 0, trub −21, alfa −10, NaN)", () => {
  const { receta, avisos } = normalizarReceta({
    ...machete,
    volumenFinalLitros: 0,
    perdidaTrubLitros: -21,
    eficienciaBrewhousePct: "abc",
    lupulos: [{ ...machete.lupulos[0], alfaAcidos: -10 }],
  });
  assert.ok(receta);
  assert.equal(receta.volumenFinalLitros, 5);
  assert.equal(receta.perdidaTrubLitros, 0);
  assert.equal(receta.eficienciaBrewhousePct, machete.eficienciaBrewhousePct);
  assert.equal(receta.lupulos[0].alfaAcidos, 0);
  assert.ok(avisos.length >= 4);
  for (const v of calcularTodo(receta)) assert.ok(Number.isFinite(Number(v.replace(" %", ""))), v);
});

test("U1: receta de una versión anterior sin formaVasoOverride queda en 'auto'", () => {
  const vieja: Record<string, unknown> = { ...machete };
  delete vieja.formaVasoOverride;
  delete vieja.tempGranoPersonalizadaC;
  const { receta } = normalizarReceta(vieja);
  assert.equal(receta?.formaVasoOverride, "auto");
  assert.equal(receta?.tempGranoPersonalizadaC, null);
});

test("U1: lo irreparable se descarta sin perder las demás; ids duplicados se separan", () => {
  const r = normalizarListaRecetas([machete, "basura", { nombre: "Sin maltas" }, { ...machete }]);
  assert.equal(r.recetas.length, 2);
  assert.equal(r.descartadas.length, 2);
  assert.notEqual(r.recetas[0].id, r.recetas[1].id);
});

test("normalizar conserva campos que no conoce (pueden ser de otra versión o de otro módulo)", () => {
  const { receta } = normalizarReceta({ ...machete, campoFuturo: { a: 1 } });
  assert.deepEqual((receta as unknown as { campoFuturo: unknown }).campoFuturo, { a: 1 });
});

test("una receta de ejemplo sana sale igual en todo lo que calcula la app", () => {
  for (const ej of RECETAS_EJEMPLO) {
    const { receta, avisos } = normalizarReceta(ej);
    assert.ok(receta);
    assert.deepEqual(avisos, [], ej.nombre);
    assert.deepEqual(calcularTodo(receta), calcularTodo(ej));
  }
});

/* ───────── U19: formato del archivo ───────── */

test("U19: importar revisa formato y avisa si es de una versión más nueva", () => {
  assert.ok(interpretarArchivoImportado({ formato: "OtraApp-v1", receta: machete }).error);
  const nueva = interpretarArchivoImportado({ formato: "TapHaus-Bitacora-de-Olla-v7", receta: machete });
  assert.equal(nueva.error, null);
  assert.ok(nueva.avisos.some((a) => a.includes("más nueva")));
  const v1 = interpretarArchivoImportado({ formato: "TapHaus-Bitacora-de-Olla-v1", receta: machete });
  assert.equal(v1.error, null);
  assert.deepEqual(v1.avisos, []);
  const respaldo = interpretarArchivoImportado({ formato: "TapHaus-Bitacora-de-Olla-v2", recetas: [machete, RECETAS_EJEMPLO[1]] });
  assert.equal(respaldo.recetas.length, 2);
});

/* ───────── U11: reponer ejemplos ───────── */

test("U11: reponer ejemplos no pisa una receta de ejemplo editada", () => {
  const editada = { ...machete, nombre: "Machete de Deivis", lupulos: machete.lupulos.map((l, i) => (i === 0 ? { ...l, gramos: 70 } : l)) };
  const lista = [editada, ...RECETAS_EJEMPLO.slice(1)];
  const { recetas, anadidas } = reponerEjemplos(lista, RECETAS_EJEMPLO, "123");
  assert.equal(anadidas, 1);
  const mia = recetas.find((r) => r.id === machete.id);
  assert.equal(mia?.nombre, "Machete de Deivis");
  assert.equal(mia?.lupulos[0].gramos, 70);
  const original = recetas.find((r) => r.nombre === "Machete Tropical");
  assert.ok(original && original.id !== machete.id);
  // Reponer otra vez no duplica
  assert.equal(reponerEjemplos(recetas, RECETAS_EJEMPLO, "456").anadidas, 0);
});

/* ───────── R4 / U10: campo numérico ───────── */

test("R4/U10: formato colombiano", () => {
  assert.equal(interpretarNumero("12.500", { min: 0, max: 500000, decimales: 0 }), 12500);
  assert.equal(interpretarNumero("1.234,5", { min: 0, max: 2000, decimales: 2 }), 1234.5);
  assert.equal(interpretarNumero("1,234.5", { min: 0, max: 2000, decimales: 2 }), 1234.5);
  assert.equal(interpretarNumero("5,2", { min: 0, max: 10 }), 5.2);
  assert.equal(interpretarNumero("1.000", { min: 5, max: 5000, decimales: 1 }), 1000, "litros");
  assert.equal(interpretarNumero("1.500", { min: 0, max: 50000, decimales: 1 }), 1500, "gramos");
  assert.equal(interpretarNumero("1.000,5", { min: 5, max: 5000, decimales: 1 }), 1000.5);
  assert.equal(interpretarNumero("1.234.567", { decimales: 0 }), 1234567);
  assert.equal(interpretarNumero("$ 32.000", { min: 0, decimales: 0 }), 32000);
  assert.equal(interpretarNumero("-2", { min: -2, max: 25 }), -2);
});

test("R4: pH y densidad conservan sus decimales (se decide por el rango)", () => {
  assert.equal(interpretarNumero("5.50", { min: 3, max: 9.5, decimales: 2 }), 5.5);
  assert.equal(interpretarNumero("5.65", { min: 3, max: 9.5, decimales: 2 }), 5.65);
  assert.equal(interpretarNumero("7.000", { min: 3, max: 9.5, decimales: 2 }), 7);
  assert.equal(interpretarNumero("1.050", { min: 0.99, max: 1.2, decimales: 3 }), 1.05);
  assert.equal(interpretarNumero("1.050", { min: 0.98, max: 1.1, decimales: 2 }), 1.05, "factor WCF");
});

test("R4: rechaza exponentes, hexadecimal y basura", () => {
  for (const t of ["1e3", "0x10", "Infinity", "5.2.3", "1,2,3", "abc", "", "-", ".", "1.23,4.5"]) {
    assert.equal(interpretarNumero(t, { min: 0, max: 100000 }), null, t);
  }
});

test("U25: montos en reposo con separador de miles", () => {
  assert.equal(textoEnReposo(32000, 0), "32.000");
  assert.equal(textoEnReposo(5.5, 2), "5.5");
  assert.equal(textoEnReposo(1495, 0), "1495");
});

/* ───────── U4 / U5 / U6: cronómetro ───────── */

const T0 = 1_000_000;
const min = (m: number) => T0 + m * 60_000;

test("U4: si se pierden varias adiciones, todas quedan pendientes y se avisan por separado", () => {
  const eventos = eventosDeHervor(machete); // 60 (Magnum), 15 (Citra), 0/whirlpool, fin
  let e = arrancarHervor(machete, HERVOR_DETENIDO, T0);
  e = marcarEchado(e, eventos[0].items.map((i) => i.id)); // Magnum al arrancar
  // Se cerró la página y se reabre en el minuto 50
  const seg = 50 * 60;
  const avisar = porAnunciar(eventos, e, seg);
  assert.ok(avisar.length >= 1);
  const enHervor = eventosDeHervor({ ...machete, lupulos: [...machete.lupulos, { ...machete.lupulos[1], id: "l-30", minutos: 30, gramos: 50 }] });
  const varias = porAnunciar(enHervor, marcarEchado(arrancarHervor(machete, HERVOR_DETENIDO, T0), enHervor[0].items.map((i) => i.id)), seg);
  assert.equal(varias.length, 2, "30 y 15 min por separado");
  // Sonar no es echar: siguen pendientes hasta que el cervecero confirme
  const anunciado = { ...e, anunciados: avisar.flatMap((p) => p.items.map((i) => i.id)) };
  assert.equal(porAnunciar(eventos, anunciado, seg).length, 0);
  assert.equal(pendientes(eventos, anunciado, seg).length, avisar.length);
});

test("U5: un lúpulo agregado en pleno hervor entra en los avisos", () => {
  let e = arrancarHervor(machete, HERVOR_DETENIDO, T0);
  const antes = eventosDeHervor(machete);
  e = marcarEchado(e, antes[0].items.map((i) => i.id));
  const conNuevo = eventosDeHervor({ ...machete, lupulos: [...machete.lupulos, { ...machete.lupulos[1], id: "nuevo", minutos: 10, gramos: 30 }] });
  const avisos = porAnunciar(conNuevo, e, 50 * 60 + 1);
  assert.ok(avisos.some((p) => p.items.some((i) => i.id === "nuevo")));
});

test("U6: +1 min no desmarca ni re-anuncia lo ya echado", () => {
  const eventos = eventosDeHervor(machete);
  const total = machete.tiempoHervorMin * 60;
  let e = arrancarHervor(machete, HERVOR_DETENIDO, T0);
  const ids15 = eventos.find((x) => x.minutosRestantes === 15)!.items.map((i) => i.id);
  e = marcarEchado(marcarEchado(e, eventos[0].items.map((i) => i.id)), ids15);
  // Minuto 45:03 → +1 min: el reloj vuelve a 44:03, antes de la carga de 15 min
  e = ajustarHervor(e, eventos, 1, min(45.05), total);
  assert.ok(ids15.every((id) => e.echados.includes(id)));
  const seg = (min(46.5) - (e.inicioMs as number)) / 1000;
  assert.ok(seg > 45 * 60);
  assert.ok(!porAnunciar(eventos, e, seg).some((p) => p.items.some((i) => ids15.includes(i.id))));
});

test("±1 min: lo que sonó sin echarse y queda en el futuro vuelve a sonar a su hora", () => {
  const eventos = eventosDeHervor(machete);
  const total = machete.tiempoHervorMin * 60;
  let e = arrancarHervor(machete, HERVOR_DETENIDO, T0);
  const ids15 = eventos.find((x) => x.minutosRestantes === 15)!.items.map((i) => i.id);
  e = { ...e, anunciados: [...ids15] };
  e = ajustarHervor(e, eventos, 1, min(45.2), total);
  assert.ok(!ids15.some((id) => e.anunciados.includes(id)));
});

test("pausa y alarmas nativas: en pausa no hay alarmas; al seguir se reprograman solo las futuras", () => {
  const eventos = eventosDeHervor(machete);
  let e = arrancarHervor(machete, HERVOR_DETENIDO, T0);
  assert.equal(alarmasNativasDe(eventos, e, T0 + 1000).length, eventos.length - 1, "todas menos el arranque");
  e = pausarHervor(e, min(10));
  assert.equal(alarmasNativasDe(eventos, e, min(20)).length, 0);
  e = seguirHervor(e, min(20));
  const alarmas = alarmasNativasDe(eventos, e, min(20));
  const a15 = alarmas.find((a) => a.cuerpo.includes("Citra"))!;
  // La carga de 15 min (minuto 45 del hervor) se corre 10 min por la pausa
  assert.equal(a15.en.getTime(), min(55));
  assert.ok(alarmas.every((a) => Number.isInteger(a.id) && a.id >= 0));
});
