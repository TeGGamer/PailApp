/**
 * PLANTA: carbonatación, envasado, refractómetro, densímetro, costeo e impuestos.
 *
 * Funciones puras (sin window ni DOM) para portar a Rust. Se calcula en coma flotante y se
 * redondea solo al presentar; los resultados salen sin redondear salvo los pesos (COP enteros).
 */
import { levaduraEfectivaDe } from "./catalogo-insumos";
import type {
  AzucarPriming,
  CanalVenta,
  FisicaAltitud,
  FormatoLevadura,
  IdTuboChopera,
  ModoCostoOperativo,
  RecetaCervecera,
} from "./types";
import { enrutar } from "./puente-motor";

const PSI_ATM_NIVEL_MAR = 14.696;
const KPA_POR_PSI = 6.894757;
/** g de CO₂ por litro y volumen: 1 vol = 1 L de CO₂ a 0 °C y 1 atm = 1.977 g. */
const G_CO2_POR_L_VOL = 1.977;
const MASA_MOLAR_CO2 = 44.01; // g/mol
const R_GAS = 8.314; // J/(mol·K)

/** Número finito o el defecto: un texto, NaN o Infinity guardados no deben volverse «NaN» en pantalla. */
const finito = (n: unknown, defecto: number): number =>
  typeof n === "number" && Number.isFinite(n) ? n : defecto;

/**
 * Solubilidad del CO₂ en cerveza: ajuste de A. J. deLange a las tablas ASBC (publicado en BYO,
 * «Forced carbing»). V = P_abs · k(T) − 0.003342, con P_abs en psi absolutos y T en °F.
 * Un solo modelo para presión de barril, CO₂ residual y presión en botella. Aquí se usa entre
 * −2 y 30 °C; por encima de 12 °C se avisa porque la presión sube rápido y el equilibrio tarda.
 */
function coeficienteDeLange(tempC: number): number {
  const tF = tempC * 1.8 + 32;
  return 0.01821 + 0.090115 * Math.exp(-(tF - 32) / 43.11);
}

/** Volúmenes de CO₂ disueltos en equilibrio con una presión absoluta (psia) a una temperatura. */
export function volumenesCo2EnEquilibrio(psiAbs: number, tempC: number): number {
  return psiAbs * coeficienteDeLange(tempC) - 0.003342;
}

/** Presión absoluta (psia) que mantiene ese volumen de CO₂ disuelto a esa temperatura. */
export function psiAbsParaVolumenes(volumenes: number, tempC: number): number {
  return (volumenes + 0.003342) / coeficienteDeLange(tempC);
}

/**
 * 5. CARBONATACIÓN EN BARRIL Y BOTELLA EN ALTURA
 */

/** g de azúcar por g de sacarosa para el mismo CO₂. */
export const FACTOR_AZUCAR_PRIMING: Record<AzucarPriming, number> = {
  sacarosa: 1,
  // Dextrosa monohidratada: teórico ×1.158; ×1.09 sobre una sacarosa que ya trae +4 % de margen
  dextrosa: 1.09,
  // Panela: ~80 % sacarosa + 8 % azúcar invertido; el resto es humedad y no-azúcares
  panela: 1.12,
  // Miel: ≈17 % agua, 69 % hexosas, 8.5 % disacáridos → 0.381 g CO₂/g contra 0.515 de la
  // sacarosa (×1.35). Estimado: varía con la floración y la humedad.
  miel: 1.35,
};

export const NOMBRE_AZUCAR_PRIMING: Record<AzucarPriming, string> = {
  sacarosa: "Azúcar blanca",
  dextrosa: "Dextrosa",
  panela: "Panela",
  miel: "Miel",
};

/** Sacarosa por litro y volumen. La estequiometría da 3.84 g; 4.0 es el margen habitual (+4 %). */
export const GRAMOS_SACAROSA_POR_L_VOL = 4.0;

/** Línea de chopera: resistencia de la tabla de la Homebrewers Association (derivada del DBQM). */
export interface TuboChopera {
  id: IdTuboChopera;
  nombre: string;
  psiPorPie: number;
  /** Tope de la sugerencia práctica (hasta 2× el balance): la tabla supone servicio rápido. */
  minimoPracticoM: number;
}

export const TUBOS_CHOPERA: readonly TuboChopera[] = [
  { id: "vinilo-3-16", nombre: 'Vinilo 3/16" (4.8 mm)', psiPorPie: 3.0, minimoPracticoM: 3 },
  { id: "vinilo-1-4", nombre: 'Vinilo 1/4" (6.4 mm)', psiPorPie: 0.85, minimoPracticoM: 0 },
  { id: "vinilo-5-16", nombre: 'Vinilo 5/16" (7.9 mm)', psiPorPie: 0.4, minimoPracticoM: 0 },
  { id: "vinilo-3-8", nombre: 'Vinilo 3/8" (9.5 mm)', psiPorPie: 0.2, minimoPracticoM: 0 },
];

