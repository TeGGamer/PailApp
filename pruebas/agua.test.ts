/**
 * Pruebas de regresión del área agua (auditoría agua-ph.md, hallazgos A1–A20, y U13 de uso-movil.md).
 * Correr con: npx tsx --test pruebas/agua.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACIDOS_CONCENTRADOS,
  ACIDOS,
  acidezDelGrano,
  convertirDosisAcido,
  corregirPhMedido,
  estimarPhEmpaste,
  meqDeAcido,
  meqParaAcidificarAgua,
  obtenerAcido,
  phA25C,
  type EntradaCorrectorPh,
  type IdAcido,
} from "../lib/brewing/ph";
import {
  aportesSales,
  autocalcularSalesParaObjetivo,
  calcularQuimicaAgua,
  migrarSalesAgua,
  type EntradaQuimicaAgua,
} from "../lib/brewing/agua";
import { calcularFisicaAltitud, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import { aguaObjetivoDe, aguaOrigenDe } from "../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { PERFILES_AGUA_OBJETIVO, PERFILES_AGUA_ORIGEN } from "../lib/brewing/zonas-colombia";
import type { ItemFermentableReceta, PerfilIonicoAgua } from "../lib/brewing/types";
import { normalizarEstadoCorrector } from "../components/bitacora/corrector-ph";

const cerca = (real: number, esperado: number, tolerancia: number, nombre: string) =>
  assert.ok(Math.abs(real - esperado) <= tolerancia, `${nombre}: ${real} (esperado ${esperado} ± ${tolerancia})`);

function entradaDe(idReceta: string, acidoId: IdAcido): Omit<EntradaQuimicaAgua, "sales"> {
  const receta = RECETAS_EJEMPLO.find((r) => r.id === idReceta)!;
  const agua = calcularTermodinamicaYAgua(receta, calcularFisicaAltitud(receta));
  return {
    origen: aguaOrigenDe(receta),
    acidoId,
    aguaTotalLitros: agua.aguaTotalLitros,
    aguaEmpasteLitros: agua.aguaEmpasteLitros,
    fermentables: receta.fermentables,
  };
}
const objetivoDe = (idReceta: string) => aguaObjetivoDe(RECETAS_EJEMPLO.find((r) => r.id === idReceta)!);

/** pH al que queda un agua con cierta dosis de ácido (raíz de alcalinidad neutralizada = protones del ácido). */
function phDeAguaConAcido(litros: number, alcPpm: number, ph0: number, acidoId: IdAcido, cantidad: number) {
  const acido = obtenerAcido(acidoId);
  let bajo = 1;
  let alto = ph0;
  for (let i = 0; i < 60; i++) {
    const m = (bajo + alto) / 2;
    if (meqParaAcidificarAgua(litros, alcPpm, ph0, m) > meqDeAcido(acido, cantidad, m)) bajo = m;
    else alto = m;
  }
  return (bajo + alto) / 2;
}

const pils = (kg: number): ItemFermentableReceta[] => [
  { id: "p", insumoId: "pilsner-alemana", nombre: "Pils", categoria: "base", kg, ppg: 37, lovibond: 1.8, costoKgCop: 0 },
];
const agua = (hco3: number, ph = 7.8): PerfilIonicoAgua => ({
  id: "x", nombre: "x", descripcion: "", ca: 20, mg: 5, na: 10, so4: 15, cl: 10, hco3, phBase: ph,
});
const RUBIA = "rubia-aburra-lager";
const SOCAVON = "socavon-nocturno-stout";

// ───────────── A1 · ácido del empaste y del lavado por separado ─────────────

test("A1: Rubia con láctico 88 %: ~13.7 ml al empaste y ~2 ml al lavado; el lavado no baja de 5.4", () => {
  const e = entradaDe(RUBIA, "lactico-88");
  const sales = autocalcularSalesParaObjetivo(objetivoDe(RUBIA), e);
  const q = calcularQuimicaAgua({ ...e, sales });
  cerca(q.empaste.acido, 13.7, 0.5, "ml al empaste");
  cerca(q.lavado.acido, 2.0, 0.3, "ml al lavado");
  cerca(q.phMaceracionEstimado, 5.3, 0.03, "pH del empaste");
  const phLavado = phDeAguaConAcido(q.lavado.litros, q.alcalinidadLavadoPpm, e.origen.phBase, "lactico-88", q.lavado.acido);
  assert.ok(phLavado >= 5.4, `pH del lavado tratado ${phLavado.toFixed(2)} (antes 3.33)`);
  cerca(phLavado, 5.6, 0.02, "pH del lavado");
});

