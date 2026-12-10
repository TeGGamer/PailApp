import { enrutar } from "./puente-motor";

export interface ComponenteMezclaColombia {
  insumoCatalogoId: string;
  nombreColombia: string;
  porcentaje: number;
  ppg: number;
  lovibond: number;
  costoKgCop: number;
}

export interface SustitucionMaltaIA {
  id: string;
  nombreBuscado: string;
  aliases: readonly string[];
  origenOriginal: string;
  ppgOriginal: number;
  lovibondOriginal: number;
  perfilOriginal: string;
  /** Cuál de las dos opciones se acerca más en sabor (igualar el color no basta). */
  recomendada: "directa" | "ensamble";
  reemplazoDirecto: {
    insumoCatalogoId: string;
    nombre: string;
    fidelidadPct: number;
    nota: string;
    /** Fracción del peso original a usar (1 = mismo peso). */
    factorPeso?: number;
  };
  ensamblePrecision: {
    fidelidadPct: number;
    explicacionAlquimista: string;
    componentes: readonly ComponenteMezclaColombia[];
  };
}

export interface SustitucionLupuloIA {
  id: string;
  nombreBuscado: string;
  aliases: readonly string[];
  origenOriginal: string;
  alfaOriginal: number;
  perfilOriginal: string;
  reemplazoColombia: {
    insumoCatalogoId: string;
    nombre: string;
    alfaColombia: number;
    fidelidadPct: number;
    explicacion: string;
  };
}