const PIES_POR_METRO = 3.28084;
/** La columna de cerveza resta 0.5 psi por cada pie que el grifo está por encima del barril (HBA). */
const PSI_POR_METRO_ALTURA = 0.5 * PIES_POR_METRO;
/** Presión que se deja en el grifo para que sirva (HBA). */
const PSI_SALIDA_GRIFO = 1.0;

/** Límites de aviso. */
const TEMP_AVISO_CARBONATAR_C = 12;
const PSI_AVISO_BARRIL = 30;
/**
 * Presión diferencial en botella: el vidrio soporta la diferencia con el aire local. El límite de
 * la botella estándar se ancla a la regla clásica de 3 vol a 25 °C a nivel del mar (≈45.4 psi).
 */
export const PSI_LIMITE_BOTELLA_ESTANDAR = psiAbsParaVolumenes(3.0, 25) - PSI_ATM_NIVEL_MAR;
/** Por encima de esto ni la botella gruesa es prudente (≈ 4 vol a 25 °C a nivel del mar). */
export const PSI_LIMITE_BOTELLA_GRUESA = psiAbsParaVolumenes(4.0, 25) - PSI_ATM_NIVEL_MAR;

/** Purgas, fugas y CO₂ que se pierde al conectar: estimado sobre el CO₂ disuelto + empuje. */
export const MERMA_CO2_PCT = 20;

export type NivelPresionBotella = "normal" | "alta" | "extrema";

export interface OpcionesCarbonatacion {
  /** Temperatura más alta que verán las botellas llenas (°C). */
  tempBotellaC?: number;
  tubo?: IdTuboChopera;
  /** Altura del grifo por encima del barril, en metros (negativa si el grifo está más abajo). */
  alturaGrifoM?: number;
}

export interface ResultadoCarbonatacion {
  /** Volúmenes usados (el objetivo, limitado a 1.2–4.0). */
  volumenesObjetivo: number;
  /** Presión del regulador si estuviera a nivel del mar (solo para mostrar). */
  psiNivelMar: number;
  /** Lo que debe marcar el manómetro en la zona: P_abs necesaria − P_atm local, mínimo 0. */
  psiManometroLocal: number;
  psiAbsBarril: number;
  /** true si a esa temperatura la cerveza retiene más CO₂ que el objetivo con el regulador en 0. */
  objetivoBajoParaTemperatura: boolean;
  /** Volúmenes que queda con el regulador en 0 a esa temperatura (si objetivoBajoParaTemperatura). */
  volumenesConReguladorEnCero: number;
  avisoTemperaturaAlta: boolean;
  avisoPresionAlta: boolean;
  /** Con tan poca presión la línea balanceada mide menos de 0.5 m. */
  lineaCasiSinFreno: boolean;
  co2ResidualVol: number;
  /** Litros sobre los que se calcula el priming (los que van al balde de embotellado). */
  litrosEmbotellados: number;
  azucarCanaGramos: number;
  dextrosaGramos: number;
  panelaGramos: number;
  mielGramos: number;
  /** Gramos de azúcar blanca por botella de 330 ml. */
  gramosPorBotella330: number;
  tempBotellaC: number;
  /** Presión diferencial en la botella a tempBotellaC (psi sobre el aire local). */
  psiBotella: number;
  nivelPresionBotella: NivelPresionBotella;
  tubo: TuboChopera;
  alturaGrifoM: number;
  largoLineaMinimoTeoricoMetros: number;
  largoLineaChoperaMetros: number;
  /** CO₂ por litro de barril: disuelto para carbonatar + gas que empuja la cerveza (sin purgas). */
  gramosCo2PorLitroBarril: number;
}

