/**
 * QUÍMICA DE AGUA Y SALES EN PLANTA (el pH lo resuelve ./ph).
 *
 * Reparto entre las dos aguas:
 * - Sales de sabor (yeso, cloruro de calcio, Epsom): la dosis es para el agua total y se reparte en
 *   proporción a los litros, así las dos aguas quedan con la misma concentración.
 * - Bicarbonato: todo al empaste (en el lavado solo subiría la alcalinidad y sacaría taninos).
 * - Ácido del empaste: todo al agua de empaste, lo que pide el grano y su alcalinidad residual.
 * - Ácido del lavado: aparte, el que neutraliza la alcalinidad del agua de lavado hasta pH 5.6.
 * Funciones puras, sin DOM: se portan tal cual.
 */
import {
  acidezDelGrano,
  ALCALINIDAD_MINIMA_ACIDIFICAR,
  cantidadDeAcido,
  estimarPhEmpaste,
  MASA_MOLAR_LACTICO,
  MEQ_POR_G_BICARBONATO,
  meqDeAcido,
  meqParaAcidificarAgua,
  obtenerAcido,
  PH_EMPASTE_PELIGRO,
  PH_EMPASTE_SANO_MAX,
  PH_EMPASTE_SANO_MIN,
  PH_LAVADO_OBJETIVO,
  FRACCION_LACTICO_MALTA_ACIDULADA,
  UMBRAL_LACTICO_MG_L,
  type AcidezGrano,
  type IdAcido,
} from "./ph";
import type { ItemFermentableReceta, PerfilIonicoAgua, SalesAguaGramos } from "./types";
import { enrutar } from "./puente-motor";

// ───────────────────────── Sales: aportes por gramo ─────────────────────────

/** Masas molares (g/mol). */
const M = {
  ca: 40.078,
  mg: 24.305,
  na: 22.99,
  so4: 96.06,
  cl: 35.453,
  hco3: 61.017,
  yeso: 172.17, // CaSO4·2H2O
  cacl2: 110.98, // CaCl2 anhidro puro
  epsom: 246.47, // MgSO4·7H2O
  nahco3: 84.007,
} as const;

/** ppm que aporta 1 g de sal en 10 L de agua, por cada g de ion por mol de sal. */
const ppmPorGEn10L = (gIonPorMol: number, masaSal: number) => (100 * gIonPorMol) / masaSal;

export type PresentacionCaCl2 = "dihidrato" | "anhidro";

/**
 * Fracción de CaCl₂ en masa según la presentación:
 * - dihidrato (escamas, CaCl₂·2H₂O): 110.98/147.01 = 0.755 (las escamas comerciales traen 74–80 %).
 * - anhidro (perlas o gránulos): 94–97 % → 0.95. A igual peso lleva ~26 % más Ca y Cl que el dihidrato.
 */
export const FRACCION_CACL2: Record<PresentacionCaCl2, number> = {
  dihidrato: M.cacl2 / 147.01,
  anhidro: 0.95,
};

export function presentacionCaCl2Valida(p: unknown): PresentacionCaCl2 {
  return p === "anhidro" ? "anhidro" : "dihidrato";
}

/** Aportes en ppm por cada gramo en 10 L de agua. */
export function aportesSales(presentacion: PresentacionCaCl2 = "dihidrato") {
  const masaCaCl2Efectiva = M.cacl2 / FRACCION_CACL2[presentacion];
  return {
    yeso: { ca: ppmPorGEn10L(M.ca, M.yeso), so4: ppmPorGEn10L(M.so4, M.yeso) }, // 23.28 / 55.79
    cacl2: { ca: ppmPorGEn10L(M.ca, masaCaCl2Efectiva), cl: ppmPorGEn10L(2 * M.cl, masaCaCl2Efectiva) }, // 27.26 / 48.23 (dihidrato)
    epsom: { mg: ppmPorGEn10L(M.mg, M.epsom), so4: ppmPorGEn10L(M.so4, M.epsom) }, // 9.86 / 38.97
    nahco3: { na: ppmPorGEn10L(M.na, M.nahco3), hco3: ppmPorGEn10L(M.hco3, M.nahco3) }, // 27.37 / 72.63
  };
}

/** Tope de sal de Epsom: ~0.8 g/L (más magnesio da amargor áspero). */
export const EPSOM_MAX_G_L = 0.8;
/** Calcio mínimo del agua de lote (BYO: al menos 50 ppm en todo empaste). */
export const CALCIO_MINIMO_PPM = 50;

