/**
 * QUÍMICA DE pH: ácidos, acidez del grano y corrección de un pH medido.
 *
 * Todo se cuenta en miliequivalentes (mEq) de protones:
 * - Un ácido entrega tantos mEq como protones suelta hasta el pH final (fracciones de Henderson-Hasselbalch).
 * - El grano y el mosto resisten el cambio de pH con un tampón en mEq por unidad de pH.
 * - El agua resiste por su alcalinidad (sistema carbonato).
 */
import type { CategoriaFermentable, ItemFermentableReceta } from "./types";
import { enrutar } from "./puente-motor";

// ───────────────────────── Ácidos y bases ─────────────────────────

export type IdAcido =
  | "fosforico-85"
  | "fosforico-75"
  | "fosforico-10"
  | "lactico-88"
  | "lactico-80"
  | "citrico"
  | "citrico-monohidrato";

export interface AcidoCervecero {
  id: IdAcido;
  nombre: string;
  /** "ml" para líquidos, "g" para polvo. */
  unidad: "ml" | "g";
  /** Milimoles de ácido por ml (o por g). */
  mmolPorUnidad: number;
  pKa: readonly number[];
  nota: string;
}

/** mmol/ml = densidad (g/ml) × fracción en peso / masa molar × 1000. */
const mmol = (densidad: number, fraccion: number, masaMolar: number) =>
  (densidad * fraccion * 1000) / masaMolar;

export const ACIDOS: readonly AcidoCervecero[] = [
  {
    id: "fosforico-85",
    nombre: "Ácido fosfórico 85 %",
    unidad: "ml",
    mmolPorUnidad: mmol(1.685, 0.85, 97.994),
    pKa: [2.15, 7.2, 12.35],
    nota: "Sabor neutro. El más usado en planta.",
  },
  {
    id: "fosforico-75",
    nombre: "Ácido fosfórico 75 %",
    unidad: "ml",
    mmolPorUnidad: mmol(1.579, 0.75, 97.994),
    pKa: [2.15, 7.2, 12.35],
    nota: "Grado alimenticio común en Colombia.",
  },
  {
    id: "fosforico-10",
    nombre: "Ácido fosfórico 10 %",
    unidad: "ml",
    mmolPorUnidad: mmol(1.053, 0.1, 97.994),
    pKa: [2.15, 7.2, 12.35],
    nota: "Diluido: más fácil de dosificar en lotes pequeños.",
  },
  {
    id: "lactico-88",
    nombre: "Ácido láctico 88 %",
    unidad: "ml",
    mmolPorUnidad: mmol(1.209, 0.88, 90.08),
    pKa: [3.86],
    nota: "Puede notarse en el sabor por encima de ~3 % del grist en equivalente.",
  },
  {
    id: "lactico-80",
    nombre: "Ácido láctico 80 %",
    unidad: "ml",
    mmolPorUnidad: mmol(1.19, 0.8, 90.08),
    pKa: [3.86],
    nota: "Presentación de algunos proveedores locales.",
  },
  {
    // C6H8O7 anhidro: 192.12 g/mol
    id: "citrico",
    nombre: "Ácido cítrico anhidro (polvo)",
    unidad: "g",
    mmolPorUnidad: 1000 / 192.12,
    pKa: [3.13, 4.76, 6.4],
    nota: "Mira la etiqueta: si dice monohidrato, elige esa opción (lleva ~9 % más). Puede dar notas cítricas en dosis altas.",
  },
  {
    // C6H8O7·H2O: 210.14 g/mol (el más común en tiendas)
    id: "citrico-monohidrato",
    nombre: "Ácido cítrico monohidrato (polvo)",
    unidad: "g",
    mmolPorUnidad: 1000 / 210.14,
    pKa: [3.13, 4.76, 6.4],
    nota: "El cítrico más común en tiendas. Puede dar notas cítricas en dosis altas.",
  },
] as const;

export const ID_ACIDO_DEFECTO: IdAcido = "lactico-88";