export const SUSTITUCIONES_MALTAS_IA: readonly SustitucionMaltaIA[] = [
  {
    id: "maris-otter",
    nombreBuscado: "Maris Otter (Crisp / Simpsons UK)",
    aliases: ["maris", "otter", "pale inglesa", "marris", "uk pale"],
    origenOriginal: "Reino Unido · Norfolk",
    ppgOriginal: 37.8,
    lovibondOriginal: 3.2,
    perfilOriginal: "Corteza de pan rica, nuez tostada sutil y bizcocho inglés.",
    recomendada: "ensamble",
    reemplazoDirecto: {
      insumoCatalogoId: "pale-ale-2row",
      nombre: "Pale Ale (2-Row) · Bestmalz / Castle",
      fidelidadPct: 84,
      nota: "Igual poder diastásico, pero menos profundidad a nuez y corteza.",
    },
    ensamblePrecision: {
      fidelidadPct: 97,
      explicacionAlquimista:
        "88 % de Pale Ale 2-Row con 12 % de Munich I suma el fondo de galleta y nuez que le falta a la Pale sola. Queda algo más oscura (3.7 °L frente a ~3.2 °L).",
      componentes: [
        {
          insumoCatalogoId: "pale-ale-2row",
          nombreColombia: "Pale Ale (2-Row) · Bestmalz",
          porcentaje: 88,
          ppg: 37.5,
          lovibond: 3.0,
          costoKgCop: 9800,
        },
        {
          insumoCatalogoId: "munich-i",
          nombreColombia: "Munich I (Light) · Bestmalz",
          porcentaje: 12,
          ppg: 36.0,
          lovibond: 8.5,
          costoKgCop: 11500,
        },
      ],
    },
  },
  {
    id: "golden-promise",
    nombreBuscado: "Golden Promise (Simpsons Escocia)",
    aliases: ["golden promise", "escocesa", "neipa base", "simpsons"],
    origenOriginal: "Escocia · Reino Unido",
    ppgOriginal: 37.5,
    lovibondOriginal: 2.6,
    perfilOriginal: "Dulzor limpio de grano maduro, boca sedosa ideal para NEIPA y Scottish Ale.",
    recomendada: "ensamble",
    reemplazoDirecto: {
      insumoCatalogoId: "pilsner-alemana",
      nombre: "Pilsner Alemana · Weyermann",
      fidelidadPct: 83,
      nota: "Color similar pero perfil más seco y herbáceo.",
    },
    ensamblePrecision: {
      fidelidadPct: 96,
      explicacionAlquimista:
        "78 % Pilsner Alemana + 22 % Vienna Malt aportan el dulzor limpio y la redondez en boca para Hazy IPAs. Queda en 2.2 °L (original ~2.6 °L).",
      componentes: [
        {
          insumoCatalogoId: "pilsner-alemana",
          nombreColombia: "Pilsner Alemana · Weyermann",
          porcentaje: 78,
          ppg: 37.8,
          lovibond: 1.8,
          costoKgCop: 10200,
        },
        {
          insumoCatalogoId: "vienna",
          nombreColombia: "Vienna Malt · Weyermann",
          porcentaje: 22,
          ppg: 36.5,
          lovibond: 3.8,
          costoKgCop: 11200,
        },
      ],
    },
  },
  {
    id: "victory-biscuit",
    nombreBuscado: "Victory Malt (Briess) / Biscuit (Dingemans)",
    aliases: ["victory", "biscuit", "amber malt", "galleta"],
    origenOriginal: "EE. UU. / Bélgica",
    ppgOriginal: 34.5,
    lovibondOriginal: 25.0,
    perfilOriginal: "Galleta recién horneada, corteza tostada seca sin dulzor acaramelado.",
    recomendada: "directa",
    reemplazoDirecto: {
      insumoCatalogoId: "biscuit",
      nombre: "Biscuit / Amber (Tostada seca)",
      fidelidadPct: 95,
      nota: "Es el mismo tipo de malta: tostado seco de galleta. Mismo peso. No uses Melanoidin sola: es dulce, no tostada.",
    },
    ensamblePrecision: {
      fidelidadPct: 85,
      explicacionAlquimista:
        "80 % Biscuit + 20 % Melanoidin solo si buscas un fondo más maltoso que el original. La opción directa ya es equivalente.",
      componentes: [
        {
          insumoCatalogoId: "biscuit",
          nombreColombia: "Biscuit / Amber (Tostada seca)",
          porcentaje: 80,
          ppg: 35.0,
          lovibond: 23.0,
          costoKgCop: 13600,
        },
        {
          insumoCatalogoId: "melanoidin",
          nombreColombia: "Melanoidin (Melanoidina)",
          porcentaje: 20,
          ppg: 35.0,
          lovibond: 27.0,
          costoKgCop: 13600,
        },
      ],
    },
  },
  {
    id: "special-b",
    nombreBuscado: "Special B (Dingemans / Castle Bélgica)",
    aliases: ["special b", "special-b", "dubbel", "ciruela", "pasas"],
    origenOriginal: "Bélgica",
    ppgOriginal: 31.0,
    lovibondOriginal: 145.0,
    perfilOriginal: "Ciruela pasa intensa, uvas pasas, azúcar candi oscuro y pan negro.",
    recomendada: "directa",
    reemplazoDirecto: {
      insumoCatalogoId: "caraaroma-c120",
      nombre: "Caraaroma / Crystal 120L",
      fidelidadPct: 92,
      nota: "Es el sustituto más cercano: frutos secos oscuros y rubí profundo, sin tostado. Mismo peso.",
    },
    ensamblePrecision: {
      fidelidadPct: 80,
      explicacionAlquimista:
        "92 % Caraaroma + 8 % Chocolate igualan el color (147 °L), pero el Chocolate añade un tostado que Special B no tiene. Úsalo solo en Porters o Stouts.",
      componentes: [
        {
          insumoCatalogoId: "caraaroma-c120",
          nombreColombia: "Caraaroma / Crystal 120L",
          porcentaje: 92,
          ppg: 33.0,
          lovibond: 130.0,
          costoKgCop: 13800,
        },
        {
          insumoCatalogoId: "chocolate-malt",
          nombreColombia: "Chocolate Malt (900 EBC)",
          porcentaje: 8,
          ppg: 29.0,
          lovibond: 350.0,
          costoKgCop: 14500,
        },
      ],
    },
  },
  {
    id: "honey-malt",
    nombreBuscado: "Honey Malt (Gambrinus Canadá) / Brumalt",
    aliases: ["honey malt", "brumalt", "miel"],
    origenOriginal: "Canadá",
    ppgOriginal: 36.0,
    lovibondOriginal: 22.5,
    perfilOriginal: "Miel floral intensa y dulzor maltoso concentrado.",
    recomendada: "ensamble",
    reemplazoDirecto: {
      insumoCatalogoId: "melanoidin",
      nombre: "Melanoidin (Melanoidina)",
      fidelidadPct: 86,
      nota: "Aporta las melanoidinas intensas, aunque con nota más panificada.",
    },
    ensamblePrecision: {
      fidelidadPct: 95,
      explicacionAlquimista:
        "55 % Melanoidin + 45 % Carahell (15 °L) combinan el dulzor de miel fresca con el fondo cálido de malta. Queda en 21.6 °L (original ~22.5 °L).",
      componentes: [
        {
          insumoCatalogoId: "melanoidin",
          nombreColombia: "Melanoidin (Melanoidina)",
          porcentaje: 55,
          ppg: 35.0,
          lovibond: 27.0,
          costoKgCop: 13600,
        },
        {
          insumoCatalogoId: "carahell-c15",
          nombreColombia: "Carahell / Crystal 15L",
          porcentaje: 45,
          ppg: 34.0,
          lovibond: 15.0,
          costoKgCop: 12900,
        },
      ],
    },
  },
  {
    id: "pale-chocolate",
    nombreBuscado: "Pale Chocolate Malt (Crisp / Fawcett 600 EBC)",
    aliases: ["pale chocolate", "chocolate clara", "600 ebc"],
    origenOriginal: "Reino Unido",
    ppgOriginal: 31.0,
    lovibondOriginal: 220.0,
    perfilOriginal: "Chocolate con leche, avellana tostada y café suave.",
    recomendada: "directa",
    reemplazoDirecto: {
      insumoCatalogoId: "chocolate-malt",
      nombre: "Chocolate Malt (usar 70 % del peso)",
      fidelidadPct: 88,
      nota: "La Chocolate estándar es más oscura (350 °L vs 220 °L): con 70 % del peso igualas el tostado sin añadir dulzor.",
      factorPeso: 0.7,
    },
    ensamblePrecision: {
      fidelidadPct: 75,
      explicacionAlquimista:
        "50 % Chocolate + 50 % Caraaroma se acercan en color (240 °L), pero el caramelo añade dulzor y fruta oscura que la Pale Chocolate no tiene.",
      componentes: [
        {
          insumoCatalogoId: "chocolate-malt",
          nombreColombia: "Chocolate Malt (900 EBC)",
          porcentaje: 50,
          ppg: 29.0,
          lovibond: 350.0,
          costoKgCop: 14500,
        },
        {
          insumoCatalogoId: "caraaroma-c120",
          nombreColombia: "Caraaroma / Crystal 120L",
          porcentaje: 50,
          ppg: 33.0,
          lovibond: 130.0,
          costoKgCop: 13800,
        },
      ],
    },
  },
] as const;

