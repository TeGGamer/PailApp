/**
 * Ronda 2 · área receta: receta nueva (N1, PP1, PP10), escalado (PP1, PP2, PP3, PP6, PP7),
 * ids peligrosos (R-03), estilos y malta (N2, N12), sobres de levadura (N7), interfaz (VA1, U21, U22).
 * Correr con: npx tsx --test pruebas/receta-2.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  aplicarCompensacionAltitud,
  calcularTodo,
  escalarReceta,
  quitarCompensacionAltitud,
} from "../lib/brewing/calculos";
import { CATALOGO_FERMENTABLES, ESTILOS_BJCP } from "../lib/brewing/catalogo-insumos";
import { crearRecetaNueva, ID_RECETA_INICIAL, recetasIniciales, recomendarSobresLevadura } from "../lib/brewing/receta-nueva";
import { normalizarListaRecetas, quitarEjemplosSinCambios, reponerEjemplos } from "../lib/brewing/normalizar";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { platoDeDensidad } from "../lib/brewing/ph";
import type { ItemFermentableReceta, ItemLupuloReceta, RecetaCervecera } from "../lib/brewing/types";

const copia = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const sinFoto = (r: RecetaCervecera) => JSON.stringify({ ...r, escalado: undefined, compensacionAltitud: r.compensacionAltitud ?? null });

const ferm = (id: string, kg: number, ppg = 37.8, lovibond = 1.8, categoria: ItemFermentableReceta["categoria"] = "base"): ItemFermentableReceta => ({
  id, insumoId: id, nombre: id, categoria, kg, ppg, lovibond, costoKgCop: 10000,
});
const lup = (id: string, gramos: number, minutos: number, uso: ItemLupuloReceta["uso"] = "hervor", alfa = 13.5): ItemLupuloReceta => ({
  id, insumoId: id, nombre: id, gramos, alfaAcidos: alfa, minutos, uso, costoKgCop: 165000,
});

/** Lager Sabana 1048 de la auditoría planta-pro: 1000 L en Bogotá, macerador de 650 kg. */
const lagerPlanta: RecetaCervecera = {
  ...copia(RECETAS_EJEMPLO[3]),
  zonaId: "bogota",
  volumenFinalLitros: 1000,
  eficienciaBrewhousePct: 75,
  perdidaTrubLitros: 40,
  espacioMuertoLitros: 25,
  tasaEvaporacionBaseLh: 55,
  tiempoHervorMin: 70,
  absorcionGranoLkg: 0.9,
  masaMaceradorKg: 650,
  tempGranoPersonalizadaC: 14,
  sobresLevadura: 180,
  minutosWhirlpool: 20,
  tempWhirlpoolC: 80,
  fermentables: [ferm("pils", 187.8), ferm("munich", 10.2, 36, 8.5), ferm("carapils", 6.1, 33, 2, "caramelo")],
  lupulos: [lup("magnum", 800, 60), lup("saaz", 1800, 15, "hervor", 3.6)],
  compensacionAltitud: { magnum: 700 },
  correccionesLote: [{ id: "c1", fecha: "2026-11-20", texto: "eché 2 kg de DME" }],
  planta: { litrosEmbotellar: 900, sales: { yesoCaSO4: 37.3, cloruroCaCl2: 51.7, epsomMgSO4: 0, bicarbonatoNaHCO3: 0, acidoMl: 123.45 }, costoManoObraCop: 333333 },
};