/** Límites de aviso (BYO, Understanding Mash Chemistry; Palmer, Water). */
export const LIMITES_IONES = { mgMax: 35, naMax: 100, so4Max: 350, clMax: 250 } as const;

/** Bicarbonato (ppm) a alcalinidad (ppm como CaCO₃). Válido por debajo de pH 8.3. */
export const alcalinidadDeHco3 = (hco3: number) => (Math.max(0, hco3) * 50) / M.hco3;

/** Versión del significado de SalesAguaGramos. 2: acidoMl es solo del empaste y el bicarbonato va todo al empaste. */
export const ESQUEMA_AGUA_ACTUAL = 2;

/**
 * Dosis fijadas con el esquema anterior (antes de 2): el ácido y el bicarbonato eran del total y se
 * repartían en proporción. Se pasan al esquema nuevo conservando lo que recibía el empaste, así el
 * pH estimado no cambia; el ácido del lavado se calcula aparte.
 */
export function migrarSalesAgua(
  sales: SalesAguaGramos,
  esquema: number | undefined,
  fraccionEmpaste: number
): SalesAguaGramos {
  if (esquema === ESQUEMA_AGUA_ACTUAL) return sales;
  const f = Math.max(0, Math.min(1, Number.isFinite(fraccionEmpaste) ? fraccionEmpaste : 1));
  return { ...sales, acidoMl: sales.acidoMl * f, bicarbonatoNaHCO3: sales.bicarbonatoNaHCO3 * f };
}

// ───────────────────────── Cálculo ─────────────────────────

export interface EntradaQuimicaAgua {
  origen: PerfilIonicoAgua;
  sales: SalesAguaGramos;
  acidoId: IdAcido;
  aguaTotalLitros: number;
  aguaEmpasteLitros: number;
  fermentables: readonly ItemFermentableReceta[];
  /** Presentación del cloruro de calcio. Por defecto, dihidrato. */
  presentacionCaCl2?: PresentacionCaCl2;
  /** pH buscado: si se da, avisa cuando las dosis no lo alcanzan. */
  phObjetivo?: number;
  /** pH al que se lleva el agua de lavado. Por defecto 5.6. */
  phLavadoObjetivo?: number;
}

export interface DosisPorAgua {
  litros: number;
  yesoCaSO4: number;
  cloruroCaCl2: number;
  epsomMgSO4: number;
  bicarbonatoNaHCO3: number;
  /** ml (o g si es cítrico) del ácido elegido. */
  acido: number;
}

export interface ResultadoQuimicaAgua {
  /** Agua del lote (empaste + lavado juntas) tras las sales. Sin redondear: se redondea al mostrar. */
  perfilResultante: PerfilIonicoAgua;
  ratioSo4Cl: number;
  descripcionRatio: string;
  /** Alcalinidad residual del agua de empaste (ppm como CaCO₃), con su calcio y magnesio. */
  alcalinidadResidual: number;
  /** Alcalinidad del agua de empaste con el bicarbonato, antes del ácido (ppm como CaCO₃). */
  alcalinidadEmpastePpm: number;
  /** Alcalinidad del agua de lavado antes del ácido (ppm como CaCO₃). */
  alcalinidadLavadoPpm: number;
  phMaceracionEstimado: number;
  /** pH que daría el grano con agua destilada y sin ácido. */
  phGranoDestilada: number;
  /** muy-bajo: por debajo de 4.8 (dosis peligrosa). bajo/alto: fuera de 5.2–5.6. */
  alertaPh: "muy-bajo" | "bajo" | "alto" | null;
  /** Fracción del agua total que va al empaste (reparto de las sales de sabor). */
  fraccionEmpaste: number;
  /** Lo que va a cada agua. */
  empaste: DosisPorAgua;
  lavado: DosisPorAgua;
  /** pH al que queda el agua de lavado con su ácido. */
  phLavadoObjetivo: number;
  /** mEq que entrega el ácido del empaste al pH final. */
  acidoEmpasteMeq: number;
  /** mEq de ácido que necesita el agua de lavado. */
  acidoLavadoMeq: number;
  /** Ácido láctico total en el agua del lote (ácido + malta acidulada), mg/L. null si no hay. */
  lacticoMgL: number | null;
  /** No hay grano: el pH no se puede estimar. */
  sinGrano: boolean;
  avisos: string[];
}