export const SUSTITUCIONES_LUPULOS_IA: readonly SustitucionLupuloIA[] = [
  {
    id: "galaxy-aus",
    nombreBuscado: "Galaxy (Australia)",
    aliases: ["galaxy", "australiano", "maracuya"],
    origenOriginal: "Australia · HPA",
    alfaOriginal: 14.2,
    perfilOriginal: "Maracuyá explosivo, durazno maduro y cítrico limpio.",
    reemplazoColombia: {
      insumoCatalogoId: "citra",
      nombre: "70 % Citra + 30 % El Dorado (Stock Medellín)",
      alfaColombia: 13.3,
      fidelidadPct: 94,
      explicacion:
        "Citra aporta los tioles de maracuyá/lima y El Dorado completa los ésteres de durazno y piña madura.",
    },
  },
  {
    id: "simcoe-us",
    nombreBuscado: "Simcoe (Yakima)",
    aliases: ["simcoe", "pino", "west coast"],
    origenOriginal: "EE. UU.",
    alfaOriginal: 13.0,
    perfilOriginal: "Pino resinoso, maracuyá, tierra de bosque y pomelo.",
    reemplazoColombia: {
      insumoCatalogoId: "mosaic",
      nombre: "Mosaic (Pellets T-90 · Hija directa de Simcoe)",
      alfaColombia: 11.8,
      fidelidadPct: 93,
      explicacion:
        "Mosaic es descendiente directo de Simcoe; ajusta la masa ×1.10 para conservar exactamente las unidades de alfa-ácido.",
    },
  },
  {
    id: "hallertau-mittelfruh",
    nombreBuscado: "Hallertauer Mittelfrüh / Tettnang",
    aliases: ["hallertau", "mittelfruh", "tettnang", "noble"],
    origenOriginal: "Alemania",
    alfaOriginal: 4.2,
    perfilOriginal: "Floral noble, herbal delicado y especia bávara.",
    reemplazoColombia: {
      insumoCatalogoId: "saaz",
      nombre: "Saaz Checo (Pellets T-90)",
      alfaColombia: 3.6,
      fidelidadPct: 92,
      explicacion:
        "Mismo perfil de sesquiterpenos nobles para Pilsners, Helles y Kölsch; multiplica el peso por 1.16.",
    },
  },
] as const;