// ── N1 · PP1 · PP10: receta nueva ──
test("N1/PP1/PP10: «Nueva» desde una planta de 10 hL da 20 L con equipo casero y sin heredar el lote", () => {
  const nueva = crearRecetaNueva(lagerPlanta, { id: "lote-1", fecha: "2026-11-22" });
  assert.equal(nueva.volumenFinalLitros, 20);
  assert.equal(nueva.zonaId, "bogota");
  assert.equal(nueva.perdidaTrubLitros, 1.5);
  assert.equal(nueva.masaMaceradorKg, undefined);
  assert.equal(nueva.minutosWhirlpool, undefined, "no hereda el reposo de whirlpool");
  assert.equal(nueva.tempWhirlpoolC, undefined);
  assert.equal(nueva.compensacionAltitud, null);
  assert.equal(nueva.correccionesLote, undefined);
  assert.equal(nueva.planta, undefined, "ni sales ni litros del balde");
  assert.ok(!nueva.lupulos.some((l) => l.insumoId === "magnum" || l.insumoId === "saaz"), "no hereda lúpulos");
  const { agua, metricas, fisica } = calcularTodo(nueva);
  // Antes: Empaste 337.2 °C, IBU 8 y 28.5 L antes de hervir
  assert.ok(agua.tempStrikeWaterC < 80, `strike ${agua.tempStrikeWaterC}`);
  assert.ok(agua.volumenPreHervorLitros <= 26, `pre-hervor ${agua.volumenPreHervorLitros} L en una olla de 30 L`);
  const estilo = ESTILOS_BJCP.find((e) => e.id === nueva.estiloId)!;
  assert.equal(estilo.codigoBjcp, "18B");
  for (const [v, min, max] of [[metricas.og, estilo.ogMin, estilo.ogMax], [metricas.ibuRealAltura, estilo.ibuMin, estilo.ibuMax], [metricas.srm, estilo.srmMin, estilo.srmMax]]) {
    assert.ok(v >= min && v <= max, `${v} fuera de ${min}–${max} en ${fisica.altitudMetros} m`);
  }
});

test("PP1: «Nueva» con el equipo de la planta conserva volumen, equipo y ajustes de planta, no los del lote", () => {
  const nueva = crearRecetaNueva(lagerPlanta, { conservarEquipo: true, id: "lote-2" });
  assert.equal(nueva.volumenFinalLitros, 1000);
  assert.equal(nueva.masaMaceradorKg, 650);
  assert.equal(nueva.tasaEvaporacionBaseLh, 55);
  assert.equal(nueva.planta?.costoManoObraCop, 333333);
  assert.equal(nueva.planta?.litrosEmbotellar, undefined);
  assert.equal(nueva.planta?.sales, undefined);
  assert.equal(nueva.minutosWhirlpool, undefined);
  // Mismos insumos por litro que la de 20 L (×50)
  assert.equal(nueva.fermentables[0].kg, 217.5, "4.35 kg × 50: plantilla pensada para 72 %");
  assert.equal(nueva.sobresLevadura, 50);
  assert.ok(calcularTodo(nueva).agua.tempStrikeWaterC < 85);
});

// ── PP2 · PP6 · PP7 · PP3: escalado ──
test("PP2: escalar 1000 → 20 L con el equipo deja un macerador piloto y un empaste posible", () => {
  const piloto = escalarReceta(lagerPlanta, 20, { escalarEquipo: true });
  // Antes: 47.9 kg (× f^2/3) y strike de 96 °C en Bogotá (hierve a 91.4 °C)
  assert.ok(piloto.masaMaceradorKg! >= 3 && piloto.masaMaceradorKg! <= 20, `masa ${piloto.masaMaceradorKg}`);
  const { agua, fisica } = calcularTodo(piloto);
  assert.ok(agua.tempStrikeWaterC < fisica.puntoEbullicionC - 5, `strike ${agua.tempStrikeWaterC}`);
  // Límites: evaporación entre 2 y 30 % del lote por hora
  assert.ok(piloto.tasaEvaporacionBaseLh >= 0.4 && piloto.tasaEvaporacionBaseLh <= 6);
  const absurdo = escalarReceta({ ...lagerPlanta, tasaEvaporacionBaseLh: 900, masaMaceradorKg: 5000 }, 20, { escalarEquipo: true });
  assert.equal(absurdo.tasaEvaporacionBaseLh, 6);
  assert.equal(absurdo.masaMaceradorKg, 20);
});