/** Ácidos líquidos concentrados (≥ 75 %): piden guantes, gafas y diluir echando el ácido sobre agua. */
export const ACIDOS_CONCENTRADOS: ReadonlySet<IdAcido> = new Set<IdAcido>(["fosforico-85", "fosforico-75", "lactico-88", "lactico-80"]);

export function obtenerAcido(id: string | null | undefined): AcidoCervecero {
  return ACIDOS.find((a) => a.id === id) ?? ACIDOS.find((a) => a.id === ID_ACIDO_DEFECTO)!;
}

/** Protones que suelta un mol de ácido desde su forma neutra hasta el pH dado. */
export function equivalentesPorMol(pKa: readonly number[], pH: number): number {
  const h = Math.pow(10, -pH);
  const n = pKa.length;
  const terminos: number[] = [];
  let productoKa = 1;
  for (let k = 0; k <= n; k++) {
    if (k > 0) productoKa *= Math.pow(10, -pKa[k - 1]);
    terminos.push(Math.pow(h, n - k) * productoKa);
  }
  const total = terminos.reduce((s, t) => s + t, 0);
  return terminos.reduce((s, t, k) => s + k * (t / total), 0);
}

/** mEq de protones que entrega una cantidad (ml o g) de ácido al llegar al pH final. */
export function meqDeAcido(acido: AcidoCervecero, cantidad: number, phFinal: number): number {
  return Math.max(0, cantidad) * acido.mmolPorUnidad * equivalentesPorMol(acido.pKa, phFinal);
}

/** Cantidad (ml o g) de ácido para entregar unos mEq al llegar al pH final. */
export function cantidadDeAcido(acido: AcidoCervecero, meq: number, phFinal: number): number {
  const porUnidad = acido.mmolPorUnidad * equivalentesPorMol(acido.pKa, phFinal);
  return porUnidad > 0 ? Math.max(0, meq) / porUnidad : 0;
}

/**
 * Convierte una dosis de un ácido a la de otro que entregue los mismos protones al pH final.
 * No se convierte por moles: a pH 5.3 el cítrico suelta ~1.85 H⁺/mol y el láctico ~0.97.
 * Si phFinal es el pH que resuelve el empaste, el pH no cambia (la raíz es la misma).
 */
export function convertirDosisAcido(
  de: AcidoCervecero,
  cantidad: number,
  a: AcidoCervecero,
  phFinal: number
): number {
  return cantidadDeAcido(a, meqDeAcido(de, cantidad, phFinal), phFinal);
}

/**
 * Bicarbonato de sodio: 84.007 g/mol y se cuenta 1 mEq por mmol.
 * En sistema cerrado a pH 5.3 consume ~0.92 H⁺/mmol (1/(1+10^(pH−6.35))): al subir el pH
 * se echa ~8 % de menos, la dirección segura. Se deja así a propósito.
 */
export const MEQ_POR_G_BICARBONATO = 1000 / 84.007;
/** Malta acidulada: ~3 % de ácido láctico en peso. */
export const FRACCION_LACTICO_MALTA_ACIDULADA = 0.03;
const MMOL_LACTICO_POR_KG_ACIDULADA = (FRACCION_LACTICO_MALTA_ACIDULADA * 1e6) / 90.08;
const PKA_LACTICO = [3.86] as const;

export function meqDeMaltaAcidulada(kg: number, phFinal: number): number {
  return Math.max(0, kg) * MMOL_LACTICO_POR_KG_ACIDULADA * equivalentesPorMol(PKA_LACTICO, phFinal);
}

export function kgMaltaAciduladaParaMeq(meq: number, phFinal: number): number {
  const porKg = MMOL_LACTICO_POR_KG_ACIDULADA * equivalentesPorMol(PKA_LACTICO, phFinal);
  return porKg > 0 ? Math.max(0, meq) / porKg : 0;
}

// ───────────────────────── Grano ─────────────────────────

export const ID_MALTA_ACIDULADA = "acidulada";

