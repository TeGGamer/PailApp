import type { IdZonaColombia, PerfilIonicoAgua, ZonaCervecera } from "./types";

export const ZONAS_COLOMBIA: readonly ZonaCervecera[] = [
  {
    id: "medellin",
    nombre: "Medellín · Valle de Aburrá",
    region: "Antioquia (1.495 m s. n. m.)",
    altitudMetros: 1495,
    tempAmbienteGrados: 22,
    perfilAguaId: "epm-medellin",
    notaTermica:
      "El agua hierve a ~95.0 °C. Una carga de amargor de 60 min rinde ~13 % menos que a nivel del mar (pide ~15 % más lúpulo) y el grano en bodega reposa a ~22 °C.",
  },
  {
    id: "oriente",
    nombre: "Oriente Antioqueño · Rionegro",
    region: "Altiplano Oriental (2.125 m s. n. m.)",
    altitudMetros: 2125,
    tempAmbienteGrados: 17,
    perfilAguaId: "oriente-antioqueno",
    notaTermica:
      "Hervor a ~92.9 °C. El grano más frío (17 °C) exige agua de empaste más caliente, y la carga de amargor rinde ~20 % menos (pide ~25 % más lúpulo).",
  },
  {
    id: "santa-elena",
    nombre: "Santa Elena · Alta Montaña",
    region: "Corregimiento de Medellín (2.500 m s. n. m.)",
    altitudMetros: 2500,
    tempAmbienteGrados: 14,
    perfilAguaId: "santa-elena-manantial",
    notaTermica:
      "Ebullición a ~91.7 °C y presión de 10.8 PSI. Cuidado al hacer mash-out: el agua de lavado a 76 °C está a menos de 16 °C de hervir.",
  },
  {
    id: "bogota",
    nombre: "Bogotá · Sabana Andina",
    region: "Cundinamarca (2.600 m s. n. m.)",
    altitudMetros: 2600,
    tempAmbienteGrados: 14,
    perfilAguaId: "eaab-bogota",
    notaTermica:
      "Ebullición a ~91.4 °C. La carga de amargor rinde ~25 % menos: requiere ~34 % más lúpulo para igualar los IBU de una receta formulada a nivel del mar.",
  },
  {
    id: "nivel-mar",
    nombre: "Nivel del mar · Costa Caribe",
    region: "Referencia BJCP / Estándar (0 m)",
    altitudMetros: 0,
    tempAmbienteGrados: 28,
    perfilAguaId: "osmosis-inversa",
    notaTermica:
      "Ebullición estándar a 100.0 °C (14.7 PSI abs). Útil para comparar recetas internacionales sin corrección barométrica.",
  },
  {
    id: "manual",
    nombre: "Altitud y clima a mano",
    region: "Calibración personalizada de planta",
    altitudMetros: 1800,
    tempAmbienteGrados: 19,
    // Antes era EPM en cualquier país (lote 3): ahora el agua moderada «No sé»
    perfilAguaId: "no-se",
    notaTermica:
      "Ingresa la altitud exacta de tu bodega y la temperatura medida con termómetro en el bulto de malta.",
  },
] as const;

export function obtenerZonaPorId(id: IdZonaColombia): ZonaCervecera {
  return ZONAS_COLOMBIA.find((z) => z.id === id) ?? ZONAS_COLOMBIA[0];
}

/**
 * Perfiles de agua de referencia por zona (ppm). Son valores orientativos sin análisis citado:
 * para precisión, el cervecero debe ingresar el reporte de su propia fuente ("Mi reporte de agua").
 */
