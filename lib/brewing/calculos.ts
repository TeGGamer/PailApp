import { CATALOGO_FERMENTABLES, levaduraEfectivaDe } from "./catalogo-insumos";
import type {
  AjustesPlanta,
  FisicaAltitud,
  FotoEscalado,
  RecetaCervecera,
  TipoEquipoMacerador,
} from "./types";
import { obtenerZonaPorId } from "./zonas-colombia";
import { enrutar } from "./puente-motor";

// Módulos separados por área. Se re-exportan para no romper los imports existentes.
export * from "./agua";
export * from "./planta";

export const TEMP_WHIRLPOOL_DEFECTO_C = 85;
/** Contracción del mosto al enfriar de ebullición a 20 °C. */
const FACTOR_FRIO = 0.96;
const GALONES_POR_LITRO = 0.264172;
const LIBRAS_POR_KG = 2.20462;

/**
 * Objeto con las claves como propiedades PROPIAS (Object.fromEntries usa CreateDataProperty):
 * «__proto__» queda como dato y no cambia el prototipo. Leer siempre con `valorDeId`.
 */
function mapaAObjeto(m: Map<string, number>): Record<string, number> {
  return Object.fromEntries(m);
}

/** Valor propio de un mapa por id (nunca algo heredado como `toString`). */
export function valorDeId(mapa: Record<string, number> | null | undefined, id: string): number | undefined {
  if (!mapa || !Object.prototype.hasOwnProperty.call(mapa, id)) return undefined;
  const v = mapa[id];
  return typeof v === "number" ? v : undefined;
}

/**
 * Razón de la tasa de isomerización de alfa-ácidos a una temperatura dada frente a 100 °C.
 * Energía de activación de Malowicki & Shellhammer (2005): k = A · exp(-11858 / T[K]).
 */
export function razonTasaIsomerizacion(tempC: number): number {
  return Math.exp(-11858 * (1 / (tempC + 273.15) - 1 / 373.15));
}

/** Fracción de Tinseth dependiente del tiempo, con la tasa escalada por temperatura. */
function factorTiempoTinseth(minutos: number, razonTasa: number): number {
  return factorTinsethMinutosEquivalentes(minutos * razonTasa);
}

/**
 * Tinseth con "minutos equivalentes a 100 °C": la isomerización es de primer orden,
 * así que tramos a distinta temperatura se suman como Σ minutos·razón(T).
 */
function factorTinsethMinutosEquivalentes(minutosEq: number): number {
  return (1 - Math.exp(-0.04 * Math.max(0, minutosEq))) / 4.15;
}

/**
 * 1. FÍSICA DE ALTITUD Y BAROMETRÍA
 * - Punto de ebullición: ~0.332 °C menos cada 100 m (coincide con ISA + Antoine a ±0.1 °C hasta 4.200 m).
 * - Presión barométrica por atmósfera estándar internacional.
 */
function calcularFisicaAltitudEnTs(
  receta: Pick<RecetaCervecera, "zonaId" | "altitudManualM" | "tempAmbienteManualC">
): FisicaAltitud {
  const zona = obtenerZonaPorId(receta.zonaId);
  const altitudMetros =
    receta.zonaId === "manual" ? Math.max(0, Math.min(4500, receta.altitudManualM)) : zona.altitudMetros;
  const tempAmbienteGrados =
    receta.zonaId === "manual"
      ? Math.max(2, Math.min(40, receta.tempAmbienteManualC))
      : zona.tempAmbienteGrados;

  const puntoEbullicionC = Number((100 - 0.00332 * altitudMetros).toFixed(1));
  const presionKpa = Number(
    (101.325 * Math.pow(1 - 2.25577e-5 * altitudMetros, 5.25588)).toFixed(1)
  );
  const presionPsiAbs = Number((presionKpa * 0.145038).toFixed(2));
  const deltaPsiManometro = Number(Math.max(0, 14.696 - presionPsiAbs).toFixed(1));

  const razonTasa = razonTasaIsomerizacion(puntoEbullicionC);
  // Rendimiento de una carga de amargor de 60 min frente al nivel del mar (dato informativo)
  const factorIsomerizacionLupulo = Number(
    (factorTiempoTinseth(60, razonTasa) / factorTiempoTinseth(60, 1)).toFixed(3)
  );

  return {
    altitudMetros,
    tempAmbienteGrados,
    puntoEbullicionC,
    presionKpa,
    presionPsiAbs,
    deltaPsiManometro,
    factorIsomerizacionLupulo,
    razonTasaIsomerizacion: Number(razonTasa.toFixed(4)),
  };
}

/**
 * Calor específico del material del macerador (kcal/kg·°C) y masa por defecto (kg).
 * La olla a fuego directo y el all-in-one calientan el agua en el mismo recipiente: no roban calor.
 * Acero inoxidable 0.12; plástico (HDPE/PP del revestimiento de una nevera) ~0.4.
 * Keggle casero ~10 kg de acero; nevera ~2.25 kg de revestimiento interior.
 */
export const CALOR_ESPECIFICO_MACERADOR: Record<TipoEquipoMacerador, number> = {
  "olla-acero": 0,
  keggle: 0.12,
  "nevera-aislada": 0.4,
  "all-in-one": 0,
};
export const MASA_MACERADOR_DEFECTO_KG: Record<TipoEquipoMacerador, number> = {
  "olla-acero": 0,
  keggle: 10,
  "nevera-aislada": 2.25,
  "all-in-one": 0,
};

/** Capacidad térmica (kcal/°C) de cada macerador con su masa por defecto, sin precalentar. */
export const CAPACIDAD_TERMICA_EQUIPO: Record<TipoEquipoMacerador, number> = {
  "olla-acero": 0,
  keggle: CALOR_ESPECIFICO_MACERADOR.keggle * MASA_MACERADOR_DEFECTO_KG.keggle,
  "nevera-aislada":
    CALOR_ESPECIFICO_MACERADOR["nevera-aislada"] * MASA_MACERADOR_DEFECTO_KG["nevera-aislada"],
  "all-in-one": 0,
};

/** true si el macerador roba calor (entra frío y no se calienta en él mismo). */
export function maceradorRobaCalor(equipo: TipoEquipoMacerador): boolean {
  return CALOR_ESPECIFICO_MACERADOR[equipo] > 0;
}