interface Iones {
  ca: number;
  mg: number;
  na: number;
  so4: number;
  cl: number;
}

/** Iones del agua del lote (sales de sabor a la misma concentración en las dos aguas; bicarbonato diluido). */
function ionesDelLote(e: EntradaQuimicaAgua, litros: number): Iones {
  const k = aportesSales(e.presentacionCaCl2);
  const v10 = litros / 10;
  const s = e.sales;
  return {
    ca: e.origen.ca + (s.yesoCaSO4 * k.yeso.ca + s.cloruroCaCl2 * k.cacl2.ca) / v10,
    mg: e.origen.mg + (s.epsomMgSO4 * k.epsom.mg) / v10,
    na: e.origen.na + (s.bicarbonatoNaHCO3 * k.nahco3.na) / v10,
    so4: e.origen.so4 + (s.yesoCaSO4 * k.yeso.so4 + s.epsomMgSO4 * k.epsom.so4) / v10,
    cl: e.origen.cl + (s.cloruroCaCl2 * k.cacl2.cl) / v10,
  };
}

interface Volumenes {
  total: number;
  empaste: number;
  lavado: number;
}

function volumenes(e: Pick<EntradaQuimicaAgua, "aguaTotalLitros" | "aguaEmpasteLitros">): Volumenes {
  const total = Math.max(0, Number.isFinite(e.aguaTotalLitros) ? e.aguaTotalLitros : 0);
  const empaste = Math.max(0, Math.min(total, Number.isFinite(e.aguaEmpasteLitros) ? e.aguaEmpasteLitros : 0));
  return { total, empaste, lavado: Math.max(0, total - empaste) };
}

/** Lo justo para el pH del empaste (lo usa la búsqueda de dosis). */
function phEmpaste(e: EntradaQuimicaAgua, acidez: AcidezGrano, vol: Volumenes) {
  const k = aportesSales(e.presentacionCaCl2);
  const litros = Math.max(1, vol.total);
  const ion = ionesDelLote(e, litros);
  // El bicarbonato va todo al empaste: su concentración se cuenta sobre los litros de empaste
  const hco3Empaste =
    e.origen.hco3 + (vol.empaste > 0 ? (Math.max(0, e.sales.bicarbonatoNaHCO3) * k.nahco3.hco3) / (vol.empaste / 10) : 0);
  const alcalinidadEmpastePpm = alcalinidadDeHco3(hco3Empaste);
  // Kolbach, en ppm como CaCO3: Ca/3.5 y Mg/7 en mEq → Ca/1.40 y Mg/1.70 en ppm.
  // Barth y Zaman (citado por Palmer, ASBC 2016) midieron un factor de 7–15 en vez de 3.5: con
  // mucho calcio el pH real puede quedar más alto que el estimado. Candidato a calibrar con el pH medido.
  const alcalinidadResidual = alcalinidadEmpastePpm - (ion.ca / 1.4 + ion.mg / 1.7);
  const acido = obtenerAcido(e.acidoId);
  const ph = estimarPhEmpaste({
    acidez,
    alcalinidadResidualPpm: alcalinidadResidual,
    litrosEmpaste: vol.empaste,
    acido,
    cantidadAcidoEmpaste: Math.max(0, e.sales.acidoMl),
  });
  return { ph, ion, hco3Empaste, alcalinidadEmpastePpm, alcalinidadResidual, acido };
}

/** Ácido para llevar el agua de lavado a su pH (sistema carbonato cerrado). */
export function acidoParaLavado(
  origen: PerfilIonicoAgua,
  litrosLavado: number,
  acidoId: IdAcido,
  phObjetivo: number = PH_LAVADO_OBJETIVO
): { meq: number; cantidad: number } {
  const alcalinidad = alcalinidadDeHco3(origen.hco3);
  if (!(litrosLavado > 0) || alcalinidad < ALCALINIDAD_MINIMA_ACIDIFICAR || !(origen.phBase > phObjetivo)) {
    return { meq: 0, cantidad: 0 };
  }
  const meq = meqParaAcidificarAgua(litrosLavado, alcalinidad, origen.phBase, phObjetivo);
  return { meq, cantidad: cantidadDeAcido(obtenerAcido(acidoId), meq, phObjetivo) };
}