/**
 * pH en agua destilada (DI) y tampón (mEq/kg·pH) por malta.
 * Aproximaciones a partir de las mediciones de Kai Troester (braukaiser.com):
 * - base: 5.8 a 5.5 según el color; trigo y copos algo más altos.
 * - caramelo: pH = 5.22 − 0.00504 · °L (Troester); dextrinas claras hacia 5.5.
 * - tostadas: ~4.7, con tampón alto; galleta/biscuit hacia 5.2.
 *
 * Contraste de las tostadas con datos publicados (pruebas/agua.test.ts):
 * - Palmer, BYO Water Bootcamp 2023 (mini-macerados a 4 L/kg): base + 10 % caramelo + 10 % tostada
 *   mide 5.3 con agua RA −70 y queda 0.2–0.4 por debajo de la base sola. El modelo da 5.26 y 0.36.
 * - Palmer, ASBC 2016: una stout con RA 14 midió 5.3 (sin grist publicado); su porter con 10 % de
 *   tostadas en agua destilada, 5.43. El modelo da ~5.5 para una stout seca y ~5.3 para esa porter.
 * - Troester (citado en BYO, Mr. Wizard): el color de tostadas no baja el empaste de ~5.1.
 * Los datos discrepan entre sí ±0.15–0.3 en oscuras, así que se dejan los valores y la interfaz
 * avisa ±0.15 en cervezas oscuras. Lo que da precisión es medir y corregir.
 */
export function perfilAcidezMalta(item: Pick<ItemFermentableReceta, "insumoId" | "categoria" | "lovibond">): {
  phDI: number;
  tampon: number;
} {
  const L = Math.max(0, item.lovibond);
  const categoria: CategoriaFermentable = item.categoria;
  if (item.insumoId === "trigo-malteado") return { phDI: 5.95, tampon: 38 };
  switch (categoria) {
    case "base":
      return { phDI: Math.max(5.4, 5.8 - 0.022 * L), tampon: 38 };
    case "adjunto":
      return { phDI: 5.95, tampon: 25 };
    case "caramelo":
      return { phDI: L <= 10 ? 5.6 - 0.04 * L : Math.max(4.5, 5.22 - 0.00504 * L), tampon: 80 };
    case "tostada":
      return L < 100
        ? { phDI: Math.max(4.75, 5.35 - 0.006 * L), tampon: 60 }
        : { phDI: 4.7, tampon: 110 };
    case "azucar":
    default:
      return { phDI: 7, tampon: 0 };
  }
}

export interface AcidezGrano {
  /** pH del empaste con agua destilada y sin ácido. */
  phDI: number;
  /** Tampón total del empaste (mEq por unidad de pH). */
  tamponTotalMeqPh: number;
  /** Tampón medio por kilo, para el corrector. */
  tamponMedioMeqKgPh: number;
  kgMaltaAcidulada: number;
  kgGrano: number;
}

export function acidezDelGrano(fermentables: readonly ItemFermentableReceta[]): AcidezGrano {
  let suma = 0;
  let tampon = 0;
  let kgGrano = 0;
  let kgMaltaAcidulada = 0;
  for (const f of fermentables) {
    if (f.categoria === "azucar") continue;
    const kg = Math.max(0, f.kg);
    kgGrano += kg;
    if (f.insumoId === ID_MALTA_ACIDULADA) kgMaltaAcidulada += kg;
    const p = perfilAcidezMalta(f);
    suma += kg * p.tampon * p.phDI;
    tampon += kg * p.tampon;
  }
  return {
    phDI: tampon > 0 ? suma / tampon : 5.75,
    tamponTotalMeqPh: tampon,
    tamponMedioMeqKgPh: kgGrano > 0 ? tampon / kgGrano : 38,
    kgMaltaAcidulada,
    kgGrano,
  };
}

/** Rango sano del empaste a temperatura ambiente (Palmer: 5.2–5.6). */
export const PH_EMPASTE_SANO_MIN = 5.2;
export const PH_EMPASTE_SANO_MAX = 5.6;
/** Por debajo de esto la dosis de ácido es peligrosa para el lote (enzimas, sabor). */
export const PH_EMPASTE_PELIGRO = 4.8;