/** Capacidad térmica del macerador (kcal/°C) según tipo, masa y si entra precalentado. */
export function capacidadTermicaMacerador(
  receta: Pick<RecetaCervecera, "equipoMacerador" | "masaMaceradorKg" | "maceradorPrecalentado">
): number {
  if (receta.maceradorPrecalentado) return 0;
  const c = CALOR_ESPECIFICO_MACERADOR[receta.equipoMacerador] ?? 0;
  const masa = receta.masaMaceradorKg ?? MASA_MACERADOR_DEFECTO_KG[receta.equipoMacerador] ?? 0;
  return c * Math.max(0, masa);
}

/** Relación agua/grano admitida con lavado. Sin lavado la fija el volumen (puede pasar de 6). */
export const RELACION_EMPASTE_MIN_LKG = 1.8;
export const RELACION_EMPASTE_MAX_LAVADO_LKG = 6.0;
/** Por encima de esta relación el empaste queda muy diluido: avisar (pH y enzimas). */
export const RELACION_EMPASTE_AVISO_LKG = 6.0;
/** Volumen que ocupa el grano dentro del empaste (L por kg). */
const DESPLAZAMIENTO_GRANO_LKG = 0.67;
/** Cerveza que retiene el dry hop en pellets (L/kg). Barth-Haas: hasta 14 L/kg. Valor medio, a calibrar. */
export const ABSORCION_DRY_HOP_DEFECTO_LKG = 10;
/** Por encima de esta dosis de dry hop (g/L) la pérdida de volumen se nota en el costo. */
export const DRY_HOP_ALTO_G_L = 8;

export interface ResultadoTermodinamicaAgua {
  pesoTotalGranoKg: number;
  tempGranoC: number;
  tempMaceracionC: number;
  tempStrikeWaterC: number;
  ajusteEquipoC: number;
  alertaEbullicionStrike: boolean;
  aguaEmpasteLitros: number;
  absorcionGranoLitros: number;
  primerMostoLitros: number;
  aguaLavadoLitros: number;
  aguaTotalLitros: number;
  volumenPreHervorLitros: number;
  volumenPreHervorFrioLitros: number;
  evaporacionRealLitros: number;
  contraccionEnfriamientoLitros: number;
  volumenEnOllaPostHervorLitros: number;
  volumenPostHervorFrioLitros: number;
  /** Litros de primer mosto que exceden el pre-hervor necesario (empaste demasiado holgado). */
  sobranteSinLavadoLitros: number;
  /** true si la receta se macera sin lavado (BIAB / volumen completo). */
  sinLavado: boolean;
  /** Relación agua/grano que de verdad se usa (en sin lavado sale del volumen). */
  relacionEfectivaLkg: number;
  /** Volumen del empaste (agua + grano) para comparar con la capacidad del macerador. */
  volumenEmpasteLitros: number;
  /** Capacidad térmica del macerador usada en el agua de empaste (kcal/°C). */
  capacidadMaceradorKcalC: number;
  gramosDryHop: number;
  gramosDryHopPorLitro: number;
  /** Cerveza que se queda en el dry hop. */
  perdidaDryHopLitros: number;
  /** Litros al fermentador menos lo que retiene el dry hop (antes de la merma de envasado). */
  volumenEnvasableLitros: number;
}

/**
 * 2. TERMODINÁMICA DE MACERACIÓN Y BALANCE HÍDRICO
 * - John Palmer: Tw = (0.41 / R) * (T_mash - T_grain) + T_mash, más el calor que roba el macerador.
 * - Volúmenes de olla en caliente; post-hervor frío = al fermentador + trub (contracción 4 %).
 *   El agua se mide fría, así que el total queda ~1 L por encima en 20 L: la absorción calibrada lo absorbe.
 * - Sin lavado (BIAB): agua de empaste = pre-hervor + absorción + fondo; la relación sale de ahí.
 */
