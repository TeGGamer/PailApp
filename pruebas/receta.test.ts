/**
 * Pruebas de receta, volúmenes, altitud, IBU y rescate de densidad. Correr con: npm test
 * Cada caso nace de un hallazgo de la auditoría (R… = receta-ibu-altura.md, P… = planta-costos.md).
 * Los valores esperados salen de referencias independientes (anotadas) o del cálculo a mano.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarCompensacionAltitud,
  calcularTodo,
  escalarReceta,
  quitarCompensacionAltitud,
} from "../lib/brewing/calculos";
import {
  calcularRescateDensidadPreHervor,
  calcularRescateTemperaturaMaceracion,
} from "../lib/brewing/alquimista-datos";
import { CATALOGO_FERMENTABLES, CATALOGO_LUPULOS } from "../lib/brewing/catalogo-insumos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type {
  ItemFermentableReceta,
  ItemLupuloReceta,
  RecetaCervecera,
  UsoLupulo,
} from "../lib/brewing/types";

const cerca = (real: number, esperado: number, tolerancia: number, nombre: string) =>
  assert.ok(Math.abs(real - esperado) <= tolerancia, `${nombre}: ${real} (esperado ${esperado} ± ${tolerancia})`);

const ferm = (id: string, kg: number): ItemFermentableReceta => {
  const c = CATALOGO_FERMENTABLES.find((f) => f.id === id)!;
  return { id: `f-${id}`, insumoId: c.id, nombre: c.nombre, categoria: c.categoria, kg, ppg: c.ppg, lovibond: c.lovibond, costoKgCop: c.costoKgCop };
};
let n = 0;
const lup = (id: string, gramos: number, minutos: number, uso: UsoLupulo): ItemLupuloReceta => {
  const c = CATALOGO_LUPULOS.find((l) => l.id === id)!;
  return { id: `l-${id}-${n++}`, insumoId: c.id, nombre: c.nombre, gramos, alfaAcidos: c.alfaAcidos, minutos, uso, costoKgCop: c.costoKgCop };
};
const receta = (p: Partial<RecetaCervecera>): RecetaCervecera =>
  ({ ...RECETAS_EJEMPLO[0], compensacionAltitud: null, planta: undefined, minutosWhirlpool: 0, ...p }) as RecetaCervecera;

/** Pale de 20 L en Medellín (caso de la auditoría R1). */
const paleBase = (fermentables: ItemFermentableReceta[]) =>
  receta({
    zonaId: "medellin", volumenFinalLitros: 20, eficienciaBrewhousePct: 72, tiempoHervorMin: 60,
    relacionEmpasteLkg: 3, absorcionGranoLkg: 1, espacioMuertoLitros: 1, tasaEvaporacionBaseLh: 4,
    perdidaTrubLitros: 2, fermentables, lupulos: [lup("magnum", 20, 60, "hervor")],
  });

test("R1 + R14: la densidad pre-hervor no cuenta la panela; el azúcar se disuelve en todo el post-hervor", () => {
  const { metricas: m } = calcularTodo(paleBase([ferm("pale-ale-2row", 5), ferm("panela-antioquena", 1)]));
  // Conservación de extracto del grano: 5 kg·2.20462·37.5·0.72 / (20 L·0.264172) = 56.3 GU → ×22/27.3 = 45.4… → 1.048
  assert.equal(m.densidadPreHervor, 1.048);
  // OG = grano 1.0563 + panela 1·2.20462·41 / (22 L·0.264172) = 15.6 → 1.072 (antes 1.073)
  assert.equal(m.og, 1.072);
  const sinPanela = calcularTodo(paleBase([ferm("pale-ale-2row", 5)])).metricas;
  assert.equal(m.densidadPreHervor, sinPanela.densidadPreHervor, "sumar azúcar no mueve el pre-hervor");
});

