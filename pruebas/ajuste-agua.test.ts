/**
 * Lote 4 del paso global: agua objetivo (aguas famosas), vista lado a lado, dilución con ósmosis
 * (la app la propone, el cervecero la acepta) y «punto dulce» de sales.
 * Correr con: npx tsx --test pruebas/ajuste-agua.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { autocalcularSalesParaObjetivo, calcularQuimicaAgua } from "../lib/brewing/agua";
import {
  AGUA_OSMOSIS,
  aguaDeLoteDe,
  avisoProporcion,
  CALCIO_MAXIMO_PPM,
  fmtProporcion,
  mezclarConOsmosis,
  metaPuntoDulce,
  pctOsmosisValido,
  sugerirDilucion,
} from "../lib/brewing/ajuste-agua";
import { aguaObjetivoDe, perfilAguaDelEstilo } from "../lib/brewing/ajustes-planta";
import { AGUAS_FAMOSAS, esAguaFamosa } from "../lib/brewing/aguas-famosas";
import { calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua } from "../lib/brewing/calculos";
import { normalizarReceta } from "../lib/brewing/normalizar";
import { litrosDeMezcla, quimicaDeReceta } from "../lib/brewing/quimica-receta";
import { crearRecetaNueva } from "../lib/brewing/receta-nueva";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { PerfilIonicoAgua, RecetaCervecera } from "../lib/brewing/types";
import { PERFILES_AGUA_OBJETIVO, PERFILES_AGUA_ORIGEN } from "../lib/brewing/zonas-colombia";
import { AguaObjetivo } from "../components/bitacora/agua-objetivo";
import { QuimicaAgua } from "../components/bitacora/quimica-agua";
import { RelojMacerado } from "../components/bitacora/reloj-macerado";
import { TuAgua } from "../components/bitacora/tu-agua";

const base = RECETAS_EJEMPLO[0];
const origen = (id: string) => PERFILES_AGUA_ORIGEN.find((p) => p.id === id)!;
const objetivo = (id: string) => [...PERFILES_AGUA_OBJETIVO, ...AGUAS_FAMOSAS].find((p) => p.id === id)!;
const EPM = origen("epm-medellin");
const NO_SE = origen("no-se");
const DURA: PerfilIonicoAgua = { id: "mia-dura", nombre: "Dura", descripcion: "", ca: 120, mg: 30, na: 40, so4: 250, cl: 60, hco3: 300, phBase: 7.6 };

function modulo(r: RecetaCervecera) {
  const fisica = calcularFisicaAltitud(r);
  const agua = calcularTermodinamicaYAgua(r, fisica);
  const metricas = calcularMetricasReceta(r, fisica, agua);
  return { receta: r, fisica, agua, metricas, alCambiarReceta: () => {} };
}
/** Iones que dejan las sugeridas con la meta del punto dulce. */
function queda(agua: PerfilIonicoAgua, obj: PerfilIonicoAgua) {
  const { meta } = metaPuntoDulce({ objetivo: obj, agua });
  const e = { origen: agua, acidoId: "lactico-88" as const, aguaTotalLitros: 30, aguaEmpasteLitros: 15, fermentables: base.fermentables };
  return calcularQuimicaAgua({ ...e, sales: autocalcularSalesParaObjetivo(meta, e) });
}
const conAgua = (agua: PerfilIonicoAgua, planta: RecetaCervecera["planta"] = {}): RecetaCervecera => ({
  ...base,
  zonaId: "manual",
  planta: { perfilOrigenId: "propia", aguaPropia: agua, ...planta },
});

test("aguas famosas: las 8 del PLAN con los valores de Palmer (How to Brew, vía BJCP) y la nota de aproximadas", () => {
  assert.deepEqual(
    AGUAS_FAMOSAS.map((a) => a.nombre),
    ["Pilsen (Plzeň)", "Múnich", "Dortmund", "Viena", "Burton-on-Trent", "Dublín", "Londres", "Edimburgo"]
  );
  for (const a of AGUAS_FAMOSAS) {
    assert.ok(esAguaFamosa(a.id), a.id);
    assert.match(a.descripcion, /aproximada/, a.id);
  }
  const burton = objetivo("famosa-burton");
  assert.deepEqual([burton.ca, burton.mg, burton.na, burton.so4, burton.cl, burton.hco3], [352, 24, 44, 820, 16, 320]);
  assert.match(burton.descripcion, /Varía mucho según la fuente/);
  assert.equal(objetivo("famosa-pilsen").ca, 10);
});