function calcularTermodinamicaYAguaEnTs(
  receta: RecetaCervecera,
  fisica: FisicaAltitud
): ResultadoTermodinamicaAgua {
  const pesoTotalGranoKg = Number(
    receta.fermentables
      .filter((f) => f.categoria !== "azucar")
      .reduce((acc, item) => acc + Math.max(0, item.kg), 0)
      .toFixed(2)
  );
  const sinLavado = receta.modoMacerado === "sin-lavado";

  const tempGranoC = receta.tempGranoPersonalizadaC ?? fisica.tempAmbienteGrados;
  const tempMaceracionC = receta.tempMaceracionObjetivoC;

  const absorcionGranoLitros = Number(
    (pesoTotalGranoKg * Math.max(0.4, receta.absorcionGranoLkg)).toFixed(1)
  );

  // La tasa de evaporación es la medida en la propia olla: no se corrige por altitud.
  const evaporacionRealLitros = Number(
    (Math.max(0, receta.tasaEvaporacionBaseLh) * (receta.tiempoHervorMin / 60)).toFixed(1)
  );

  const volumenPostHervorFrioLitros = Number(
    (receta.volumenFinalLitros + receta.perdidaTrubLitros).toFixed(1)
  );
  const volumenEnOllaPostHervorLitros = Number((volumenPostHervorFrioLitros / FACTOR_FRIO).toFixed(1));
  const contraccionEnfriamientoLitros = Number(
    (volumenEnOllaPostHervorLitros - volumenPostHervorFrioLitros).toFixed(1)
  );
  const volumenPreHervorLitros = Number(
    (volumenEnOllaPostHervorLitros + evaporacionRealLitros).toFixed(1)
  );
  const volumenPreHervorFrioLitros = Number((volumenPreHervorLitros * FACTOR_FRIO).toFixed(1));

  // El agua se mide fría: el balance usa el pre-hervor en litros fríos (el caliente se
  // dilata ~4 % y, en 1.000 L, metía ~40 L de agua de más y bajaba la OG).
  let r: number;
  let aguaEmpasteLitros: number;
  if (sinLavado) {
    aguaEmpasteLitros = Number(
      (volumenPreHervorFrioLitros + absorcionGranoLitros + Math.max(0, receta.espacioMuertoLitros)).toFixed(1)
    );
    r = pesoTotalGranoKg > 0 ? Math.max(RELACION_EMPASTE_MIN_LKG, aguaEmpasteLitros / pesoTotalGranoKg) : 3;
  } else {
    r = Math.max(RELACION_EMPASTE_MIN_LKG, Math.min(RELACION_EMPASTE_MAX_LAVADO_LKG, receta.relacionEmpasteLkg));
    aguaEmpasteLitros = Number((pesoTotalGranoKg * r).toFixed(1));
  }

  // Calor que absorbe el macerador frío, repartido sobre el agua de empaste
  const capacidadEquipo = capacidadTermicaMacerador(receta);
  const ajusteEquipoC =
    aguaEmpasteLitros > 0
      ? (capacidadEquipo * Math.max(0, tempMaceracionC - fisica.tempAmbienteGrados)) / aguaEmpasteLitros
      : 0;

  const strikeBruta = (0.41 / r) * (tempMaceracionC - tempGranoC) + tempMaceracionC + ajusteEquipoC;
  const tempStrikeWaterC = Number(strikeBruta.toFixed(1));
  const alertaEbullicionStrike = tempStrikeWaterC >= fisica.puntoEbullicionC - 1.5;

  const primerMostoLitros = Number(
    Math.max(0, aguaEmpasteLitros - absorcionGranoLitros - receta.espacioMuertoLitros).toFixed(1)
  );
  const aguaLavadoLitros = sinLavado
    ? 0
    : Number(Math.max(0, volumenPreHervorFrioLitros - primerMostoLitros).toFixed(1));
  const sobranteSinLavadoLitros = sinLavado
    ? 0
    : Number(Math.max(0, primerMostoLitros - volumenPreHervorFrioLitros).toFixed(1));
  const aguaTotalLitros = Number((aguaEmpasteLitros + aguaLavadoLitros).toFixed(1));

  // Dry hop: retiene cerveza en el fermentador (no cambia el volumen al fermentador)
  const gramosDryHop = receta.lupulos
    .filter((l) => l.uso === "dryhop")
    .reduce((s, l) => s + Math.max(0, l.gramos), 0);
  const absorcionDryHop = Math.max(0, receta.absorcionDryHopLkg ?? ABSORCION_DRY_HOP_DEFECTO_LKG);
  const perdidaDryHopLitros = Number(((gramosDryHop / 1000) * absorcionDryHop).toFixed(1));

  return {
    pesoTotalGranoKg,
    tempGranoC,
    tempMaceracionC,
    tempStrikeWaterC,
    ajusteEquipoC: Number(ajusteEquipoC.toFixed(1)),
    alertaEbullicionStrike,
    aguaEmpasteLitros,
    absorcionGranoLitros,
    primerMostoLitros,
    aguaLavadoLitros,
    aguaTotalLitros,
    volumenPreHervorLitros,
    volumenPreHervorFrioLitros,
    evaporacionRealLitros,
    contraccionEnfriamientoLitros,
    volumenEnOllaPostHervorLitros,
    volumenPostHervorFrioLitros,
    sobranteSinLavadoLitros,
    sinLavado,
    relacionEfectivaLkg: Number(r.toFixed(2)),
    volumenEmpasteLitros: Number((aguaEmpasteLitros + pesoTotalGranoKg * DESPLAZAMIENTO_GRANO_LKG).toFixed(1)),
    capacidadMaceradorKcalC: Number(capacidadEquipo.toFixed(2)),
    gramosDryHop,
    gramosDryHopPorLitro:
      receta.volumenFinalLitros > 0 ? Number((gramosDryHop / receta.volumenFinalLitros).toFixed(1)) : 0,
    perdidaDryHopLitros,
    volumenEnvasableLitros: Number(Math.max(0, receta.volumenFinalLitros - perdidaDryHopLitros).toFixed(1)),
  };
}

export interface ResultadoMetricasReceta {
  og: number;
  /** Densidad antes de hervir SOLO con el extracto del grano: es lo que marca el densímetro (los azúcares van a la olla después). */
  densidadPreHervor: number;
  /** Puntos de densidad que aportan los azúcares de olla (panela, dextrosa, DME) en la OG. */
  puntosAzucaresOlla: number;
  /** OG que daría solo el grano (sin azúcares de olla). */
  ogSoloGrano: number;
  fg: number;
  abv: number;
  atenuacionEfectivaPct: number;
  ajusteAtenuacionMaceradoPct: number;
  ibuRealAltura: number;
  ibuNivelMar: number;
  /**
   * Gramos extra por carga de amargor (FWH u hervor ≥ 30 min) para que el TOTAL de IBU en altura
   * iguale el total a nivel del mar. El déficit de las adiciones tardías se carga al amargor.
   */
  gramosCompensacionAltitud: Record<string, number>;
  gramosExtraCompensacionAltura: number;
  /** IBU en altura que deja la compensación sugerida. */
  ibuConCompensacion: number;
  srm: number;
  ebc: number;
  mcu: number;
  bugu: number;
  etiquetaBalanceBugu: string;
  caloriasPor330Ml: number;
  ibusPorAdicion: Record<string, number>;
  /** Ids de lúpulos de hervor cuyos minutos superan el hervor (se calculan con el hervor). */
  lupulosMinutosRecortados: string[];
  /** Temperatura del whirlpool con la que se calculó (limitada a la ebullición local). */
  tempWhirlpoolEfectivaC: number;
  porcentajePorFermentable: Record<string, number>;
}

/** °Plato exacto desde SG (ASBC, polinomio cúbico). */
const platoExactoDeSg = (sg: number) =>
  -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg;

/**
 * Alcohol y extracto real por Balling / Hall (Zymurgy 1995, ASBC Beer-4).
 * OE y AE en °P; q = 0.22 + 0.001·OE; RE = (q·OE + AE)/(1 + q);
 * ABW = (OE − RE)/(2.0665 − 0.010665·OE); ABV = ABW·FG/0.791.
 * Coincide con (OG−FG)·131.25 hasta OG ~1.070 y corrige su sesgo en cervezas fuertes.
 */
export function alcoholBallingHall(og: number, fg: number): { abw: number; abv: number; extractoRealP: number } {
  const oe = platoExactoDeSg(og);
  const ae = platoExactoDeSg(fg);
  const q = 0.22 + 0.001 * oe;
  const re = (q * oe + ae) / (1 + q);
  const abw = Math.max(0, (oe - re) / (2.0665 - 0.010665 * oe));
  return { abw, abv: (abw * fg) / 0.791, extractoRealP: re };
}

/**
 * Minutos de reposo caliente (whirlpool / hop stand) tras apagar el fuego.
 * Es el mayor entre el reposo indicado y el contacto del lúpulo de whirlpool más largo:
 * si un lúpulo pasa 25 min en whirlpool, el mosto estuvo caliente al menos 25 min.
 */
