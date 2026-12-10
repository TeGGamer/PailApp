/**
 * Banco de 50 recetas para auditar el motor contra fórmulas de referencia y las guías BJCP 2021.
 * Correr: npx tsx scripts/qa/banco-recetas.ts  (escribe docs/qa-2026-12-10/banco-recetas.json)
 *
 * Cada receta se diseña como lo haría un cervecero: molienda en %, OG al centro del estilo
 * (kilos calculados con PPG y eficiencia) y lúpulos con el IBU buscado repartido por adición
 * (gramos con Tinseth clásico a nivel del mar, escrito aquí aparte del motor). Luego se revisa:
 *  A. OG del motor contra la buscada.          F. Consejos de estilo: ¿su acción arregla la cifra?
 *  B. IBU del motor contra Tinseth clásico.    G. Altitud: compensación de lúpulo en Medellín.
 *  C. SRM (Morey) contra el rango del estilo.  H. Agua: sales sugeridas, pH de empaste y iones.
 *  D. FG contra el rango del estilo.           I. Escalar a 200 L y volver deja todo igual.
 *  E. ABV contra el rango del estilo.          J. Guardar y leer (normalizar) no cambia nada.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  aplicarCompensacionAltitud,
  calcularTodoEnTs,
  escalarReceta,
} from "../../lib/brewing/calculos";
import { CATALOGO_FERMENTABLES, CATALOGO_LUPULOS, ESTILOS_BJCP } from "../../lib/brewing/catalogo-insumos";
import { consejosDeEstilo } from "../../lib/brewing/consejos-estilo";
import { normalizarReceta } from "../../lib/brewing/normalizar";
import { quimicaDeReceta } from "../../lib/brewing/quimica-receta";
import { crearRecetaNueva } from "../../lib/brewing/receta-nueva";
import type {
  CategoriaFermentable,
  EstiloBjcpReferencia,
  ItemFermentableReceta,
  ItemLupuloReceta,
  RecetaCervecera,
  UsoLupulo,
} from "../../lib/brewing/types";

// ───────────── Insumos que el catálogo no trae (se cargan como insumo propio) ─────────────
type Propio = { nombre: string; categoria: CategoriaFermentable; ppg: number; lovibond: number };
const PROPIOS: Record<string, Propio> = {
  "arroz-hojuelas": { nombre: "Arroz en hojuelas", categoria: "adjunto", ppg: 40, lovibond: 1 },
  "maiz-hojuelas": { nombre: "Maíz en hojuelas", categoria: "adjunto", ppg: 37, lovibond: 1 },
  "cebada-hojuelas": { nombre: "Cebada en hojuelas", categoria: "adjunto", ppg: 32, lovibond: 2 },
  "trigo-crudo": { nombre: "Trigo sin maltear", categoria: "adjunto", ppg: 36, lovibond: 1.5 },
  rauchmalz: { nombre: "Malta ahumada (Rauchmalz)", categoria: "base", ppg: 37, lovibond: 3 },
  "brown-malt": { nombre: "Brown malt", categoria: "tostada", ppg: 32, lovibond: 65 },
  "special-b": { nombre: "Special B", categoria: "caramelo", ppg: 30, lovibond: 140 },
  dextrosa: { nombre: "Dextrosa", categoria: "azucar", ppg: 46, lovibond: 0 },
  "azucar-blanca": { nombre: "Azúcar blanca", categoria: "azucar", ppg: 46, lovibond: 0 },
  "candi-oscuro": { nombre: "Jarabe candi D-180", categoria: "azucar", ppg: 32, lovibond: 180 },
  lactosa: { nombre: "Lactosa", categoria: "azucar", ppg: 41, lovibond: 0 },
};
const LUPULOS_PROPIOS: Record<string, { nombre: string; alfa: number }> = {
  hallertau: { nombre: "Hallertau Mittelfrüh", alfa: 4.0 },
  "northern-brewer": { nombre: "Northern Brewer", alfa: 8.5 },
};

// ───────────── Definición compacta de las recetas ─────────────
type Adicion = [lupulo: string, minutos: number, uso: UsoLupulo, fraccionIbu: number];
export interface Diseno {
  estilo: string;
  nombre: string;
  molienda: [insumo: string, pct: number][];
  og: number;
  ibu: number;
  lupulos: Adicion[];
  /** Gramos de dry hop (Citra salvo que se diga). */
  dryHop?: number;
  levadura: string;
  macerado: number;
  hervor?: number;
  /** Levadura del estilo que falta en el catálogo (se usó la más cercana). */
  levaduraIdeal?: string;
}

