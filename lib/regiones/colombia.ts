/**
 * Paquete Colombia: lo que la Bitácora sabe solo de Colombia. Se activa al elegir Colombia en
 * «¿Dónde cocinas?»; con cualquier otro país la app usa el núcleo neutro (sin precios ni
 * impuestos de nadie). Es el molde para sumar México, Perú…
 *
 * Los datos siguen viviendo donde los lee el motor (TS y Rust, y sus vectores de prueba): este
 * archivo los reúne y dice cuáles son colombianos. Los lotes 2 (altitud) y 3 (agua) del plan
 * pasan las zonas y las aguas de acueducto a depender de este paquete.
 * Aquí vivirá también la conexión con TapHaus.
 */
import { AJUSTES_PLANTA_DEFECTO, COSTO_EMPAQUE_750_DEFECTO_COP } from "../brewing/ajustes-planta";
import {
  FECHA_PRECIOS_REFERENCIA,
  IMPUESTO_CONSUMO_BARES_CO,
  IMPUESTOS_CERVEZA_CO,
} from "../brewing/planta";
import { PERFILES_AGUA_ORIGEN, ZONAS_COLOMBIA } from "../brewing/zonas-colombia";
import type { CodigoMoneda } from "./monedas";

export const PAQUETE_COLOMBIA = {
  id: "colombia",
  pais: "CO",
  /** El catálogo de maltas, lúpulos y levaduras trae precios de referencia en esta moneda. */
  monedaPrecios: "COP" satisfies CodigoMoneda,
  fechaPrecios: FECHA_PRECIOS_REFERENCIA,
  /** Valores de ejemplo de planta en pesos (gas, limpieza, empaque, CO₂, azúcar, ladrillo). */
  preciosPlanta: {
    costoGasEnergiaCop: AJUSTES_PLANTA_DEFECTO.costoGasEnergiaCop,
    costoInsumosVariosCop: AJUSTES_PLANTA_DEFECTO.costoInsumosVariosCop,
    costoEmpaqueUnidad330Cop: AJUSTES_PLANTA_DEFECTO.costoEmpaqueUnidad330Cop,
    costoEmpaqueUnidad750Cop: COSTO_EMPAQUE_750_DEFECTO_COP,
    precioLadrillo500gCop: AJUSTES_PLANTA_DEFECTO.precioLadrillo500gCop,
    precioCo2KgCop: AJUSTES_PLANTA_DEFECTO.precioCo2KgCop,
    precioAzucarPrimingKgCop: AJUSTES_PLANTA_DEFECTO.precioAzucarPrimingKgCop,
  },
  /** Tarifas de Colombia (preset de «Vendo mi cerveza»). Estimación, no asesoría tributaria. */
  impuestos: {
    impuestoConsumoPct: IMPUESTOS_CERVEZA_CO.impuestoConsumoPct,
    ivaPct: IMPUESTOS_CERVEZA_CO.ivaPct,
    impuestoBarPct: IMPUESTO_CONSUMO_BARES_CO.pct,
  },
  zonas: ZONAS_COLOMBIA,
  /** Aguas de acueducto colombianas (sin la ósmosis, que es de todos). */
  aguasOrigen: PERFILES_AGUA_ORIGEN.filter((p) => p.id !== "osmosis-inversa"),
} as const;

export type CampoPrecioPlanta = keyof typeof PAQUETE_COLOMBIA.preciosPlanta;
export const CAMPOS_PRECIO_PLANTA = Object.keys(PAQUETE_COLOMBIA.preciosPlanta) as CampoPrecioPlanta[];