function calcularCarbonatacionAlturaEnTs(
  volumenesCo2Objetivo: number,
  tempCamaraFriaC: number,
  tempFermentacionMaxC: number,
  /** Litros que se embotellan (volumen al fermentador menos la merma), no los del fermentador. */
  litrosEmbotellados: number,
  fisica: FisicaAltitud,
  opciones: OpcionesCarbonatacion = {}
): ResultadoCarbonatacion {
  const v = Math.max(1.2, Math.min(4.0, volumenesCo2Objetivo));
  const tFrio = Math.max(-2, Math.min(30, tempCamaraFriaC));
  const psiAtmLocal = fisica.presionPsiAbs;

  // El manómetro mide relativo al aire local: en altura debe marcar más para la misma P absoluta.
  // El mínimo de 0 se aplica después de restar la presión local (antes daba 4 psi de más a 1.2 vol).
  const psiAbsBarril = psiAbsParaVolumenes(v, tFrio);
  const psiNivelMar = Math.max(0, psiAbsBarril - PSI_ATM_NIVEL_MAR);
  const psiManometroLocal = Math.max(0, psiAbsBarril - psiAtmLocal);
  const objetivoBajoParaTemperatura = psiAbsBarril < psiAtmLocal;
  const volumenesConReguladorEnCero = volumenesCo2EnEquilibrio(psiAtmLocal, tFrio);

  // CO₂ residual tras fermentar abierto al aire local, a la temperatura más alta que vio
  const co2ResidualVol = Math.max(0, volumenesCo2EnEquilibrio(psiAtmLocal, tempFermentacionMaxC));
  const deltaVol = Math.max(0, v - co2ResidualVol);

  const litros = Math.max(0, litrosEmbotellados);
  const azucarCanaGramos = deltaVol * GRAMOS_SACAROSA_POR_L_VOL * litros;
  const gramosPorBotella330 = deltaVol * GRAMOS_SACAROSA_POR_L_VOL * 0.33;

  // Presión en la botella ya carbonatada a la temperatura más alta de guarda
  const tempBotellaC = Math.max(-2, Math.min(40, finito(opciones.tempBotellaC, 25)));
  const psiBotella = Math.max(0, psiAbsParaVolumenes(v, tempBotellaC) - psiAtmLocal);
  // +0.1 psi de tolerancia: la presión local llega redondeada (14.69 frente a 14.696)
  const nivelPresionBotella: NivelPresionBotella =
    psiBotella > PSI_LIMITE_BOTELLA_GRUESA + 0.1
      ? "extrema"
      : psiBotella > PSI_LIMITE_BOTELLA_ESTANDAR + 0.1
        ? "alta"
        : "normal";

  // Línea balanceada (HBA): L = (P_regulador − 1 psi − altura·0.5 psi/pie) / resistencia
  const tubo = TUBOS_CHOPERA.find((t) => t.id === opciones.tubo) ?? TUBOS_CHOPERA[0];
  const alturaGrifoM = Math.max(-3, Math.min(5, finito(opciones.alturaGrifoM, 0)));
  const psiPorMetro = tubo.psiPorPie * PIES_POR_METRO;
  const largoLineaMinimoTeoricoMetros = Math.max(
    0,
    (psiManometroLocal - PSI_SALIDA_GRIFO - alturaGrifoM * PSI_POR_METRO_ALTURA) / psiPorMetro
  );
  // Sugerencia práctica: en 3/16" hasta el doble del balance (máx. 3 m) sirve con menos espuma
  const largoLineaChoperaMetros = Math.max(
    0.3,
    largoLineaMinimoTeoricoMetros,
    Math.min(tubo.minimoPracticoM, 2 * largoLineaMinimoTeoricoMetros)
  );

  // CO₂ de barril: lo que se disuelve + el gas que ocupa el barril al vaciarse (gas ideal)
  const densidadGasGl =
    (psiAbsBarril * KPA_POR_PSI * 1000 * MASA_MOLAR_CO2) / (R_GAS * (tFrio + 273.15)) / 1000;
  const gramosCo2PorLitroBarril = deltaVol * G_CO2_POR_L_VOL + densidadGasGl;

  return {
    volumenesObjetivo: v,
    psiNivelMar,
    psiManometroLocal,
    psiAbsBarril,
    objetivoBajoParaTemperatura,
    volumenesConReguladorEnCero,
    avisoTemperaturaAlta: tFrio > TEMP_AVISO_CARBONATAR_C,
    avisoPresionAlta: psiManometroLocal > PSI_AVISO_BARRIL,
    lineaCasiSinFreno: largoLineaMinimoTeoricoMetros < 0.5,
    co2ResidualVol,
    litrosEmbotellados: litros,
    azucarCanaGramos,
    dextrosaGramos: azucarCanaGramos * FACTOR_AZUCAR_PRIMING.dextrosa,
    panelaGramos: azucarCanaGramos * FACTOR_AZUCAR_PRIMING.panela,
    mielGramos: azucarCanaGramos * FACTOR_AZUCAR_PRIMING.miel,
    gramosPorBotella330,
    tempBotellaC,
    psiBotella,
    nivelPresionBotella,
    tubo,
    alturaGrifoM,
    largoLineaMinimoTeoricoMetros,
    largoLineaChoperaMetros,
    gramosCo2PorLitroBarril,
  };
}

/** Merma entre fermentador y envase, limitada a 0–40 % (sin número: 0). */
function fraccionMerma(mermaEnvasadoPct: number): number {
  return Math.max(0, Math.min(40, finito(mermaEnvasadoPct, 0))) / 100;
}

/** Litros que llegan al envase: volumen al fermentador × (1 − merma). */
export function litrosEnvasadosDe(volumenFinalLitros: number, mermaEnvasadoPct: number): number {
  return Math.max(0, volumenFinalLitros) * (1 - fraccionMerma(mermaEnvasadoPct));
}