const H = "hervor" as const;
const W = "whirlpool" as const;
export const DISENOS: Diseno[] = [
  { estilo: "american-light-lager", nombre: "Light lager", molienda: [["pilsner-alemana", 70], ["arroz-hojuelas", 30]], og: 1.034, ibu: 10, lupulos: [["magnum", 60, H, 1]], levadura: "w-34-70", macerado: 64 },
  { estilo: "american-lager", nombre: "Lager americana", molienda: [["pilsner-alemana", 75], ["maiz-hojuelas", 25]], og: 1.045, ibu: 13, lupulos: [["magnum", 60, H, 1]], levadura: "w-34-70", macerado: 65 },
  { estilo: "cream-ale", nombre: "Cream ale", molienda: [["pale-ale-2row", 70], ["maiz-hojuelas", 25], ["dextrosa", 5]], og: 1.048, ibu: 15, lupulos: [["cascade", 60, H, 0.7], ["cascade", 10, H, 0.3]], levadura: "us-05", macerado: 65 },
  { estilo: "american-wheat-beer", nombre: "Trigo americana", molienda: [["pale-ale-2row", 50], ["trigo-malteado", 50]], og: 1.048, ibu: 22, lupulos: [["magnum", 60, H, 0.6], ["cascade", 10, H, 0.4]], levadura: "us-05", macerado: 66 },
  { estilo: "czech-pale-lager", nombre: "Výčepní", molienda: [["pilsner-alemana", 95], ["carahell-c15", 5]], og: 1.038, ibu: 28, lupulos: [["saaz", 60, H, 0.7], ["saaz", 20, H, 0.3]], levadura: "w-34-70", macerado: 67, levaduraIdeal: "lager checa (W-206 / 2000)" },
  { estilo: "czech-premium-pale-lager", nombre: "Pils checa", molienda: [["pilsner-alemana", 93], ["carahell-c15", 5], ["melanoidin", 2]], og: 1.052, ibu: 38, lupulos: [["saaz", 60, H, 0.6], ["saaz", 30, H, 0.25], ["saaz", 5, H, 0.15]], levadura: "w-34-70", macerado: 67, hervor: 90, levaduraIdeal: "lager checa (W-206 / 2000)" },
  { estilo: "czech-amber-lager", nombre: "Polotmavé", molienda: [["pilsner-alemana", 60], ["munich-i", 30], ["caramunich-ii", 8], ["melanoidin", 2]], og: 1.052, ibu: 28, lupulos: [["saaz", 60, H, 0.7], ["saaz", 15, H, 0.3]], levadura: "w-34-70", macerado: 67, levaduraIdeal: "lager checa" },
  { estilo: "czech-dark-lager", nombre: "Tmavé", molienda: [["pilsner-alemana", 52], ["munich-i", 35], ["caramunich-ii", 8], ["carafa-special-iii", 5]], og: 1.052, ibu: 26, lupulos: [["saaz", 60, H, 0.8], ["saaz", 15, H, 0.2]], levadura: "w-34-70", macerado: 67, levaduraIdeal: "lager checa" },
  { estilo: "munich-helles", nombre: "Helles", molienda: [["pilsner-alemana", 96], ["melanoidin", 2], ["carahell-c15", 2]], og: 1.046, ibu: 19, lupulos: [["hallertau", 60, H, 0.8], ["hallertau", 15, H, 0.2]], levadura: "w-34-70", macerado: 66, hervor: 90 },
  { estilo: "festbier", nombre: "Festbier", molienda: [["pilsner-alemana", 75], ["vienna", 20], ["munich-i", 5]], og: 1.055, ibu: 22, lupulos: [["hallertau", 60, H, 0.85], ["hallertau", 15, H, 0.15]], levadura: "w-34-70", macerado: 66, hervor: 90 },
  { estilo: "kolsch", nombre: "Kölsch", molienda: [["pilsner-alemana", 90], ["trigo-malteado", 10]], og: 1.047, ibu: 24, lupulos: [["hallertau", 60, H, 0.8], ["hallertau", 15, H, 0.2]], levadura: "us-05", macerado: 65, levaduraIdeal: "Kölsch (K-97 / WLP029)" },
  { estilo: "german-pils", nombre: "Pils alemana", molienda: [["pilsner-alemana", 100]], og: 1.047, ibu: 33, lupulos: [["magnum", 60, H, 0.6], ["hallertau", 15, H, 0.25], ["hallertau", 5, H, 0.15]], levadura: "w-34-70", macerado: 65, hervor: 90 },
  { estilo: "marzen", nombre: "Märzen", molienda: [["munich-i", 50], ["vienna", 35], ["pilsner-alemana", 10], ["caramunich-ii", 5]], og: 1.057, ibu: 21, lupulos: [["hallertau", 60, H, 0.9], ["hallertau", 15, H, 0.1]], levadura: "w-34-70", macerado: 67 },
  { estilo: "rauchbier", nombre: "Rauchbier", molienda: [["rauchmalz", 60], ["munich-i", 30], ["caramunich-ii", 8], ["carafa-special-iii", 2]], og: 1.054, ibu: 25, lupulos: [["magnum", 60, H, 0.8], ["hallertau", 15, H, 0.2]], levadura: "w-34-70", macerado: 67 },
  { estilo: "dunkles-bock", nombre: "Bock oscura", molienda: [["munich-i", 85], ["caramunich-ii", 8], ["melanoidin", 5], ["carafa-special-iii", 2]], og: 1.068, ibu: 23, lupulos: [["magnum", 60, H, 0.85], ["hallertau", 15, H, 0.15]], levadura: "w-34-70", macerado: 67 },
  { estilo: "vienna-lager", nombre: "Vienna lager", molienda: [["vienna", 80], ["munich-i", 12], ["caramunich-ii", 7], ["carafa-special-iii", 1]], og: 1.052, ibu: 24, lupulos: [["magnum", 60, H, 0.8], ["hallertau", 15, H, 0.2]], levadura: "w-34-70", macerado: 66 },
  { estilo: "altbier", nombre: "Altbier", molienda: [["pilsner-alemana", 70], ["munich-i", 20], ["caramunich-ii", 7], ["carafa-special-iii", 3]], og: 1.050, ibu: 40, lupulos: [["magnum", 60, H, 0.8], ["hallertau", 15, H, 0.2]], levadura: "us-05", macerado: 65, levaduraIdeal: "Altbier (WLP036 / 1007)" },
  { estilo: "munich-dunkel", nombre: "Dunkel", molienda: [["munich-i", 90], ["caramunich-ii", 5], ["carafa-special-iii", 5]], og: 1.052, ibu: 22, lupulos: [["hallertau", 60, H, 1]], levadura: "w-34-70", macerado: 67 },
  { estilo: "schwarzbier", nombre: "Schwarzbier", molienda: [["pilsner-alemana", 55], ["munich-i", 35], ["carafa-special-iii", 7], ["caramunich-ii", 3]], og: 1.050, ibu: 28, lupulos: [["magnum", 60, H, 0.8], ["hallertau", 15, H, 0.2]], levadura: "w-34-70", macerado: 66 },
  { estilo: "doppelbock", nombre: "Doppelbock", molienda: [["munich-i", 70], ["pilsner-alemana", 20], ["caramunich-ii", 8], ["carafa-special-iii", 2]], og: 1.082, ibu: 22, lupulos: [["magnum", 60, H, 1]], levadura: "w-34-70", macerado: 67, hervor: 90 },
  { estilo: "baltic-porter", nombre: "Porter báltica", molienda: [["munich-i", 45], ["pilsner-alemana", 35], ["caramunich-ii", 8], ["chocolate-malt", 6], ["carafa-special-iii", 6]], og: 1.075, ibu: 35, lupulos: [["magnum", 60, H, 0.85], ["hallertau", 15, H, 0.15]], levadura: "w-34-70", macerado: 66 },
  { estilo: "weissbier", nombre: "Hefeweizen", molienda: [["trigo-malteado", 60], ["pilsner-alemana", 40]], og: 1.050, ibu: 12, lupulos: [["hallertau", 60, H, 1]], levadura: "be-256", macerado: 65, levaduraIdeal: "Weizen (WB-06 / 3068)" },
  { estilo: "ordinary-bitter", nombre: "Ordinary bitter", molienda: [["pale-ale-2row", 90], ["caramelo-60", 8], ["biscuit", 2]], og: 1.034, ibu: 30, lupulos: [["east-kent-goldings", 60, H, 0.75], ["east-kent-goldings", 10, H, 0.25]], levadura: "s-04", macerado: 67 },
  { estilo: "best-bitter", nombre: "Best bitter", molienda: [["pale-ale-2row", 88], ["caramelo-60", 9], ["biscuit", 3]], og: 1.044, ibu: 35, lupulos: [["east-kent-goldings", 60, H, 0.7], ["east-kent-goldings", 15, H, 0.2], ["east-kent-goldings", 5, H, 0.1]], levadura: "s-04", macerado: 67 },
  { estilo: "english-ipa", nombre: "IPA inglesa", molienda: [["pale-ale-2row", 92], ["caramelo-60", 6], ["biscuit", 2]], og: 1.062, ibu: 50, lupulos: [["east-kent-goldings", 60, H, 0.7], ["east-kent-goldings", 15, H, 0.2], ["east-kent-goldings", 5, H, 0.1]], dryHop: 50, levadura: "s-04", macerado: 66 },
  { estilo: "dark-mild", nombre: "Dark mild", molienda: [["pale-ale-2row", 80], ["caramelo-60", 10], ["chocolate-malt", 6], ["caramunich-ii", 4]], og: 1.034, ibu: 18, lupulos: [["east-kent-goldings", 60, H, 1]], levadura: "s-04", macerado: 68 },
  { estilo: "english-porter", nombre: "Porter inglesa", molienda: [["pale-ale-2row", 80], ["brown-malt", 8], ["caramelo-60", 6], ["chocolate-malt", 6]], og: 1.048, ibu: 28, lupulos: [["east-kent-goldings", 60, H, 0.85], ["east-kent-goldings", 15, H, 0.15]], levadura: "s-04", macerado: 67 },
  { estilo: "irish-red-ale", nombre: "Irish red", molienda: [["pale-ale-2row", 88], ["caramunich-ii", 6], ["caramelo-60", 4], ["cebada-tostada", 2]], og: 1.046, ibu: 23, lupulos: [["east-kent-goldings", 60, H, 1]], levadura: "s-04", macerado: 66 },
  { estilo: "irish-stout", nombre: "Irish stout", molienda: [["pale-ale-2row", 70], ["cebada-hojuelas", 20], ["cebada-tostada", 10]], og: 1.040, ibu: 38, lupulos: [["magnum", 60, H, 1]], levadura: "s-04", macerado: 65 },
  { estilo: "sweet-stout", nombre: "Milk stout", molienda: [["pale-ale-2row", 70], ["caramelo-60", 8], ["chocolate-malt", 8], ["cebada-tostada", 4], ["lactosa", 10]], og: 1.060, ibu: 30, lupulos: [["east-kent-goldings", 60, H, 1]], levadura: "s-04", macerado: 68 },
  { estilo: "oatmeal-stout", nombre: "Oatmeal stout", molienda: [["pale-ale-2row", 70], ["avena-hojuelas", 10], ["caramelo-60", 6], ["chocolate-malt", 8], ["cebada-tostada", 6]], og: 1.055, ibu: 32, lupulos: [["east-kent-goldings", 60, H, 1]], levadura: "s-04", macerado: 67 },
  { estilo: "foreign-extra-stout", nombre: "Foreign extra stout", molienda: [["pale-ale-2row", 80], ["caramelo-60", 6], ["chocolate-malt", 6], ["cebada-tostada", 8]], og: 1.068, ibu: 55, lupulos: [["magnum", 60, H, 1]], levadura: "s-04", macerado: 66 },
  { estilo: "wee-heavy", nombre: "Wee heavy", molienda: [["pale-ale-2row", 85], ["caramelo-60", 6], ["caramunich-ii", 5], ["melanoidin", 3], ["cebada-tostada", 1]], og: 1.085, ibu: 25, lupulos: [["east-kent-goldings", 60, H, 1]], levadura: "s-04", macerado: 68, hervor: 90 },
  { estilo: "blonde-ale", nombre: "Blonde ale", molienda: [["pale-ale-2row", 90], ["carahell-c15", 5], ["trigo-malteado", 5]], og: 1.045, ibu: 20, lupulos: [["cascade", 60, H, 0.7], ["cascade", 10, H, 0.3]], levadura: "us-05", macerado: 66 },
  { estilo: "american-pale-ale", nombre: "APA", molienda: [["pale-ale-2row", 90], ["caramelo-60", 5], ["carahell-c15", 5]], og: 1.052, ibu: 38, lupulos: [["magnum", 60, H, 0.4], ["cascade", 15, H, 0.3], ["citra", 5, H, 0.3]], dryHop: 60, levadura: "us-05", macerado: 66 },
  { estilo: "california-common", nombre: "California common", molienda: [["pale-ale-2row", 80], ["caramelo-60", 10], ["munich-i", 9], ["chocolate-malt", 1]], og: 1.050, ibu: 40, lupulos: [["northern-brewer", 60, H, 0.7], ["northern-brewer", 15, H, 0.3]], levadura: "w-34-70", macerado: 66 },
  { estilo: "american-porter", nombre: "Porter americana", molienda: [["pale-ale-2row", 75], ["munich-i", 8], ["caramelo-60", 8], ["chocolate-malt", 6], ["carafa-special-iii", 3]], og: 1.060, ibu: 40, lupulos: [["magnum", 60, H, 0.8], ["cascade", 15, H, 0.2]], levadura: "us-05", macerado: 67 },
  { estilo: "american-stout", nombre: "Stout americana", molienda: [["pale-ale-2row", 75], ["caramelo-60", 8], ["chocolate-malt", 8], ["cebada-tostada", 9]], og: 1.065, ibu: 55, lupulos: [["magnum", 60, H, 0.8], ["cascade", 15, H, 0.2]], levadura: "us-05", macerado: 66 },
  { estilo: "imperial-stout", nombre: "Imperial stout", molienda: [["pale-ale-2row", 78], ["caramelo-60", 6], ["chocolate-malt", 6], ["cebada-tostada", 6], ["carafa-special-iii", 4]], og: 1.095, ibu: 70, lupulos: [["magnum", 60, H, 1]], levadura: "us-05", macerado: 66, hervor: 90 },
  { estilo: "american-ipa", nombre: "American IPA", molienda: [["pale-ale-2row", 92], ["carahell-c15", 5], ["caramelo-60", 3]], og: 1.062, ibu: 60, lupulos: [["magnum", 60, H, 0.5], ["centennial", 15, H, 0.2], ["citra", 5, H, 0.15], ["mosaic", 20, W, 0.15]], dryHop: 100, levadura: "us-05", macerado: 66 },
  { estilo: "double-ipa", nombre: "Doble IPA", molienda: [["pale-ale-2row", 88], ["dextrosa", 8], ["carahell-c15", 4]], og: 1.075, ibu: 85, lupulos: [["magnum", 60, H, 0.6], ["centennial", 15, H, 0.15], ["citra", 20, W, 0.25]], dryHop: 150, levadura: "us-05", macerado: 65 },
  { estilo: "hazy-ipa", nombre: "Hazy IPA", molienda: [["pale-ale-2row", 70], ["avena-hojuelas", 15], ["trigo-malteado", 15]], og: 1.062, ibu: 40, lupulos: [["magnum", 60, H, 0.2], ["citra", 30, W, 0.5], ["mosaic", 30, W, 0.3]], dryHop: 150, levadura: "verdant-ipa", macerado: 67 },
  { estilo: "black-ipa", nombre: "Black IPA", molienda: [["pale-ale-2row", 85], ["carafa-special-iii", 8], ["carahell-c15", 5], ["caramelo-60", 2]], og: 1.065, ibu: 65, lupulos: [["magnum", 60, H, 0.6], ["centennial", 15, H, 0.2], ["citra", 5, H, 0.2]], dryHop: 80, levadura: "us-05", macerado: 66 },
  { estilo: "witbier", nombre: "Witbier", molienda: [["pilsner-alemana", 50], ["trigo-crudo", 45], ["avena-hojuelas", 5]], og: 1.048, ibu: 14, lupulos: [["saaz", 60, H, 1]], levadura: "be-256", macerado: 66, levaduraIdeal: "Witbier (WB-06 / 3944)" },
  { estilo: "belgian-pale-ale", nombre: "Belgian pale", molienda: [["pilsner-alemana", 80], ["caramunich-ii", 8], ["biscuit", 6], ["munich-i", 6]], og: 1.052, ibu: 25, lupulos: [["east-kent-goldings", 60, H, 0.8], ["saaz", 15, H, 0.2]], levadura: "be-256", macerado: 66 },
  { estilo: "saison", nombre: "Saison", molienda: [["pilsner-alemana", 85], ["trigo-malteado", 8], ["munich-i", 4], ["azucar-blanca", 3]], og: 1.055, ibu: 30, lupulos: [["east-kent-goldings", 60, H, 0.8], ["saaz", 10, H, 0.2]], levadura: "be-256", macerado: 64, levaduraIdeal: "Saison (Belle Saison / 3724)" },
  { estilo: "belgian-dubbel", nombre: "Dubbel", molienda: [["pilsner-alemana", 75], ["munich-i", 10], ["caramunich-ii", 6], ["special-b", 4], ["candi-oscuro", 5]], og: 1.068, ibu: 20, lupulos: [["east-kent-goldings", 60, H, 1]], levadura: "be-256", macerado: 66 },
  { estilo: "belgian-tripel", nombre: "Tripel", molienda: [["pilsner-alemana", 85], ["azucar-blanca", 15]], og: 1.080, ibu: 30, lupulos: [["magnum", 60, H, 0.8], ["saaz", 15, H, 0.2]], levadura: "be-256", macerado: 64, hervor: 90 },
  { estilo: "belgian-dark-strong-ale", nombre: "Quad", molienda: [["pilsner-alemana", 70], ["munich-i", 10], ["caramunich-ii", 5], ["special-b", 5], ["candi-oscuro", 10]], og: 1.090, ibu: 28, lupulos: [["magnum", 60, H, 1]], levadura: "be-256", macerado: 66, hervor: 90 },
  { estilo: "berliner-weisse", nombre: "Berliner weisse", molienda: [["pilsner-alemana", 50], ["trigo-malteado", 50]], og: 1.030, ibu: 5, lupulos: [["hallertau", 15, H, 1]], levadura: "us-05", macerado: 65, levaduraIdeal: "Lactobacillus + ale (agriado)" },
];