test("A1: con fosfórico 85 % el lavado tampoco se pasa (antes quedaba en 2.55)", () => {
  const e = entradaDe(RUBIA, "fosforico-85");
  const q = calcularQuimicaAgua({ ...e, sales: autocalcularSalesParaObjetivo(objetivoDe(RUBIA), e) });
  const phLavado = phDeAguaConAcido(q.lavado.litros, q.alcalinidadLavadoPpm, e.origen.phBase, "fosforico-85", q.lavado.acido);
  assert.ok(phLavado >= 5.4, `pH del lavado ${phLavado.toFixed(2)}`);
});

test("A1: el ácido del empaste depende de los kilos de grano (antes 4 y 8 kg daban lo mismo)", () => {
  const pilsner = PERFILES_AGUA_OBJETIVO.find((p) => p.id === "lager-pils")!;
  const dosis = [4, 8].map((kg) => {
    const e = { origen: agua(200), acidoId: "lactico-88" as const, aguaTotalLitros: 70, aguaEmpasteLitros: kg * 4, fermentables: pils(kg) };
    return autocalcularSalesParaObjetivo(pilsner, e).acidoMl;
  });
  assert.ok(dosis[1] > dosis[0] * 1.5, `4 kg → ${dosis[0]} ml, 8 kg → ${dosis[1]} ml`);
});

test("A1: el ácido del lavado coincide con el corrector para la misma agua", () => {
  const e = entradaDe(RUBIA, "lactico-88");
  const q = calcularQuimicaAgua({ ...e, sales: autocalcularSalesParaObjetivo(objetivoDe(RUBIA), e) });
  const r = corregirPhMedido({
    contexto: "agua", phMedido: e.origen.phBase, phObjetivo: 5.6, tempMuestraC: 22, acidoId: "lactico-88",
    kgGrano: 0, tamponKgPh: 38, litros: q.lavado.litros, platoMosto: 12, alcalinidadPpmCaCO3: q.alcalinidadLavadoPpm,
  });
  cerca(q.lavado.acido, r.cantidad, 0.01, "ml al lavado");
});

test("A1/A6: sales de sabor proporcionales; bicarbonato todo al empaste (Socavón)", () => {
  const e = entradaDe(SOCAVON, "lactico-88");
  const sales = autocalcularSalesParaObjetivo(objetivoDe(SOCAVON), e);
  assert.ok(sales.bicarbonatoNaHCO3 > 0, "la stout pide bicarbonato");
  const q = calcularQuimicaAgua({ ...e, sales });
  assert.equal(q.lavado.bicarbonatoNaHCO3, 0);
  assert.equal(q.empaste.bicarbonatoNaHCO3, sales.bicarbonatoNaHCO3);
  cerca(q.empaste.yesoCaSO4 / q.empaste.litros, q.lavado.yesoCaSO4 / q.lavado.litros, 1e-9, "g/L de yeso");
  cerca(q.empaste.yesoCaSO4 + q.lavado.yesoCaSO4, sales.yesoCaSO4, 1e-9, "yeso total");
  // ~2.96 g de los 5.8 g de antes llegaban al empaste: ahora se pesan solo esos
  cerca(sales.bicarbonatoNaHCO3, 3.0, 0.3, "g de bicarbonato");
  cerca(q.phMaceracionEstimado, 5.45, 0.03, "pH");
});

test("A1: dosis fijadas con el esquema viejo se migran sin cambiar el pH del empaste", () => {
  const e = entradaDe(RUBIA, "lactico-88");
  // Sugeridas de la versión anterior: 31.1 ml en total, repartidos 44/56
  const viejas = { yesoCaSO4: 5.2, cloruroCaCl2: 5.9, epsomMgSO4: 2.2, bicarbonatoNaHCO3: 0, acidoMl: 31.1 };
  const f = e.aguaEmpasteLitros / e.aguaTotalLitros;
  const migradas = migrarSalesAgua(viejas, undefined, f);
  cerca(migradas.acidoMl, 31.1 * f, 1e-9, "ml al empaste");
  cerca(calcularQuimicaAgua({ ...e, sales: migradas }).phMaceracionEstimado, 5.3, 0.03, "pH");
  assert.deepEqual(migrarSalesAgua(viejas, 2, f), viejas);
});