/** Litros para el priming: los que el cervecero escribió o, si no, los envasados con la merma. */
export function litrosParaEmbotellar(
  volumenFinalLitros: number,
  mermaEnvasadoPct: number,
  litrosEmbotellarManual: number | null | undefined
): number {
  if (typeof litrosEmbotellarManual === "number" && litrosEmbotellarManual > 0) {
    return litrosEmbotellarManual;
  }
  return litrosEnvasadosDe(volumenFinalLitros, mermaEnvasadoPct);
}

/**
 * 6. CORRECTOR DE REFRACTÓMETRO CON ALCOHOL PRESENTE (cúbica publicada por Sean Terrill, 2011)
 */
export interface ResultadoRefractometro {
  ogCorregida: number;
  fgCorregida: number;
  /** FG con la ecuación lineal de Terrill, como contraste. */
  fgLinealTerrill: number;
  platoFinalAparente: number;
  /** ABV con la fórmula de Hall (más exacta que 131.25·ΔSG con OG altas). */
  abvReal: number;
  atenuacionAparentePct: number;
  /** true cuando la lectura no es creíble (atenuación > 95 % o lectura actual mayor que la original). */
  lecturaDudosa: boolean;
  /** true si OG > 1.080 o la cúbica y la lineal difieren más de 0.004: el modelo es incierto. */
  fueraDeRango: boolean;
}

function corregirRefractometroEnTs(
  brixOriginal: number,
  brixActual: number,
  factorCorreccionMosto = 1.04
): ResultadoRefractometro {
  const wcf = Math.max(0.98, Math.min(1.1, factorCorreccionMosto));
  const ri = Math.max(2, brixOriginal / wcf);
  const rf = Math.max(0.5, Math.min(ri, brixActual / wcf));

  const ogCorregida = 1 + ri / (258.6 - (ri / 258.2) * 227.1);

  const fgRaw =
    1.0 -
    0.0044993 * ri +
    0.011774 * rf +
    0.00027581 * ri * ri -
    0.0012717 * rf * rf -
    0.00000728 * ri * ri * ri +
    0.000063293 * rf * rf * rf;
  const fgLinealTerrill = 1.0 - 0.00085683 * ri + 0.0034941 * rf;

  const fgCorregida = Math.max(0.99, Math.min(ogCorregida, fgRaw));
  const platoFinalAparente =
    -616.868 +
    1111.14 * fgCorregida -
    630.272 * fgCorregida * fgCorregida +
    135.997 * fgCorregida * fgCorregida * fgCorregida;
  // Hall: ABW = 76.08·(OG−FG)/(1.775−OG); ABV = ABW·FG/0.794
  const abw = (76.08 * (ogCorregida - fgCorregida)) / (1.775 - ogCorregida);
  const abvReal = Math.max(0, (abw * fgCorregida) / 0.794);
  const atenuacionAparentePct =
    ogCorregida > 1.001 ? ((ogCorregida - fgCorregida) / (ogCorregida - 1)) * 100 : 0;

  return {
    ogCorregida,
    fgCorregida,
    fgLinealTerrill,
    platoFinalAparente,
    abvReal,
    atenuacionAparentePct,
    lecturaDudosa: atenuacionAparentePct > 95 || brixActual > brixOriginal,
    fueraDeRango: ogCorregida > 1.08 || Math.abs(fgCorregida - fgLinealTerrill) > 0.004,
  };
}

/**
 * 6A. DENSIDAD DESDE UNA LECTURA DE REFRACTÓMETRO SIN ALCOHOL (mosto antes de fermentar)
 * °Plato = °Brix ÷ WCF (factor del mosto, típico 1.02–1.06) y SG con la misma ecuación de
 * Plato a densidad que usa el corrector (ASBC). Sin corrección por temperatura: el refractómetro
 * con ATC ya compensa; sin ATC, la muestra debe estar a ~20 °C. Resultado con 3 decimales, como el
 * densímetro.
 */
function densidadDesdeBrixEnTs(brix: number, factorCorreccionMosto = 1.04): number {
  const wcf = Math.max(0.98, Math.min(1.1, finito(factorCorreccionMosto, 1.04)));
  const plato = Math.max(0, Math.min(40, finito(brix, 0) / wcf));
  return Number((1 + plato / (258.6 - (plato / 258.2) * 227.1)).toFixed(3));
}

/**
 * 6B. CORRECCIÓN DE DENSÍMETRO POR TEMPERATURA DE LA MUESTRA
 * Un densímetro calibrado a 20 °C lee de menos con la muestra caliente.
 */
function corregirDensimetroPorTemperaturaEnTs(
  densidadLeida: number,
  tempMuestraC: number,
  tempCalibracionC = 20
): number {
  const volumenRelativoAgua = (tC: number) => {
    const tF = tC * 1.8 + 32;
    return (
      1.00130346 -
      0.000134722124 * tF +
      0.00000204052596 * tF * tF -
      0.00000000232820948 * tF * tF * tF
    );
  };
  return Number(
    (densidadLeida * (volumenRelativoAgua(tempMuestraC) / volumenRelativoAgua(tempCalibracionC))).toFixed(3)
  );
}