function calcularQuimicaAguaEnTs(e: EntradaQuimicaAgua): ResultadoQuimicaAgua {
  const vol = volumenes(e);
  const litros = Math.max(1, vol.total);
  const fraccionEmpaste = vol.total > 0 ? vol.empaste / vol.total : 1;
  const acidez = acidezDelGrano(e.fermentables);
  const sinGrano = !(acidez.kgGrano > 0) || !(vol.empaste > 0);
  const p = phEmpaste(e, acidez, vol);
  const { ion, acido } = p;
  const ph = sinGrano ? acidez.phDI : p.ph;
  const phLavadoObjetivo = e.phLavadoObjetivo ?? PH_LAVADO_OBJETIVO;

  const lavadoAcido = acidoParaLavado(e.origen, vol.lavado, acido.id, phLavadoObjetivo);
  const acidoEmpaste = Math.max(0, e.sales.acidoMl);
  const acidoEmpasteMeq = meqDeAcido(acido, acidoEmpaste, ph);

  // Sales de sabor: proporcionales a los litros de cada agua
  const s = e.sales;
  const reparto = (f: number) => ({
    yesoCaSO4: s.yesoCaSO4 * f,
    cloruroCaCl2: s.cloruroCaCl2 * f,
    epsomMgSO4: s.epsomMgSO4 * f,
  });
  const empaste: DosisPorAgua = {
    litros: vol.empaste,
    ...reparto(fraccionEmpaste),
    bicarbonatoNaHCO3: Math.max(0, s.bicarbonatoNaHCO3),
    acido: acidoEmpaste,
  };
  const lavado: DosisPorAgua = {
    litros: vol.lavado,
    ...reparto(1 - fraccionEmpaste),
    bicarbonatoNaHCO3: 0,
    acido: lavadoAcido.cantidad,
  };

  // Bicarbonato del lote (diluido en toda el agua) antes del ácido, para el perfil
  const k = aportesSales(e.presentacionCaCl2);
  const hco3Lote = e.origen.hco3 + (Math.max(0, s.bicarbonatoNaHCO3) * k.nahco3.hco3) / (litros / 10);

  let alertaPh: ResultadoQuimicaAgua["alertaPh"] = null;
  if (!sinGrano) {
    if (ph < PH_EMPASTE_PELIGRO) alertaPh = "muy-bajo";
    else if (ph < PH_EMPASTE_SANO_MIN) alertaPh = "bajo";
    else if (ph > PH_EMPASTE_SANO_MAX) alertaPh = "alto";
  }

  const ratioSo4Cl = ion.cl > 0 ? ion.so4 / ion.cl : ion.so4;
  let descripcionRatio = "Balanceado (Malta y Lúpulo en equilibrio)";
  if (ratioSo4Cl >= 2.2) descripcionRatio = "Seco y afilado (Resalta amargor y corte de lúpulo)";
  else if (ratioSo4Cl >= 1.4) descripcionRatio = "Firme hacia el lúpulo";
  else if (ratioSo4Cl <= 0.65) descripcionRatio = "Sedoso y redondo (Perfil Hazy / Jugoso)";
  else if (ratioSo4Cl < 0.95) descripcionRatio = "Orientado a plenitud de malta";

  // Láctico total: ácido de las dos aguas + malta acidulada (~3 % de láctico)
  const mgLacticoAcido = acido.id.startsWith("lactico")
    ? (acidoEmpaste + lavadoAcido.cantidad) * acido.mmolPorUnidad * MASA_MOLAR_LACTICO
    : 0;
  const mgLacticoMalta = acidez.kgMaltaAcidulada * FRACCION_LACTICO_MALTA_ACIDULADA * 1e6;
  const lacticoMgL = mgLacticoAcido + mgLacticoMalta > 0 ? (mgLacticoAcido + mgLacticoMalta) / litros : null;

  const avisos: string[] = [];
  const r0 = (n: number) => Math.round(n);
  if (!sinGrano && e.phObjetivo !== undefined && Math.abs(ph - e.phObjetivo) > 0.05) {
    avisos.push(
      `Con estas dosis el empaste queda en ${ph.toFixed(2)} y no en ${e.phObjetivo.toFixed(2)}.`
    );
  }
  if (ion.ca < CALCIO_MINIMO_PPM) {
    avisos.push(`Calcio bajo (${r0(ion.ca)} ppm): con menos de ${CALCIO_MINIMO_PPM} la levadura flocula peor. Sube el yeso o el cloruro de calcio.`);
  }
  if (ion.mg > LIMITES_IONES.mgMax) {
    avisos.push(`Magnesio alto (${r0(ion.mg)} ppm): por encima de ~${LIMITES_IONES.mgMax} da amargor áspero. Baja la sal de Epsom.`);
  }
  if (ion.na > LIMITES_IONES.naMax) {
    avisos.push(`Sodio alto (${r0(ion.na)} ppm): por encima de ~${LIMITES_IONES.naMax} sabe salado. Baja el bicarbonato.`);
  }
  if (ion.so4 > LIMITES_IONES.so4Max) {
    avisos.push(`Sulfato alto (${r0(ion.so4)} ppm): por encima de ~${LIMITES_IONES.so4Max} el amargor se vuelve áspero.`);
  }
  if (ion.cl > LIMITES_IONES.clMax) {
    avisos.push(`Cloruro alto (${r0(ion.cl)} ppm): por encima de ~${LIMITES_IONES.clMax} sabe mineral o salado.`);
  }
  if (lacticoMgL !== null && lacticoMgL > UMBRAL_LACTICO_MG_L) {
    avisos.push(
      `El ácido láctico suma ~${r0(lacticoMgL)} mg/L en el lote: por encima de ~${UMBRAL_LACTICO_MG_L} puede notarse. Considera fosfórico.`
    );
  }

  return {
    perfilResultante: {
      id: "resultante",
      nombre: "Agua Tratada de Lote",
      descripcion: descripcionRatio,
      ...ion,
      hco3: hco3Lote,
      phBase: ph,
    },
    ratioSo4Cl,
    descripcionRatio,
    alcalinidadResidual: p.alcalinidadResidual,
    alcalinidadEmpastePpm: p.alcalinidadEmpastePpm,
    alcalinidadLavadoPpm: alcalinidadDeHco3(e.origen.hco3),
    phMaceracionEstimado: ph,
    phGranoDestilada: acidez.phDI,
    alertaPh,
    fraccionEmpaste,
    empaste,
    lavado,
    phLavadoObjetivo,
    acidoEmpasteMeq,
    acidoLavadoMeq: lavadoAcido.meq,
    lacticoMgL,
    sinGrano,
    avisos,
  };
}

