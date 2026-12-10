/**
 * Química del agua de una receta tal como la muestra la pestaña Agua: las sales fijadas por el
 * cervecero o, si no tocó ninguna, las sugeridas para el objetivo. La usan «Agua objetivo»,
 * «Sales y ácido» y el día de olla (qué echar antes de empastar y en el agua de lavado).
 *
 * Lote 4: el agua de partida es la del lote (tu agua con su ósmosis) y las sales buscan el
 * «punto dulce» del objetivo (ver ajuste-agua.ts), no el objetivo a secas.
 */
import type { ResultadoTermodinamicaAgua } from "./calculos";
import {
  autocalcularSalesParaObjetivo,
  calcularQuimicaAgua,
  migrarSalesAgua,
  presentacionCaCl2Valida,
  type PresentacionCaCl2,
  type ResultadoQuimicaAgua,
} from "./agua";
import {
  mezclarConOsmosis,
  metaPuntoDulce,
  pctOsmosisValido,
  sugerirDilucion,
  type RecortePuntoDulce,
  type SugerenciaDilucion,
} from "./ajuste-agua";
import { aguaObjetivoDe, aguaOrigenDe, ajustesPlantaDe } from "./ajustes-planta";
import { obtenerAcido, type AcidoCervecero } from "./ph";
import type { PerfilIonicoAgua, RecetaCervecera, SalesAguaGramos } from "./types";

export interface QuimicaDeReceta {
  quimica: ResultadoQuimicaAgua;
  acido: AcidoCervecero;
  sales: SalesAguaGramos;
  sugeridas: SalesAguaGramos;
  /** true si el cervecero no fijó ninguna sal: se usan las sugeridas. */
  sonSugeridas: boolean;
  presentacion: PresentacionCaCl2;
  /** Tu agua, sin diluir. */
  tuya: PerfilIonicoAgua;
  /** % de ósmosis que fijó el cervecero (0 = ninguna). */
  osmosisPct: number;
  /** Tu agua con su ósmosis: con esta se calculan las sales. */
  delLote: PerfilIonicoAgua;
  /** Lo que pide la receta. */
  objetivo: PerfilIonicoAgua;
  /** Lo que buscan las sales (punto dulce del objetivo). */
  meta: PerfilIonicoAgua;
  recortes: RecortePuntoDulce[];
  /** Ósmosis que la app propone para tu agua (no se aplica sola). */
  dilucion: SugerenciaDilucion;
}

export function quimicaDeReceta(receta: RecetaCervecera, agua: ResultadoTermodinamicaAgua): QuimicaDeReceta {
  const planta = ajustesPlantaDe(receta);
  const tuya = aguaOrigenDe(receta);
  const osmosisPct = pctOsmosisValido(planta.osmosisPct);
  const delLote = mezclarConOsmosis(tuya, osmosisPct);
  const objetivo = aguaObjetivoDe(receta);
  const acido = obtenerAcido(planta.acidoId);
  const presentacion = presentacionCaCl2Valida(planta.presentacionCaCl2);
  const { meta, recortes } = metaPuntoDulce({ objetivo, agua: delLote, presentacionCaCl2: presentacion });
  const dilucion = sugerirDilucion({ agua: tuya, objetivo, presentacionCaCl2: presentacion });
  const entrada = {
    origen: delLote,
    acidoId: acido.id,
    aguaTotalLitros: agua.aguaTotalLitros,
    aguaEmpasteLitros: agua.aguaEmpasteLitros,
    fermentables: receta.fermentables,
    presentacionCaCl2: presentacion,
  };
  const sugeridas = autocalcularSalesParaObjetivo(meta, entrada);
  const fraccion = agua.aguaTotalLitros > 0 ? agua.aguaEmpasteLitros / agua.aguaTotalLitros : 1;
  // Dosis fijadas con el esquema viejo (ácido y bicarbonato repartidos): se pasan al nuevo
  const fijadas = planta.sales ? migrarSalesAgua(planta.sales, planta.esquemaAgua, fraccion) : null;
  // Mientras el cervecero no edite una sal, se muestran las sugeridas y siguen a la receta
  const sales = fijadas ?? sugeridas;
  const sonSugeridas = fijadas === null;
  const quimica = calcularQuimicaAgua({
    ...entrada,
    sales,
    phObjetivo: sonSugeridas ? meta.phBase : undefined,
  });
  return {
    quimica,
    acido,
    sales,
    sugeridas,
    sonSugeridas,
    presentacion,
    tuya,
    osmosisPct,
    delLote,
    objetivo,
    meta,
    recortes,
    dilucion,
  };
}

/** Litros de tu agua y de ósmosis para `litros` de agua del lote. */
export function litrosDeMezcla(litros: number, osmosisPct: number): { tuya: number; osmosis: number } {
  const total = Math.max(0, Number.isFinite(litros) ? litros : 0);
  const osmosis = (total * pctOsmosisValido(osmosisPct)) / 100;
  return { tuya: total - osmosis, osmosis };
}