test("R2 + P1: el rescate no entra en bucle (el objetivo sale del plan)", () => {
  const plan = RECETAS_EJEMPLO[0];
  const { agua, metricas } = calcularTodo(plan);
  const objetivo = metricas.densidadPreHervor;
  const lectura = Number((objetivo - 0.006).toFixed(3));
  const r1 = calcularRescateDensidadPreHervor(lectura, objetivo, agua.volumenPreHervorLitros, plan.tasaEvaporacionBaseLh, metricas.og, agua.volumenPreHervorLitros);
  assert.equal(r1.estado, "baja");
  assert.equal(r1.causa, "falta-extracto");
  // 6 puntos · 59.7 L · 0.96 · 0.264172 gal / 41 ppg · 453.592 = ~1005 g (planta-costos.md)
  cerca(r1.gramosPanelaNecesarios, 1005, 5, "panela");

  // Aunque alguien sume la panela a la receta (versión vieja), el objetivo no se mueve
  const conPanela = { ...plan, fermentables: [...plan.fermentables, ferm("panela-antioquena", r1.gramosPanelaNecesarios / 1000)] };
  assert.equal(calcularTodo(conPanela).metricas.densidadPreHervor, objetivo);

  // Al disolver la panela en la olla, la nueva lectura queda en el objetivo → "exacta"
  const gal = agua.volumenPreHervorLitros * 0.96 * 0.264172;
  const guTras = (lectura - 1) * 1000 + ((r1.gramosPanelaNecesarios / 453.592) * 41) / gal;
  const r2 = calcularRescateDensidadPreHervor(1 + guTras / 1000, objetivo, agua.volumenPreHervorLitros, plan.tasaEvaporacionBaseLh, metricas.og, agua.volumenPreHervorLitros);
  assert.equal(r2.estado, "exacta");
});

test("P4: sobra agua (mismo extracto) → hervir más, sin azúcar y sin perder cerveza", () => {
  // Plan 59.7 L a 1.055; en la olla hay 65.7 L a 1.050: 65.7·50 ≈ 59.7·55 (el mismo extracto)
  const r = calcularRescateDensidadPreHervor(1.05, 1.055, 65.7, 4.5, 1.06, 59.7);
  assert.equal(r.causa, "agua-de-mas");
  assert.equal(r.gramosPanelaNecesarios, 0);
  assert.equal(r.litrosPerdidosConcentrando, 0);
  // (65.7 − 59.7·…) / 4.5 L/h: ~6 L de agua → ~80 min
  cerca(r.minutosHervorExtra, 80, 2, "minutos");
  // Falta extracto Y sobra agua: el azúcar se calcula para el volumen del plan, más el hervor del agua extra
  const mixto = calcularRescateDensidadPreHervor(1.045, 1.055, 65.7, 4.5, 1.06, 59.7);
  assert.equal(mixto.causa, "falta-extracto");
  const puntos = 55 * 59.7 * 0.96 * 0.264172 - 45 * 65.7 * 0.96 * 0.264172;
  cerca(mixto.gramosPanelaNecesarios, (puntos / 41) * 453.592, 2, "panela mixta");
  cerca(mixto.minutosHervorExtraConAzucar, 80, 1, "hervor del agua extra");
});

test("R5: escalar 10 hL → 20 L con equipo conserva IBU, OG y color; nada queda en 0", () => {
  const planta = receta({
    volumenFinalLitros: 1000, perdidaTrubLitros: 60, tasaEvaporacionBaseLh: 50, espacioMuertoLitros: 40,
    fermentables: [ferm("pilsner-alemana", 180), ferm("carafa-special-iii", 0.2), ferm("acidulada", 0.45)],
    lupulos: [lup("magnum", 900, 60, "hervor"), lup("saaz", 40, 5, "hervor")],
  });
  const a = calcularTodo(planta).metricas;
  const piloto = escalarReceta(planta, 20, { escalarEquipo: true });
  const b = calcularTodo(piloto).metricas;
  cerca(b.ibuRealAltura, a.ibuRealAltura, 0.5, "IBU"); // auditoría: 24.9 ± 0.5 (antes 7.0)
  assert.equal(b.og, a.og);
  cerca(b.srm, a.srm, 0.2, "SRM"); // antes 3.4 → 1.5 (Carafa redondeada a 0 kg)
  for (const f of piloto.fermentables) assert.ok(f.kg > 0, `${f.nombre} quedó en 0`);
  assert.equal(piloto.fermentables.find((f) => f.insumoId === "carafa-special-iii")!.kg, 0.004);
  // Equipo: trub y fondo en proporción; evaporación por superficie (V^2/3): 50·0.02^(2/3) ≈ 3.7 L/h
  assert.equal(piloto.perdidaTrubLitros, 1.2);
  cerca(piloto.tasaEvaporacionBaseLh, 3.68, 0.01, "evaporación");
  assert.ok(calcularTodo(piloto).agua.volumenPreHervorLitros < 30, "pre-hervor de un lote de 20 L");
});