export function minutosWhirlpoolEfectivos(receta: Pick<RecetaCervecera, "minutosWhirlpool" | "lupulos">): number {
  const indicado = Math.max(0, receta.minutosWhirlpool ?? 0);
  const deLupulos = receta.lupulos.reduce(
    (m, l) => (l.uso === "whirlpool" && l.gramos > 0 && l.minutos > m ? l.minutos : m),
    0
  );
  return Math.max(indicado, deLupulos);
}

/** true si el insumo del catálogo no lo fermenta la levadura de cerveza (lactosa, maltodextrina). */
export function esNoFermentable(insumoId: string): boolean {
  return CATALOGO_FERMENTABLES.some((f) => f.id === insumoId && f.noFermentable === true);
}

/**
 * 3. CÁLCULOS EN VIVO DE RECETA (OG, FG, ABV, IBU TINSETH CON CINÉTICA DE ALTURA, SRM MOREY, BU:GU)
 *
 * Volúmenes de referencia (todos a 20 °C):
 * - La eficiencia del grano es "a fermentador": sus puntos útiles se reparten en el volumen final
 *   (el mosto que queda con el trub tiene la misma densidad).
 * - Los azúcares de olla (categoría "azucar") entregan el 100 % de su PPG y se disuelven en todo
 *   el post-hervor frío (al fermentador + trub).
 * - La densidad pre-hervor es solo del grano (conservación de extracto en la olla):
 *   los azúcares se echan durante el hervor, después de medirla.
 */