/**
 * 7. IMPUESTOS COLOMBIANOS SOBRE LA CERVEZA (estimación, no asesoría tributaria)
 *
 * - Impuesto al consumo de cervezas: 48 % (Ley 223 de 1995, art. 190; 8 de esos puntos van a
 *   salud según su parágrafo). Base: precio de venta al detallista sin impuestos (art. 189).
 * - IVA: 19 % (Estatuto Tributario art. 468, tarifa general desde la Ley 1819 de 2016). En cerveza
 *   la base es el precio sin el impuesto al consumo (ET art. 475; Oficio DIAN 6454 de 2019).
 * Así, precio al público = base neta · (1 + consumo + IVA). Vigentes a noviembre de 2026; el
 * proyecto de «Ley de Rescate Económico» radicado el 30-oct-2026 propone cambiarlas.
 *
 * Venta en bar propio (alternativa): el expendio de bebidas alcohólicas para consumir dentro de
 * bares, tabernas y discotecas está excluido de IVA (ET art. 426) y lleva el impuesto nacional al
 * consumo (ET art. 512-1 num. 3) del 8 % sobre el valor total del consumo (ET art. 512-11). La
 * base incluye el impuesto al consumo de cerveza que ya trae el precio, así que
 * precio = neto · (1 + consumo) · (1 + 8 %). Hay excepciones (no responsables, régimen simple):
 * es una estimación para revisar con el contador.
 */
export const IMPUESTOS_CERVEZA_CO = {
  impuestoConsumoPct: 48,
  ivaPct: 19,
  vigentesA: "noviembre de 2026",
  fuenteConsumo: "Ley 223 de 1995, arts. 189 y 190",
  fuenteIva: "Estatuto Tributario arts. 468 y 475, Ley 1819 de 2016, Oficio DIAN 6454 de 2019",
} as const;

/** Impuesto nacional al consumo de bares y restaurantes (venta para consumir en el sitio). */
export const IMPUESTO_CONSUMO_BARES_CO = {
  pct: 8,
  fuente: "Estatuto Tributario arts. 426, 512-1 num. 3 y 512-11",
} as const;

export interface ParametrosImpuestos {
  impuestoConsumoPct: number;
  ivaPct: number;
  /** Impuesto nacional al consumo de bares (%), sobre neto + impuesto al consumo de cerveza. Por defecto 0. */
  impuestoBarPct?: number;
}

export interface DesglosePrecio {
  precioPublicoCop: number;
  /** Lo que le queda a la cervecería: precio sin impuesto al consumo ni IVA. */
  ingresoNetoCop: number;
  impuestoConsumoCop: number;
  ivaCop: number;
  /** Impuesto nacional al consumo de bares (0 si se vende con IVA). */
  impuestoBarCop: number;
  costoCop: number;
  /** Costo como % del ingreso neto (no del precio al público). */
  pctCostoSobreNeto: number;
  margenCop: number;
}

/** Porcentaje de impuesto acotado a 0–100 (un valor guardado absurdo, como 1e9 %, no debe inflar el precio). */
const pctImpuesto = (n: unknown): number => Math.max(0, Math.min(100, finito(n, 0)));

/** Fracciones de cada impuesto sobre el ingreso neto. */
function tasasImpuestos(imp: ParametrosImpuestos) {
  const consumo = pctImpuesto(imp.impuestoConsumoPct) / 100;
  const iva = pctImpuesto(imp.ivaPct) / 100;
  // El de bares grava el valor total del consumo, que ya incluye el impuesto al consumo de cerveza
  const bar = (pctImpuesto(imp.impuestoBarPct) / 100) * (1 + consumo);
  return { consumo, iva, bar };
}

function factorImpuestos(imp: ParametrosImpuestos): number {
  const t = tasasImpuestos(imp);
  return 1 + t.consumo + t.iva + t.bar;
}

/** Separa un precio al público (con impuestos incluidos) en ingreso neto e impuestos. */
export function desglosarPrecioPublico(
  precioPublicoCop: number,
  costoCop: number,
  imp: ParametrosImpuestos
): DesglosePrecio {
  const precio = Math.max(0, precioPublicoCop);
  const t = tasasImpuestos(imp);
  const neto = precio / factorImpuestos(imp);
  return {
    precioPublicoCop: precio,
    ingresoNetoCop: Math.round(neto),
    impuestoConsumoCop: Math.round(neto * t.consumo),
    ivaCop: Math.round(neto * t.iva),
    impuestoBarCop: Math.round(neto * t.bar),
    costoCop: Math.round(costoCop),
    pctCostoSobreNeto: neto > 0 ? (costoCop / neto) * 100 : 0,
    margenCop: Math.round(neto - costoCop),
  };
}