test("R5: ida y vuelta 50 → 5 → 50 L sin redondeo acumulado; sin escalar equipo se conserva el IBU", () => {
  const s = RECETAS_EJEMPLO[1];
  const vuelta = escalarReceta(escalarReceta(s, 5, { escalarEquipo: true }), 50, { escalarEquipo: true });
  s.fermentables.forEach((f, i) => cerca(vuelta.fermentables[i].kg, f.kg, 0.001, f.nombre));
  assert.equal(calcularTodo(vuelta).metricas.srm, calcularTodo(s).metricas.srm);
  // Mismo equipo (trub fijo): el lúpulo se escala con el post-hervor (V + trub) y la IBU no cambia
  const base = calcularTodo(s).metricas;
  const grande = calcularTodo(escalarReceta(s, 100, { escalarEquipo: false })).metricas;
  cerca(grande.ibuRealAltura, base.ibuRealAltura, 0.4, "IBU sin escalar equipo");
  assert.equal(grande.og, base.og);
});

test("R6: la compensación por altitud alcanza el IBU total del nivel del mar", () => {
  const casos: [string, RecetaCervecera, number, number][] = [
    ["Machete en Bogotá", { ...RECETAS_EJEMPLO[0], zonaId: "bogota" }, 31, 67.5],
    ["Machete en Medellín", RECETAS_EJEMPLO[0], 16, 67.5],
    ["Rubia en Medellín", RECETAS_EJEMPLO[3], 11, 37.7],
  ];
  for (const [nombre, r, gramos, ibu] of casos) {
    const m = calcularTodo(r).metricas;
    assert.equal(m.gramosExtraCompensacionAltura, gramos, `${nombre}: gramos`);
    const compensada = { ...r, ...aplicarCompensacionAltitud(r, m) };
    const mc = calcularTodo(compensada).metricas;
    assert.equal(mc.ibuRealAltura, ibu, `${nombre}: IBU`);
    cerca(mc.ibuRealAltura, m.ibuNivelMar, 0.5, `${nombre}: objetivo`);
    assert.equal(m.ibuConCompensacion, ibu, `${nombre}: IBU anunciado`);
  }
});

test("R7: deshacer la compensación devuelve los gramos (también al cambiar de zona)", () => {
  const bog = { ...RECETAS_EJEMPLO[0], zonaId: "bogota" as const };
  const compensada = { ...bog, ...aplicarCompensacionAltitud(bog, calcularTodo(bog).metricas) };
  assert.equal(compensada.lupulos[0].gramos, 86);
  const alMar = { ...compensada, zonaId: "nivel-mar" as const, ...quitarCompensacionAltitud(compensada) };
  assert.equal(alMar.compensacionAltitud, null);
  assert.deepEqual(alMar.lupulos, RECETAS_EJEMPLO[0].lupulos);
  // Antes: 72.5 IBU al pasar a nivel del mar; ahora el de la receta original
  assert.equal(calcularTodo(alMar).metricas.ibuRealAltura, calcularTodo({ ...RECETAS_EJEMPLO[0], zonaId: "nivel-mar" }).metricas.ibuRealAltura);
  // Escalar con la compensación puesta escala también los originales (deshacer sigue siendo válido)
  const escalada = escalarReceta(compensada, 100, { escalarEquipo: true });
  assert.equal(escalada.compensacionAltitud!["l-1"], 110);
});