// ───────────── A2 · pH del empaste por bisección ─────────────

test("A2: más ácido nunca sube el pH; dosis enormes dan la raíz real", () => {
  const e = entradaDe(RUBIA, "lactico-88");
  const base = autocalcularSalesParaObjetivo(objetivoDe(RUBIA), e);
  const ph = (ml: number) => calcularQuimicaAgua({ ...e, sales: { ...base, acidoMl: ml } }).phMaceracionEstimado;
  let anterior = Infinity;
  for (let ml = 0; ml <= 400; ml += 5) {
    const p = ph(ml);
    assert.ok(p <= anterior + 1e-9, `${ml} ml → ${p} sube`);
    anterior = p;
  }
  // Raíces del mismo modelo, todo en el empaste (antes 200 ml daba 5.19 en verde y 300 ml "añade ácido")
  assert.ok(ph(200) < 4.3, `200 ml → ${ph(200)}`);
  assert.ok(ph(300) < ph(200), "300 ml baja más que 200 ml");
  const q = calcularQuimicaAgua({ ...e, sales: { ...base, acidoMl: 200 } });
  assert.equal(q.alertaPh, "muy-bajo");
});

test("A2: sin oscilación en macerados chicos (0.5 kg con 5 ml)", () => {
  const acidez = acidezDelGrano(pils(0.5));
  const acido = obtenerAcido("lactico-88");
  const ph = estimarPhEmpaste({ acidez, alcalinidadResidualPpm: 20, litrosEmpaste: 1.5, acido, cantidadAcidoEmpaste: 5 });
  const residuo = ph - acidez.phDI - ((20 / 50) * 1.5 - meqDeAcido(acido, 5, ph)) / acidez.tamponTotalMeqPh;
  assert.ok(Math.abs(residuo) < 1e-9, `residuo ${residuo}`);
});

// ───────────── A3 · sin topes fijos en las sugeridas ─────────────

test("A3: con fosfórico 10 % las sugeridas sí llegan a la meta", () => {
  for (const id of [RUBIA, "machete-tropical-ipa"]) {
    const e = entradaDe(id, "fosforico-10");
    const objetivo = objetivoDe(id);
    const sales = autocalcularSalesParaObjetivo(objetivo, e);
    const q = calcularQuimicaAgua({ ...e, sales, phObjetivo: objetivo.phBase });
    cerca(q.phMaceracionEstimado, objetivo.phBase, 0.03, `${id} pH`);
    assert.equal(q.avisos.filter((a) => a.includes("no en")).length, 0);
  }
});

test("A3: agua dura (350 ppm de HCO₃) y cítrico: llega a la meta", () => {
  const pilsner = PERFILES_AGUA_OBJETIVO.find((p) => p.id === "lager-pils")!;
  for (const acidoId of ["fosforico-10", "citrico"] as const) {
    const e = { origen: agua(350), acidoId, aguaTotalLitros: 70, aguaEmpasteLitros: 24, fermentables: pils(6) };
    const q = calcularQuimicaAgua({ ...e, sales: autocalcularSalesParaObjetivo(pilsner, e) });
    cerca(q.phMaceracionEstimado, pilsner.phBase, 0.03, `${acidoId} pH`);
  }
});

// ───────────── A4 · cambiar de ácido por protones ─────────────

test("A4: láctico → cítrico (y fosfórico) deja el pH igual", () => {
  const e = entradaDe(RUBIA, "lactico-88");
  const sales = autocalcularSalesParaObjetivo(objetivoDe(RUBIA), e);
  const q = calcularQuimicaAgua({ ...e, sales });
  for (const a of ["citrico", "fosforico-85", "citrico-monohidrato"] as const) {
    const ml = convertirDosisAcido(obtenerAcido("lactico-88"), sales.acidoMl, obtenerAcido(a), q.phMaceracionEstimado);
    const q2 = calcularQuimicaAgua({ ...e, acidoId: a, sales: { ...sales, acidoMl: ml } });
    cerca(q2.phMaceracionEstimado, q.phMaceracionEstimado, 0.01, `${a} pH`);
  }
  // Por moles salían 70.6 g de cítrico para 31.1 ml (pH 5.02); por protones, ~0.52 g por ml de láctico
  const g = convertirDosisAcido(obtenerAcido("lactico-88"), 31.1, obtenerAcido("citrico"), 5.3);
  cerca(g, 36.8, 0.5, "g de cítrico");
});