/**
 * pH del empaste a temperatura ambiente. Resuelve F(pH) = 0 con
 *   F(pH) = pH − pH_DI − (AR − ácido(pH) − acidulada(pH)) / tampón
 * AR: alcalinidad residual del agua de empaste en mEq. Con ~3 L/kg equivale a Kolbach
 * (~0.0016 pH por ppm de AR). El ácido suelta más protones cuanto más alto el pH, así que F es
 * creciente y la raíz es única: bisección en [0, 14], robusta con dosis enormes (más ácido nunca
 * sube el pH). No se recorta el resultado: un pH por debajo de 4.8 se avisa, no se esconde.
 */
export function estimarPhEmpaste(params: {
  acidez: AcidezGrano;
  alcalinidadResidualPpm: number;
  litrosEmpaste: number;
  acido: AcidoCervecero;
  cantidadAcidoEmpaste: number;
}): number {
  const { acidez, alcalinidadResidualPpm, litrosEmpaste, acido, cantidadAcidoEmpaste } = params;
  const tampon = Math.max(1, acidez.tamponTotalMeqPh);
  const raMeq = (alcalinidadResidualPpm / 50) * Math.max(0, litrosEmpaste);
  const f = (ph: number) =>
    ph -
    acidez.phDI -
    (raMeq - meqDeAcido(acido, cantidadAcidoEmpaste, ph) - meqDeMaltaAcidulada(acidez.kgMaltaAcidulada, ph)) /
      tampon;
  let bajo = 0;
  let alto = 14;
  if (!(f(bajo) < 0)) return bajo;
  if (!(f(alto) > 0)) return alto;
  for (let i = 0; i < 60; i++) {
    const medio = (bajo + alto) / 2;
    if (f(medio) > 0) alto = medio;
    else bajo = medio;
  }
  return (bajo + alto) / 2;
}

// ───────────────────────── Agua (sistema carbonato) ─────────────────────────

const PKA1_CARBONICO = 6.35;
const PKA2_CARBONICO = 10.33;

/** Alcalinidad (mEq/L) que aporta 1 mmol/L de carbono inorgánico a un pH dado, más H⁺/OH⁻ libres. */
function alcalinidadMeqL(carbonoTotalMmolL: number, pH: number): number {
  const h = Math.pow(10, -pH);
  const k1 = Math.pow(10, -PKA1_CARBONICO);
  const k2 = Math.pow(10, -PKA2_CARBONICO);
  const d = h * h + h * k1 + k1 * k2;
  const carga = (h * k1 + 2 * k1 * k2) / d;
  const oh = 1e-14 / h;
  return carbonoTotalMmolL * carga + (oh - h) * 1000;
}

/**
 * mEq de ácido para llevar agua de un pH a otro, conociendo su alcalinidad (ppm como CaCO₃).
 * Supone sistema cerrado: el CO₂ no escapa durante la dosificación (lo usual en un tanque).
 */
export function meqParaAcidificarAgua(
  litros: number,
  alcalinidadPpmCaCO3: number,
  phInicial: number,
  phObjetivo: number
): number {
  const alcInicialMeqL = Math.max(0, alcalinidadPpmCaCO3) / 50;
  const porMmol = alcalinidadMeqL(1, phInicial) - alcalinidadMeqL(0, phInicial);
  const libres = alcalinidadMeqL(0, phInicial);
  const carbonoTotal = porMmol > 0 ? Math.max(0, (alcInicialMeqL - libres) / porMmol) : 0;
  const alcFinalMeqL = alcalinidadMeqL(carbonoTotal, phObjetivo);
  return Math.max(0, (alcInicialMeqL - alcFinalMeqL) * Math.max(0, litros));
}

/** pH al que se lleva el agua de lavado (meta usual 5.5–6.0: no extrae taninos). */
export const PH_LAVADO_OBJETIVO = 5.6;
/** Por debajo de esta alcalinidad (ppm como CaCO₃, agua de ósmosis o muy blanda) no hace falta ácido. */
export const ALCALINIDAD_MINIMA_ACIDIFICAR = 10;
/** Umbral de sabor del ácido láctico en el mosto (~400 mg/L). */
export const UMBRAL_LACTICO_MG_L = 400;
export const MASA_MOLAR_LACTICO = 90.08;