// ───────────── Fórmulas de referencia, escritas aparte del motor ─────────────
const GAL_POR_L = 0.264172;
const LB_POR_KG = 2.20462;
const tinsethUtil = (og: number, min: number) => 1.65 * Math.pow(0.000125, og - 1) * ((1 - Math.exp(-0.04 * min)) / 4.15);
export const ibuTinseth = (g: number, alfa: number, min: number, og: number, litros: number) =>
  (tinsethUtil(og, min) * (alfa / 100) * g * 1000) / litros;
const srmDaniels = (mcu: number) => (mcu > 10 ? 0.2 * mcu + 8.4 : mcu);
const srmMosher = (mcu: number) => 0.3 * mcu + 4.7;
const abvSimple = (og: number, fg: number) => (og - fg) * 131.25;

// ───────────── Construcción de la receta ─────────────
const VOLUMEN = 20;
const EFICIENCIA = 72;
const TRUB = 1.5;

function fermentable(insumo: string, id: string): Omit<ItemFermentableReceta, "kg"> {
  const c = CATALOGO_FERMENTABLES.find((f) => f.id === insumo);
  if (c) return { id, insumoId: c.id, nombre: c.nombre, categoria: c.categoria, ppg: c.ppg, lovibond: c.lovibond, costoKgCop: 0 };
  const p = PROPIOS[insumo];
  if (!p) throw new Error(`Insumo desconocido: ${insumo}`);
  return { id, insumoId: insumo, nombre: p.nombre, categoria: p.categoria, ppg: p.ppg, lovibond: p.lovibond, costoKgCop: 0 };
}
function alfaDe(lupulo: string): { nombre: string; alfa: number } {
  const c = CATALOGO_LUPULOS.find((l) => l.id === lupulo);
  if (c) return { nombre: c.nombre, alfa: c.alfaAcidos };
  const p = LUPULOS_PROPIOS[lupulo];
  if (!p) throw new Error(`Lúpulo desconocido: ${lupulo}`);
  return p;
}

