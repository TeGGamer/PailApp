/**
 * Vectores de agua.ts: aportes de sales, presentaciones de CaCl2, migración de sales,
 * calcularQuimicaAgua, acidoParaLavado, autocalcularSalesParaObjetivo, límites y avisos.
 * Correr con: npx tsx scripts/vectores/agua.ts
 */
import {
  acidoParaLavado,
  alcalinidadDeHco3,
  aportesSales,
  autocalcularSalesParaObjetivo,
  CALCIO_MINIMO_PPM,
  calcularQuimicaAgua,
  ESQUEMA_AGUA_ACTUAL,
  FRACCION_CACL2,
  LIMITES_IONES,
  migrarSalesAgua,
  presentacionCaCl2Valida,
  type EntradaQuimicaAgua,
  type PresentacionCaCl2,
} from "../../lib/brewing/agua";
import { ACIDOS, type IdAcido } from "../../lib/brewing/ph";
import { aguaObjetivoDe, aguaOrigenDe } from "../../lib/brewing/ajustes-planta";
import { calcularFisicaAltitud, calcularTermodinamicaYAgua } from "../../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import { PERFILES_AGUA_OBJETIVO, PERFILES_AGUA_ORIGEN } from "../../lib/brewing/zonas-colombia";
import type { ItemFermentableReceta, PerfilIonicoAgua, RecetaCervecera, SalesAguaGramos } from "../../lib/brewing/types";
import { escribirVectores, type Vector } from "./comun";

const vectores: Vector[] = [];
const v = (caso: string, funcion: string, entrada: Record<string, unknown>, salida: unknown) =>
  vectores.push({ caso, funcion, entrada, salida });

const IDS = ACIDOS.map((a) => a.id);
const perfil = (id: string, ca: number, mg: number, na: number, so4: number, cl: number, hco3: number, phBase: number): PerfilIonicoAgua => ({
  id, nombre: id, descripcion: "", ca, mg, na, so4, cl, hco3, phBase,
});
const ORIGENES: PerfilIonicoAgua[] = [
  ...PERFILES_AGUA_ORIGEN,
  perfil("dura-alcalina", 90, 25, 40, 60, 50, 280, 8.1),
  perfil("sin-alcalinidad-ph-alto", 5, 1, 2, 3, 3, 4, 8.5),
  perfil("ph-bajo", 20, 5, 10, 15, 10, 120, 5.4),
];
const sales = (yesoCaSO4: number, cloruroCaCl2: number, epsomMgSO4: number, bicarbonatoNaHCO3: number, acidoMl: number): SalesAguaGramos => ({
  yesoCaSO4, cloruroCaCl2, epsomMgSO4, bicarbonatoNaHCO3, acidoMl,
});
const CERO = sales(0, 0, 0, 0, 0);

// ── Constantes ──
v("constantes", "constantes", {}, { FRACCION_CACL2, CALCIO_MINIMO_PPM, LIMITES_IONES, ESQUEMA_AGUA_ACTUAL });

// ── Presentaciones y aportes ──
for (const p of ["dihidrato", "anhidro", "perlas", null, 5, ""]) v(`presentación ${p}`, "presentacionCaCl2Valida", { p }, presentacionCaCl2Valida(p));
for (const p of ["dihidrato", "anhidro", undefined] as (PresentacionCaCl2 | undefined)[])
  v(`aportes ${p ?? "defecto"}`, "aportesSales", { presentacion: p }, aportesSales(p));
for (const h of [0, 61.017, 42, 280, -10, 1e6]) v(`alcalinidad ${h}`, "alcalinidadDeHco3", { hco3: h }, alcalinidadDeHco3(h));

// ── migrarSalesAgua ──
const viejas = sales(3, 2, 1, 2.5, 6);
for (const [esquema, f] of [
  [undefined, 0.6], [1, 0.6], [2, 0.6], [0, 0.6], [undefined, 1.4], [undefined, -0.3], [undefined, NaN], [1, Infinity], [undefined, 0],
] as [number | undefined, number][])
  v(`migrar esquema ${esquema} f ${f}`, "migrarSalesAgua", { sales: viejas, esquema, fraccionEmpaste: f }, migrarSalesAgua(viejas, esquema, f));

// ── acidoParaLavado ──
for (const o of ORIGENES)
  for (const [litros, id, ph] of [
    [12, "lactico-88", undefined], [12, "fosforico-85", undefined], [12, "citrico", 5.8], [0, "lactico-88", undefined],
    [-3, "lactico-88", undefined], [30, "fosforico-10", 5.4], [12, "lactico-88", 9],
  ] as [number, IdAcido, number | undefined][])
    v(`lavado ${o.id} ${litros} L ${id} ${ph ?? "defecto"}`, "acidoParaLavado", { origen: o, litrosLavado: litros, acidoId: id, phObjetivo: ph }, acidoParaLavado(o, litros, id, ph));