// ───────────────────────── Corrector de pH medido ─────────────────────────

export type ContextoPh = "empaste" | "mosto" | "agua";

/**
 * Tampón del mosto ya separado del grano: ~0.4 mEq por litro, por pH y por °Plato.
 * La regla de campo (1 ml de láctico 88 % baja 0.1 en 19 L) da ~0.48 a 12 °P: con 0.4 la dosis
 * sale ~17 % corta, que es la dirección segura porque se echa en dos tandas y se vuelve a medir.
 */
export const TAMPON_MOSTO_MEQ_L_PH_PLATO = 0.4;

/** Coeficiente de temperatura del pH del mosto: lee ~0.0055 más bajo por cada °C sobre 25 °C. */
export const COEF_TEMPERATURA_PH = 0.0055;

/** Rangos con los que el corrector da una dosis. Fuera de ellos pide revisar antes de echar nada. */
export const RANGOS_CORRECTOR: Record<
  ContextoPh,
  { medido: readonly [number, number]; objetivo: readonly [number, number] }
> = {
  empaste: { medido: [4.5, 6.5], objetivo: [5.0, 5.8] },
  mosto: { medido: [4.5, 6.5], objetivo: [4.8, 5.6] },
  agua: { medido: [5.0, 10], objetivo: [5.0, 7.0] },
};
/** En empaste y mosto, una corrección de más de 0.5 de pH suele ser un error de medida. */
export const SALTO_MAXIMO_CORRECTOR = 0.5;

export interface EntradaCorrectorPh {
  contexto: ContextoPh;
  phMedido: number;
  phObjetivo: number;
  /** Temperatura de la muestra al medir. Por encima de 25 °C el pH del mosto lee más bajo. */
  tempMuestraC: number;
  acidoId: IdAcido;
  // empaste
  kgGrano: number;
  tamponKgPh: number;
  // mosto y agua
  litros: number;
  platoMosto: number;
  alcalinidadPpmCaCO3: number;
}

export interface ResultadoCorrectorPh {
  /**
   * bajar / subir: hay dosis. en-rango: no hace falta corregir.
   * revisar: datos fuera de rango (no se da dosis). sin-datos: faltan kilos o litros.
   * sin-alcalinidad: agua de ósmosis o muy blanda, no hace falta ácido.
   */
  direccion: "bajar" | "subir" | "en-rango" | "revisar" | "sin-datos" | "sin-alcalinidad";
  /** Explicación corta cuando no hay dosis (o por qué no hace falta). */
  mensaje: string | null;
  phMedidoA25C: number;
  meq: number;
  acido: AcidoCervecero;
  cantidad: number;
  /** Primera tanda recomendada: 2/3 de la dosis, mezclar y volver a medir. */
  cantidadPrimeraTanda: number;
  bicarbonatoGramos: number;
  sodioAgregadoPpm: number | null;
  maltaAciduladaKg: number | null;
  tamponTotal: number;
  avisos: string[];
}

/**
 * pH equivalente a 25 °C de una muestra de empaste o mosto medida en caliente:
 * +0.0055 por °C sobre 25 °C (tope 80 °C), continuo, sin saltos. El agua sola no se corrige.
 * La compensación automática (ATC) del pH-metro corrige el electrodo, no la química de la muestra.
 */
export function phA25C(phMedido: number, tempMuestraC: number, contexto: ContextoPh): number {
  if (contexto === "agua" || !(tempMuestraC > 25)) return phMedido;
  return phMedido + COEF_TEMPERATURA_PH * (Math.min(80, tempMuestraC) - 25);
}

const fmtPh = (n: number) => n.toFixed(2);