/** Precio al público (con impuestos) para que el costo pese pctCostoObjetivo % del ingreso neto. */
export function precioPublicoSugerido(
  costoCop: number,
  pctCostoObjetivo: number,
  imp: ParametrosImpuestos,
  multiplo = 500
): number {
  const pct = Math.max(5, Math.min(90, pctCostoObjetivo)) / 100;
  const neto = Math.max(0, costoCop) / pct;
  return Math.ceil((neto * factorImpuestos(imp)) / multiplo) * multiplo;
}

/**
 * 8. COSTEO DEL LOTE EN PESOS COLOMBIANOS (COP)
 */
export const GRAMOS_POR_SOBRE_LEVADURA = 11.5;
export const GRAMOS_POR_LADRILLO_LEVADURA = 500;
const LITROS_PINTA = 0.473;
const LITROS_BOTELLA = 0.33;
const LITROS_BOTELLA_750 = 0.75;

/** Precios de referencia de la app (no verificados con proveedor): el cervecero los edita. */
export const FECHA_PRECIOS_REFERENCIA = "noviembre de 2026";
export const PRECIO_REFERENCIA_AZUCAR_KG_COP: Record<AzucarPriming, number> = {
  sacarosa: 4500,
  dextrosa: 14000,
  panela: 7200,
  miel: 28000,
};

export interface ParametrosCosteo {
  /** Litros que quedan para envasar tras el dry hop (sin la merma de envasado). Por defecto, el lote. */
  litrosParaEnvasar?: number;
  costoGasEnergiaCop: number;
  costoInsumosVariosCop: number;
  costoManoObraCop: number;
  costoEmpaqueUnidad330Cop: number;
  /** Empaque de botella de 750 ml (opcional; 0 si no se indica). */
  costoEmpaqueUnidad750Cop?: number;
  /** Merma entre fermentador y envase (levadura, dry hop, purgas), en %. */
  mermaEnvasadoPct: number;
  /**
   * "lote": gas, varios y mano de obra son pesos por lote. "litro": pesos por litro al
   * fermentador, así escalan con el volumen.
   */
  modoCostosOperativos?: ModoCostoOperativo;
  /** Arriendo, depreciación, servicios fijos del mes: se reparten por litro envasado. */
  costosFijosMesCop?: number;
  litrosEnvasadosMes?: number;
  formatoLevadura?: FormatoLevadura;
  precioLadrillo500gCop?: number;
  /** Lotes que se hacen con la misma compra de levadura (1 = sin reinocular). */
  usosLevadura?: number;
  precioCo2KgCop?: number;
  /** De calcularCarbonatacionAltura (sin purgas). */
  gramosCo2PorLitroBarril?: number;
  precioAzucarPrimingKgCop?: number;
  /** Gramos del azúcar de priming elegido por litro embotellado. */
  gramosAzucarPrimingPorLitro?: number;
  impuestoConsumoPct?: number;
  ivaPct?: number;
  /** "bar": venta para consumir en un bar propio, sin IVA y con impuesto al consumo de bares. */
  canalVenta?: CanalVenta;
  /** Impuesto al consumo de bares (%), solo con canalVenta "bar". Por defecto 8. */
  impuestoBarPct?: number;
  /**
   * Litros envasados medidos (los del balde escritos a mano). Si hay, reemplazan la estimación
   * «tras dry hop − merma» para que costeo y priming usen los mismos litros. Tope: lo que queda
   * tras el dry hop.
   */
  litrosEnvasadosMedidos?: number | null;
  /** % del ingreso neto que debe pesar el costo (sin impuestos). */
  pctCostoObjetivo?: number;
  /** Precio al público con impuestos que el cervecero ya cobra o piensa cobrar. null = sugerido. */
  precioPintaPublicoCop?: number | null;
  precioBotellaPublicoCop?: number | null;
  precioBotella750PublicoCop?: number | null;
}

export interface ResultadoCosteoLote {
  costoMaltasCop: number;
  costoLupulosCop: number;
  costoLevaduraCop: number;
  gramosLevadura: number;
  costoGasEnergiaCop: number;
  costoInsumosVariosCop: number;
  costoManoObraCop: number;
  /** Gas + varios + mano de obra. */
  costoOperativoCop: number;
  costosFijosProrrateadosCop: number;
  costoTotalLoteCop: number;
  litrosEnvasados: number;
  costoPorLitroCop: number;
  /** Por litro sin mano de obra ni fijos (insumos, gas y varios). */
  costoPorLitroSinManoObraCop: number;
  costoCo2PorLitroCop: number;
  costoBarril20LCop: number;
  costoBarril30LCop: number;
  costoBarril50LCop: number;
  costoBarril60LCop: number;
  costoPrimingBotellaCop: number;
  costoPrimingBotella750Cop: number;
  costoBotella330Cop: number;
  costoBotella750Cop: number;
  costoPintaCop: number;
  precioSugeridoPintaPublicoCop: number;
  precioSugeridoBotellaPublicoCop: number;
  precioSugeridoBotella750PublicoCop: number;
  pinta: DesglosePrecio;
  botella: DesglosePrecio;
  botella750: DesglosePrecio;
  /** Costos por lote heredados de un lote casero en un volumen grande: conviene revisarlos. */
  operativoNoEscala: boolean;
}

