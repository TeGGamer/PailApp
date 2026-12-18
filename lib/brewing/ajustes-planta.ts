import { AGUAS_FAMOSAS } from "./aguas-famosas";
import { ESTILOS_BJCP } from "./catalogo-insumos";
import { ID_ACIDO_DEFECTO, obtenerAcido } from "./ph";
import type { AjustesPlanta, PerfilIonicoAgua, RecetaCervecera, SalesAguaGramos } from "./types";
import {
  obtenerZonaPorId,
  PERFILES_AGUA_OBJETIVO,
  PERFILES_AGUA_ORIGEN,
} from "./zonas-colombia";

export const ID_AGUA_PROPIA = "propia";
/** Costo de referencia (COP) para botella de 750 ml + tapa/corcho + etiqueta. */
export const COSTO_EMPAQUE_750_DEFECTO_COP = 2900;

/**
 * Defectos de envasado, carbonatación y costos (campos opcionales de AjustesPlanta).
 * Precios de referencia de noviembre de 2026, sin verificar con proveedor: el cervecero los edita.
 * Impuestos: 48 % al consumo (Ley 223 de 1995, art. 190) y 19 % de IVA (ET art. 468).
 */
export const AJUSTES_ENVASADO_DEFECTO = {
  litrosEmbotellar: null,
  azucarPriming: "sacarosa",
  tempBotellaC: null,
  tuboChopera: "vinilo-3-16",
  alturaGrifoM: 0,
  modoCostosOperativos: "lote",
  costosFijosMesCop: 0,
  litrosEnvasadosMes: 200,
  formatoLevadura: "sobre",
  precioLadrillo500gCop: 380000,
  usosLevadura: 1,
  precioCo2KgCop: 10000,
  precioAzucarPrimingKgCop: 4500,
  impuestoConsumoPct: 48,
  ivaPct: 19,
  pctCostoObjetivo: 24,
  precioPintaPublicoCop: null,
  precioBotellaPublicoCop: null,
} satisfies Partial<AjustesPlanta>;

export const AJUSTES_PLANTA_DEFECTO: AjustesPlanta = {
  perfilOrigenId: null,
  perfilObjetivoId: null,
  sales: null,
  acidoId: ID_ACIDO_DEFECTO,
  aguaPropia: null,
  volCo2Objetivo: 2.4,
  tempCamaraFriaC: 3.5,
  tempMaxFermentacionC: 20,
  brixOriginal: 14.8,
  brixActual: 6.8,
  factorWcf: 1.04,
  costoGasEnergiaCop: 32000,
  costoInsumosVariosCop: 18000,
  costoManoObraCop: 0,
  costoEmpaqueUnidad330Cop: 1450,
  mermaEnvasadoPct: 8,
  ...AJUSTES_ENVASADO_DEFECTO,
};

export const AGUA_PROPIA_DEFECTO: PerfilIonicoAgua = {
  id: ID_AGUA_PROPIA,
  nombre: "Mi reporte de agua",
  descripcion: "Valores del análisis de laboratorio de tu propia fuente.",
  ca: 14,
  mg: 3,
  na: 6,
  so4: 12,
  cl: 10,
  hco3: 42,
  phBase: 7.2,
};

/** Sales guardadas por versiones anteriores (campo acidoLactico88Ml). */
function normalizarSales(sales: unknown): SalesAguaGramos | null {
  if (typeof sales !== "object" || sales === null) return null;
  const s = sales as Partial<SalesAguaGramos> & { acidoLactico88Ml?: number };
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
  return {
    yesoCaSO4: n(s.yesoCaSO4),
    cloruroCaCl2: n(s.cloruroCaCl2),
    epsomMgSO4: n(s.epsomMgSO4),
    bicarbonatoNaHCO3: n(s.bicarbonatoNaHCO3),
    acidoMl: n(s.acidoMl ?? s.acidoLactico88Ml),
  };
}

/** Ajustes de planta de la receta con los valores por defecto ya rellenados. */
export function ajustesPlantaDe(receta: RecetaCervecera): AjustesPlanta {
  const guardados = receta.planta ?? {};
  return {
    ...AJUSTES_PLANTA_DEFECTO,
    ...guardados,
    sales: normalizarSales(guardados.sales),
    acidoId: obtenerAcido(guardados.acidoId).id,
  };
}

/** Agua de partida: la elegida, el reporte propio, o la del acueducto de la zona activa. */
export function aguaOrigenDe(receta: RecetaCervecera): PerfilIonicoAgua {
  const planta = ajustesPlantaDe(receta);
  if (planta.perfilOrigenId === ID_AGUA_PROPIA) return planta.aguaPropia ?? AGUA_PROPIA_DEFECTO;
  const id = planta.perfilOrigenId ?? obtenerZonaPorId(receta.zonaId).perfilAguaId;
  return PERFILES_AGUA_ORIGEN.find((p) => p.id === id) ?? PERFILES_AGUA_ORIGEN[0];
}

/** Perfil de agua que sugiere el estilo de la receta (también da el pH del macerado de las aguas famosas). */
export function perfilAguaDelEstilo(receta: RecetaCervecera): PerfilIonicoAgua {
  const estilo = ESTILOS_BJCP.find((e) => e.id === receta.estiloId) ?? ESTILOS_BJCP[0];
  return PERFILES_AGUA_OBJETIVO.find((p) => p.id === estilo.perfilAguaObjetivoId) ?? PERFILES_AGUA_OBJETIVO[0];
}

/**
 * Perfil objetivo: el elegido o el sugerido por el estilo de la receta. Un agua famosa (lote 4)
 * llega con el pH del macerado del estilo: el pH depende de la cerveza, no de la ciudad.
 */
export function aguaObjetivoDe(receta: RecetaCervecera): PerfilIonicoAgua {
  const planta = ajustesPlantaDe(receta);
  const delEstilo = perfilAguaDelEstilo(receta);
  const id = planta.perfilObjetivoId;
  if (id === null || id === undefined) return delEstilo;
  const famosa = AGUAS_FAMOSAS.find((p) => p.id === id);
  if (famosa) return { ...famosa, phBase: delEstilo.phBase };
  return PERFILES_AGUA_OBJETIVO.find((p) => p.id === id) ?? PERFILES_AGUA_OBJETIVO[0];
}