function corregirPhMedidoEnTs(e: EntradaCorrectorPh): ResultadoCorrectorPh {
  const acido = obtenerAcido(e.acidoId);
  const avisos: string[] = [];
  const phMedido = phA25C(e.phMedido, e.tempMuestraC, e.contexto);
  const delta = phMedido - e.phObjetivo;
  const rango = RANGOS_CORRECTOR[e.contexto] ?? RANGOS_CORRECTOR.empaste;

  const vacio = (direccion: ResultadoCorrectorPh["direccion"], mensaje: string): ResultadoCorrectorPh => ({
    direccion,
    mensaje,
    phMedidoA25C: Number.isFinite(phMedido) ? Number(phMedido.toFixed(2)) : 0,
    meq: 0,
    acido,
    cantidad: 0,
    cantidadPrimeraTanda: 0,
    bicarbonatoGramos: 0,
    sodioAgregadoPpm: null,
    maltaAciduladaKg: null,
    tamponTotal: 0,
    avisos,
  });

  const numeros = [e.phMedido, e.phObjetivo, e.tempMuestraC, e.kgGrano, e.tamponKgPh, e.litros, e.platoMosto, e.alcalinidadPpmCaCO3];
  if (!numeros.every(Number.isFinite)) return vacio("sin-datos", "Faltan datos: revisa los campos.");

  if (phMedido - e.phMedido >= 0.02) {
    avisos.push(
      `La muestra a ${Math.round(e.tempMuestraC)} °C equivale a pH ${fmtPh(phMedido)} a 25 °C. Los rangos de referencia son a temperatura ambiente; la compensación ATC del pH-metro no corrige esto.`
    );
  }

  if (e.contexto === "empaste" && !(e.kgGrano > 0)) {
    return vacio("sin-datos", "Escribe los kilos de grano que hay en el macerador.");
  }
  if (e.contexto !== "empaste" && !(e.litros > 0)) {
    return vacio("sin-datos", e.contexto === "agua" ? "Escribe los litros de agua." : "Escribe los litros de mosto.");
  }

  const [medMin, medMax] = rango.medido;
  if (phMedido < medMin || phMedido > medMax) {
    const que = e.contexto === "empaste" ? "Un empaste" : e.contexto === "mosto" ? "Un mosto" : "El agua de acueducto";
    return vacio(
      "revisar",
      `${que} no suele dar pH ${fmtPh(phMedido)} (lo normal: ${medMin}–${medMax}). Revisa la calibración del pH-metro con las soluciones 4 y 7, y mide con la muestra fría.`
    );
  }
  const [objMin, objMax] = rango.objetivo;
  if (e.phObjetivo < objMin || e.phObjetivo > objMax) {
    const extra =
      e.contexto === "mosto"
        ? " Para agriar en olla (kettle sour) esta cuenta no sirve: por debajo de 4.8 el tampón del mosto cambia mucho."
        : e.contexto === "agua"
          ? " Lo usual para el lavado es 5.5–6.0."
          : " Lo usual es 5.2–5.6.";
    return vacio("revisar", `Busca un pH entre ${objMin} y ${objMax}.${extra}`);
  }

  if (e.contexto !== "agua" && Math.abs(delta) > SALTO_MAXIMO_CORRECTOR) {
    return vacio(
      "revisar",
      `Te faltan ${fmtPh(Math.abs(delta))} de pH: es demasiado para corregir de una. Recalibra el pH-metro, enfría la muestra y vuelve a medir. Si se confirma, revisa el agua y las sales antes de echar ácido.`
    );
  }

  if (e.contexto === "agua") {
    if (delta < 0.02) {
      return vacio("en-rango", "El agua ya está en ese pH o por debajo: no le eches ácido. Al agua de lavado no hace falta subirle el pH.");
    }
    if (e.alcalinidadPpmCaCO3 < ALCALINIDAD_MINIMA_ACIDIFICAR) {
      return vacio(
        "sin-alcalinidad",
        "Con agua de ósmosis o muy blanda no hace falta ácido: tiene tan poca alcalinidad que su pH se mueve con nada y no dice mucho."
      );
    }
  }

  let tamponTotal = 0;
  let meq = 0;
  if (e.contexto === "empaste") {
    tamponTotal = e.kgGrano * Math.max(10, e.tamponKgPh);
    meq = Math.abs(delta) * tamponTotal;
  } else if (e.contexto === "mosto") {
    tamponTotal = e.litros * TAMPON_MOSTO_MEQ_L_PH_PLATO * Math.max(1, e.platoMosto);
    meq = Math.abs(delta) * tamponTotal;
  } else {
    meq = meqParaAcidificarAgua(e.litros, e.alcalinidadPpmCaCO3, phMedido, e.phObjetivo);
  }

  if (Math.abs(delta) < 0.02 || meq < 0.05) {
    return { ...vacio("en-rango", "Ya estás en el pH que buscas: no hace falta corregir."), tamponTotal: Number(tamponTotal.toFixed(0)) };
  }
  const direccion: ResultadoCorrectorPh["direccion"] = delta > 0 ? "bajar" : "subir";

  const cantidad = direccion === "bajar" ? cantidadDeAcido(acido, meq, e.phObjetivo) : 0;
  const bicarbonatoGramos = direccion === "subir" ? meq / MEQ_POR_G_BICARBONATO : 0;
  const litrosParaSodio = e.contexto === "empaste" ? e.kgGrano * 3 : e.litros;
  const sodioAgregadoPpm =
    direccion === "subir" && litrosParaSodio > 0
      ? (bicarbonatoGramos * 1000 * (22.99 / 84.007)) / litrosParaSodio
      : null;

  const maltaAciduladaKg =
    direccion === "bajar" && e.contexto === "empaste" ? kgMaltaAciduladaParaMeq(meq, e.phObjetivo) : null;

  if (direccion === "bajar" && e.contexto === "empaste" && maltaAciduladaKg && maltaAciduladaKg / e.kgGrano > 0.1) {
    avisos.push("Corrección grande: revisa la medición o el agua antes de echar tanto ácido.");
  }
  if (direccion === "bajar" && acido.id.startsWith("lactico") && e.contexto !== "agua") {
    const mgLactico = cantidad * acido.mmolPorUnidad * MASA_MOLAR_LACTICO;
    const litrosLote = e.contexto === "mosto" ? e.litros : e.kgGrano * 4;
    if (litrosLote > 0 && mgLactico / litrosLote > UMBRAL_LACTICO_MG_L) {
      avisos.push(`Más de ~${UMBRAL_LACTICO_MG_L} mg/L de ácido láctico puede notarse en el sabor: considera fosfórico.`);
    }
  }
  if (direccion === "subir" && sodioAgregadoPpm !== null && sodioAgregadoPpm > 50) {
    avisos.push(`El bicarbonato suma ~${Math.round(sodioAgregadoPpm)} ppm de sodio: por encima de ~100 sabe salado.`);
  }
  if (e.contexto === "mosto") {
    avisos.push("En mosto el tampón cambia con el grano: la cifra es orientativa (±30 %).");
  }

  return {
    direccion,
    mensaje: null,
    phMedidoA25C: Number(phMedido.toFixed(2)),
    meq: Number(meq.toFixed(1)),
    acido,
    cantidad: Number(cantidad.toFixed(cantidad < 10 ? 2 : 1)),
    cantidadPrimeraTanda: Number(((cantidad * 2) / 3).toFixed(cantidad < 10 ? 2 : 1)),
    bicarbonatoGramos: Number(bicarbonatoGramos.toFixed(1)),
    sodioAgregadoPpm: sodioAgregadoPpm === null ? null : Number(sodioAgregadoPpm.toFixed(0)),
    maltaAciduladaKg: maltaAciduladaKg === null ? null : Number(maltaAciduladaKg.toFixed(2)),
    tamponTotal: Number(tamponTotal.toFixed(0)),
    avisos,
  };
}

/** °Plato a partir de densidad específica (ASBC). */
export function platoDeDensidad(sg: number): number {
  return -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg;
}

// ── Enrutadas al motor Rust cuando está cargado (ver puente-motor.ts) ──
export const corregirPhMedido = enrutar("corregirPhMedido", ["e"], corregirPhMedidoEnTs);
