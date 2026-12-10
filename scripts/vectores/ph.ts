/**
 * Vectores de ph.ts: ácidos, equivalentes por mol, acidez del grano, pH del empaste,
 * sistema carbonato, corrector de pH medido y constantes.
 * Correr con: npx tsx scripts/vectores/ph.ts
 */
import {
  ACIDOS,
  acidezDelGrano,
  ALCALINIDAD_MINIMA_ACIDIFICAR,
  cantidadDeAcido,
  COEF_TEMPERATURA_PH,
  convertirDosisAcido,
  corregirPhMedido,
  equivalentesPorMol,
  estimarPhEmpaste,
  FRACCION_LACTICO_MALTA_ACIDULADA,
  ID_ACIDO_DEFECTO,
  ID_MALTA_ACIDULADA,
  kgMaltaAciduladaParaMeq,
  MASA_MOLAR_LACTICO,
  MEQ_POR_G_BICARBONATO,
  meqDeAcido,
  meqDeMaltaAcidulada,
  meqParaAcidificarAgua,
  obtenerAcido,
  perfilAcidezMalta,
  PH_EMPASTE_PELIGRO,
  PH_EMPASTE_SANO_MAX,
  PH_EMPASTE_SANO_MIN,
  PH_LAVADO_OBJETIVO,
  phA25C,
  platoDeDensidad,
  RANGOS_CORRECTOR,
  SALTO_MAXIMO_CORRECTOR,
  TAMPON_MOSTO_MEQ_L_PH_PLATO,
  UMBRAL_LACTICO_MG_L,
  type ContextoPh,
  type EntradaCorrectorPh,
  type IdAcido,
} from "../../lib/brewing/ph";
import { CATALOGO_FERMENTABLES } from "../../lib/brewing/catalogo-insumos";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import { calcularFisicaAltitud, calcularTermodinamicaYAgua } from "../../lib/brewing/calculos";
import type { CategoriaFermentable, ItemFermentableReceta } from "../../lib/brewing/types";
import { escribirVectores, type Vector } from "./comun";

const vectores: Vector[] = [];
const v = (caso: string, funcion: string, entrada: Record<string, unknown>, salida: unknown) =>
  vectores.push({ caso, funcion, entrada, salida });

const IDS = ACIDOS.map((a) => a.id);
const item = (insumoId: string, categoria: CategoriaFermentable, kg: number, lovibond: number): ItemFermentableReceta => ({
  id: insumoId,
  insumoId,
  nombre: insumoId,
  categoria,
  kg,
  ppg: 36,
  lovibond,
  costoKgCop: 0,
});

// ── Constantes y catálogo ──
v("constantes", "constantes", {}, {
  ACIDOS,
  ID_ACIDO_DEFECTO,
  ID_MALTA_ACIDULADA,
  MEQ_POR_G_BICARBONATO,
  FRACCION_LACTICO_MALTA_ACIDULADA,
  PH_EMPASTE_SANO_MIN,
  PH_EMPASTE_SANO_MAX,
  PH_EMPASTE_PELIGRO,
  PH_LAVADO_OBJETIVO,
  ALCALINIDAD_MINIMA_ACIDIFICAR,
  UMBRAL_LACTICO_MG_L,
  MASA_MOLAR_LACTICO,
  TAMPON_MOSTO_MEQ_L_PH_PLATO,
  COEF_TEMPERATURA_PH,
  RANGOS_CORRECTOR,
  SALTO_MAXIMO_CORRECTOR,
});

// ── obtenerAcido ──
for (const id of [...IDS, "vinagre", "", null, "LACTICO-88"]) v(`ácido ${id}`, "obtenerAcido", { id }, obtenerAcido(id));

// ── equivalentesPorMol ──
const pKas = [[2.15, 7.2, 12.35], [3.86], [3.13, 4.76, 6.4], [], [4.0, 4.0]];
for (const pKa of pKas)
  for (const ph of [-2, 0, 2.15, 3.86, 4.5, 5.2, 5.4, 5.6, 7, 9.5, 14, 20, 300])
    v(`pKa ${pKa.join("/")} pH ${ph}`, "equivalentesPorMol", { pKa, ph }, equivalentesPorMol(pKa, ph));