// ── Entradas de las 4 recetas ──
function entradaDe(receta: RecetaCervecera, cambios: Partial<EntradaQuimicaAgua> = {}): Omit<EntradaQuimicaAgua, "sales"> {
  const agua = calcularTermodinamicaYAgua(receta, calcularFisicaAltitud(receta));
  return {
    origen: aguaOrigenDe(receta),
    acidoId: "lactico-88",
    aguaTotalLitros: agua.aguaTotalLitros,
    aguaEmpasteLitros: agua.aguaEmpasteLitros,
    fermentables: receta.fermentables,
    ...cambios,
  };
}
const auto = (caso: string, objetivo: PerfilIonicoAgua, e: Omit<EntradaQuimicaAgua, "sales">) => {
  const s = autocalcularSalesParaObjetivo(objetivo, e);
  v(caso, "autocalcularSalesParaObjetivo", { objetivo, entrada: e }, s);
  return s;
};
const quimica = (caso: string, e: EntradaQuimicaAgua) => v(caso, "calcularQuimicaAgua", { e }, calcularQuimicaAgua(e));

for (const receta of RECETAS_EJEMPLO) {
  const r = receta.id;
  const objetivo = aguaObjetivoDe(receta);
  // Flujo de la interfaz: sales sugeridas para el objetivo del estilo, con aviso de pH objetivo
  for (const origen of ORIGENES) {
    for (const acidoId of ["lactico-88", "fosforico-85"] as IdAcido[]) {
      const e = entradaDe(receta, { origen, acidoId });
      const s = auto(`${r} ${origen.id} ${acidoId}`, objetivo, e);
      quimica(`${r} ${origen.id} ${acidoId} sugeridas`, { ...e, sales: s, phObjetivo: objetivo.phBase });
    }
  }
  // Cada perfil objetivo, cada ácido, ambas presentaciones
  for (const obj of PERFILES_AGUA_OBJETIVO) {
    const e = entradaDe(receta);
    const s = auto(`${r} objetivo ${obj.id}`, obj, e);
    quimica(`${r} objetivo ${obj.id}`, { ...e, sales: s, phObjetivo: obj.phBase });
    const ea = entradaDe(receta, { presentacionCaCl2: "anhidro" });
    const sa = auto(`${r} objetivo ${obj.id} anhidro`, obj, ea);
    quimica(`${r} objetivo ${obj.id} anhidro`, { ...ea, sales: sa });
  }
  for (const acidoId of IDS) {
    const e = entradaDe(receta, { acidoId });
    const s = auto(`${r} ${acidoId}`, objetivo, e);
    quimica(`${r} ${acidoId}`, { ...e, sales: s });
    quimica(`${r} ${acidoId} lavado a 5.8`, { ...e, sales: s, phLavadoObjetivo: 5.8 });
  }
  // Sales fijadas a mano
  const e = entradaDe(receta);
  quimica(`${r} sin sales`, { ...e, sales: CERO });
  quimica(`${r} sin sales con objetivo`, { ...e, sales: CERO, phObjetivo: 5.4 });
  quimica(`${r} sales pesadas`, { ...e, sales: sales(30, 25, 20, 15, 0) });
  quimica(`${r} bicarbonato`, { ...e, sales: sales(2, 2, 0, 6, 0) });
  quimica(`${r} ácido enorme`, { ...e, sales: sales(2, 2, 0, 0, 200) });
  quimica(`${r} sales negativas`, { ...e, sales: sales(-3, -2, -1, -4, -5) });
  quimica(`${r} ácido inválido`, { ...e, acidoId: "vinagre" as IdAcido, sales: sales(2, 2, 1, 0, 4) });
  quimica(`${r} migradas`, { ...e, sales: migrarSalesAgua(sales(3, 2, 1, 2, 8), undefined, e.aguaEmpasteLitros / e.aguaTotalLitros) });
  quimica(`${r} sin lavado`, { ...e, aguaEmpasteLitros: e.aguaTotalLitros, sales: sales(3, 2, 0, 0, 3) });
  quimica(`${r} empaste mayor que el total`, { ...e, aguaEmpasteLitros: e.aguaTotalLitros * 2, sales: sales(3, 2, 0, 0, 3) });
  quimica(`${r} 0 L`, { ...e, aguaTotalLitros: 0, aguaEmpasteLitros: 0, sales: sales(3, 2, 0, 0, 3) });
  quimica(`${r} litros NaN`, { ...e, aguaTotalLitros: NaN, aguaEmpasteLitros: NaN, sales: sales(3, 2, 0, 0, 3) });
  quimica(`${r} sin grano`, { ...e, fermentables: [], sales: sales(3, 2, 0, 0, 3) });
  quimica(`${r} lote x10`, { ...e, aguaTotalLitros: e.aguaTotalLitros * 10, aguaEmpasteLitros: e.aguaEmpasteLitros * 10, sales: sales(30, 20, 5, 0, 40) });
  auto(`${r} 0 L`, objetivo, { ...e, aguaTotalLitros: 0, aguaEmpasteLitros: 0 });
  auto(`${r} sin grano`, objetivo, { ...e, fermentables: [] });
  auto(`${r} sin lavado`, objetivo, { ...e, aguaEmpasteLitros: e.aguaTotalLitros });
  auto(`${r} lote x10`, objetivo, { ...e, aguaTotalLitros: e.aguaTotalLitros * 10, aguaEmpasteLitros: e.aguaEmpasteLitros * 10 });
  // Lotes chicos: la pesada de 0.1 g no debe dejar el calcio por debajo de 50 ppm
  for (const litros of [6, 8, 9.5, 11, 12.7]) {
    auto(`${r} lote chico ${litros} L`, objetivo, { ...e, aguaTotalLitros: litros, aguaEmpasteLitros: litros * 0.6 });
  }
}