function calcularMetricasRecetaEnTs(
  receta: RecetaCervecera,
  fisica: FisicaAltitud,
  agua: ResultadoTermodinamicaAgua
): ResultadoMetricasReceta {
  const galonesFinal = Math.max(0.5, receta.volumenFinalLitros * GALONES_POR_LITRO);
  const litrosPostHervorFrio = Math.max(1, agua.volumenPostHervorFrioLitros);
  const litrosPreHervorFrio = Math.max(1, agua.volumenPreHervorFrioLitros);
  const galonesPostHervorFrio = litrosPostHervorFrio * GALONES_POR_LITRO;
  const eficiencia = Math.max(0.35, Math.min(0.95, receta.eficienciaBrewhousePct / 100));

  const pesoTotalFermentablesKg = receta.fermentables.reduce(
    (s, f) => s + Math.max(0, f.kg),
    0
  );
  // Mapas por id con Map: un id «__proto__», «constructor» o «toString» no toca el prototipo (R-03)
  const porcentajes = new Map<string, number>();

  let puntosGrano = 0;
  let puntosAzucar = 0;
  // Lo que la levadura no fermenta (lactosa, maltodextrina): sus puntos llegan enteros a la FG
  let guNoFermentable = 0;
  let mcuTotal = 0;

  for (const item of receta.fermentables) {
    const kg = Math.max(0, item.kg);
    const libras = kg * LIBRAS_POR_KG;
    porcentajes.set(
      item.id,
      pesoTotalFermentablesKg > 0 ? Number(((kg / pesoTotalFermentablesKg) * 100).toFixed(1)) : 0
    );

    const puntos = item.categoria === "azucar" ? libras * item.ppg : libras * item.ppg * eficiencia;
    if (item.categoria === "azucar") puntosAzucar += puntos;
    else puntosGrano += puntos;
    if (esNoFermentable(item.insumoId)) {
      guNoFermentable += puntos / (item.categoria === "azucar" ? galonesPostHervorFrio : galonesFinal);
    }
    mcuTotal += (libras * item.lovibond) / galonesPostHervorFrio;
  }

  const guGrano = puntosGrano / galonesFinal;
  const guAzucar = puntosAzucar / galonesPostHervorFrio;
  const guFinal = guGrano + guAzucar;
  const guPreHervor = (guGrano * litrosPostHervorFrio) / litrosPreHervorFrio;

  const ogExacta = 1 + guFinal / 1000;
  const og = Number(ogExacta.toFixed(3));
  const densidadPreHervor = Number((1 + guPreHervor / 1000).toFixed(3));

  const levadura = levaduraEfectivaDe(receta);
  // Macerar más caliente deja más dextrinas: ~1 punto de atenuación por °C alrededor de 66 °C (estimación)
  const ajusteAtenuacionMaceradoPct = Number(
    Math.max(-4, Math.min(4, 66 - receta.tempMaceracionObjetivoC)).toFixed(1)
  );
  const atenuacionEfectivaPct = Math.max(
    50,
    Math.min(95, levadura.atenuacionPct + ajusteAtenuacionMaceradoPct)
  );
  const guFermentable = Math.max(0, guFinal - guNoFermentable);
  const fgExacta = 1 + (guFermentable * (1 - atenuacionEfectivaPct / 100) + (guFinal - guFermentable)) / 1000;
  const fg = Number(fgExacta.toFixed(3));

  const hall = alcoholBallingHall(ogExacta, fgExacta);
  const abv = Number(Math.max(0, hall.abv).toFixed(1));

  // Color por ecuación de Morey: SRM = 1.4922 * (MCU ^ 0.6859)
  const srm =
    mcuTotal > 0
      ? Number(Math.max(1.5, Math.min(60, 1.4922 * Math.pow(mcuTotal, 0.6859))).toFixed(1))
      : 2.0;
  const ebc = Number((srm * 1.97).toFixed(1));

  // IBU por Tinseth con la tasa de isomerización escalada por temperatura
  const sgPromedioHervor = (1 + guFinal / 1000 + 1 + guPreHervor / 1000) / 2;
  const bignessFactor = 1.65 * Math.pow(0.000125, sgPromedioHervor - 1);
  const tempWhirlpoolPedidaC = Math.max(60, receta.tempWhirlpoolC ?? TEMP_WHIRLPOOL_DEFECTO_C);
  const tempWhirlpoolC = Math.min(fisica.puntoEbullicionC, tempWhirlpoolPedidaC);
  const razonHervor = razonTasaIsomerizacion(fisica.puntoEbullicionC);
  const razonWhirlpool = razonTasaIsomerizacion(tempWhirlpoolC);
  // A nivel del mar el whirlpool puede llegar hasta 100 °C
  const razonWhirlpoolMar = razonTasaIsomerizacion(Math.min(100, tempWhirlpoolPedidaC));
  const minutosWhirlpool = minutosWhirlpoolEfectivos(receta);

  let ibuRealTotal = 0;
  let ibuNivelMarTotal = 0;
  let ibuAmargorReal = 0;
  const ibus = new Map<string, number>();
  const lupulosMinutosRecortados: string[] = [];
  const cargasAmargor: { id: string; gramos: number; ibu: number }[] = [];

  for (const lup of receta.lupulos) {
    const g = Math.max(0, lup.gramos);
    if (lup.uso === "dryhop" || g <= 0) {
      ibus.set(lup.id, 0);
      continue;
    }

    const multiplicadorUso = lup.uso === "fwh" ? 1.1 : 1.0;
    let minEqReal: number;
    let minEqMar: number;
    let minutosHervor = 0;

    if (lup.uso === "whirlpool") {
      // Adición de whirlpool: sus propios minutos a la temperatura del reposo
      const minutos = Math.max(1, lup.minutos);
      minEqReal = minutos * razonWhirlpool;
      minEqMar = minutos * razonWhirlpoolMar;
    } else {
      // Hervor y FWH: minutos de hervor (FWH = todo el hervor, sin pasar del hervor)
      // más el reposo de whirlpool, en el que siguen isomerizando (BeerSmith 2.3, "boil hops in whirlpool").
      const pedidos = lup.uso === "fwh" ? receta.tiempoHervorMin : Math.max(0, lup.minutos);
      minutosHervor = Math.min(pedidos, Math.max(0, receta.tiempoHervorMin));
      if (lup.uso === "hervor" && pedidos > receta.tiempoHervorMin) lupulosMinutosRecortados.push(lup.id);
      // Sin reposo, la adición de 0 min (flameout) cuenta como 1 min de hervor
      const base = minutosWhirlpool > 0 ? minutosHervor : Math.max(1, minutosHervor);
      minEqReal = base * razonHervor + minutosWhirlpool * razonWhirlpool;
      minEqMar = base + minutosWhirlpool * razonWhirlpoolMar;
    }

    const utilReal = bignessFactor * factorTinsethMinutosEquivalentes(minEqReal) * multiplicadorUso;
    const utilMar = bignessFactor * factorTinsethMinutosEquivalentes(minEqMar) * multiplicadorUso;

    const masaAlfa = (g * (lup.alfaAcidos / 100) * 1000) / litrosPostHervorFrio;
    const ibuReal = masaAlfa * utilReal;
    const ibuMar = masaAlfa * utilMar;

    ibus.set(lup.id, Number(ibuReal.toFixed(1)));
    ibuNivelMarTotal += ibuMar;
    ibuRealTotal += ibuReal;

    // Cargas de amargor: es donde el lúpulo extra cuesta menos y no cambia el aroma
    const esAmargor = lup.uso === "fwh" || (lup.uso === "hervor" && minutosHervor >= 30);
    if (esAmargor && ibuReal > 0) {
      cargasAmargor.push({ id: lup.id, gramos: g, ibu: ibuReal });
      ibuAmargorReal += ibuReal;
    }
  }

  // Compensación del TOTAL: el IBU es lineal en gramos, así que escalar todas las cargas de
  // amargor por (1 + déficit / IBU_amargor) recupera exactamente el déficit total.
  const compensacion = new Map<string, number>();
  let gramosExtraTotales = 0;
  let ibuCompensadoTotal = ibuRealTotal;
  const deficit = ibuNivelMarTotal - ibuRealTotal;
  if (deficit > 0.5 && ibuAmargorReal > 0) {
    const factor = deficit / ibuAmargorReal;
    for (const c of cargasAmargor) {
      const bruto = c.gramos * factor;
      const extra = bruto >= 10 ? Math.round(bruto) : Math.round(bruto * 10) / 10;
      if (extra > 0) {
        compensacion.set(c.id, extra);
        gramosExtraTotales += extra;
        ibuCompensadoTotal += (c.ibu * extra) / c.gramos;
      }
    }
  }

  const ibuRealAltura = Number(ibuRealTotal.toFixed(1));
  const ibuNivelMar = Number(ibuNivelMarTotal.toFixed(1));

  const bugu = guFinal > 0 ? Number((ibuRealAltura / guFinal).toFixed(2)) : 0;
  let etiquetaBalanceBugu = "Equilibrada";
  if (bugu < 0.4) etiquetaBalanceBugu = "Muy maltosa / Dulce";
  else if (bugu < 0.58) etiquetaBalanceBugu = "Inclinada a la malta";
  else if (bugu <= 0.78) etiquetaBalanceBugu = "Balanceada / Armónica";
  else if (bugu <= 1.05) etiquetaBalanceBugu = "Lupulada firme";
  else etiquetaBalanceBugu = "Intensamente amarga";

  // Calorías ASBC por 100 ml: (6.9·ABW + 4·(RE − 0.1))·FG, con ABW y RE de Balling/Hall
  const kcalPor100Ml = (6.9 * hall.abw + 4 * (hall.extractoRealP - 0.1)) * fgExacta;
  const caloriasPor330Ml = Math.max(0, Math.round(kcalPor100Ml * 3.3));

  return {
    og,
    densidadPreHervor,
    puntosAzucaresOlla: Number(guAzucar.toFixed(1)),
    ogSoloGrano: Number((1 + guGrano / 1000).toFixed(3)),
    fg,
    abv,
    atenuacionEfectivaPct: Number(atenuacionEfectivaPct.toFixed(1)),
    ajusteAtenuacionMaceradoPct,
    ibuRealAltura,
    ibuNivelMar,
    gramosCompensacionAltitud: mapaAObjeto(compensacion),
    gramosExtraCompensacionAltura: Number(gramosExtraTotales.toFixed(1)),
    ibuConCompensacion: Number(ibuCompensadoTotal.toFixed(1)),
    srm,
    ebc,
    mcu: Number(mcuTotal.toFixed(1)),
    bugu,
    etiquetaBalanceBugu,
    caloriasPor330Ml,
    ibusPorAdicion: mapaAObjeto(ibus),
    lupulosMinutosRecortados,
    tempWhirlpoolEfectivaC: tempWhirlpoolC,
    porcentajePorFermentable: mapaAObjeto(porcentajes),
  };
}

/** Atajo: física, agua y métricas de una receta (funciones puras). */
/** Todo en TypeScript, sin pasar por el puente (para cálculos repetidos como los consejos de estilo). */
export function calcularTodoEnTs(receta: RecetaCervecera) {
  const fisica = calcularFisicaAltitud(receta);
  const agua = calcularTermodinamicaYAgua(receta, fisica);
  const metricas = calcularMetricasReceta(receta, fisica, agua);
  return { fisica, agua, metricas };
}