test("R8: las adiciones de hervor siguen sumando amargor en el whirlpool", () => {
  const r = paleBase([ferm("pale-ale-2row", 5)]);
  const conTardia = { ...r, lupulos: [lup("citra", 30, 15, "hervor")] };
  const sin = calcularTodo(conTardia).metricas.ibuRealAltura;
  const con = calcularTodo({ ...conTardia, minutosWhirlpool: 20, tempWhirlpoolC: 85 }).metricas.ibuRealAltura;
  // Con la cinética de la app: 15 min a 95 °C + 20 min a 85 °C → ×1.40 en Medellín (auditoría t6)
  cerca(con / sin, 1.4, 0.03, "factor whirlpool");
  // Sin whirlpool declarado no cambia nada (valores de las recetas de ejemplo intactos)
  assert.equal(calcularTodo({ ...conTardia, minutosWhirlpool: 0 }).metricas.ibuRealAltura, sin);
});

test("R12 + R13: minutos mayores que el hervor y whirlpool por encima de la ebullición local", () => {
  const r = paleBase([ferm("pale-ale-2row", 5)]);
  const a90 = calcularTodo({ ...r, lupulos: [{ ...lup("magnum", 20, 90, "hervor"), id: "x" }] }).metricas;
  const a60 = calcularTodo({ ...r, lupulos: [{ ...lup("magnum", 20, 60, "hervor"), id: "x" }] }).metricas;
  assert.equal(a90.ibuRealAltura, a60.ibuRealAltura);
  assert.deepEqual(a90.lupulosMinutosRecortados, ["x"]);
  const bog = calcularTodo({ ...r, zonaId: "bogota", tempWhirlpoolC: 95, lupulos: [lup("citra", 50, 20, "whirlpool")] }).metricas;
  assert.equal(bog.tempWhirlpoolEfectivaC, 91.4);
});

test("R9: el dry hop retiene cerveza (volumen envasable)", () => {
  const r = { ...paleBase([ferm("pale-ale-2row", 5)]), lupulos: [lup("citra", 400, 0, "dryhop")] };
  const { agua } = calcularTodo(r);
  // 400 g × 10 L/kg = 4 L (Barth-Haas: hasta 14 L/kg)
  assert.equal(agua.perdidaDryHopLitros, 4);
  assert.equal(agua.volumenEnvasableLitros, 16);
  assert.equal(agua.gramosDryHopPorLitro, 20);
  assert.equal(calcularTodo({ ...r, absorcionDryHopLkg: 14 }).agua.perdidaDryHopLitros, 5.6);
});

test("R10 + P17: la masa del macerador cuenta en el agua de empaste y en la infusión", () => {
  const b = receta({
    zonaId: "medellin", volumenFinalLitros: 1000, relacionEmpasteLkg: 3, tempMaceracionObjetivoC: 64,
    equipoMacerador: "keggle", fermentables: [ferm("pilsner-alemana", 190)], perdidaTrubLitros: 60,
    tasaEvaporacionBaseLh: 50, espacioMuertoLitros: 40,
  });
  // Por defecto: keggle de 10 kg (como antes)
  assert.equal(calcularTodo(b).agua.tempStrikeWaterC, 69.8);
  // 400 kg de acero (0.12 kcal/kg·°C): (0.41/3)·(64−22) + 64 + 400·0.12·(64−22)/570 = 69.74 + 3.54 = 73.3 °C
  assert.equal(calcularTodo({ ...b, masaMaceradorKg: 400 }).agua.tempStrikeWaterC, 73.3);
  assert.equal(calcularTodo({ ...b, masaMaceradorKg: 400, maceradorPrecalentado: true }).agua.ajusteEquipoC, 0);
  // Infusión 63 → 66.5 °C en Bogotá con 10 kg y 30 L: 4.8 L; con una keggle (1.2 kcal/°C) ≈ 4.96 L
  const sin = calcularRescateTemperaturaMaceracion(63, 66.5, 10, 30, 91.4, 14, false, 0);
  const con = calcularRescateTemperaturaMaceracion(63, 66.5, 10, 30, 91.4, 14, false, 1.2);
  assert.equal(sin.litrosAguaHirviendoLocal, 4.8);
  assert.equal(con.litrosAguaHirviendoLocal, 5);
});

