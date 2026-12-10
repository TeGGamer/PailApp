/**
 * Lotes 5b, 5c y 5d de la propuesta (10-dic-2026): levaduras de Distrines, FG con lo que no
 * fermenta (lactosa, maltodextrina) y el calcio de los lotes chicos tras pesar las sales.
 * Correr con: npx tsx --test pruebas/levaduras-lactosa-calcio.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularTodoEnTs, esNoFermentable } from "../lib/brewing/calculos";
import { CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS } from "../lib/brewing/catalogo-insumos";
import { recetasDeBeerXml } from "../lib/brewing/beerxml";
import { autocalcularSalesParaObjetivo, CALCIO_MINIMO_PPM, calcularQuimicaAgua } from "../lib/brewing/agua";
import { PERFILES_AGUA_OBJETIVO, PERFILES_AGUA_ORIGEN } from "../lib/brewing/zonas-colombia";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { ItemFermentableReceta, RecetaCervecera } from "../lib/brewing/types";

// ───────── 5b · levaduras ─────────

/** Precio del sobre de 11,5 g en la lista de Distrines (10-dic-2026). */
const SOBRE_DISTRINES: Record<string, number> = {
  "s-04": 17000,
  "us-05": 17500,
  "k-97": 17500,
  "be-134": 19500,
  "be-256": 21500,
  "wb-06": 19500,
  "w-68": 19500,
  "bw-20": 19500,
  "s-33": 15500,
  "t-58": 15000,
  "s-189": 24000,
  "w-34-70": 24000,
  "s-23": 22000,
};

test("5b: las Fermentis de Distrines están con el precio de su sobre; la SH-45 al equivalente de su paquete de 500 g", () => {
  for (const [id, cop] of Object.entries(SOBRE_DISTRINES)) {
    const l = CATALOGO_LEVADURAS.find((x) => x.id === id);
    assert.ok(l, `${id} no está`);
    assert.equal(l.costoSobreCop, cop, id);
    assert.equal(l.laboratorio, "Fermentis", id);
  }
  // 600.000 los 500 g → 11,5 g
  assert.equal(CATALOGO_LEVADURAS.find((x) => x.id === "sh-45")?.costoSobreCop, (600000 / 500) * 11.5);
  assert.equal(new Set(CATALOGO_LEVADURAS.map((l) => l.id)).size, CATALOGO_LEVADURAS.length);
  for (const l of CATALOGO_LEVADURAS) {
    assert.ok(l.atenuacionPct >= 65 && l.atenuacionPct <= 95, `${l.id}: ${l.atenuacionPct}`);
    assert.ok(l.tempMinC < l.tempMaxC, l.id);
  }
});

test("5b: las lagers fermentan en frío y la BE-134 (diastaticus) es la que más atenúa", () => {
  for (const id of ["w-34-70", "s-189", "s-23", "sh-45"]) assert.ok(CATALOGO_LEVADURAS.find((l) => l.id === id)!.tempMaxC <= 18, id);
  const masSeca = [...CATALOGO_LEVADURAS].sort((a, b) => b.atenuacionPct - a.atenuacionPct)[0];
  assert.equal(masSeca.id, "be-134");
});

const xmlConLevadura = (nombre: string, productoId = "") => `<?xml version="1.0"?>
<RECIPES><RECIPE><NAME>Prueba</NAME><TYPE>All Grain</TYPE><BATCH_SIZE>20</BATCH_SIZE><BOIL_TIME>60</BOIL_TIME>
<FERMENTABLES><FERMENTABLE><NAME>Pilsner</NAME><TYPE>Grain</TYPE><AMOUNT>4</AMOUNT><YIELD>80</YIELD><COLOR>2</COLOR></FERMENTABLE></FERMENTABLES>
<YEASTS><YEAST><NAME>${nombre}</NAME><TYPE>Ale</TYPE><PRODUCT_ID>${productoId}</PRODUCT_ID></YEAST></YEASTS>
</RECIPE></RECIPES>`;

test("5b: BeerXML reconoce las levaduras nuevas por nombre o código", () => {
  const casos: [string, string, string][] = [
    ["SafAle K-97", "", "k-97"],
    ["German Ale / Kölsch", "WLP029", "k-97"],
    ["Weihenstephan Weizen", "3068", "w-68"],
    ["SafAle WB-06", "", "wb-06"],
    ["Belgian Witbier", "3944", "bw-20"],
    ["French Saison", "3711", "be-134"],
    ["SafLager S-23", "", "s-23"],
    ["SafLager W-34/70", "", "w-34-70"],
    ["Safale American", "US-05", "us-05"],
  ];
  for (const [nombre, codigo, id] of casos) {
    const [receta] = recetasDeBeerXml(xmlConLevadura(nombre, codigo)).recetas;
    assert.equal(receta.levaduraId, id, `${nombre} ${codigo}`);
  }
});

test("5b: una levadura que no está cae en la US-05, con aviso y el nombre original en las notas", () => {
  const { recetas, avisos } = recetasDeBeerXml(xmlConLevadura("Belgian Strong Ale", "1388"));
  assert.equal(recetas[0].levaduraId, "us-05");
  assert.ok(avisos.some((a) => /Belgian Strong Ale.*no está en el catálogo/.test(a)), avisos.join(" | "));
  assert.match(recetas[0].notasCervecero, /Levadura original: .*Belgian Strong Ale/);
});