export function construir(d: Diseno, zonaId: RecetaCervecera["zonaId"]): RecetaCervecera {
  const base = crearRecetaNueva(undefined, { id: `qa-${d.estilo}`, fecha: "2026-12-10" });
  const estilo = ESTILOS_BJCP.find((e) => e.id === d.estilo);
  if (!estilo) throw new Error(`Estilo desconocido: ${d.estilo}`);

  // Kilos: puntos buscados = Σ kg·lb·ppg·(ef. si es grano) / galones (azúcar sobre el post-hervor)
  const galFinal = VOLUMEN * GAL_POR_L;
  const galPost = (VOLUMEN + TRUB) * GAL_POR_L;
  const puntosPorKgTotal = d.molienda.reduce((s, [ins, pct]) => {
    const f = fermentable(ins, "x");
    const porKg = f.categoria === "azucar" ? (LB_POR_KG * f.ppg) / galPost : (LB_POR_KG * f.ppg * EFICIENCIA) / 100 / galFinal;
    return s + (pct / 100) * porKg;
  }, 0);
  const kgTotal = ((d.og - 1) * 1000) / puntosPorKgTotal;
  const fermentables = d.molienda.map(([ins, pct], i) => ({ ...fermentable(ins, `f${i}`), kg: Number(((kgTotal * pct) / 100).toFixed(3)) }));

  // Gramos: Tinseth clásico a nivel del mar con la OG y el volumen post-hervor frío
  const litrosPost = VOLUMEN + TRUB;
  const lupulos: ItemLupuloReceta[] = d.lupulos.map(([lup, min, uso, frac], i) => {
    const { nombre, alfa } = alfaDe(lup);
    // Whirlpool: se estima como 1/3 de un hervor de los mismos minutos (aprox. 80–85 °C)
    const minEq = uso === W ? min / 3 : min;
    const g = (d.ibu * frac) / ibuTinseth(1, alfa, minEq, d.og, litrosPost);
    return { id: `l${i}`, insumoId: lup, nombre, gramos: Math.round(g), alfaAcidos: alfa, minutos: min, uso, costoKgCop: 0 };
  });
  if (d.dryHop) {
    const c = alfaDe("citra");
    lupulos.push({ id: "dh", insumoId: "citra", nombre: c.nombre, gramos: d.dryHop, alfaAcidos: c.alfa, minutos: 0, uso: "dryhop", costoKgCop: 0 });
  }

  return {
    ...base,
    id: `qa-${d.estilo}`,
    nombre: d.nombre,
    estiloId: estilo.id,
    estiloNombre: estilo.nombre,
    zonaId,
    volumenFinalLitros: VOLUMEN,
    eficienciaBrewhousePct: EFICIENCIA,
    perdidaTrubLitros: TRUB,
    tiempoHervorMin: d.hervor ?? 60,
    tempMaceracionObjetivoC: d.macerado,
    fermentables,
    lupulos,
    levaduraId: d.levadura,
    minutosWhirlpool: 0,
    tempWhirlpoolC: 80,
  };
}