test("PP2/PP4: sin escalar el equipo, un macerador de 650 kg en 20 L da un strike que pasa la ebullición (la pantalla lo marca)", () => {
  const piloto = escalarReceta(lagerPlanta, 20, { escalarEquipo: false });
  assert.equal(piloto.masaMaceradorKg, 650);
  const { agua, fisica } = calcularTodo(piloto);
  assert.ok(agua.tempStrikeWaterC >= fisica.puntoEbullicionC);
  const fuente = readFileSync(join(__dirname, "../components/bitacora/calculadora-maceracion.tsx"), "utf8");
  assert.match(fuente, /Imposible: el agua hierve a/);
});

test("PP6/PP7/PP3: ida y vuelta 1000 → 20 → 1000 L deja la receta igual (con y sin equipo)", () => {
  for (const escalarEquipo of [true, false]) {
    const vuelta = escalarReceta(escalarReceta(lagerPlanta, 20, { escalarEquipo }), 1000, { escalarEquipo });
    assert.equal(sinFoto(vuelta), sinFoto(lagerPlanta), `equipo=${escalarEquipo}`);
    assert.equal(vuelta.sobresLevadura, 180); // antes: 200 (+11 %)
  }
  // Ajuste dentro de la misma planta: 1000 → 900 → 1000 sin tocar el equipo (antes 55 → 51.24 → 54.97 L/h)
  const a = escalarReceta(lagerPlanta, 900, { escalarEquipo: false });
  assert.equal(a.tasaEvaporacionBaseLh, 55);
  assert.equal(a.masaMaceradorKg, 650);
  assert.equal(sinFoto(escalarReceta(a, 1000, { escalarEquipo: false })), sinFoto(lagerPlanta));
  // Varias paradas: 800 → 20 → 50 → 800 en la IPA (140 sobres → antes 160)
  const ipa = { ...lagerPlanta, volumenFinalLitros: 800, sobresLevadura: 140 };
  let r = ipa;
  for (const v of [20, 50, 800]) r = copia(escalarReceta(r, v, { escalarEquipo: true }));
  assert.equal(sinFoto(r), sinFoto(ipa));
});

test("PP3: al escalar, los litros del balde escritos a mano y las sales se escalan con el lote", () => {
  const piloto = escalarReceta(lagerPlanta, 20, { escalarEquipo: false });
  assert.equal(piloto.planta?.litrosEmbotellar, 18); // antes: 900 L en un lote de 20 L
  assert.equal((piloto.planta?.sales as { yesoCaSO4: number }).yesoCaSO4, 0.7);
  assert.equal(piloto.planta?.costoManoObraCop, 333333);
});

test("PP6: un valor editado a mano entre la ida y la vuelta se respeta; lo demás vuelve exacto", () => {
  const piloto = copia(escalarReceta(lagerPlanta, 20, { escalarEquipo: true }));
  piloto.lupulos[0].gramos = 20; // el cervecero corrige el Magnum del piloto
  const vuelta = escalarReceta(piloto, 1000, { escalarEquipo: true });
  assert.equal(vuelta.lupulos[1].gramos, 1800);
  assert.equal(vuelta.fermentables[0].kg, 187.8);
  assert.equal(vuelta.sobresLevadura, 180);
  assert.equal(vuelta.masaMaceradorKg, 650);
  assert.ok(Math.abs(vuelta.lupulos[0].gramos - 20 * (1040 / (20 + 0.8))) < 0.1, `magnum ${vuelta.lupulos[0].gramos}`);
  // Una foto dañada (archivo importado) no rompe nada: se escala desde la receta
  const rota = { ...piloto, escalado: { base: 3, resultado: null } as never };
  assert.equal(escalarReceta(rota, 1000, { escalarEquipo: false }).volumenFinalLitros, 1000);
});