/**
 * 4. COMPENSACIÓN POR ALTITUD
 * Aplica los gramos sugeridos y guarda los originales para deshacer.
 */
export function aplicarCompensacionAltitud(
  receta: RecetaCervecera,
  metricas: Pick<ResultadoMetricasReceta, "gramosCompensacionAltitud">
): Pick<RecetaCervecera, "lupulos" | "compensacionAltitud"> {
  const originales = new Map<string, number>();
  const previos = receta.compensacionAltitud;
  if (previos) for (const id of Object.keys(previos)) {
    const g = valorDeId(previos, id);
    if (g !== undefined) originales.set(id, g);
  }
  const lupulos = receta.lupulos.map((l) => {
    const extra = valorDeId(metricas.gramosCompensacionAltitud, l.id);
    if (!extra) return l;
    if (!originales.has(l.id)) originales.set(l.id, l.gramos);
    return { ...l, gramos: Number((l.gramos + extra).toFixed(1)) };
  });
  return { lupulos, compensacionAltitud: originales.size ? mapaAObjeto(originales) : null };
}

/**
 * Devuelve los gramos originales (antes de compensar). Úsese al cambiar de zona o altitud,
 * para que el lúpulo extra de una altitud no se quede pegado en otra.
 */
export function quitarCompensacionAltitud(
  receta: Pick<RecetaCervecera, "lupulos" | "compensacionAltitud">
): Pick<RecetaCervecera, "lupulos" | "compensacionAltitud"> {
  const comp = receta.compensacionAltitud;
  if (!comp) return { lupulos: receta.lupulos, compensacionAltitud: null };
  return {
    lupulos: receta.lupulos.map((l) => {
      const g = valorDeId(comp, l.id);
      return g !== undefined ? { ...l, gramos: g } : l;
    }),
    compensacionAltitud: null,
  };
}

/**
 * 5. ESCALADO DE RECETA
 * - Grano × f (f = V_nuevo / V_base): con eficiencia a fermentador conserva la OG del grano.
 * - Lúpulo de olla y azúcares × fPost (razón de volúmenes post-hervor frío, V + trub): conserva IBU y puntos de azúcar.
 * - Dry hop, levadura, sales del agua y litros del balde de embotellado × f.
 * - Con escalarEquipo: trub, fondo y masa del macerador × f (la pared engruesa con el tamaño: ~0.5–0.65 kg
 *   por litro de lote tanto en un keggle como en una planta de 10 hL); evaporación × f^(2/3) (superficie).
 *   Evaporación y masa quedan dentro de LIMITES_EQUIPO_ESCALADO.
 * - Redondeo solo al gramo (kg con 3 decimales, lúpulo con 0.1 g). Un insumo > 0 nunca queda en 0.
 * - Ida y vuelta exacta: la receta guarda en `escalado` los valores base (sin redondeo acumulado) y lo que
 *   dejó el escalado. Cada valor que el cervecero no tocó se escala desde su base; uno editado a mano
 *   pasa a ser la base nueva (llevado al volumen base sin redondear).
 */
export const EXPONENTE_ESCALA_SUPERFICIE = 2 / 3;

/** Límites del equipo escalado, por litro del lote nuevo. */
export const LIMITES_EQUIPO_ESCALADO = {
  /** Evaporación: 2–30 % del lote por hora. */
  evaporacionLhPorL: [0.02, 0.3],
  /** Macerador de acero (keggle): 0.15–1 kg por litro. */
  masaAceroKgPorL: [0.15, 1.0],
  /** Macerador de plástico (nevera): 0.03–0.3 kg por litro. */
  masaPlasticoKgPorL: [0.03, 0.3],
} as const;

/** Claves de `planta.sales` que se escalan (acidoLactico88Ml: versiones viejas). */
const CLAVES_SALES = ["yesoCaSO4", "cloruroCaCl2", "epsomMgSO4", "bicarbonatoNaHCO3", "acidoMl", "acidoLactico88Ml"] as const;

const esNumero = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const casiIgual = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
const acotar = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));

function fotoDe(receta: RecetaCervecera): FotoEscalado {
  const planta = receta.planta as Record<string, unknown> | undefined;
  const sales = planta?.sales;
  const comp = receta.compensacionAltitud;
  return {
    volumenFinalLitros: receta.volumenFinalLitros,
    perdidaTrubLitros: receta.perdidaTrubLitros,
    espacioMuertoLitros: receta.espacioMuertoLitros,
    tasaEvaporacionBaseLh: receta.tasaEvaporacionBaseLh,
    masaMaceradorKg: esNumero(receta.masaMaceradorKg) ? receta.masaMaceradorKg : null,
    sobresLevadura: receta.sobresLevadura,
    fermentables: receta.fermentables.map((x) => ({ id: x.id, kg: x.kg })),
    lupulos: receta.lupulos.map((x) => ({ id: x.id, gramos: x.gramos })),
    compensacionAltitud: comp
      ? Object.keys(comp)
          .sort()
          .flatMap((id) => {
            const g = valorDeId(comp, id);
            return g === undefined ? [] : [{ id, gramos: g }];
          })
      : null,
    litrosEmbotellar: esNumero(planta?.litrosEmbotellar) ? (planta.litrosEmbotellar as number) : null,
    sales:
      typeof sales === "object" && sales !== null && !Array.isArray(sales)
        ? CLAVES_SALES.flatMap((clave) => {
            const v = (sales as Record<string, unknown>)[clave];
            return Object.prototype.hasOwnProperty.call(sales, clave) && esNumero(v) ? [{ clave, valor: v }] : [];
          })
        : null,
  };
}

