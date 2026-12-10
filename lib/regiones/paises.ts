import type { CodigoMoneda } from "./monedas";

export type CodigoPais =
  | "CO"
  | "MX"
  | "PE"
  | "EC"
  | "BO"
  | "CL"
  | "AR"
  | "UY"
  | "GT"
  | "CR"
  | "ES"
  | "US"
  | "OTRO";

/** Paquete de datos del país. Hoy solo existe el de Colombia; los demás usan el núcleo neutro. */
export type IdPaquete = "colombia";

export interface Pais {
  codigo: CodigoPais;
  nombre: string;
  /** Moneda que se propone al elegir el país (se puede cambiar). */
  moneda: CodigoMoneda;
  /** Idioma y región para escribir números y plata. */
  locale: string;
  paquete: IdPaquete | null;
}

export const PAISES: readonly Pais[] = [
  { codigo: "CO", nombre: "Colombia", moneda: "COP", locale: "es-CO", paquete: "colombia" },
  { codigo: "MX", nombre: "México", moneda: "MXN", locale: "es-MX", paquete: null },
  { codigo: "PE", nombre: "Perú", moneda: "PEN", locale: "es-PE", paquete: null },
  { codigo: "EC", nombre: "Ecuador", moneda: "USD", locale: "es-EC", paquete: null },
  { codigo: "BO", nombre: "Bolivia", moneda: "BOB", locale: "es-BO", paquete: null },
  { codigo: "CL", nombre: "Chile", moneda: "CLP", locale: "es-CL", paquete: null },
  { codigo: "AR", nombre: "Argentina", moneda: "ARS", locale: "es-AR", paquete: null },
  { codigo: "UY", nombre: "Uruguay", moneda: "UYU", locale: "es-UY", paquete: null },
  { codigo: "GT", nombre: "Guatemala", moneda: "GTQ", locale: "es-GT", paquete: null },
  { codigo: "CR", nombre: "Costa Rica", moneda: "CRC", locale: "es-CR", paquete: null },
  { codigo: "ES", nombre: "España", moneda: "EUR", locale: "es-ES", paquete: null },
  { codigo: "US", nombre: "Estados Unidos", moneda: "USD", locale: "es-US", paquete: null },
  { codigo: "OTRO", nombre: "Otro país", moneda: "USD", locale: "es", paquete: null },
];

export function esCodigoPais(x: unknown): x is CodigoPais {
  return typeof x === "string" && PAISES.some((p) => p.codigo === x);
}

export function obtenerPais(codigo: CodigoPais): Pais {
  return PAISES.find((p) => p.codigo === codigo) ?? PAISES[PAISES.length - 1];
}

/**
 * País que sugiere el idioma del navegador («es-MX» → México). Solo se usa para dejarlo marcado
 * en la pregunta de la primera vez; null si el idioma no dice el país o no está en la lista.
 */
export function paisSugerido(idiomas: readonly string[]): CodigoPais | null {
  for (const idioma of idiomas) {
    const region = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(idioma)?.[1]?.toUpperCase();
    if (region && region !== "OTRO" && esCodigoPais(region)) return region;
  }
  return null;
}
