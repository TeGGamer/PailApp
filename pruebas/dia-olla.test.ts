/**
 * Pruebas del día de olla: avisos del macerado (medir pH, volver a medir, fin), pasos del lavado,
 * FWH y otras adiciones en el cronómetro, y que normalizar y escalar conserven los campos nuevos.
 * Correr con: npx tsx --test pruebas/dia-olla.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aTiempoDeCorregir,
  empastar,
  eventosDeMacerado,
  MACERADO_DETENIDO,
  marcarHechoMacerado,
  medicionEnCurso,
  minutosMaceradoDe,
  pasosDeLavado,
  pendientesMacerado,
  pideMedirPhEnOlla,
  porAnunciarMacerado,
  registrarMedicion,
} from "../lib/brewing/dia-olla";
import { escalarReceta } from "../lib/brewing/calculos";
import { normalizarReceta } from "../lib/brewing/normalizar";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { CATALOGO_LUPULOS } from "../lib/brewing/catalogo-insumos";
import type { RecetaCervecera } from "../lib/brewing/types";
import { debeRepetir, eventosDeHervor, idAdicion, posponer, textoAdicion } from "../components/bitacora/cronometro-hervor";

const machete = RECETAS_EJEMPLO[0];
const T0 = 1_800_000_000_000;

test("macerado: mide el pH a los 15 min y termina a los minutos de la receta (60 por defecto)", () => {
  const ev = eventosDeMacerado(machete, MACERADO_DETENIDO);
  assert.equal(minutosMaceradoDe(machete), 60);
  assert.deepEqual(
    ev.map((e) => [e.id, e.segundo / 60, e.tipo]),
    [
      ["ph-1", 15, "medir"],
      ["fin-macerado", 60, "paso"],
    ]
  );
  const corto = eventosDeMacerado({ ...machete, minutosMacerado: 15 }, MACERADO_DETENIDO);
  assert.equal(corto[0].segundo, 10 * 60, "con 15 min de macerado se mide a los 10");
});

test("macerado: sin pH-metro no pide medir", () => {
  const ev = eventosDeMacerado({ ...machete, midePh: false }, MACERADO_DETENIDO);
  assert.deepEqual(ev.map((e) => e.id), ["fin-macerado"]);
});

test("macerado: corregir a tiempo programa volver a medir en 10 min; tarde, ya no", () => {
  let e = empastar(machete, MACERADO_DETENIDO, T0);
  let ev = eventosDeMacerado(machete, e);
  assert.equal(porAnunciarMacerado(ev, e, 15 * 60).length, 1);
  e = registrarMedicion(e, ev, 16 * 60, true);
  assert.ok(e.hechos.includes("ph-1"));
  assert.equal(e.remedirEnSeg, 26 * 60);
  ev = eventosDeMacerado(machete, e);
  assert.equal(medicionEnCurso(ev, e)?.id, "ph-2");
  assert.equal(pendientesMacerado(ev, e, 25 * 60).length, 0);
  assert.equal(pendientesMacerado(ev, e, 26 * 60)[0].evento.titulo, "Vuelve a medir el pH");
  // A los 31 min ya no se corrige: no hay otra medición
  assert.equal(aTiempoDeCorregir(31 * 60), false);
  e = registrarMedicion(e, ev, 31 * 60, true);
  assert.equal(e.remedirEnSeg, null);
  assert.equal(medicionEnCurso(eventosDeMacerado(machete, e), e), null);
});

test("macerado: el fin se confirma con Listo y deja de estar pendiente", () => {
  let e = empastar(machete, MACERADO_DETENIDO, T0);
  e = marcarHechoMacerado(e, "ph-1");
  const ev = eventosDeMacerado(machete, e);
  assert.deepEqual(pendientesMacerado(ev, e, 61 * 60).map((p) => p.evento.id), ["fin-macerado"]);
  e = marcarHechoMacerado(e, "fin-macerado");
  assert.equal(pendientesMacerado(ev, e, 61 * 60).length, 0);
});

test("lavado: acidificar solo si hace falta; sin lavado no hay pasos de lavado", () => {
  const base = { litrosPreHervor: 27.4, densidadPreHervor: 1.0481 };
  const conAcido = pasosDeLavado({
    receta: machete,
    acidoLavado: { cantidad: 1.234, unidad: "ml", nombre: "Ácido láctico 88 %", litros: 12.5, phObjetivo: 5.6 },
    ...base,
  });
  assert.deepEqual(conAcido.map((p) => p.id), ["lavado-acido", "lavado-recoger", "pre-hervor"]);
  assert.match(conAcido[0].detalle, /1\.2 ml de ácido láctico 88 % en 12\.5 L, hasta pH 5\.6/);
  assert.match(conAcido[2].detalle, /27\.4 L a 1\.048/);
  const biab = pasosDeLavado({ receta: { ...machete, modoMacerado: "sin-lavado" }, acidoLavado: null, ...base });
  assert.deepEqual(biab.map((p) => p.id), ["pre-hervor"]);
  const sinPh = pasosDeLavado({ receta: { ...machete, midePh: false }, acidoLavado: null, ...base });
  assert.doesNotMatch(sinPh[0].detalle, /pH/);
});

test("pH en la olla: solo en estilos agriados en olla y si mide pH", () => {
  assert.equal(pideMedirPhEnOlla({ estiloId: "gose", midePh: true }), true);
  assert.equal(pideMedirPhEnOlla({ estiloId: "gose", midePh: false }), false);
  assert.equal(pideMedirPhEnOlla({ estiloId: machete.estiloId, midePh: true }), false);
  const fin = eventosDeHervor({ ...machete, estiloId: "berliner-weisse" }).find((e) => e.id === "fin")!;
  assert.match(fin.detalle, /Mide el pH del mosto/);
});

test("hervor: el minuto se dice también desde el arranque, y el FWH se confirma antes de hervir", () => {
  const receta: RecetaCervecera = {
    ...machete,
    tiempoHervorMin: 90,
    lupulos: [
      { ...machete.lupulos[0], id: "fwh-1", uso: "fwh", gramos: 20 },
      { ...machete.lupulos[0], id: "b-90", minutos: 90, gramos: 30 },
      { ...machete.lupulos[0], id: "b-30", minutos: 30, gramos: 10 },
    ],
  };
  const ev = eventosDeHervor(receta);
  assert.equal(ev[0].id, "fwh");
  assert.equal(ev[0].segundo, 0);
  const a30 = ev.find((e) => e.id === "hervor-30")!;
  assert.equal(a30.titulo, "A falta de 30 min");
  assert.equal(a30.cuando, "minuto 60 de 90");
  assert.equal(ev.find((e) => e.id === "hervor-90")!.cuando, "minuto 0 de 90");
});

test("hervor: las otras adiciones suenan en su minuto, junto con los lúpulos", () => {
  const receta: RecetaCervecera = {
    ...machete,
    adicionesHervor: [
      { id: "w", nombre: "Whirlfloc", cantidad: 1, unidad: "unidad", minutos: 15 },
      { id: "e", nombre: "Enfriador", cantidad: 0, unidad: "unidad", minutos: 15 },
      { id: "vacia", nombre: "  ", cantidad: 3, unidad: "g", minutos: 5 },
    ],
  };
  const a15 = eventosDeHervor(receta).find((e) => e.id === "hervor-15")!;
  assert.ok(a15.items.some((i) => i.id === idAdicion("w") && i.texto === "1 unidad de Whirlfloc"));
  assert.ok(a15.items.some((i) => i.texto === "Enfriador"));
  assert.ok(!eventosDeHervor(receta).some((e) => e.id === "hervor-5"), "sin nombre no suena");
  assert.equal(textoAdicion({ nombre: "Nutriente", cantidad: 2.5, unidad: "g" }), "2.5 g de Nutriente");
});

test("repetir: cada minuto hasta 3 veces; lo pospuesto suena al vencer", () => {
  const rep = new Map([["x", { veces: 1, ultimo: T0 }]]);
  assert.equal(debeRepetir("x", rep, T0 + 30_000), false);
  assert.equal(debeRepetir("x", rep, T0 + 60_000), true);
  assert.equal(debeRepetir("x", rep, T0 + 120_000), true);
  assert.equal(debeRepetir("x", rep, T0 + 180_000), false, "ya sonó 3 veces");
  assert.equal(debeRepetir("nunca-sono", rep, T0), false);
  posponer("x", 0);
  assert.equal(debeRepetir("x", rep, Date.now() + 1), true, "pospuesto: suena una vez al vencer");
});

test("normalizar conserva minutos de macerado, mido pH y otras adiciones; quita las dañadas", () => {
  const { receta } = normalizarReceta({
    ...machete,
    minutosMacerado: 75,
    midePh: false,
    adicionesHervor: [
      { id: "w", nombre: "Whirlfloc", cantidad: 1, unidad: "unidad", minutos: 10 },
      { nombre: "", cantidad: 1 },
      { nombre: "Sal", cantidad: "x", unidad: "kilo", minutos: 999 },
      "basura",
    ],
  });
  assert.ok(receta);
  assert.equal(receta.minutosMacerado, 75);
  assert.equal(receta.midePh, false);
  assert.deepEqual(
    receta.adicionesHervor?.map((a) => [a.nombre, a.cantidad, a.unidad, a.minutos]),
    [
      ["Whirlfloc", 1, "unidad", 10],
      ["Sal", 0, "g", 180],
    ]
  );
  const raro = normalizarReceta({ ...machete, midePh: "sí", minutosMacerado: 2 }).receta!;
  assert.equal(raro.midePh, undefined);
  assert.equal(raro.minutosMacerado, 10);
});

test("escalar no borra los campos del día de olla (el motor Rust no los conoce)", () => {
  const conDia: RecetaCervecera = {
    ...machete,
    minutosMacerado: 45,
    midePh: false,
    adicionesHervor: [{ id: "w", nombre: "Whirlfloc", cantidad: 1, unidad: "unidad", minutos: 10 }],
  };
  const escalada = escalarReceta(conDia, conDia.volumenFinalLitros * 2, { escalarEquipo: false });
  assert.equal(escalada.minutosMacerado, 45);
  assert.equal(escalada.midePh, false);
  assert.equal(escalada.adicionesHervor?.length, 1);
});

test("catálogo: el Magnum es de amargor y los de aroma no", () => {
  assert.equal(CATALOGO_LUPULOS.find((l) => l.id === "magnum")?.rol, "amargor");
  assert.ok(CATALOGO_LUPULOS.every((l) => l.rol !== undefined));
  // Los de amargor son de alfa alto: entran al arranque del hervor
  for (const l of CATALOGO_LUPULOS.filter((x) => x.rol === "amargor")) assert.ok(l.alfaAcidos >= 12, l.id);
  for (const id of ["citra", "cascade", "saaz", "east-kent-goldings"]) {
    assert.equal(CATALOGO_LUPULOS.find((l) => l.id === id)?.rol, "aroma", id);
  }
});

test("decimales: una sola regla para las dosis y kg sin ceros de sobra", async () => {
  const { fmtDosis } = await import("../lib/brewing/dia-olla");
  assert.deepEqual([0.354, 6.034, 10.94, 250.4].map(fmtDosis), ["0.35", "6.0", "10.9", "250"]);
});

test("receta en blanco: se reconoce solo si nadie la tocó", async () => {
  const { esRecetaInicialSinTocar, recetasIniciales } = await import("../lib/brewing/receta-nueva");
  const [blanca] = recetasIniciales();
  assert.equal(esRecetaInicialSinTocar(blanca), true);
  assert.equal(esRecetaInicialSinTocar({ ...blanca, actualizadaEn: "2026-11-23T10:00:00Z" }), false);
});

test("color de muestra: las maltas oscuras ya no se ven todas iguales", async () => {
  const { colorMuestraMalta } = await import("../lib/carta/color");
  const colores = [40, 120, 350, 500].map(colorMuestraMalta);
  assert.equal(new Set(colores).size, 4);
});