// ───────────── A5 · estado guardado del corrector ─────────────

test("A5: estado guardado dañado no tumba el corrector", () => {
  for (const crudo of [
    { contexto: "xyz" },
    { phMedido: { empaste: "abc" } },
    { phMedido: null, phObjetivo: [1, 2], litros: "x", kgGrano: -3, tempMuestraC: Infinity },
    null,
    "texto",
    42,
  ]) {
    const s = normalizarEstadoCorrector(crudo);
    assert.ok(["empaste", "mosto", "agua"].includes(s.contexto));
    for (const c of ["empaste", "mosto", "agua"] as const) {
      assert.equal(typeof s.phMedido[c].toFixed(2), "string");
      assert.equal(typeof s.phObjetivo[c].toFixed(2), "string");
    }
    assert.ok(Number.isFinite(s.tempMuestraC));
    assert.ok(s.kgGrano === null || s.kgGrano >= 0);
  }
  const bueno = normalizarEstadoCorrector({ contexto: "mosto", phMedido: { mosto: 5.6 }, kgGrano: 4, recetaId: "r1" });
  assert.equal(bueno.contexto, "mosto");
  assert.equal(bueno.phMedido.mosto, 5.6);
  assert.equal(bueno.kgGrano, 4);
  assert.equal(bueno.recetaId, "r1");
});

// ───────────── A7 / A12 · rangos y estados del corrector ─────────────

const corrector = (p: Partial<EntradaCorrectorPh>) =>
  corregirPhMedido({
    contexto: "empaste", phMedido: 5.6, phObjetivo: 5.3, tempMuestraC: 22, acidoId: "lactico-88",
    kgGrano: 10, tamponKgPh: 38, litros: 40, platoMosto: 12, alcalinidadPpmCaCO3: 150, ...p,
  });

test("A7: pH absurdos piden revisar y no dan dosis", () => {
  for (const p of [
    { phMedido: 14 },
    { phMedido: 0, phObjetivo: 5.3 },
    { phObjetivo: 9 },
    { phMedido: 6.2, phObjetivo: 5.3 }, // salto de 0.9
    { contexto: "mosto" as const, phMedido: 5.2, phObjetivo: 4.0 }, // kettle sour
  ]) {
    const r = corrector(p);
    assert.equal(r.direccion, "revisar", JSON.stringify(p));
    assert.equal(r.cantidad, 0);
    assert.equal(r.bicarbonatoGramos, 0);
    assert.ok(r.mensaje && r.mensaje.length > 10);
  }
  assert.ok(corrector({ contexto: "mosto", phMedido: 5.2, phObjetivo: 4.0 }).mensaje!.includes("kettle sour"));
  // Los casos normales siguen dando dosis
  assert.equal(corrector({}).direccion, "bajar");
  assert.equal(corrector({ phMedido: 5.0 }).direccion, "subir");
});

test("A12: 0 kg / 0 L, agua ya ácida y agua de ósmosis tienen su propio estado", () => {
  assert.equal(corrector({ kgGrano: 0 }).direccion, "sin-datos");
  assert.equal(corrector({ contexto: "mosto", litros: 0 }).direccion, "sin-datos");
  const yaAcida = corrector({ contexto: "agua", phMedido: 5.0, phObjetivo: 5.6 });
  assert.equal(yaAcida.direccion, "en-rango");
  assert.ok(yaAcida.mensaje!.includes("no le eches ácido"));
  const ro = corrector({ contexto: "agua", phMedido: 7.0, phObjetivo: 5.6, alcalinidadPpmCaCO3: 3 });
  assert.equal(ro.direccion, "sin-alcalinidad");
  assert.equal(ro.cantidad, 0);
  // Valores dorados del corrector (sin cambios)
  cerca(corrector({ contexto: "agua", phMedido: 7.8, phObjetivo: 5.6, litros: 40 }).cantidad, 8.74, 0.05, "agua 40 L");
  cerca(corrector({ acidoId: "fosforico-85" }).cantidad, 7.71, 0.05, "empaste 10 kg");
});