// ───────── 5c · lo que no fermenta ─────────

const stout = RECETAS_EJEMPLO.find((r) => r.fermentables.some((f) => f.categoria === "tostada"))!;
/** `kgPor20L`: la dosis en un lote de 20 L, escalada al volumen de la receta. */
const conAzucar = (r: RecetaCervecera, insumoId: string, kgPor20L: number): RecetaCervecera => {
  const kg = (kgPor20L * r.volumenFinalLitros) / 20;
  const cat = CATALOGO_FERMENTABLES.find((f) => f.id === insumoId)!;
  const item: ItemFermentableReceta = {
    id: `x-${insumoId}`,
    insumoId,
    nombre: cat.nombre,
    categoria: cat.categoria,
    kg,
    ppg: cat.ppg,
    lovibond: cat.lovibond,
    costoKgCop: cat.costoKgCop,
  };
  return { ...r, fermentables: [...r.fermentables, item] };
};

test("5c: lactosa y maltodextrina no fermentan; la dextrosa sí", () => {
  assert.equal(esNoFermentable("lactosa"), true);
  assert.equal(esNoFermentable("maltodextrina"), true);
  assert.equal(esNoFermentable("dextrosa"), false);
  assert.equal(esNoFermentable("pale-ale-2row"), false);
});

test("5c: la lactosa sube la OG y la FG los mismos puntos y casi no mueve el alcohol", () => {
  const base = calcularTodoEnTs(stout).metricas;
  const leche = calcularTodoEnTs(conAzucar(stout, "lactosa", 0.5)).metricas;
  const subeOg = leche.og - base.og;
  const subeFg = leche.fg - base.fg;
  assert.ok(subeOg >= 0.005, `OG +${subeOg.toFixed(3)}`);
  assert.ok(Math.abs(subeFg - subeOg) <= 0.0011, `OG +${subeOg.toFixed(3)}, FG +${subeFg.toFixed(3)}`);
  // Hall con más extracto da algo menos de alcohol, nunca más
  assert.ok(leche.abv <= base.abv + 0.05 && leche.abv >= base.abv - 0.3, `${base.abv} → ${leche.abv}`);
});

test("5c: con el mismo peso, la dextrosa sí sube el alcohol y casi no la FG (al revés que la maltodextrina)", () => {
  const base = calcularTodoEnTs(stout).metricas;
  const dextrosa = calcularTodoEnTs(conAzucar(stout, "dextrosa", 0.5)).metricas;
  const malto = calcularTodoEnTs(conAzucar(stout, "maltodextrina", 0.5)).metricas;
  assert.ok(dextrosa.abv - base.abv >= 0.4, `dextrosa: ${base.abv} → ${dextrosa.abv}`);
  // La dextrosa fermenta con la atenuación de la levadura (en la realidad, casi toda): sube poco la FG
  assert.ok(dextrosa.fg - base.fg <= 0.003, `dextrosa FG ${base.fg} → ${dextrosa.fg}`);
  assert.ok(malto.fg - base.fg >= 0.005, `maltodextrina FG ${base.fg} → ${malto.fg}`);
  assert.ok(malto.fg - base.fg >= 2.5 * (dextrosa.fg - base.fg), `maltodextrina ${malto.fg}, dextrosa ${dextrosa.fg}`);
});

test("5c: sin lactosa ni maltodextrina la FG es la de siempre (los vectores viejos no cambian)", () => {
  for (const r of RECETAS_EJEMPLO) {
    const m = calcularTodoEnTs(r).metricas;
    const at = m.atenuacionEfectivaPct / 100;
    // FG = 1 + GU·(1 − atenuación): la de antes del 10-dic
    const gu = (m.og - 1) * 1000;
    assert.ok(Math.abs(m.fg - (1 + (gu * (1 - at)) / 1000)) <= 0.0011, r.nombre);
  }
});

// ───────── 5d · calcio de los lotes chicos ─────────

test("5d: en lotes de 5 a 14 L las sales sugeridas dejan el calcio en 50 ppm o más, sin aviso «Calcio bajo»", () => {
  const blandas = PERFILES_AGUA_ORIGEN.filter((a) => a.ca < CALCIO_MINIMO_PPM);
  assert.ok(blandas.length >= 2);
  let casos = 0;
  for (const origen of blandas) {
    for (const objetivo of PERFILES_AGUA_OBJETIVO) {
      for (let litros = 5; litros <= 14; litros += 0.7) {
        const e = {
          origen,
          acidoId: "lactico-88" as const,
          aguaTotalLitros: litros,
          aguaEmpasteLitros: litros * 0.6,
          fermentables: stout.fermentables.map((f) => ({ ...f, kg: (f.kg * litros) / 30 })),
        };
        const sales = autocalcularSalesParaObjetivo(objetivo, e);
        const q = calcularQuimicaAgua({ ...e, sales });
        // Solo cuenta cuando el objetivo pide calcio (siempre: el mínimo es 50)
        assert.ok(q.perfilResultante.ca >= CALCIO_MINIMO_PPM, `${origen.id}/${objetivo.id} ${litros.toFixed(1)} L: Ca ${q.perfilResultante.ca}`);
        assert.ok(!q.avisos.some((a) => a.startsWith("Calcio bajo")), `${origen.id}/${objetivo.id} ${litros.toFixed(1)} L`);
        casos++;
      }
    }
  }
  assert.ok(casos > 100, String(casos));
});