/** Valida una foto guardada (puede venir de un archivo importado). null si algo no cuadra. */
function leerFoto(x: unknown): FotoEscalado | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  const lista = <T>(v: unknown, clave: string, valor: string): T[] | null => {
    if (!Array.isArray(v)) return null;
    for (const e of v) {
      if (typeof e !== "object" || e === null) return null;
      const r = e as Record<string, unknown>;
      if (typeof r[clave] !== "string" || !esNumero(r[valor])) return null;
    }
    return v.map((e) => ({ [clave]: e[clave], [valor]: e[valor] }) as T);
  };
  const opcional = <T>(v: unknown, leer: (v: unknown) => T | null): T | null | undefined =>
    v === null || v === undefined ? null : (leer(v) ?? undefined);
  const nums = ["volumenFinalLitros", "perdidaTrubLitros", "espacioMuertoLitros", "tasaEvaporacionBaseLh", "sobresLevadura"];
  if (!nums.every((k) => esNumero(o[k]))) return null;
  const masa = opcional(o.masaMaceradorKg, (v) => (esNumero(v) ? v : null));
  const litros = opcional(o.litrosEmbotellar, (v) => (esNumero(v) ? v : null));
  const fermentables = lista<{ id: string; kg: number }>(o.fermentables, "id", "kg");
  const lupulos = lista<{ id: string; gramos: number }>(o.lupulos, "id", "gramos");
  const comp = opcional(o.compensacionAltitud, (v) => lista<{ id: string; gramos: number }>(v, "id", "gramos"));
  const sales = opcional(o.sales, (v) => lista<{ clave: string; valor: number }>(v, "clave", "valor"));
  if (masa === undefined || litros === undefined || comp === undefined || sales === undefined) return null;
  if (!fermentables || !lupulos) return null;
  return {
    volumenFinalLitros: o.volumenFinalLitros as number,
    perdidaTrubLitros: o.perdidaTrubLitros as number,
    espacioMuertoLitros: o.espacioMuertoLitros as number,
    tasaEvaporacionBaseLh: o.tasaEvaporacionBaseLh as number,
    masaMaceradorKg: masa,
    sobresLevadura: o.sobresLevadura as number,
    fermentables,
    lupulos,
    compensacionAltitud: comp,
    litrosEmbotellar: litros,
    sales,
  };
}

/**
 * Valores base al volumen base. Sin foto válida (o si el volumen cambió a mano) la base es la receta actual.
 * Con foto: lo que coincide con `resultado` toma el valor de `base`; lo editado se lleva al volumen base.
 */
function baseDeEscalado(receta: RecetaCervecera, actual: FotoEscalado): FotoEscalado {
  const guardado = receta.escalado;
  const b = guardado ? leerFoto(guardado.base) : null;
  const r = guardado ? leerFoto(guardado.resultado) : null;
  if (!b || !r || !(b.volumenFinalLitros > 0) || !casiIgual(actual.volumenFinalLitros, r.volumenFinalLitros)) {
    return actual;
  }
  const vb = b.volumenFinalLitros;
  const fr = actual.volumenFinalLitros / vb;
  // Valor base de un campo: el guardado si no se tocó; si no, el actual llevado al volumen base
  const campo = (a: number, res: number | null, bas: number | null, factor: number) =>
    res !== null && bas !== null && casiIgual(a, res) ? bas : a / factor;
  const trub = campo(actual.perdidaTrubLitros, r.perdidaTrubLitros, b.perdidaTrubLitros, fr);
  const postBase = vb + Math.max(0, trub);
  const fPostR = postBase > 0 ? (actual.volumenFinalLitros + Math.max(0, actual.perdidaTrubLitros)) / postBase : fr;
  const masa =
    actual.masaMaceradorKg === null
      ? r.masaMaceradorKg === null
        ? b.masaMaceradorKg
        : null
      : campo(actual.masaMaceradorKg, r.masaMaceradorKg, b.masaMaceradorKg, fr);
  // Listas: el mismo id en la misma posición
  const enLista = <T extends { id: string }>(l: T[], i: number, id: string) => (l[i] && l[i].id === id ? l[i] : null);
  const fermentables = actual.fermentables.map((x, i) => {
    const azucar = receta.fermentables[i]?.categoria === "azucar";
    return {
      id: x.id,
      kg: campo(x.kg, enLista(r.fermentables, i, x.id)?.kg ?? null, enLista(b.fermentables, i, x.id)?.kg ?? null, azucar ? fPostR : fr),
    };
  });
  const factorUsoR = (id: string) => (receta.lupulos.find((l) => l.id === id)?.uso === "dryhop" ? fr : fPostR);
  const lupulos = actual.lupulos.map((x, i) => ({
    id: x.id,
    gramos: campo(
      x.gramos,
      enLista(r.lupulos, i, x.id)?.gramos ?? null,
      enLista(b.lupulos, i, x.id)?.gramos ?? null,
      receta.lupulos[i]?.uso === "dryhop" ? fr : fPostR
    ),
  }));
  const porId = <T extends { id: string }>(l: T[] | null, id: string) => l?.find((e) => e.id === id) ?? null;
  const compensacionAltitud = actual.compensacionAltitud
    ? actual.compensacionAltitud.map((x) => ({
        id: x.id,
        gramos: campo(x.gramos, porId(r.compensacionAltitud, x.id)?.gramos ?? null, porId(b.compensacionAltitud, x.id)?.gramos ?? null, factorUsoR(x.id)),
      }))
    : null;
  const porClave = (l: { clave: string; valor: number }[] | null, clave: string) => l?.find((e) => e.clave === clave)?.valor ?? null;
  const sales = actual.sales
    ? actual.sales.map((x) => ({ clave: x.clave, valor: campo(x.valor, porClave(r.sales, x.clave), porClave(b.sales, x.clave), fr) }))
    : null;
  return {
    volumenFinalLitros: vb,
    perdidaTrubLitros: trub,
    espacioMuertoLitros: campo(actual.espacioMuertoLitros, r.espacioMuertoLitros, b.espacioMuertoLitros, fr),
    tasaEvaporacionBaseLh: campo(
      actual.tasaEvaporacionBaseLh,
      r.tasaEvaporacionBaseLh,
      b.tasaEvaporacionBaseLh,
      Math.pow(fr, EXPONENTE_ESCALA_SUPERFICIE)
    ),
    masaMaceradorKg: masa,
    sobresLevadura: campo(actual.sobresLevadura, r.sobresLevadura, b.sobresLevadura, fr),
    fermentables,
    lupulos,
    compensacionAltitud,
    litrosEmbotellar:
      actual.litrosEmbotellar === null ? null : campo(actual.litrosEmbotellar, r.litrosEmbotellar, b.litrosEmbotellar, fr),
    sales,
  };
}