// ───────────── A8 · cloruro de calcio dihidrato / anhidro ─────────────

test("A8: el anhidro aporta más por gramo y las sugeridas lo compensan", () => {
  cerca(aportesSales("dihidrato").cacl2.ca, 27.26, 0.01, "Ca dihidrato");
  cerca(aportesSales("dihidrato").cacl2.cl, 48.23, 0.02, "Cl dihidrato");
  cerca(aportesSales("anhidro").cacl2.ca, 34.31, 0.02, "Ca anhidro al 95 %");
  const e = entradaDe("bruma-santa-elena-hazy", "lactico-88");
  const obj = objetivoDe("bruma-santa-elena-hazy");
  const di = autocalcularSalesParaObjetivo(obj, e);
  const an = autocalcularSalesParaObjetivo(obj, { ...e, presentacionCaCl2: "anhidro" });
  cerca(an.cloruroCaCl2, (di.cloruroCaCl2 * (110.98 / 147.01)) / 0.95, 0.1, "g de anhidro");
  const qDi = calcularQuimicaAgua({ ...e, sales: di });
  const qAn = calcularQuimicaAgua({ ...e, presentacionCaCl2: "anhidro", sales: an });
  cerca(qAn.perfilResultante.cl, qDi.perfilResultante.cl, 1, "Cl igual");
});

// ───────────── A9 · tostadas contra datos publicados ─────────────

test("A9: grist oscuro contra los mini-macerados de Palmer (BYO Water Bootcamp 2023)", () => {
  const malta = (insumoId: string, categoria: ItemFermentableReceta["categoria"], kg: number, lovibond: number): ItemFermentableReceta => ({
    id: insumoId, insumoId, nombre: insumoId, categoria, kg, ppg: 35, lovibond, costoKgCop: 0,
  });
  const base = [malta("pale", "base", 1, 3)];
  const oscuro = [malta("pale", "base", 0.8, 3), malta("c60", "caramelo", 0.1, 60), malta("tostada", "tostada", 0.1, 400)];
  const ph = (f: ItemFermentableReceta[], ra: number) =>
    estimarPhEmpaste({ acidez: acidezDelGrano(f), alcalinidadResidualPpm: ra, litrosEmpaste: 4, acido: obtenerAcido("lactico-88"), cantidadAcidoEmpaste: 0 });
  // Medido: base + 10 % caramelo + 10 % tostada con RA −70 a 4 L/kg → 5.3
  cerca(ph(oscuro, -70), 5.3, 0.1, "oscuro RA −70");
  // Medido: el oscuro queda 0.2–0.4 por debajo de la base sola con la misma agua
  for (const ra of [-70, 5, 80]) {
    const caida = ph(base, ra) - ph(oscuro, ra);
    assert.ok(caida >= 0.2 && caida <= 0.45, `RA ${ra}: caída ${caida.toFixed(2)}`);
  }
  // Troester (citado en BYO): el color de tostadas no baja el empaste de ~5.1 en agua destilada
  const tostadas15 = [malta("pale", "base", 0.75, 3), malta("avena", "adjunto", 0.1, 1.5), malta("tostada", "tostada", 0.15, 480)];
  assert.ok(ph(tostadas15, 0) > 5.1);
});

// ───────────── A10 · calcio de las sugeridas y avisos de iones ─────────────

test("A10: con agua de ósmosis las sugeridas dejan el calcio en 50 ppm o más", () => {
  const ro = PERFILES_AGUA_ORIGEN.find((p) => p.id === "osmosis-inversa")!;
  for (const objetivo of PERFILES_AGUA_OBJETIVO) {
    const e = { origen: ro, acidoId: "lactico-88" as const, aguaTotalLitros: 40, aguaEmpasteLitros: 18, fermentables: pils(6) };
    const q = calcularQuimicaAgua({ ...e, sales: autocalcularSalesParaObjetivo(objetivo, e) });
    assert.ok(q.perfilResultante.ca >= 49.9, `${objetivo.id}: Ca ${q.perfilResultante.ca.toFixed(1)}`);
    assert.equal(q.avisos.filter((a) => a.startsWith("Calcio bajo")).length, 0);
  }
});