test("aguaObjetivoDe: un agua famosa llega con el pH del macerado del estilo; lo demás no cambia", () => {
  const stout: RecetaCervecera = { ...base, estiloId: "irish-stout", planta: { perfilObjetivoId: "famosa-pilsen" } };
  assert.equal(aguaObjetivoDe(stout).id, "famosa-pilsen");
  assert.equal(aguaObjetivoDe(stout).phBase, perfilAguaDelEstilo(stout).phBase);
  assert.equal(aguaObjetivoDe({ ...base, planta: {} }).id, perfilAguaDelEstilo(base).id);
  assert.equal(aguaObjetivoDe({ ...base, planta: { perfilObjetivoId: "stout-oscura" } }).id, "stout-oscura");
  assert.equal(aguaObjetivoDe({ ...base, planta: { perfilObjetivoId: "nada" } }).id, PERFILES_AGUA_OBJETIVO[0].id);
});

test("mezclarConOsmosis: 0 % es tu agua; 50 % la deja a mitad de camino; 100 % es ósmosis", () => {
  assert.equal(mezclarConOsmosis(DURA, 0), DURA);
  const mitad = mezclarConOsmosis(DURA, 50);
  assert.equal(mitad.ca, (DURA.ca + AGUA_OSMOSIS.ca) / 2);
  assert.equal(mitad.so4, (DURA.so4 + AGUA_OSMOSIS.so4) / 2);
  assert.equal(mitad.phBase, DURA.phBase);
  assert.equal(mitad.nombre, "Dura + 50 % de ósmosis");
  const todo = mezclarConOsmosis(DURA, 100);
  assert.deepEqual([todo.ca, todo.hco3, todo.phBase], [AGUA_OSMOSIS.ca, AGUA_OSMOSIS.hco3, AGUA_OSMOSIS.phBase]);
  assert.equal(pctOsmosisValido(180), 100);
  assert.equal(pctOsmosisValido(-3), 0);
  assert.equal(pctOsmosisValido("40"), 0);
  assert.equal(pctOsmosisValido(37.6), 38);
});

test("punto dulce: con las aguas de Colombia los perfiles por estilo no cambian (mismas sugeridas)", () => {
  for (const id of ["epm-medellin", "oriente-antioqueno", "santa-elena-manantial", "eaab-bogota"]) {
    for (const obj of PERFILES_AGUA_OBJETIVO) {
      const { meta, recortes } = metaPuntoDulce({ objetivo: obj, agua: origen(id) });
      assert.deepEqual(recortes, [], `${id} → ${obj.id}`);
      assert.deepEqual([meta.ca, meta.mg, meta.na, meta.so4, meta.cl, meta.phBase], [obj.ca, obj.mg, obj.na, obj.so4, obj.cl, obj.phBase]);
    }
  }
});

test("punto dulce: Burton se queda en los máximos sanos sin perder su proporción", () => {
  const burton = objetivo("famosa-burton");
  const { meta, recortes } = metaPuntoDulce({ objetivo: burton, agua: EPM });
  assert.equal(meta.so4, 350);
  assert.ok(Math.abs(meta.so4 / meta.cl - burton.so4 / burton.cl) < 1, "misma proporción");
  assert.ok(recortes.some((r) => r.ion === "so4" && r.motivo === "maximo"));
  assert.ok(recortes.some((r) => r.ion === "cl" && r.motivo === "proporcion"));
  assert.ok(recortes.some((r) => r.ion === "ca" && r.motivo === "rango" && r.queda === 150));
  const q = queda(EPM, burton);
  assert.ok(q.perfilResultante.so4 <= 351, String(q.perfilResultante.so4));
  assert.ok(q.perfilResultante.ca <= CALCIO_MAXIMO_PPM + 0.5, String(q.perfilResultante.ca));
});