test("R11: sin lavado todo el agua va al empaste y la relación pasa de 6 L/kg", () => {
  const lager = receta({
    zonaId: "bogota", volumenFinalLitros: 20, perdidaTrubLitros: 2, tiempoHervorMin: 90,
    absorcionGranoLkg: 0.6, espacioMuertoLitros: 0, fermentables: [ferm("pilsner-alemana", 3.95)],
    lupulos: [lup("saaz", 40, 60, "hervor")], modoMacerado: "sin-lavado",
  });
  const { agua } = calcularTodo(lager);
  assert.equal(agua.aguaLavadoLitros, 0);
  // Pre-hervor en litros fríos (el agua se mide fría) + 3.95·0.6 = 2.4 L de absorción
  assert.equal(agua.aguaEmpasteLitros, Number((agua.volumenPreHervorFrioLitros + 2.4).toFixed(1)));
  assert.equal(agua.primerMostoLitros, agua.volumenPreHervorFrioLitros);
  assert.ok(agua.relacionEfectivaLkg > 7.5, `relación ${agua.relacionEfectivaLkg}`);
  // Palmer con esa relación: (0.41/7.92)·(65 − 14) + 65 ≈ 67.6 °C
  cerca(agua.tempStrikeWaterC, (0.41 / agua.relacionEfectivaLkg) * (lager.tempMaceracionObjetivoC - 14) + lager.tempMaceracionObjetivoC, 0.06, "empaste");
});

test("Balance de agua en litros fríos: a 1.000 L ya no sobran ~40 L de agua", () => {
  const planta = escalarReceta(receta({ minutosWhirlpool: 0 }), 1000, { escalarEquipo: true });
  const { agua } = calcularTodo(planta);
  // Lo que queda en la olla (primer mosto + lavado), en frío, es el pre-hervor frío
  cerca(agua.primerMostoLitros + agua.aguaLavadoLitros, agua.volumenPreHervorFrioLitros, 0.15, "lavado");
  assert.ok(agua.volumenPreHervorLitros - agua.volumenPreHervorFrioLitros > 30, "la dilatación a esa escala es grande");
});

test("R15: ABV y calorías por Balling/Hall (ASBC) en cervezas fuertes", () => {
  // Referencia independiente: OE/AE en °P exactos, q = 0.22 + 0.001·OE (Hall 1995)
  const plato = (sg: number) => -616.868 + 1111.14 * sg - 630.272 * sg ** 2 + 135.997 * sg ** 3;
  const hall = (og: number, fg: number) => {
    const oe = plato(og), ae = plato(fg), q = 0.22 + 0.001 * oe;
    const re = (q * oe + ae) / (1 + q), abw = (oe - re) / (2.0665 - 0.010665 * oe);
    return { abv: (abw * fg) / 0.791, kcal: (6.9 * abw + 4 * (re - 0.1)) * fg * 3.3 };
  };
  const fuerte = receta({
    zonaId: "medellin", volumenFinalLitros: 20, eficienciaBrewhousePct: 65, tiempoHervorMin: 90,
    relacionEmpasteLkg: 2.6, absorcionGranoLkg: 1, espacioMuertoLitros: 1, tasaEvaporacionBaseLh: 4, perdidaTrubLitros: 2,
    fermentables: [ferm("pale-ale-2row", 8.6), ferm("cebada-tostada", 0.6), ferm("chocolate-malt", 0.5), ferm("caraaroma-c120", 0.5), ferm("panela-antioquena", 0.7)],
    lupulos: [lup("magnum", 80, 60, "hervor")],
  });
  const m = calcularTodo(fuerte).metricas;
  const ref = hall(m.og, m.fg);
  cerca(m.abv, ref.abv, 0.06, "ABV"); // (OG−FG)·131.25 daba 11.8 contra Hall 12.07
  assert.ok(m.abv >= 12, `ABV ${m.abv}`);
  cerca(m.caloriasPor330Ml, ref.kcal, 4, "kcal");
});