// ───────────────────────── Dosis sugeridas ─────────────────────────

/**
 * Busca la dosis x ≥ 0 con g(x) = meta, con g monótona. Sin tope fijo: parte de una estimación
 * en mEq y la duplica hasta cruzar la meta; luego bisección. sube = true si g crece con x.
 */
function buscarDosis(g: (x: number) => number, meta: number, estimacion: number, sube: boolean): number {
  const cruzo = (x: number) => (sube ? g(x) >= meta : g(x) <= meta);
  let alto = Math.max(0.01, estimacion);
  for (let i = 0; i < 60 && !cruzo(alto); i++) alto *= 2;
  let bajo = 0;
  for (let i = 0; i < 60; i++) {
    const medio = (bajo + alto) / 2;
    if (cruzo(medio)) alto = medio;
    else bajo = medio;
  }
  return alto;
}

/** Redondeo al pesar: 0.1 g en sales; 0.01 ml por debajo de 10 ml y 0.1 por encima. */
const aPesada = (g: number) => Math.round(g * 10) / 10;
const aMedida = (ml: number) => (ml < 10 ? Math.round(ml * 100) / 100 : Math.round(ml * 10) / 10);

/**
 * Dosis para acercarse al perfil objetivo:
 * - Cloruro de calcio por el cloruro, Epsom por el magnesio (tope 0.8 g/L) y yeso por el sulfato.
 * - Si el calcio queda por debajo de 50 ppm, se completa con yeso y cloruro en la misma proporción.
 *   Sin NaCl ni MgCl₂ el calcio no se puede bajar sin perder el sulfato o el cloruro: queda como consecuencia.
 * - Bicarbonato (al empaste) si el grano deja el pH bajo; si queda alto, ácido (al empaste).
 * El ácido del lavado no va aquí: lo calcula calcularQuimicaAgua según el agua de lavado.
 */