// ── meqDeAcido / cantidadDeAcido / convertirDosisAcido ──
for (const id of IDS) {
  const acido = obtenerAcido(id);
  for (const [cantidad, ph] of [[0, 5.3], [1, 5.3], [13.7, 5.4], [-2, 5.3], [250, 5.2], [1e6, 4.8], [3, 2]] as const) {
    v(`${id} ${cantidad} a pH ${ph}`, "meqDeAcido", { acido, cantidad, phFinal: ph }, meqDeAcido(acido, cantidad, ph));
  }
  for (const [meq, ph] of [[0, 5.3], [10, 5.3], [87.5, 5.6], [-5, 5.3], [1e5, 5.2], [10, -500]] as const) {
    v(`${id} ${meq} mEq a pH ${ph}`, "cantidadDeAcido", { acido, meq, phFinal: ph }, cantidadDeAcido(acido, meq, ph));
  }
}
for (const de of IDS)
  for (const a of ["lactico-88", "fosforico-85", "citrico-monohidrato"] as IdAcido[]) {
    const acDe = obtenerAcido(de);
    const acA = obtenerAcido(a);
    v(`convertir 5 de ${de} a ${a}`, "convertirDosisAcido", { de: acDe, cantidad: 5, a: acA, phFinal: 5.3 }, convertirDosisAcido(acDe, 5, acA, 5.3));
  }

// ── Malta acidulada ──
for (const [kg, ph] of [[0, 5.3], [0.1, 5.3], [0.25, 5.4], [-1, 5.3], [3, 5.6], [0.2, 0]] as const)
  v(`acidulada ${kg} kg pH ${ph}`, "meqDeMaltaAcidulada", { kg, phFinal: ph }, meqDeMaltaAcidulada(kg, ph));
for (const [meq, ph] of [[0, 5.3], [10, 5.3], [40, 5.4], [-3, 5.3], [10, -500]] as const)
  v(`acidulada para ${meq} mEq pH ${ph}`, "kgMaltaAciduladaParaMeq", { meq, phFinal: ph }, kgMaltaAciduladaParaMeq(meq, ph));

// ── perfilAcidezMalta ──
for (const f of CATALOGO_FERMENTABLES) {
  const it = item(f.id, f.categoria, 1, f.lovibond);
  v(`perfil ${f.id}`, "perfilAcidezMalta", { item: it }, perfilAcidezMalta(it));
}
for (const [cat, L] of [
  ["base", -5], ["base", 0], ["base", 30], ["caramelo", 10], ["caramelo", 10.5], ["caramelo", 200], ["caramelo", 0],
  ["tostada", 99.9], ["tostada", 100], ["tostada", 0], ["adjunto", 2], ["azucar", 0],
] as [CategoriaFermentable, number][]) {
  const it = item("x", cat, 1, L);
  v(`perfil ${cat} ${L} °L`, "perfilAcidezMalta", { item: it }, perfilAcidezMalta(it));
}

// ── acidezDelGrano ──
const granos: [string, ItemFermentableReceta[]][] = [
  ...RECETAS_EJEMPLO.map((r) => [`receta ${r.id}`, [...r.fermentables]] as [string, ItemFermentableReceta[]]),
  ["vacío", []],
  ["solo azúcar", [item("panela", "azucar", 2, 0)]],
  ["kg negativo", [item("pilsner-alemana", "base", -3, 1.8), item("munich-i", "base", 2, 6)]],
  ["con acidulada", [item("pilsner-alemana", "base", 5, 1.8), item("acidulada", "base", 0.25, 2)]],
  ["todo ceros", [item("pilsner-alemana", "base", 0, 1.8)]],
  ["oscura pesada", [item("pale-ale-2row", "base", 4, 2), item("cebada-tostada", "tostada", 1, 500), item("chocolate-malt", "tostada", 0.6, 350)]],
  ["enorme", [item("pilsner-alemana", "base", 2000, 1.8), item("trigo-malteado", "base", 800, 2)]],
];
for (const [caso, fs] of granos) v(caso, "acidezDelGrano", { fermentables: fs }, acidezDelGrano(fs));