test("punto dulce: el calcio no pasa de 150 ni baja de 50, y sulfato y cloruro se mueven juntos", () => {
  // «No sé» + West Coast: sin el tope, las sales dejaban ~158 de calcio
  const wc = objetivo("ipa-west-coast");
  const q = queda(NO_SE, wc);
  assert.ok(q.perfilResultante.ca <= CALCIO_MAXIMO_PPM + 0.5, String(q.perfilResultante.ca));
  assert.ok(metaPuntoDulce({ objetivo: wc, agua: NO_SE }).recortes.every((r) => r.motivo === "calcio"));
  // Pilsen con agua blanda: el calcio llega a 50 con sulfato y cloruro 1:1 (antes el cloruro se disparaba)
  const pilsen = objetivo("famosa-pilsen");
  const p = queda(EPM, pilsen);
  assert.ok(p.perfilResultante.ca >= 50, String(p.perfilResultante.ca));
  const r = p.perfilResultante.so4 / p.perfilResultante.cl;
  assert.ok(r > 0.8 && r < 1.25, `SO4:Cl ${r.toFixed(2)}`);
  // Tu agua ya pasa de 150 de calcio: no se echan sales de calcio
  const calcica = { ...DURA, ca: 210 };
  const rc = metaPuntoDulce({ objetivo: objetivo("neipa-hazy"), agua: calcica });
  assert.ok(rc.recortes.some((x) => x.motivo === "calcio-agua"));
  const s = autocalcularSalesParaObjetivo(rc.meta, { origen: calcica, acidoId: "lactico-88", aguaTotalLitros: 30, aguaEmpasteLitros: 15, fermentables: [] });
  assert.equal(s.yesoCaSO4 + s.cloruroCaCl2, 0);
});

test("dilución: la propone para lo que las sales no bajan; con agua blanda no hace falta", () => {
  const hazy = objetivo("neipa-hazy");
  const d = sugerirDilucion({ agua: DURA, objetivo: hazy });
  assert.equal(d.ion, "so4");
  assert.equal(d.pct, 70);
  // Con lo sugerido, el sulfato baja hasta lo que pide el objetivo
  assert.ok(mezclarConOsmosis(DURA, d.pct).so4 <= hazy.so4 + 1);
  for (const obj of [...PERFILES_AGUA_OBJETIVO, ...AGUAS_FAMOSAS]) {
    assert.equal(sugerirDilucion({ agua: EPM, objetivo: obj }).pct, 0, obj.id);
  }
  // Calcio por encima de 150: se diluye hasta 150
  const calcica = sugerirDilucion({ agua: { ...EPM, ca: 220 }, objetivo: objetivo("lager-pils") });
  assert.equal(calcica.ion, "ca");
  assert.equal(calcica.pct, 35);
  // Un poco de cloruro junto a 350 de sulfato no obliga a diluir (Burton con «No sé»)
  assert.equal(sugerirDilucion({ agua: NO_SE, objetivo: objetivo("famosa-burton") }).pct, 0);
});

test("proporción sulfato/cloruro: con un agua famosa se respeta la suya y solo se avisa si se aleja del estilo", () => {
  const pale = perfilAguaDelEstilo(base);
  const aviso = avisoProporcion(objetivo("famosa-burton"), pale);
  assert.ok(aviso && aviso.objetivo > 40);
  assert.equal(avisoProporcion(objetivo("pale-balanceada"), pale), null, "los perfiles por estilo no avisan");
  assert.equal(avisoProporcion(objetivo("famosa-edimburgo"), pale), null, "Edimburgo ≈ 2.3:1 está cerca de 1.4:1");
  assert.equal(fmtProporcion(51.25), "51:1");
  assert.equal(fmtProporcion(0.5), "1:2");
  assert.equal(fmtProporcion(1.37), "1.4:1");
  assert.equal(fmtProporcion(null), "—");
});

test("receta con ósmosis: las sales se calculan con la mezcla y el día de olla dice cuánta preparar", () => {
  const sin = conAgua(DURA, { perfilObjetivoId: "neipa-hazy" });
  const con = conAgua(DURA, { perfilObjetivoId: "neipa-hazy", osmosisPct: 70 });
  assert.equal(aguaDeLoteDe(con).so4, mezclarConOsmosis(DURA, 70).so4);
  const qSin = quimicaDeReceta(sin, modulo(sin).agua);
  const qCon = quimicaDeReceta(con, modulo(con).agua);
  assert.equal(qSin.dilucion.pct, 70);
  assert.equal(qCon.osmosisPct, 70);
  assert.ok(qCon.sales.acidoMl < qSin.sales.acidoMl, "menos alcalinidad, menos ácido");
  assert.ok(Math.abs(qCon.quimica.perfilResultante.so4 - 85) < 5, String(qCon.quimica.perfilResultante.so4));
  assert.deepEqual(litrosDeMezcla(20, 70), { tuya: 6, osmosis: 14 });
});