test("recetas de ejemplo: valores de referencia para el port (sin cambios por los arreglos)", () => {
  const esperado: Record<string, [number, number, number, number, number, number, number]> = {
    // og, pre-hervor, fg, abv, ibu altura, ibu nivel del mar, srm
    "machete-tropical-ipa": [1.06, 1.055, 1.011, 6.4, 59.4, 67.4, 7.7], // con su whirlpool de 20 min
    "socavon-nocturno-stout": [1.053, 1.049, 1.014, 5.1, 29.6, 38.5, 30.9],
    "bruma-santa-elena-hazy": [1.054, 1.048, 1.012, 5.5, 36.7, 38.4, 4.1], // con su whirlpool de 25 min
    "rubia-aburra-lager": [1.048, 1.043, 1.008, 5.2, 31.8, 37.9, 3.8],
  };
  for (const r of RECETAS_EJEMPLO) {
    const m = calcularTodo(r).metricas;
    assert.deepEqual([m.og, m.densidadPreHervor, m.fg, m.abv, m.ibuRealAltura, m.ibuNivelMar, m.srm], esperado[r.id], r.id);
  }
});

test("Rescate pre-hervor: la OG sin corregir usa el volumen medido y no escala la panela", () => {
  const r = paleBase([ferm("pale-ale-2row", 5), ferm("panela-antioquena", 1)]);
  const { agua, metricas } = calcularTodo(r);
  const plan = agua.volumenPreHervorLitros;
  const post = agua.volumenEnOllaPostHervorLitros;
  // Mismo volumen del plan, 90 % del extracto del grano
  const lectura = 1 + (metricas.densidadPreHervor - 1) * 0.9;
  const res = calcularRescateDensidadPreHervor(lectura, metricas.densidadPreHervor, plan, r.tasaEvaporacionBaseLh, metricas.og, plan, post);
  const guGrano = ((metricas.densidadPreHervor - 1) * 1000 * plan) / post;
  const guPanela = (metricas.og - 1) * 1000 - guGrano;
  assert.ok(guPanela > 5, `la panela aporta ${guPanela} GU`);
  cerca(res.ogEstimadaSinCorregir, 1 + (guGrano * 0.9 + guPanela) / 1000, 0.0011, "OG sin corregir");
  // Antes se escalaba toda la OG (también la panela) y salía más baja
  const antes = calcularRescateDensidadPreHervor(lectura, metricas.densidadPreHervor, plan, r.tasaEvaporacionBaseLh, metricas.og, plan);
  assert.ok(res.ogEstimadaSinCorregir > antes.ogEstimadaSinCorregir);
  // Con 3 L de menos el mismo hervor concentra más: la OG sin corregir sube
  const menos = calcularRescateDensidadPreHervor(lectura, metricas.densidadPreHervor, plan - 3, r.tasaEvaporacionBaseLh, metricas.og, plan, post);
  assert.ok(menos.ogEstimadaSinCorregir > res.ogEstimadaSinCorregir, "menos litros con la misma evaporación concentran más");
});

test("Rescate de temperatura: BIAB no habla de lavado y la masa del macerador cuenta", () => {
  const conLavado = calcularRescateTemperaturaMaceracion(63, 66, 5, 15, 95, 20, false, 2, false);
  const biab = calcularRescateTemperaturaMaceracion(63, 66, 5, 15, 95, 20, false, 2, true);
  assert.match(conLavado.instruccion, /lavado/);
  assert.doesNotMatch(biab.instruccion, /lavado/);
  assert.doesNotMatch(calcularRescateTemperaturaMaceracion(70, 66, 5, 15, 95, 20, false, 2, true).instruccion, /Resta ese volumen del agua de lavado/);
  const sinMasa = calcularRescateTemperaturaMaceracion(63, 66, 5, 15, 95, 20, false, 0, false);
  assert.ok(conLavado.litrosAguaHirviendoLocal > sinMasa.litrosAguaHirviendoLocal);
});