function escalarRecetaEnTs(
  receta: RecetaCervecera,
  volumenNuevoLitros: number,
  opciones: { escalarEquipo: boolean }
): RecetaCervecera {
  const anterior = receta.volumenFinalLitros;
  if (!(volumenNuevoLitros > 0) || !(anterior > 0) || volumenNuevoLitros === anterior) {
    return { ...receta, volumenFinalLitros: volumenNuevoLitros > 0 ? volumenNuevoLitros : anterior };
  }
  const base = baseDeEscalado(receta, fotoDe(receta));
  const vb = base.volumenFinalLitros;
  const f = volumenNuevoLitros / vb;
  const fSup = Math.pow(f, EXPONENTE_ESCALA_SUPERFICIE);
  const eq = opciones.escalarEquipo;
  // Con factor 1 (vuelta al volumen base) se devuelve el valor base tal cual
  const conDecimales = (x: number, factor: number, d: number) => (factor === 1 ? x : Number((x * factor).toFixed(d)));
  const kg = (x: number, factor: number) => {
    if (!(x > 0) || factor === 1) return x;
    return Math.max(0.001, Number((x * factor).toFixed(3)));
  };
  const gramos = (x: number, factor: number) => {
    if (!(x > 0) || factor === 1) return x;
    return Math.max(0.1, Number((x * factor).toFixed(1)));
  };

  const trubNuevo = eq ? conDecimales(base.perdidaTrubLitros, f, 2) : receta.perdidaTrubLitros;
  const postBase = vb + Math.max(0, base.perdidaTrubLitros);
  const fPost = postBase > 0 ? (volumenNuevoLitros + Math.max(0, trubNuevo)) / postBase : f;
  const factorLupulo = (uso: string) => (uso === "dryhop" ? f : fPost);

  const compensacionAltitud = base.compensacionAltitud
    ? mapaAObjeto(
        new Map(
          base.compensacionAltitud.map(({ id, gramos: g }) => {
            const l = receta.lupulos.find((x) => x.id === id);
            return [id, gramos(g, l ? factorLupulo(l.uso) : fPost)] as [string, number];
          })
        )
      )
    : (receta.compensacionAltitud ?? null);

  const escalada: RecetaCervecera = {
    ...receta,
    volumenFinalLitros: volumenNuevoLitros,
    fermentables: receta.fermentables.map((x, i) => ({
      ...x,
      kg: kg(base.fermentables[i].kg, x.categoria === "azucar" ? fPost : f),
    })),
    lupulos: receta.lupulos.map((x, i) => ({ ...x, gramos: gramos(base.lupulos[i].gramos, factorLupulo(x.uso)) })),
    sobresLevadura: f === 1 ? base.sobresLevadura : Math.max(1, Math.round(base.sobresLevadura * f)),
    compensacionAltitud,
  };

  // Sales y litros del balde (PP3: 900 L escritos a mano no pueden quedarse en un lote de 20 L)
  if (base.litrosEmbotellar !== null || base.sales !== null) {
    const planta: Record<string, unknown> = { ...(receta.planta ?? {}) };
    if (base.litrosEmbotellar !== null) {
      const l = base.litrosEmbotellar;
      planta.litrosEmbotellar = l > 0 ? conDecimales(l, f, 1) : l;
    }
    if (base.sales !== null && typeof planta.sales === "object" && planta.sales !== null) {
      const sales: Record<string, unknown> = { ...(planta.sales as Record<string, unknown>) };
      for (const { clave, valor } of base.sales) {
        sales[clave] = valor > 0 ? conDecimales(valor, f, clave.startsWith("acido") ? 2 : 1) : valor;
      }
      planta.sales = sales;
    }
    escalada.planta = planta as Partial<AjustesPlanta>;
  }

  if (eq) {
    escalada.perdidaTrubLitros = trubNuevo;
    escalada.espacioMuertoLitros = conDecimales(base.espacioMuertoLitros, f, 2);
    let evap = conDecimales(base.tasaEvaporacionBaseLh, fSup, 2);
    if (f !== 1 && evap > 0) {
      const [min, max] = LIMITES_EQUIPO_ESCALADO.evaporacionLhPorL;
      evap = Number(acotar(evap, min * volumenNuevoLitros, max * volumenNuevoLitros).toFixed(2));
    }
    escalada.tasaEvaporacionBaseLh = evap;
    const masaBase = base.masaMaceradorKg ?? MASA_MACERADOR_DEFECTO_KG[receta.equipoMacerador] ?? 0;
    if (masaBase > 0) {
      // La masa por defecto pasa a la base: la vuelta deja el mismo número
      if (base.masaMaceradorKg === null) base.masaMaceradorKg = masaBase;
      let masa = conDecimales(masaBase, f, 1);
      const limites =
        receta.equipoMacerador === "keggle"
          ? LIMITES_EQUIPO_ESCALADO.masaAceroKgPorL
          : receta.equipoMacerador === "nevera-aislada"
            ? LIMITES_EQUIPO_ESCALADO.masaPlasticoKgPorL
            : null;
      if (f !== 1 && limites) {
        masa = Number(acotar(masa, limites[0] * volumenNuevoLitros, limites[1] * volumenNuevoLitros).toFixed(1));
      }
      escalada.masaMaceradorKg = masa;
    }
  }
  escalada.escalado = { base, resultado: fotoDe(escalada) };
  return escalada;
}

// ── Enrutadas al motor Rust cuando está cargado (ver puente-motor.ts) ──
export const calcularTodo = enrutar("calcularTodo", ["receta"], calcularTodoEnTs);
export const calcularFisicaAltitud = enrutar("calcularFisicaAltitud", ["receta"], calcularFisicaAltitudEnTs);
export const calcularTermodinamicaYAgua = enrutar("calcularTermodinamicaYAgua", ["receta", "fisica"], calcularTermodinamicaYAguaEnTs);
export const calcularMetricasReceta = enrutar("calcularMetricasReceta", ["receta", "fisica", "agua"], calcularMetricasRecetaEnTs);
const escalarRecetaEnMotor = enrutar("escalarReceta", ["receta", "volumenNuevoLitros", "opciones"], escalarRecetaEnTs);

/**
 * Campos que solo usa la interfaz (día de olla). El motor Rust no los conoce y no los devuelve
 * al escalar: se copian de la receta original para que escalar no los borre.
 */
export const CAMPOS_SOLO_INTERFAZ = [
  "minutosMacerado", "midePh", "adicionesHervor",
  "ingredientesLibres", "cultivosAdicionales", "cultivoPrimarioTipo", "estiloPropioNombre",
] as const;

export const escalarReceta: typeof escalarRecetaEnTs = (receta, volumenNuevoLitros, opciones) => {
  const escalada = escalarRecetaEnMotor(receta, volumenNuevoLitros, opciones);
  const extra: Partial<RecetaCervecera> = {};
  for (const campo of CAMPOS_SOLO_INTERFAZ) {
    if (receta[campo] !== undefined) (extra as Record<string, unknown>)[campo] = receta[campo];
  }
  return { ...escalada, ...extra };
};