const noNeg = (n: number | undefined, defecto = 0) =>
  typeof n === "number" && Number.isFinite(n) ? Math.max(0, n) : defecto;

function calcularCosteoLoteEnTs(
  receta: RecetaCervecera,
  parametros: ParametrosCosteo
): ResultadoCosteoLote {
  const costoMaltasCop = receta.fermentables.reduce((s, f) => s + Math.max(0, f.kg) * f.costoKgCop, 0);
  const costoLupulosCop = receta.lupulos.reduce(
    (s, l) => s + (Math.max(0, l.gramos) / 1000) * l.costoKgCop,
    0
  );

  // Levadura en gramos (la receta la dosifica en sobres de 11.5 g); el ladrillo cobra por gramo
  const levadura = levaduraEfectivaDe(receta);
  const sobres = Math.max(1, receta.sobresLevadura);
  const gramosLevadura = sobres * GRAMOS_POR_SOBRE_LEVADURA;
  const compraLevadura =
    parametros.formatoLevadura === "ladrillo"
      ? (gramosLevadura * noNeg(parametros.precioLadrillo500gCop)) / GRAMOS_POR_LADRILLO_LEVADURA
      : sobres * levadura.costoSobreCop;
  // Reinocular reparte la compra entre los lotes que la usan
  const usos = Math.max(1, Math.min(20, Math.round(noNeg(parametros.usosLevadura, 1)) || 1));
  const costoLevaduraCop = compraLevadura / usos;

  const merma = fraccionMerma(parametros.mermaEnvasadoPct);
  const litrosLote = Math.max(0, receta.volumenFinalLitros);
  const litrosTrasDryHop = Math.min(litrosLote, noNeg(parametros.litrosParaEnvasar, litrosLote));
  const medidos = noNeg(parametros.litrosEnvasadosMedidos ?? undefined);
  const litrosEnvasados = Math.max(
    1,
    medidos > 0 ? Math.min(litrosTrasDryHop, medidos) : litrosTrasDryHop * (1 - merma)
  );

  const porLitro = parametros.modoCostosOperativos === "litro";
  const escala = porLitro ? litrosLote : 1;
  const costoGasEnergiaCop = noNeg(parametros.costoGasEnergiaCop) * escala;
  const costoInsumosVariosCop = noNeg(parametros.costoInsumosVariosCop) * escala;
  const costoManoObraCop = noNeg(parametros.costoManoObraCop) * escala;
  const costoOperativoCop = costoGasEnergiaCop + costoInsumosVariosCop + costoManoObraCop;

  const litrosMes = noNeg(parametros.litrosEnvasadosMes);
  const costosFijosProrrateadosCop =
    litrosMes > 0 ? (noNeg(parametros.costosFijosMesCop) / litrosMes) * litrosEnvasados : 0;

  const costoInsumos = costoMaltasCop + costoLupulosCop + costoLevaduraCop;
  const costoTotalLoteCop = costoInsumos + costoOperativoCop + costosFijosProrrateadosCop;

  // El costo se reparte sobre lo que realmente se envasa, no sobre lo que entra al fermentador
  const costoPorLitro = costoTotalLoteCop / litrosEnvasados;
  const costoPorLitroSinManoObra =
    (costoInsumos + costoGasEnergiaCop + costoInsumosVariosCop) / litrosEnvasados;

  const costoCo2PorLitro =
    ((noNeg(parametros.gramosCo2PorLitroBarril) * (1 + MERMA_CO2_PCT / 100)) / 1000) *
    noNeg(parametros.precioCo2KgCop);
  const costoBarrilLitro = costoPorLitro + costoCo2PorLitro;

  const costoPrimingBotella =
    ((noNeg(parametros.gramosAzucarPrimingPorLitro) * LITROS_BOTELLA) / 1000) *
    noNeg(parametros.precioAzucarPrimingKgCop);
  const costoBotella =
    costoPorLitro * LITROS_BOTELLA + noNeg(parametros.costoEmpaqueUnidad330Cop) + costoPrimingBotella;
  const costoPrimingBotella750 =
    ((noNeg(parametros.gramosAzucarPrimingPorLitro) * LITROS_BOTELLA_750) / 1000) *
    noNeg(parametros.precioAzucarPrimingKgCop);
  const costoBotella750 =
    costoPorLitro * LITROS_BOTELLA_750 + noNeg(parametros.costoEmpaqueUnidad750Cop) + costoPrimingBotella750;
  const costoPinta = costoBarrilLitro * LITROS_PINTA;

  // En bar propio no hay IVA: va el impuesto al consumo de bares (ET art. 426)
  const enBar = parametros.canalVenta === "bar";
  const imp: ParametrosImpuestos = {
    impuestoConsumoPct: noNeg(parametros.impuestoConsumoPct, IMPUESTOS_CERVEZA_CO.impuestoConsumoPct),
    ivaPct: enBar ? 0 : noNeg(parametros.ivaPct, IMPUESTOS_CERVEZA_CO.ivaPct),
    impuestoBarPct: enBar ? noNeg(parametros.impuestoBarPct, IMPUESTO_CONSUMO_BARES_CO.pct) : 0,
  };
  const pctObjetivo = noNeg(parametros.pctCostoObjetivo, 24) || 24;
  const precioSugeridoPintaPublicoCop = precioPublicoSugerido(costoPinta, pctObjetivo, imp);
  const precioSugeridoBotellaPublicoCop = precioPublicoSugerido(costoBotella, pctObjetivo, imp);
  const precioSugeridoBotella750PublicoCop = precioPublicoSugerido(costoBotella750, pctObjetivo, imp);
  const precioPinta =
    typeof parametros.precioPintaPublicoCop === "number" && parametros.precioPintaPublicoCop > 0
      ? parametros.precioPintaPublicoCop
      : precioSugeridoPintaPublicoCop;
  const precioBotella =
    typeof parametros.precioBotellaPublicoCop === "number" && parametros.precioBotellaPublicoCop > 0
      ? parametros.precioBotellaPublicoCop
      : precioSugeridoBotellaPublicoCop;
  const precioBotella750 =
    typeof parametros.precioBotella750PublicoCop === "number" && parametros.precioBotella750PublicoCop > 0
      ? parametros.precioBotella750PublicoCop
      : precioSugeridoBotella750PublicoCop;

  return {
    costoMaltasCop: Math.round(costoMaltasCop),
    costoLupulosCop: Math.round(costoLupulosCop),
    costoLevaduraCop: Math.round(costoLevaduraCop),
    gramosLevadura,
    costoGasEnergiaCop: Math.round(costoGasEnergiaCop),
    costoInsumosVariosCop: Math.round(costoInsumosVariosCop),
    costoManoObraCop: Math.round(costoManoObraCop),
    costoOperativoCop: Math.round(costoOperativoCop),
    costosFijosProrrateadosCop: Math.round(costosFijosProrrateadosCop),
    costoTotalLoteCop: Math.round(costoTotalLoteCop),
    litrosEnvasados,
    costoPorLitroCop: Math.round(costoPorLitro),
    costoPorLitroSinManoObraCop: Math.round(costoPorLitroSinManoObra),
    costoCo2PorLitroCop: Math.round(costoCo2PorLitro),
    costoBarril20LCop: Math.round(costoBarrilLitro * 20),
    costoBarril30LCop: Math.round(costoBarrilLitro * 30),
    costoBarril50LCop: Math.round(costoBarrilLitro * 50),
    costoBarril60LCop: Math.round(costoBarrilLitro * 60),
    costoPrimingBotellaCop: Math.round(costoPrimingBotella),
    costoPrimingBotella750Cop: Math.round(costoPrimingBotella750),
    costoBotella330Cop: Math.round(costoBotella),
    costoBotella750Cop: Math.round(costoBotella750),
    costoPintaCop: Math.round(costoPinta),
    precioSugeridoPintaPublicoCop,
    precioSugeridoBotellaPublicoCop,
    precioSugeridoBotella750PublicoCop,
    pinta: desglosarPrecioPublico(precioPinta, costoPinta, imp),
    botella: desglosarPrecioPublico(precioBotella, costoBotella, imp),
    botella750: desglosarPrecioPublico(precioBotella750, costoBotella750, imp),
    // Gas y varios por lote pensados para 20–50 L: a ≥ 250 L (×5) casi seguro no escalan
    operativoNoEscala: !porLitro && litrosLote >= 250,
  };
}

// ── Enrutadas al motor Rust cuando está cargado (ver puente-motor.ts) ──
export const calcularCarbonatacionAltura = enrutar("calcularCarbonatacionAltura", ["volumenesCo2Objetivo", "tempCamaraFriaC", "tempFermentacionMaxC", "litrosEmbotellados", "fisica", "opciones"], calcularCarbonatacionAlturaEnTs);
export const calcularCosteoLote = enrutar("calcularCosteoLote", ["receta", "parametros"], calcularCosteoLoteEnTs);
export const corregirRefractometro = enrutar("corregirRefractometro", ["brixOriginal", "brixActual", "factorCorreccionMosto"], corregirRefractometroEnTs);
export const densidadDesdeBrix = enrutar("densidadDesdeBrix", ["brix", "factorCorreccionMosto"], densidadDesdeBrixEnTs);
export const corregirDensimetroPorTemperatura = enrutar("corregirDensimetroPorTemperatura", ["densidadLeida", "tempMuestraC", "tempCalibracionC"], corregirDensimetroPorTemperaturaEnTs);