// ── R-03: ids peligrosos ──
test("R-03: ids «__proto__», «constructor» y «toString» no rompen el motor TS", () => {
  const ids = ["__proto__", "constructor", "toString", "valueOf"];
  const r: RecetaCervecera = JSON.parse(
    JSON.stringify({
      ...RECETAS_EJEMPLO[0],
      zonaId: "bogota",
      fermentables: RECETAS_EJEMPLO[0].fermentables.map((f, i) => ({ ...f, id: ids[i] })),
      lupulos: RECETAS_EJEMPLO[0].lupulos.map((l, i) => ({ ...l, id: ids[(i + 1) % 4] })),
    })
  );
  const { metricas } = calcularTodo(r);
  for (const l of r.lupulos) {
    assert.ok(Object.prototype.hasOwnProperty.call(metricas.ibusPorAdicion, l.id), `ibus de ${l.id}`);
    assert.equal(typeof metricas.ibusPorAdicion[l.id], "number");
  }
  for (const f of r.fermentables) assert.equal(typeof metricas.porcentajePorFermentable[f.id], "number");
  assert.equal(Object.getPrototypeOf(metricas.ibusPorAdicion), Object.prototype);
  // Aplicar y quitar la compensación: antes, gramos = NaN o una función
  const compensada = { ...r, ...aplicarCompensacionAltitud(r, metricas) };
  for (const l of compensada.lupulos) assert.ok(Number.isFinite(l.gramos), `${l.id}: ${l.gramos}`);
  assert.ok(Object.prototype.hasOwnProperty.call(compensada.compensacionAltitud, "constructor"));
  const deshecha = quitarCompensacionAltitud(compensada);
  assert.deepEqual(deshecha.lupulos.map((l) => l.gramos), r.lupulos.map((l) => l.gramos));
  const conToString = quitarCompensacionAltitud({ lupulos: r.lupulos, compensacionAltitud: { fantasma: 3 } });
  for (const l of conToString.lupulos) assert.equal(typeof l.gramos, "number");
  // Escalar ida y vuelta con esos ids
  assert.equal(sinFoto(escalarReceta(escalarReceta(compensada, 5, { escalarEquipo: true }), 50, { escalarEquipo: true })), sinFoto(compensada));
});

// ── N2 · N12: estilos y malta ──
test("N2/N12: estilos BJCP 2021 que faltaban, código de la Hazy y Caramelo 60", () => {
  const esperado: Record<string, [string, number, number, number, number, number, number]> = {
    "american-pale-ale": ["18B", 1.045, 1.06, 30, 50, 5, 10],
    "blonde-ale": ["18A", 1.038, 1.054, 15, 28, 3, 6],
    "german-pils": ["5D", 1.044, 1.05, 22, 40, 2, 4],
    "american-porter": ["20A", 1.05, 1.07, 25, 50, 22, 40],
    saison: ["25B", 1.048, 1.065, 20, 35, 5, 14],
    "hazy-ipa": ["21C", 1.06, 1.085, 25, 60, 3, 7],
    "amber-red": ["19A", 1.045, 1.06, 25, 40, 10, 17],
  };
  for (const [id, [codigo, ogMin, ogMax, ibuMin, ibuMax, srmMin, srmMax]] of Object.entries(esperado)) {
    const e = ESTILOS_BJCP.find((x) => x.id === id);
    assert.ok(e, `falta ${id}`);
    assert.deepEqual([e.codigoBjcp, e.ogMin, e.ogMax, e.ibuMin, e.ibuMax, e.srmMin, e.srmMax], [codigo, ogMin, ogMax, ibuMin, ibuMax, srmMin, srmMax], id);
  }
  assert.ok(!ESTILOS_BJCP.some((e) => e.codigoBjcp.includes("18B") && e.id !== "american-pale-ale"), "la Hazy ya no dice 18B");
  assert.match(ESTILOS_BJCP.find((e) => e.id === "hazy-pale")!.codigoBjcp, /^21C/);
  assert.equal(ESTILOS_BJCP.find((e) => e.id === "american-pale-ale")!.perfilAguaObjetivoId, "pale-balanceada");
  const c60 = CATALOGO_FERMENTABLES.find((f) => f.id === "caramelo-60");
  assert.ok(c60 && c60.lovibond === 60 && c60.categoria === "caramelo");
});