// ── estimarPhEmpaste ──
const acidezes = granos.map(([c, fs]) => [c, acidezDelGrano(fs)] as const);
for (const [caso, acidez] of acidezes)
  for (const [ra, litros, id, cant] of [
    [0, 15, "lactico-88", 0],
    [80, 15, "lactico-88", 0],
    [-60, 12, "fosforico-85", 0],
    [120, 20, "lactico-88", 6],
    [40, 18, "citrico", 3],
    [40, 0, "fosforico-10", 20],
    [40, 18, "lactico-88", 5000],
    [5000, 18, "lactico-80", 0],
  ] as [number, number, IdAcido, number][]) {
    const acido = obtenerAcido(id);
    const p = { acidez, alcalinidadResidualPpm: ra, litrosEmpaste: litros, acido, cantidadAcidoEmpaste: cant };
    v(`${caso} RA ${ra} ${litros} L ${id} ${cant}`, "estimarPhEmpaste", { params: p }, estimarPhEmpaste(p));
  }

// ── meqParaAcidificarAgua ──
for (const [litros, alc, ph0, ph1] of [
  [10, 120, 7.8, 5.6], [10, 120, 7.8, 5.0], [10, 120, 5.6, 7.8], [0, 120, 7.8, 5.6], [-5, 120, 7.8, 5.6],
  [25, 0, 7.5, 5.6], [25, -40, 7.5, 5.6], [25, 250, 8.3, 5.5], [25, 250, 9.5, 6.0], [100, 35, 7.2, 5.8],
  [12, 69, 7.6, 6.5], [12, 69, 4, 3], [12, 69, 12, 5.6], [1000, 180, 7.9, 5.4],
] as const)
  v(`agua ${litros} L alc ${alc} ${ph0}→${ph1}`, "meqParaAcidificarAgua", { litros, alcalinidadPpmCaCO3: alc, phInicial: ph0, phObjetivo: ph1 }, meqParaAcidificarAgua(litros, alc, ph0, ph1));

// ── phA25C ──
for (const c of ["empaste", "mosto", "agua"] as ContextoPh[])
  for (const t of [20, 25, 25.5, 40, 65, 80, 95, -10])
    v(`a25 ${c} ${t} °C`, "phA25C", { phMedido: 5.3, tempMuestraC: t, contexto: c }, phA25C(5.3, t, c));

// ── platoDeDensidad ──
for (const sg of [1, 1.01, 1.048, 1.06, 1.1, 0.99, 1.2]) v(`plato ${sg}`, "platoDeDensidad", { sg }, platoDeDensidad(sg));

// ── corregirPhMedido ──
const receta = RECETAS_EJEMPLO[0];
const aguaReceta = calcularTermodinamicaYAgua(receta, calcularFisicaAltitud(receta));
const tamponReceta = acidezDelGrano(receta.fermentables).tamponMedioMeqKgPh;
const base: EntradaCorrectorPh = {
  contexto: "empaste",
  phMedido: 5.6,
  phObjetivo: 5.3,
  tempMuestraC: 22,
  acidoId: "lactico-88",
  kgGrano: aguaReceta.pesoTotalGranoKg,
  tamponKgPh: tamponReceta,
  litros: 25,
  platoMosto: 12,
  alcalinidadPpmCaCO3: 120,
};
const corr = (caso: string, cambios: Partial<EntradaCorrectorPh> | Record<string, unknown>) => {
  const e = { ...base, ...cambios } as EntradaCorrectorPh;
  v(caso, "corregirPhMedido", { e }, corregirPhMedido(e));
};