export const PERFILES_AGUA_ORIGEN: readonly PerfilIonicoAgua[] = [
  {
    id: "epm-medellin",
    nombre: "EPM Medellín (Valle de Aburrá)",
    descripcion: "Agua andina muy blanda y noble; lienzo casi en blanco para cualquier estilo.",
    ca: 14,
    mg: 3,
    na: 6,
    so4: 12,
    cl: 10,
    hco3: 42,
    phBase: 7.2,
  },
  {
    id: "oriente-antioqueno",
    nombre: "Oriente Antioqueño (Rionegro / La Ceja)",
    descripcion: "Baja mineralización con alcalinidad suave; excelente para Lagers y Pale Ales.",
    ca: 10,
    mg: 2,
    na: 5,
    so4: 8,
    cl: 8,
    hco3: 35,
    phBase: 7.0,
  },
  {
    id: "santa-elena-manantial",
    nombre: "Manantial Alta Montaña (Santa Elena)",
    descripcion: "Agua cristalina de páramo y bosque de niebla, bajísima en sodio y sulfatos.",
    ca: 8,
    mg: 2,
    na: 3,
    so4: 6,
    cl: 5,
    hco3: 28,
    phBase: 6.9,
  },
  {
    id: "eaab-bogota",
    nombre: "EAAB Bogotá (Sistema Chingaza)",
    descripcion: "Agua extremadamente blanda; exige calcio suplementario para buena floculación.",
    ca: 9,
    mg: 2,
    na: 3,
    so4: 7,
    cl: 6,
    hco3: 25,
    phBase: 6.9,
  },
  {
    id: "osmosis-inversa",
    nombre: "Ósmosis Inversa (RO) / Agua Cero",
    descripcion: "Agua desmineralizada al 100 % para construir el perfil desde cero.",
    ca: 1,
    mg: 0,
    na: 1,
    so4: 1,
    cl: 1,
    hco3: 4,
    phBase: 7.0,
  },
  {
    // Núcleo neutro (no es de Colombia): agua de llave moderada, con cargas balanceadas
    // (3,97 meq/L de cationes y de aniones). Es la de la zona «a mano» mientras no elijas otra.
    id: "no-se",
    nombre: "No sé (agua de llave moderada)",
    descripcion:
      "Agua típica, ni blanda ni dura. El pH del macerado sale aproximado: con el reporte de tu acueducto es exacto.",
    ca: 50,
    mg: 10,
    na: 15,
    so4: 40,
    cl: 30,
    hco3: 140,
    phBase: 7.5,
  },
] as const;

/** Perfiles objetivo por familia de estilo cervecero. */
export const PERFILES_AGUA_OBJETIVO: readonly PerfilIonicoAgua[] = [
  {
    id: "ipa-west-coast",
    nombre: "IPA de Montaña / West Coast (Seca & Firme)",
    descripcion: "Sulfato alto (SO₄:Cl ≈ 3:1) para corte seco y amargor definido sin astringencia.",
    ca: 110,
    mg: 14,
    na: 12,
    so4: 240,
    cl: 75,
    hco3: 35,
    phBase: 5.32,
  },
  {
    id: "neipa-hazy",
    nombre: "Hazy IPA / NEIPA (Sedosa & Jugosa)",
    descripcion: "Cloruro dominante (SO₄:Cl ≈ 1:2) para cuerpo redondo y sensación aterciopelada.",
    ca: 95,
    mg: 10,
    na: 15,
    so4: 85,
    cl: 175,
    hco3: 40,
    phBase: 5.38,
  },
  {
    id: "pale-balanceada",
    nombre: "Pale Ale / Amber Equilibrada",
    descripcion: "Balance moderado de sulfatos y cloruros que acompaña tanto malta como lúpulo.",
    ca: 85,
    mg: 10,
    na: 10,
    so4: 130,
    cl: 95,
    hco3: 45,
    phBase: 5.35,
  },
  {
    id: "stout-oscura",
    nombre: "Stout / Porter Cafetera",
    descripcion: "Alcalinidad amortiguada y cloruro firme para suavizar la acidez de maltas tostadas.",
    ca: 80,
    mg: 12,
    na: 30,
    so4: 75,
    cl: 110,
    hco3: 115,
    phBase: 5.45,
  },
  {
    id: "lager-pils",
    nombre: "Pilsner / Hoppy Lager Cristalina",
    descripcion: "Mineralización delicada con calcio suficiente para proteger enzimas y levadura.",
    ca: 55,
    mg: 6,
    na: 6,
    so4: 65,
    cl: 50,
    hco3: 25,
    phBase: 5.30,
  },
] as const;