/**
 * CÁLCULO DE RESCATE DE COCCIÓN EN VIVO (BREW DAY LIVE RESCUE)
 *
 * Balance de extracto en la olla (puntos·galón, en frío):
 *   extractoMedido = GU_medido · V_medido     extractoPlan = GU_objetivo · V_plan
 * - Si el extracto está completo (≥ 99 % del plan) y la densidad sale baja, no falta eficiencia:
 *   sobra agua. Se hierve más y no se pierde cerveza frente al plan.
 * - Si falta extracto, se ofrece azúcar (para llegar al plan en volumen y densidad) o concentrar
 *   (densidad del plan con menos litros).
 * El objetivo debe venir del PLAN (densidad pre-hervor solo de grano), nunca de una receta a la que
 * ya se le sumó el rescate: si no, el objetivo se mueve con cada corrección.
 */
export type CausaRescateDensidad = "ninguna" | "agua-de-mas" | "falta-agua" | "falta-extracto" | "sobra-extracto";

export interface ResultadoRescateDensidad {
  densidadCorregida: number;
  diferenciaPuntos: number;
  estado: "baja" | "alta" | "exacta";
  causa: CausaRescateDensidad;
  /** Extracto medido frente al del plan, en %. 100 = el macerado rindió lo previsto. */
  extractoVsPlanPct: number;
  /** Litros en olla por encima (+) o por debajo (−) del plan, en caliente. */
  litrosFrenteAlPlan: number;
  gramosDmeNecesarios: number;
  gramosPanelaNecesarios: number;
  gramosDextrosaNecesarios: number;
  /** Minutos de hervor extra para evaporar el agua de más si se corrige con azúcar. */
  minutosHervorExtraConAzucar: number;
  /** Minutos de hervor extra para llegar a la densidad objetivo solo concentrando. */
  minutosHervorExtra: number;
  /** Litros de cerveza (fríos) que se pierden frente al plan si se corrige concentrando. */
  litrosPerdidosConcentrando: number;
  litrosAguaDilucion: number;
  ogEstimadaSinCorregir: number;
  diagnostico: string;
}

/** Rendimiento en puntos por libra por galón de los azúcares de rescate. */
const PPG_DME = 44;
const PPG_PANELA = 41;
const PPG_DEXTROSA = 42; // monohidratada
const FACTOR_FRIO_RESCATE = 0.96;
const GAL_POR_L = 0.264172;
const G_POR_LB = 453.592;
/** Tolerancia del balance de extracto: ±1 % se considera "completo". */
const TOLERANCIA_EXTRACTO = 0.01;

/**
 * @param densidadCorregida densidad ya corregida a 20 °C (ver corregirDensimetroPorTemperatura)
 * @param densidadObjetivo densidad pre-hervor del plan (solo grano)
 * @param volumenActualLitros litros en olla (medidos en caliente)
 * @param volumenPlanLitros litros en olla que pide el plan (en caliente). Si falta, se toma el medido.
 * @param volumenPostHervorPlanLitros litros en olla al apagar el fuego según el plan (en caliente).
 *   Con él, la OG sin corregir usa el volumen medido, la misma evaporación del plan y no escala
 *   los azúcares de olla (antes se escalaba toda la OG por la razón de densidades).
 */