// ───────────── Revisión ─────────────
const dentro = (v: number, min: number, max: number, tol = 0) => v >= min - tol && v <= max + tol;
const r1 = (x: number) => Number(x.toFixed(1));

export interface Fila {
  estilo: string;
  codigo: string;
  nombre: string;
  ogBuscada: number;
  og: number;
  fg: number;
  abv: number;
  ibu: number;
  ibuBuscado: number;
  ibuTinsethMotorOg: number;
  srm: number;
  srmDaniels: number;
  srmMosher: number;
  mcu: number;
  abvSimple: number;
  rangos: Pick<EstiloBjcpReferencia, "ogMin" | "ogMax" | "fgMin" | "fgMax" | "ibuMin" | "ibuMax" | "srmMin" | "srmMax" | "abvMin" | "abvMax">;
  fuera: string[];
  consejos: { id: string; arregla: boolean | null; detalle: string }[];
  medellin: { ibu: number; ibuMar: number; perdidaPct: number; ibuConCompensacion: number; ibuTrasAplicar: number; gramosExtra: number };
  agua: { ph: number; ca: number; mg: number; na: number; so4: number; cl: number; so4cl: number; alerta: string | null; avisos: string[] };
  escalado: { ok: boolean; detalle: string };
  guardado: { ok: boolean; detalle: string };
  levaduraIdeal?: string;
}