test("la ósmosis se normaliza (0–100, entera) y no pasa a una receta nueva", () => {
  const { receta, avisos } = normalizarReceta({ ...base, planta: { osmosisPct: 180 } });
  assert.equal(receta?.planta?.osmosisPct, 100);
  assert.ok(avisos.some((a) => a.includes("el % de ósmosis")));
  assert.equal(normalizarReceta({ ...base, planta: { osmosisPct: 42.4 } }).receta?.planta?.osmosisPct, 42);
  const nueva = crearRecetaNueva({ ...base, planta: { ...base.planta, osmosisPct: 60 } }, { id: "n" });
  assert.equal(nueva.planta?.osmosisPct, undefined);
});

test("interfaz: «Agua objetivo» compara lado a lado, propone la ósmosis y explica el punto dulce", () => {
  const r = conAgua(DURA, { perfilObjetivoId: "neipa-hazy" });
  const html = renderToStaticMarkup(h(AguaObjetivo, { ...modulo(r), modo: "pro" }));
  assert.match(html, /<optgroup label="Aguas famosas \(históricas\)">/);
  assert.match(html, /Burton-on-Trent/);
  assert.match(html, /<th scope="col">Tu agua<\/th><th scope="col">Objetivo<\/th><th scope="col">Diferencia<\/th><th scope="col">Queda<\/th>/);
  // Sulfato: 250 en tu agua, 85 en el objetivo → −165 marcado para bajar
  assert.match(html, /<tr data-ion="so4">.*?<td>250<\/td><td>85<\/td><td data-bajar="true">−165<\/td>/);
  assert.match(html, /Usar 70 %/);
  assert.match(html, /¿Qué es el punto dulce\?/);
  // Con la ósmosis puesta: litros de la mezcla y botón para quitarla
  const con = conAgua(DURA, { perfilObjetivoId: "neipa-hazy", osmosisPct: 70 });
  const html2 = renderToStaticMarkup(h(AguaObjetivo, { ...modulo(con), modo: "pro" }));
  assert.match(html2, /L de tu agua \+ [\d.]+ L de ósmosis = /);
  assert.match(html2, /Quitar la ósmosis/);
  assert.ok(!html2.includes("Usar 70 %"));
  // Agua famosa: fuente, pH del estilo y aviso de proporción
  const burton = renderToStaticMarkup(h(AguaObjetivo, { ...modulo({ ...base, planta: { perfilObjetivoId: "famosa-burton" } }), modo: "pro" }));
  assert.match(burton, /Fuente: John Palmer \(How to Brew\)/);
  assert.match(burton, /data-aviso-proporcion/);
  assert.match(burton, /Sulfato: el objetivo pide 820; se busca 350, el máximo sano\./);
});

test("interfaz: Sales y ácido, el día de olla y Tu agua dicen la mezcla de ósmosis", () => {
  const con = conAgua(DURA, { perfilObjetivoId: "neipa-hazy", osmosisPct: 70 });
  const m = modulo(con);
  const sales = renderToStaticMarkup(h(QuimicaAgua, { ...m, modo: "pro" }));
  assert.match(sales, /data-mezcla-agua/);
  assert.ok(!sales.includes("Perfil que buscas"), "el selector pasó a «Agua objetivo»");
  const olla = renderToStaticMarkup(h(RelojMacerado, { ...m, modo: "sencillo", alIrARescate: () => {} }));
  assert.match(olla, /Prepara el agua \([\d.]+ L\):/);
  assert.match(olla, /L de ósmosis o destilada \(70 %\)/);
  const tuya = renderToStaticMarkup(h(TuAgua, { receta: con, modo: "sencillo", alCambiarReceta: () => {} }));
  assert.match(tuya, /Esta receta la mezcla con 70 % de ósmosis/);
  // Sin ósmosis, nada de eso
  const sin = conAgua(DURA, {});
  assert.ok(!renderToStaticMarkup(h(RelojMacerado, { ...modulo(sin), modo: "sencillo", alIrARescate: () => {} })).includes("Prepara el agua"));
});