function calcularRescateDensidadPreHervorEnTs(
  densidadCorregida: number,
  densidadObjetivo: number,
  volumenActualLitros: number,
  tasaEvaporacionLh: number,
  ogObjetivoReceta: number,
  volumenPlanLitros: number = volumenActualLitros,
  volumenPostHervorPlanLitros?: number
): ResultadoRescateDensidad {
  const guMedidos = (densidadCorregida - 1) * 1000;
  const guObjetivo = (densidadObjetivo - 1) * 1000;
  const diffGu = guObjetivo - guMedidos;
  const galones = (litrosCaliente: number) =>
    Math.max(1, litrosCaliente * FACTOR_FRIO_RESCATE * GAL_POR_L);
  const galMedidos = galones(volumenActualLitros);
  const galPlan = galones(volumenPlanLitros);
  const extractoMedido = guMedidos * galMedidos;
  const extractoPlan = guObjetivo * galPlan;
  const fraccionExtracto = extractoPlan > 0 ? extractoMedido / extractoPlan : 1;
  const extractoVsPlanPct = Number((fraccionExtracto * 100).toFixed(1));
  const litrosFrenteAlPlan = Number((volumenActualLitros - volumenPlanLitros).toFixed(1));
  const evaporacion = Math.max(1.5, tasaEvaporacionLh);
  const minutosPara = (litros: number) => Math.round((Math.max(0, litros) / evaporacion) * 60);

  const baseVacia = {
    densidadCorregida,
    extractoVsPlanPct,
    litrosFrenteAlPlan,
    gramosDmeNecesarios: 0,
    gramosPanelaNecesarios: 0,
    gramosDextrosaNecesarios: 0,
    minutosHervorExtraConAzucar: 0,
    minutosHervorExtra: 0,
    litrosPerdidosConcentrando: 0,
    litrosAguaDilucion: 0,
  };

  if (Math.abs(diffGu) <= 1) {
    const notaVolumen =
      Math.abs(litrosFrenteAlPlan) > Math.max(1, volumenPlanLitros * 0.03)
        ? ` Tienes ${Math.abs(litrosFrenteAlPlan)} L ${litrosFrenteAlPlan > 0 ? "más" : "menos"} que el plan: saldrá ${litrosFrenteAlPlan > 0 ? "más" : "menos"} cerveza y el amargor cambia un poco.`
        : "";
    return {
      ...baseVacia,
      diferenciaPuntos: 0,
      estado: "exacta",
      causa: "ninguna",
      ogEstimadaSinCorregir: ogObjetivoReceta,
      diagnostico: `El mosto pre-hervor está en rango (±0.001). Mantén el hervor programado.${notaVolumen}`,
    };
  }

  let ogEstimadaSinCorregir: number;
  if (volumenPostHervorPlanLitros === undefined || !Number.isFinite(volumenPostHervorPlanLitros)) {
    const ratioReal = guObjetivo > 0 ? guMedidos / guObjetivo : 1;
    ogEstimadaSinCorregir = Number((1 + (ogObjetivoReceta - 1) * ratioReal).toFixed(3));
  } else {
    // Hervor programado: se evaporan los mismos litros que en el plan
    const evaporacionPlan = Math.max(0, volumenPlanLitros - volumenPostHervorPlanLitros);
    const postPlan = Math.max(1, volumenPostHervorPlanLitros);
    const postReal = Math.max(1, volumenActualLitros - evaporacionPlan);
    const guGranoPlan = (guObjetivo * volumenPlanLitros) / postPlan;
    // Azúcares de olla (panela, dextrosa): no dependen del macerado
    const guAzucares = Math.max(0, (ogObjetivoReceta - 1) * 1000 - guGranoPlan);
    const guGranoReal = (guMedidos * volumenActualLitros) / postReal;
    ogEstimadaSinCorregir = Number((1 + (guGranoReal + guAzucares) / 1000).toFixed(3));
  }
  const lectura = `${densidadCorregida.toFixed(3)} vs ${densidadObjetivo.toFixed(3)}`;

  // Concentrar hasta la densidad objetivo: V2 = V1 · (GU_med / GU_obj)
  const volumenConcentrado = volumenActualLitros * (guMedidos / Math.max(1, guObjetivo));

  if (diffGu > 0) {
    const minutosHervorExtra = minutosPara(volumenActualLitros - volumenConcentrado);
    const litrosPerdidosConcentrando = Number(
      (Math.max(0, volumenPlanLitros - volumenConcentrado) * FACTOR_FRIO_RESCATE).toFixed(1)
    );

    if (fraccionExtracto >= 1 - TOLERANCIA_EXTRACTO) {
      return {
        ...baseVacia,
        diferenciaPuntos: Number((-diffGu).toFixed(1)),
        estado: "baja",
        causa: "agua-de-mas",
        minutosHervorExtra,
        litrosPerdidosConcentrando,
        ogEstimadaSinCorregir,
        diagnostico: `Faltan ${diffGu.toFixed(0)} puntos (${lectura}), pero no falta extracto: sobran ${Math.max(0, litrosFrenteAlPlan)} L de agua. Hierve ${minutosHervorExtra} min más y llegas a la densidad del plan sin perder cerveza.`,
      };
    }

    // Falta extracto: con azúcar se llega al plan. Si además sobra agua, primero se evapora.
    const volumenDestino = Math.min(volumenActualLitros, volumenPlanLitros);
    const puntosFaltantes = Math.max(0, guObjetivo * galones(volumenDestino) - extractoMedido);
    const gramosDe = (ppg: number) => Math.round((puntosFaltantes / ppg) * G_POR_LB);
    const minutosHervorExtraConAzucar = minutosPara(volumenActualLitros - volumenPlanLitros);
    const notaAgua =
      litrosFrenteAlPlan > 0.5 ? ` Además sobran ${litrosFrenteAlPlan} L de agua.` : "";

    return {
      ...baseVacia,
      diferenciaPuntos: Number((-diffGu).toFixed(1)),
      estado: "baja",
      causa: "falta-extracto",
      gramosDmeNecesarios: gramosDe(PPG_DME),
      gramosPanelaNecesarios: gramosDe(PPG_PANELA),
      gramosDextrosaNecesarios: gramosDe(PPG_DEXTROSA),
      minutosHervorExtraConAzucar,
      minutosHervorExtra,
      litrosPerdidosConcentrando,
      ogEstimadaSinCorregir,
      diagnostico: `Faltan ${diffGu.toFixed(0)} puntos (${lectura}). El macerado rindió el ${extractoVsPlanPct.toFixed(0)} % del extracto previsto.${notaAgua} Sin corregir, la OG quedará cerca de ${ogEstimadaSinCorregir.toFixed(3)}.`,
    };
  }

  // Densidad más alta de lo esperado: diluir. V_nuevo = V_actual · (GU_medidos / GU_objetivo)
  const litrosAguaDilucion = Number(Math.max(0, volumenConcentrado - volumenActualLitros).toFixed(1));
  const faltaAgua = fraccionExtracto <= 1 + TOLERANCIA_EXTRACTO && litrosFrenteAlPlan < 0;

  return {
    ...baseVacia,
    diferenciaPuntos: Number((-diffGu).toFixed(1)),
    estado: "alta",
    causa: faltaAgua ? "falta-agua" : "sobra-extracto",
    litrosAguaDilucion,
    ogEstimadaSinCorregir,
    diagnostico: faltaAgua
      ? `Sobran ${Math.abs(diffGu).toFixed(0)} puntos (${lectura}), pero el extracto es el del plan: faltan ${Math.abs(litrosFrenteAlPlan)} L de agua. Completa con ${litrosAguaDilucion} L y quedas en el plan.`
      : `La eficiencia superó lo previsto por ${Math.abs(diffGu).toFixed(0)} puntos (${lectura}; ${extractoVsPlanPct.toFixed(0)} % del extracto del plan). Puedes diluir o dejar una cerveza más intensa (${ogEstimadaSinCorregir.toFixed(3)}).`,
  };
}