// ── N7: sobres ──
test("N7: 1 sobre de US-05 en 20 L a 1.055 alcanza; 2 solo si no llega a la dosis del fabricante", () => {
  const caso = (litros: number, og: number, esLager = false, esKveik = false) =>
    recomendarSobresLevadura({ litros, og, plato: platoDeDensidad(og), esLager, esKveik }).sobres;
  assert.equal(caso(20, 1.055), 1); // antes: 2 sobres (57 g/hL ya está en 50–80)
  assert.equal(caso(20, 1.08), 2); // cerveza fuerte: faltan células
  assert.equal(caso(20, 1.048, true), 2); // lager: 80 g/hL → 16 g
  assert.equal(caso(25, 1.05), 2); // 46 g/hL con 1 sobre: por debajo de 50
  assert.equal(caso(20, 1.05, false, true), 1);
});

// ── VA1 · U21 · U22: interfaz (verificadas además con capturas) ──
test("VA1/U21/U22: deshacer fijo sobre la barra del hervor, nombres en 2 líneas y casillas de 44 px", () => {
  const fuente = readFileSync(join(__dirname, "../components/bitacora/constructor-receta.tsx"), "utf8");
  assert.match(fuente, /fixed inset-x-0 z-\[45\]/);
  assert.match(fuente, /--th-alto-abajo/);
  assert.doesNotMatch(fuente, /sticky top-2 z-10/);
  assert.doesNotMatch(fuente, /min-h-\[32px\]/);
  assert.match(fuente, /line-clamp-2/);
  assert.match(fuente, /useState\(false\);\n/); // «Escalar también el equipo» apagado por defecto
});

test("Receta desde cero: sin maltas ni lúpulos, y los cálculos no dan NaN", () => {
  const r = crearRecetaNueva(RECETAS_EJEMPLO[0], { vacia: true, id: "lote-0", fecha: "2026-11-22" });
  assert.equal(r.fermentables.length, 0);
  assert.equal(r.lupulos.length, 0);
  assert.equal(r.zonaId, RECETAS_EJEMPLO[0].zonaId);
  const todo = calcularTodo(r);
  const malos: string[] = [];
  const revisar = (v: unknown, ruta: string): void => {
    if (typeof v === "number" && !Number.isFinite(v)) malos.push(ruta);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) revisar(x, `${ruta}.${k}`);
  };
  revisar(todo, "todo");
  assert.deepEqual(malos, []);
  assert.equal(todo.metricas.og, 1);
});

test("Primera vez: arranca con una receta en blanco (los ejemplos son opcionales)", () => {
  const [r] = recetasIniciales();
  assert.equal(r.id, ID_RECETA_INICIAL);
  assert.equal(r.fermentables.length, 0);
  // Mismo id en servidor y cliente
  assert.equal(recetasIniciales()[0].id, r.id);
});

test("Quitar ejemplos: salen los que no se tocaron; los editados y los propios se quedan", () => {
  const propia = crearRecetaNueva(undefined, { vacia: true, id: "mia" });
  const editado = { ...RECETAS_EJEMPLO[0], nombre: "Prueba IPA" };
  const lista = [propia, editado, ...RECETAS_EJEMPLO.slice(1)];
  const r = quitarEjemplosSinCambios(lista, RECETAS_EJEMPLO);
  assert.equal(r.quitadas, RECETAS_EJEMPLO.length - 1);
  assert.equal(r.editados, 1);
  assert.deepEqual(r.recetas.map((x) => x.id), ["mia", RECETAS_EJEMPLO[0].id]);
  // Y se pueden volver a cargar
  const deNuevo = reponerEjemplos(r.recetas, RECETAS_EJEMPLO, "1");
  assert.equal(deNuevo.anadidas, RECETAS_EJEMPLO.length);
});

test("Una receta sin maltas guardada se vuelve a abrir (no va a cuarentena)", () => {
  const vacia = crearRecetaNueva(undefined, { vacia: true, id: "en-blanco" });
  const { recetas, descartadas } = normalizarListaRecetas(JSON.parse(JSON.stringify([vacia])));
  assert.equal(descartadas.length, 0);
  assert.equal(recetas[0].id, "en-blanco");
  assert.equal(recetas[0].fermentables.length, 0);
  // Pero si traía maltas y ninguna se lee, es un dato dañado y sí se aparta
  const danada = normalizarListaRecetas([{ ...vacia, fermentables: [42, "x"] }]);
  assert.equal(danada.recetas.length, 0);
});