const METRICA_CONSEJO: Record<string, (m: ReturnType<typeof calcularTodoEnTs>["metricas"], e: EstiloBjcpReferencia) => boolean> = {
  og: (m, e) => dentro(m.og, e.ogMin, e.ogMax),
  ibu: (m, e) => dentro(m.ibuRealAltura, e.ibuMin, e.ibuMax),
  srm: (m, e) => dentro(m.srm, e.srmMin, e.srmMax),
  fg: (m, e) => dentro(m.fg, e.fgMin, e.fgMax),
  abv: (m, e) => dentro(m.abv, e.abvMin, e.abvMax),
};

export function revisar(d: Diseno): Fila {
  const e = ESTILOS_BJCP.find((x) => x.id === d.estilo)!;
  const mar = construir(d, "nivel-mar");
  const { metricas: m, agua: aguaMar } = calcularTodoEnTs(mar);

  // B: Tinseth clásico con la OG del motor, solo adiciones de hervor (sin whirlpool)
  const litrosPost = aguaMar.volumenPostHervorFrioLitros;
  const ibuRef = mar.lupulos
    .filter((l) => l.uso === "hervor")
    .reduce((s, l) => s + ibuTinseth(l.gramos, l.alfaAcidos, Math.min(l.minutos, mar.tiempoHervorMin), m.og, litrosPost), 0);
  const ibuMotorSoloHervor = mar.lupulos.filter((l) => l.uso === "hervor").reduce((s, l) => s + (m.ibusPorAdicion[l.id] ?? 0), 0);

  const fuera: string[] = [];
  if (!dentro(m.og, e.ogMin, e.ogMax)) fuera.push(`OG ${m.og}`);
  if (!dentro(m.fg, e.fgMin, e.fgMax)) fuera.push(`FG ${m.fg}`);
  if (!dentro(m.ibuRealAltura, e.ibuMin, e.ibuMax)) fuera.push(`IBU ${m.ibuRealAltura}`);
  if (!dentro(m.srm, e.srmMin, e.srmMax)) fuera.push(`SRM ${m.srm}`);
  if (!dentro(m.abv, e.abvMin, e.abvMax)) fuera.push(`ABV ${m.abv}`);

  // F: cada consejo con acciones: ¿la primera acción deja la cifra dentro del estilo?
  const consejos = consejosDeEstilo(mar, e).map((c) => {
    const verificar = METRICA_CONSEJO[c.id];
    const accion = c.acciones?.[0];
    if (!verificar || !accion) return { id: c.id, arregla: null, detalle: c.titulo };
    const nueva = { ...mar, ...accion.cambios } as RecetaCervecera;
    const m2 = calcularTodoEnTs(nueva).metricas;
    return { id: c.id, arregla: verificar(m2, e), detalle: `${c.titulo} → «${accion.etiqueta}»` };
  });

  // G: Medellín, compensación de altitud aplicada
  const med = construir(d, "medellin");
  const mm = calcularTodoEnTs(med).metricas;
  const compensada = { ...med, ...aplicarCompensacionAltitud(med, mm) };
  const mc = calcularTodoEnTs(compensada).metricas;

  // H: agua de Medellín (EPM) con el objetivo del estilo y las sales sugeridas
  const { agua: aguaMed } = calcularTodoEnTs(med);
  const q = quimicaDeReceta(med, aguaMed).quimica;
  const p = q.perfilResultante;

  // I: escalar a 200 L y volver
  const ida = escalarReceta(mar, 200, { escalarEquipo: true });
  const vuelta = escalarReceta(ida, 20, { escalarEquipo: true });
  const mIda = calcularTodoEnTs(ida).metricas;
  const mVuelta = calcularTodoEnTs(vuelta).metricas;
  const escaladoOk =
    Math.abs(mIda.og - m.og) <= 0.001 && Math.abs(mIda.ibuRealAltura - m.ibuRealAltura) <= 1 &&
    mVuelta.og === m.og && mVuelta.ibuRealAltura === m.ibuRealAltura && mVuelta.srm === m.srm;

  // J: guardar y leer
  const leida = normalizarReceta(JSON.parse(JSON.stringify(mar))).receta;
  const mLeida = leida ? calcularTodoEnTs(leida).metricas : null;
  const guardadoOk = !!mLeida && mLeida.og === m.og && mLeida.fg === m.fg && mLeida.ibuRealAltura === m.ibuRealAltura && mLeida.srm === m.srm;

  return {
    estilo: e.id,
    codigo: e.codigoBjcp,
    nombre: e.nombre,
    ogBuscada: d.og,
    og: m.og,
    fg: m.fg,
    abv: m.abv,
    ibu: m.ibuRealAltura,
    ibuBuscado: d.ibu,
    ibuTinsethMotorOg: r1(ibuRef - ibuMotorSoloHervor),
    srm: m.srm,
    srmDaniels: r1(srmDaniels(m.mcu)),
    srmMosher: r1(srmMosher(m.mcu)),
    mcu: m.mcu,
    abvSimple: r1(abvSimple(m.og, m.fg)),
    rangos: { ogMin: e.ogMin, ogMax: e.ogMax, fgMin: e.fgMin, fgMax: e.fgMax, ibuMin: e.ibuMin, ibuMax: e.ibuMax, srmMin: e.srmMin, srmMax: e.srmMax, abvMin: e.abvMin, abvMax: e.abvMax },
    fuera,
    consejos,
    medellin: {
      ibu: mm.ibuRealAltura,
      ibuMar: mm.ibuNivelMar,
      perdidaPct: r1((1 - mm.ibuRealAltura / mm.ibuNivelMar) * 100),
      ibuConCompensacion: mm.ibuConCompensacion,
      ibuTrasAplicar: mc.ibuRealAltura,
      gramosExtra: mm.gramosExtraCompensacionAltura,
    },
    agua: {
      ph: Number(q.phMaceracionEstimado.toFixed(2)),
      ca: Math.round(p.ca), mg: Math.round(p.mg), na: Math.round(p.na), so4: Math.round(p.so4), cl: Math.round(p.cl),
      so4cl: Number(q.ratioSo4Cl.toFixed(2)),
      alerta: q.alertaPh,
      avisos: q.avisos,
    },
    escalado: { ok: escaladoOk, detalle: `200 L: OG ${mIda.og} IBU ${mIda.ibuRealAltura} · vuelta: OG ${mVuelta.og} IBU ${mVuelta.ibuRealAltura} SRM ${mVuelta.srm}` },
    guardado: { ok: guardadoOk, detalle: mLeida ? `OG ${mLeida.og} FG ${mLeida.fg} IBU ${mLeida.ibuRealAltura}` : "no se pudo leer" },
    levaduraIdeal: d.levaduraIdeal,
  };
}