// ── Casos de borde fuera de las recetas ──
const pils = (kg: number): ItemFermentableReceta[] => [
  { id: "p", insumoId: "pilsner-alemana", nombre: "Pils", categoria: "base", kg, ppg: 37, lovibond: 1.8, costoKgCop: 0 },
];
const conAcidulada: ItemFermentableReceta[] = [
  ...pils(5),
  { id: "a", insumoId: "acidulada", nombre: "Acidulada", categoria: "base", kg: 0.4, ppg: 27, lovibond: 2, costoKgCop: 0 },
];
const osmosis = PERFILES_AGUA_ORIGEN.find((p) => p.id === "osmosis-inversa")!;
const base: EntradaQuimicaAgua = {
  origen: ORIGENES[0], sales: CERO, acidoId: "lactico-88", aguaTotalLitros: 30, aguaEmpasteLitros: 15, fermentables: pils(5),
};
quimica("acidulada sin ácido", { ...base, fermentables: conAcidulada });
quimica("acidulada con láctico", { ...base, fermentables: conAcidulada, sales: sales(1, 1, 0, 0, 6) });
quimica("ósmosis sin sales", { ...base, origen: osmosis });
quimica("ósmosis con sales", { ...base, origen: osmosis, sales: sales(4, 3, 1, 0, 0) });
quimica("magnesio alto", { ...base, sales: sales(0, 0, 20, 0, 0) });
quimica("sodio alto", { ...base, sales: sales(0, 0, 0, 20, 0) });
quimica("sulfato alto", { ...base, sales: sales(25, 0, 0, 0, 0) });
quimica("cloruro alto", { ...base, sales: sales(0, 20, 0, 0, 0) });
quimica("cloruro alto anhidro", { ...base, presentacionCaCl2: "anhidro", sales: sales(0, 20, 0, 0, 0) });
quimica("láctico de sabor", { ...base, sales: sales(1, 1, 0, 0, 25) });
quimica("pH alto", { ...base, origen: ORIGENES.find((o) => o.id === "dura-alcalina")!, sales: CERO });
quimica("pH muy bajo", { ...base, sales: sales(0, 0, 0, 0, 60) });
quimica("pH bajo", { ...base, sales: sales(0, 0, 0, 0, 9) });
quimica("ratio exacto 2.2", { ...base, origen: perfil("r", 50, 0, 0, 22, 10, 0, 7), sales: CERO });
quimica("ratio exacto 0.65", { ...base, origen: perfil("r", 50, 0, 0, 6.5, 10, 0, 7), sales: CERO });
quimica("sin cloruro", { ...base, origen: perfil("r", 50, 0, 0, 30, 0, 0, 7), sales: CERO });
quimica("objetivo cerca (sin aviso)", { ...base, sales: CERO, phObjetivo: calcularQuimicaAgua(base).phMaceracionEstimado + 0.04 });
quimica("todo azúcar", { ...base, fermentables: [{ ...pils(3)[0], categoria: "azucar", insumoId: "panela" }] });
quimica("total 0.5 L", { ...base, aguaTotalLitros: 0.5, aguaEmpasteLitros: 0.3, sales: sales(1, 1, 0, 1, 1) });
quimica("total negativo", { ...base, aguaTotalLitros: -20, aguaEmpasteLitros: -5, sales: sales(1, 1, 0, 1, 1) });
quimica("empaste negativo", { ...base, aguaEmpasteLitros: -5, sales: sales(1, 1, 0, 1, 1) });
for (const o of ORIGENES) {
  auto(`borde ${o.id} a stout`, PERFILES_AGUA_OBJETIVO.find((p) => p.id === "stout-oscura")!, { ...base, origen: o });
  auto(`borde ${o.id} a pils con acidulada`, PERFILES_AGUA_OBJETIVO.find((p) => p.id === "lager-pils")!, { ...base, origen: o, fermentables: conAcidulada });
}
auto("objetivo menor que el origen", perfil("o", 5, 1, 1, 1, 1, 0, 5.4), { ...base, origen: ORIGENES.find((o) => o.id === "dura-alcalina")! });
auto("objetivo con magnesio enorme", perfil("o", 50, 500, 0, 100, 50, 0, 5.3), base);
auto("objetivo pH bajo con grano claro", perfil("o", 50, 5, 0, 100, 50, 0, 5.0), base);
auto("objetivo pH alto con grano claro", perfil("o", 50, 5, 0, 100, 50, 0, 5.9), base);

escribirVectores("agua", vectores);