// Ejemplo pedido: 200 L de mosto a 12 °P de 5.5 a 5.2 con fosfórico 85 %
corr("200 L mosto 12 °P 5.5→5.2 fosfórico 85", { contexto: "mosto", litros: 200, platoMosto: 12, phMedido: 5.5, phObjetivo: 5.2, acidoId: "fosforico-85" });
for (const id of IDS) {
  corr(`200 L mosto 12 °P 5.5→5.2 ${id}`, { contexto: "mosto", litros: 200, platoMosto: 12, phMedido: 5.5, phObjetivo: 5.2, acidoId: id });
  corr(`empaste 5.6→5.3 ${id}`, { acidoId: id });
  corr(`empaste 5.0→5.4 sube ${id}`, { acidoId: id, phMedido: 5.0, phObjetivo: 5.4 });
  corr(`agua lavado 7.8→5.6 ${id}`, { contexto: "agua", acidoId: id, phMedido: 7.8, phObjetivo: 5.6, litros: 18 });
  corr(`mosto 19 L 5.6→5.2 ${id}`, { contexto: "mosto", acidoId: id, litros: 19, phMedido: 5.6, phObjetivo: 5.2 });
}
for (const contexto of ["empaste", "mosto", "agua"] as ContextoPh[]) {
  const c = (caso: string, cambios: Record<string, unknown>) => corr(`${contexto}: ${caso}`, { contexto, ...cambios });
  c("pH absurdo 14", { phMedido: 14 });
  c("pH absurdo 0", { phMedido: 0 });
  c("pH negativo", { phMedido: -3 });
  c("pH 99", { phMedido: 99 });
  c("pH enorme", { phMedido: 1e22 });
  c("objetivo absurdo", { phObjetivo: 9 });
  c("objetivo bajo", { phObjetivo: 4.5 });
  c("objetivo encima del medido", { phMedido: 5.3, phObjetivo: 5.5 });
  c("objetivo encima del medido (agua)", { phMedido: 6.0, phObjetivo: 6.5 });
  c("igual", { phMedido: 5.3, phObjetivo: 5.3 });
  c("diferencia mínima", { phMedido: 5.31, phObjetivo: 5.3 });
  c("salto grande", { phMedido: 6.2, phObjetivo: 5.3 });
  c("0 L", { litros: 0 });
  c("0 kg", { kgGrano: 0 });
  c("litros negativos", { litros: -10 });
  c("kg negativos", { kgGrano: -4 });
  c("ósmosis", { alcalinidadPpmCaCO3: 0, phMedido: 7.0, phObjetivo: 5.6 });
  c("ósmosis justo en umbral", { alcalinidadPpmCaCO3: 10, phMedido: 7.0, phObjetivo: 5.6 });
  c("ósmosis bajo umbral", { alcalinidadPpmCaCO3: 9.99, phMedido: 7.0, phObjetivo: 5.6 });
  c("muestra a 65 °C", { tempMuestraC: 65 });
  c("muestra a 95 °C", { tempMuestraC: 95, phMedido: 5.2 });
  c("muestra a 28 °C", { tempMuestraC: 28 });
  c("muestra a 26 °C (sin aviso)", { tempMuestraC: 26 });
  c("muestra caliente agua", { tempMuestraC: 60, phMedido: 7.5, phObjetivo: 5.6 });
  c("temp NaN", { tempMuestraC: NaN });
  c("pH NaN", { phMedido: NaN });
  c("litros Infinity", { litros: Infinity });
  c("sin campo plato", { platoMosto: undefined });
  c("plato 0", { platoMosto: 0, phMedido: 5.5, phObjetivo: 5.2 });
  c("plato 25", { platoMosto: 25, phMedido: 5.5, phObjetivo: 5.2 });
  c("tampón bajo", { tamponKgPh: 2 });
  c("tampón 0", { tamponKgPh: 0, phMedido: 5.0, phObjetivo: 5.4 });
  c("ácido inválido", { acidoId: "vinagre" });
  c("láctico pesado lote chico", { acidoId: "lactico-88", kgGrano: 1, litros: 3, phMedido: 5.75, phObjetivo: 5.3 });
  c("bicarbonato salado", { kgGrano: 1, litros: 2, phMedido: 4.9, phObjetivo: 5.35, tamponKgPh: 80 });
  c("lote grande", { kgGrano: 400, litros: 2000, phMedido: 5.65, phObjetivo: 5.25, alcalinidadPpmCaCO3: 250 });
  c("medido en borde bajo", { phMedido: 4.5, phObjetivo: 5.0 });
  c("medido en borde alto agua", { phMedido: 10, phObjetivo: 7 });
  c("agua alcalina 9.5", { phMedido: 9.5, phObjetivo: 5.5, alcalinidadPpmCaCO3: 300 });
  c("objetivo en borde", { phMedido: 5.5, phObjetivo: 5.0 });
  c("cantidad grande ≥10", { kgGrano: 60, litros: 400, phMedido: 5.75, phObjetivo: 5.3, acidoId: "fosforico-10" });
}

escribirVectores("ph", vectores);