// Solo al correrlo directo (las pruebas importan las recetas sin escribir nada)
const esPrincipal = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (esPrincipal) {
  const filas = DISENOS.map(revisar);
  const salida = path.join("docs", "qa-2026-12-10", "banco-recetas.json");
  fs.mkdirSync(path.dirname(salida), { recursive: true });
  fs.writeFileSync(salida, JSON.stringify(filas, null, 2));

  // ───────────── Resumen en consola ─────────────
  const n = filas.length;
  const cuenta = (f: (x: Fila) => boolean) => filas.filter(f).length;
  console.log(`Recetas: ${n}`);
  console.log(`A · OG del motor = buscada (±0.001): ${cuenta((x) => Math.abs(x.og - x.ogBuscada) <= 0.001)}/${n}`);
  console.log(`B · IBU de hervor del motor = Tinseth clásico (±0.5): ${cuenta((x) => Math.abs(x.ibuTinsethMotorOg) <= 0.5)}/${n}`);
  for (const k of ["OG", "FG", "IBU", "SRM", "ABV"]) {
    console.log(`   fuera del estilo por ${k}: ${cuenta((x) => x.fuera.some((f) => f.startsWith(k + " ")))}`);
  }
  const conAccion = filas.flatMap((x) => x.consejos.filter((c) => c.arregla !== null).map((c) => ({ ...c, estilo: x.estilo })));
  console.log(`F · consejos con acción que dejan la cifra en el estilo: ${conAccion.filter((c) => c.arregla).length}/${conAccion.length}`);
  console.log(`G · Medellín: compensación devuelve el IBU de mar (±1): ${cuenta((x) => Math.abs(x.medellin.ibuTrasAplicar - x.medellin.ibuMar) <= 1)}/${n}`);
  console.log(`H · pH de empaste 5.2–5.6 con sales sugeridas: ${cuenta((x) => x.agua.ph >= 5.2 && x.agua.ph <= 5.6)}/${n} · Ca ≥ 50: ${cuenta((x) => x.agua.ca >= 50)}/${n}`);
  console.log(`I · escalar 20→200→20 L sin cambios: ${cuenta((x) => x.escalado.ok)}/${n}`);
  console.log(`J · guardar y leer sin cambios: ${cuenta((x) => x.guardado.ok)}/${n}`);
  console.log(`\nDetalle en ${salida}`);
}