export interface ResultadoRescateTemperaturaMash {
  diferenciaGrados: number;
  estado: "fria" | "caliente" | "exacta";
  litrosAguaHirviendoLocal: number;
  litrosAguaFriaAmbiente: number;
  /** Cuánto crece el volumen del empaste con la infusión, en %. */
  aumentoVolumenPct: number;
  instruccion: string;
}

/**
 * Ecuación de infusión correctiva sobre el empaste activo:
 * V_add = (T_obj - T_actual) * (0.41 * G_kg + V_agua_L) / (T_agua_add - T_obj)
 *
 * Con capacidadEquipoKcalC se suma el calor que absorbe el macerador (keggle, nevera), que también sube de temperatura.
 *
 * @param equipoConCalor true si el macerador tiene fuego o resistencia (olla directa, all-in-one)
 * @param capacidadEquipoKcalC capacidad térmica del macerador (kcal/°C). Aunque haya entrado
 *   precalentado, sus paredes roban calor al subir la temperatura en el rescate.
 * @param sinLavado true en BIAB / sin lavado: el agua añadida no se descuenta de ningún lavado.
 */
function calcularRescateTemperaturaMaceracionEnTs(
  tempActualC: number,
  tempObjetivoC: number,
  pesoGranoKg: number,
  aguaEnMaceradorLitros: number,
  puntoEbullicionLocalC: number,
  tempAguaAmbienteC: number,
  equipoConCalor = false,
  capacidadEquipoKcalC = 0,
  sinLavado = false
): ResultadoRescateTemperaturaMash {
  const diff = Number((tempObjetivoC - tempActualC).toFixed(1));
  const capacidadCaloricaMash = 0.41 * pesoGranoKg + aguaEnMaceradorLitros + Math.max(0, capacidadEquipoKcalC);
  const aumento = (litros: number) =>
    aguaEnMaceradorLitros > 0 ? Math.round((litros / aguaEnMaceradorLitros) * 100) : 0;

  if (Math.abs(diff) <= 0.3) {
    return {
      diferenciaGrados: 0,
      estado: "exacta",
      litrosAguaHirviendoLocal: 0,
      litrosAguaFriaAmbiente: 0,
      aumentoVolumenPct: 0,
      instruccion: "El empaste está en la temperatura objetivo. Cierra la tapa y conserva el calor.",
    };
  }

  if (diff > 0) {
    const denom = Math.max(4, puntoEbullicionLocalC - tempObjetivoC);
    const litros = Number(Math.max(0.2, (diff * capacidadCaloricaMash) / denom).toFixed(1));
    const aumentoVolumenPct = aumento(litros);
    const avisoVolumen =
      aumentoVolumenPct > 25 ? " Es mucho volumen: confirma que cabe en el macerador." : "";
    const instruccion = equipoConCalor
      ? `Enciende el fuego suave o la resistencia y revuelve o recircula hasta ${tempObjetivoC.toFixed(1)} °C. Si no puedes calentar, agrega ${litros} L de agua hirviendo (${puntoEbullicionLocalC} °C) y ${sinLavado ? "hierve unos minutos más para evaporarlos" : "réstalos del lavado"}.${avisoVolumen}`
      : `Agrega ${litros} L de agua hirviendo (${puntoEbullicionLocalC} °C en tu altitud) mientras revuelves, y ${sinLavado ? "hierve unos minutos más para evaporar ese volumen" : "resta ese volumen del agua de lavado"}.${avisoVolumen}`;
    return {
      diferenciaGrados: -diff,
      estado: "fria",
      litrosAguaHirviendoLocal: litros,
      litrosAguaFriaAmbiente: 0,
      aumentoVolumenPct,
      instruccion,
    };
  }

  const denom = Math.max(4, tempObjetivoC - tempAguaAmbienteC);
  const litros = Number(Math.max(0.2, (Math.abs(diff) * capacidadCaloricaMash) / denom).toFixed(1));
  return {
    diferenciaGrados: Math.abs(diff),
    estado: "caliente",
    litrosAguaHirviendoLocal: 0,
    litrosAguaFriaAmbiente: litros,
    aumentoVolumenPct: aumento(litros),
    instruccion: `Agrega ${litros} L de agua fría declorada a ${tempAguaAmbienteC} °C y revuelve 2 minutos. ${sinLavado ? "Como no lavas, hierve unos minutos más para evaporar ese volumen." : "Resta ese volumen del agua de lavado."}`,
  };
}

// ── Enrutadas al motor Rust cuando está cargado (ver puente-motor.ts) ──
export const calcularRescateDensidadPreHervor = enrutar("calcularRescateDensidadPreHervor", ["densidadCorregida", "densidadObjetivo", "volumenActualLitros", "tasaEvaporacionLh", "ogObjetivoReceta", "volumenPlanLitros", "volumenPostHervorPlanLitros"], calcularRescateDensidadPreHervorEnTs);
export const calcularRescateTemperaturaMaceracion = enrutar("calcularRescateTemperaturaMaceracion", ["tempActualC", "tempObjetivoC", "pesoGranoKg", "aguaEnMaceradorLitros", "puntoEbullicionLocalC", "tempAguaAmbienteC", "equipoConCalor", "capacidadEquipoKcalC", "sinLavado"], calcularRescateTemperaturaMaceracionEnTs);