function autocalcularSalesParaObjetivoEnTs(
  objetivo: PerfilIonicoAgua,
  entrada: Omit<EntradaQuimicaAgua, "sales">
): SalesAguaGramos {
  const { origen } = entrada;
  const k = aportesSales(entrada.presentacionCaCl2);
  const vol = volumenes(entrada);
  const v10 = Math.max(1, vol.total) / 10;

  let cloruroCaCl2 = (Math.max(0, objetivo.cl - origen.cl) * v10) / k.cacl2.cl;
  const epsomMgSO4 = Math.min(EPSOM_MAX_G_L * v10 * 10, (Math.max(0, objetivo.mg - origen.mg) * v10) / k.epsom.mg);
  const so4Epsom = (epsomMgSO4 * k.epsom.so4) / v10;
  let yesoCaSO4 = (Math.max(0, objetivo.so4 - origen.so4 - so4Epsom) * v10) / k.yeso.so4;

  const caYeso = (yesoCaSO4 * k.yeso.ca) / v10;
  const caCloruro = (cloruroCaCl2 * k.cacl2.ca) / v10;
  const faltaCa = CALCIO_MINIMO_PPM - (origen.ca + caYeso + caCloruro);
  if (faltaCa > 0) {
    const sumaCa = caYeso + caCloruro;
    const pYeso = sumaCa > 0 ? caYeso / sumaCa : 0.5;
    yesoCaSO4 += (faltaCa * pYeso * v10) / k.yeso.ca;
    cloruroCaCl2 += (faltaCa * (1 - pYeso) * v10) / k.cacl2.ca;
  }

  const base: SalesAguaGramos = {
    yesoCaSO4: aPesada(yesoCaSO4),
    cloruroCaCl2: aPesada(cloruroCaCl2),
    epsomMgSO4: aPesada(epsomMgSO4),
    bicarbonatoNaHCO3: 0,
    acidoMl: 0,
  };
  // Las dosis dejan el calcio en 50 ppm o más, pero la pesada de 0.1 g puede bajarlo a 49,x en lotes
  // chicos (8–12 L) y sacar el aviso «Calcio bajo»: se sube 0.1 g la sal que más calcio aporta
  const caPesado = () => origen.ca + (base.yesoCaSO4 * k.yeso.ca + base.cloruroCaCl2 * k.cacl2.ca) / v10;
  for (let i = 0; i < 20 && caPesado() < CALCIO_MINIMO_PPM; i++) {
    if (yesoCaSO4 * k.yeso.ca >= cloruroCaCl2 * k.cacl2.ca) base.yesoCaSO4 = aPesada(base.yesoCaSO4 + 0.1);
    else base.cloruroCaCl2 = aPesada(base.cloruroCaCl2 + 0.1);
  }

  const acidez = acidezDelGrano(entrada.fermentables);
  if (!(acidez.kgGrano > 0) || !(vol.empaste > 0)) return base;
  const phCon = (s: SalesAguaGramos) => phEmpaste({ ...entrada, sales: s }, acidez, vol).ph;
  const meta = objetivo.phBase;
  const tampon = Math.max(1, acidez.tamponTotalMeqPh);

  // Si el grano oscuro deja el pH bajo, se sube con bicarbonato (todo al empaste) antes que con ácido
  let bicarbonatoNaHCO3 = 0;
  const ph0 = phCon(base);
  if (ph0 < meta - 0.03) {
    const estimacion = (2 * tampon * (meta - ph0)) / MEQ_POR_G_BICARBONATO;
    bicarbonatoNaHCO3 = aPesada(
      buscarDosis((x) => phCon({ ...base, bicarbonatoNaHCO3: x }), meta, estimacion, true)
    );
  }

  // El pH baja de forma monótona con el ácido: dosis exacta hasta el pH objetivo
  const conBicarbonato = { ...base, bicarbonatoNaHCO3 };
  let acidoMl = 0;
  const ph1 = phCon(conBicarbonato);
  if (ph1 > meta + 0.03) {
    const acido = obtenerAcido(entrada.acidoId);
    const estimacion = cantidadDeAcido(acido, 2 * tampon * (ph1 - meta), meta);
    acidoMl = aMedida(buscarDosis((x) => phCon({ ...conBicarbonato, acidoMl: x }), meta, estimacion, false));
  }

  return { ...conBicarbonato, acidoMl };
}

// ── Enrutadas al motor Rust cuando está cargado (ver puente-motor.ts) ──
export const calcularQuimicaAgua = enrutar("calcularQuimicaAgua", ["e"], calcularQuimicaAguaEnTs);
export const autocalcularSalesParaObjetivo = enrutar("autocalcularSalesParaObjetivo", ["objetivo", "entrada"], autocalcularSalesParaObjetivoEnTs);