test("A10: avisos de iones fuera de rango y de láctico alto", () => {
  const e = { origen: agua(42, 7.2), acidoId: "lactico-88" as const, aguaTotalLitros: 40, aguaEmpasteLitros: 18, fermentables: pils(6) };
  const q = calcularQuimicaAgua({
    ...e,
    sales: { yesoCaSO4: 30, cloruroCaCl2: 25, epsomMgSO4: 18, bicarbonatoNaHCO3: 16, acidoMl: 25 },
  });
  for (const ion of ["Magnesio alto", "Sodio alto", "Sulfato alto", "Cloruro alto", "El ácido láctico"]) {
    assert.ok(q.avisos.some((a) => a.startsWith(ion)), `falta aviso: ${ion}`);
  }
  const blanda = calcularQuimicaAgua({ ...e, sales: { yesoCaSO4: 0, cloruroCaCl2: 0, epsomMgSO4: 0, bicarbonatoNaHCO3: 0, acidoMl: 0 } });
  assert.ok(blanda.avisos.some((a) => a.startsWith("Calcio bajo")));
});

// ───────────── A11 / A13 / A15 · bajos ─────────────

test("A11: corrección por temperatura continua desde 25 °C", () => {
  cerca(phA25C(5.0, 29, "empaste"), 5.022, 0.0005, "29 °C");
  assert.ok(Math.abs(phA25C(5.0, 30.1, "empaste") - phA25C(5.0, 29.9, "empaste")) < 0.002, "sin salto en 30 °C");
  cerca(phA25C(5.0, 65, "empaste"), 5.22, 0.0005, "65 °C");
  assert.equal(phA25C(7.0, 65, "agua"), 7.0);
});

test("A13: la alerta de pH coincide con el rango sano 5.2–5.6 del texto", () => {
  const e = entradaDe(RUBIA, "lactico-88");
  const base = autocalcularSalesParaObjetivo(objetivoDe(RUBIA), e);
  const conPh = (meta: number) => {
    let bajo = 0;
    let alto = 100;
    for (let i = 0; i < 60; i++) {
      const m = (bajo + alto) / 2;
      if (calcularQuimicaAgua({ ...e, sales: { ...base, acidoMl: m } }).phMaceracionEstimado > meta) bajo = m;
      else alto = m;
    }
    return calcularQuimicaAgua({ ...e, sales: { ...base, acidoMl: alto } });
  };
  assert.equal(conPh(5.15).alertaPh, "bajo");
  assert.equal(conPh(5.25).alertaPh, null);
  assert.equal(conPh(4.7).alertaPh, "muy-bajo");
  const sinAcido = calcularQuimicaAgua({ ...e, sales: { ...base, acidoMl: 0 } });
  assert.ok(sinAcido.phMaceracionEstimado > 5.6);
  assert.equal(sinAcido.alertaPh, "alto");
});

test("A15: cítrico anhidro y monohidrato", () => {
  cerca(obtenerAcido("citrico").mmolPorUnidad, 1000 / 192.12, 1e-9, "anhidro");
  cerca(obtenerAcido("citrico-monohidrato").mmolPorUnidad, 1000 / 210.14, 1e-9, "monohidrato");
});

test("A12: sin grano ni agua de empaste el cálculo no se cae y lo dice", () => {
  const q = calcularQuimicaAgua({
    origen: agua(42), acidoId: "lactico-88", aguaTotalLitros: 0, aguaEmpasteLitros: 0, fermentables: [],
    sales: { yesoCaSO4: 1, cloruroCaCl2: 1, epsomMgSO4: 0, bicarbonatoNaHCO3: 1, acidoMl: 1 },
  });
  assert.equal(q.sinGrano, true);
  assert.equal(q.alertaPh, null);
  assert.ok(Number.isFinite(q.phMaceracionEstimado));
});

test("Láctico 80 % también pide guantes y gafas (antes solo el 88 % y los fosfóricos fuertes)", () => {
  assert.ok(ACIDOS_CONCENTRADOS.has("lactico-80"));
  for (const a of ACIDOS) {
    const m = /(\d+) %/.exec(a.nombre);
    const fuerte = a.unidad === "ml" && m !== null && Number(m[1]) >= 75;
    assert.equal(ACIDOS_CONCENTRADOS.has(a.id), fuerte, a.id);
  }
});
