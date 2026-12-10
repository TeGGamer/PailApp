/**
 * «Tu agua» (lote 3 del paso global): perfiles de agua propios, guardados en el dispositivo y
 * reutilizables entre recetas, más el formulario guiado y los perfiles rápidos.
 *
 * - «Mis aguas» viven en `taphaus_bitacora_aguas_v1` (una lista por dispositivo; entra sola en el
 *   respaldo completo por el prefijo `taphaus_bitacora_`).
 * - La receta guarda una COPIA del agua elegida en `planta.aguaPropia` (con el id de «Mis aguas») y
 *   `perfilOrigenId: "propia"`. Así la receta es autosuficiente (exportar, compartir, motor Rust) y
 *   un lote viejo no cambia si después editas tu agua.
 * - Todo se guarda en mg/L (= ppm). Las conversiones viven aquí, con pruebas.
 */
import { ID_AGUA_PROPIA } from "./ajustes-planta";
import type { AjustesPlanta, PerfilIonicoAgua } from "./types";
import { PERFILES_AGUA_ORIGEN } from "./zonas-colombia";

export const CLAVE_STORAGE_AGUAS = "taphaus_bitacora_aguas_v1";
export const PREFIJO_AGUA_MIA = "mia-";
export const MAX_AGUAS_MIAS = 30;

/** Bicarbonato por alcalinidad como CaCO₃ (61,02 / 50,04; con pH < 8,3 toda es bicarbonato). */
export const HCO3_POR_CACO3 = 1.22;
/** 1 °dH (grado alemán de los kits de acuario) = 17,848 mg/L como CaCO₃. */
export const PPM_POR_DH = 17.848;
/** Reparto típico de la dureza cuando el reporte no trae calcio y magnesio. */
export const FRACCION_CALCIO_DUREZA = 0.7;
/** mg/L de cada ion por meq/L. */
export const PESO_EQUIVALENTE = { ca: 20.04, mg: 12.15, na: 22.99, so4: 48.03, cl: 35.45, hco3: 61.02 } as const;
/** mg/L de Ca o Mg por cada mg/L de dureza como CaCO₃. */
const CA_POR_CACO3 = 40.078 / 100.09;
const MG_POR_CACO3 = 24.305 / 100.09;
/** mg/L como CaCO₃ por meq/L. */
const CACO3_POR_MEQ = 50.04;

export type ClaveIon = "ca" | "mg" | "na" | "so4" | "cl" | "hco3";
export const IONES: readonly ClaveIon[] = ["ca", "mg", "na", "so4", "cl", "hco3"];
export type Iones = Record<ClaveIon, number>;

const r1 = (x: number) => Math.round(Math.max(0, x) * 10) / 10;

/* ───────── Perfiles rápidos ───────── */

export const ID_AGUA_NO_SE = "no-se";
export const ID_AGUA_OSMOSIS = "osmosis-inversa";

/** «No sé»: agua de llave moderada. Vive en PERFILES_AGUA_ORIGEN (el motor Rust la lee de ahí). */
export const AGUA_NO_SE: PerfilIonicoAgua = PERFILES_AGUA_ORIGEN.find((p) => p.id === ID_AGUA_NO_SE)!;

/* ───────── Conversiones ───────── */

export type UnidadReporte = "mgl" | "meq";
export type FormaAlcalinidadReporte = "caco3" | "hco3";

export interface EntradaReporte {
  unidad: UnidadReporte;
  ca: number;
  mg: number;
  na: number;
  so4: number;
  cl: number;
  /** Alcalinidad total (como CaCO₃) o bicarbonato, según `formaAlcalinidad`. */
  alcalinidad: number;
  formaAlcalinidad: FormaAlcalinidadReporte;
  /** Dureza total como CaCO₃. Solo se usa si falta el calcio o el magnesio (0 = no lo trae). */
  dureza: number;
  ph: number;
}

export interface ResultadoConversion {
  iones: Iones;
  /** Lo que se estimó (se guarda en la descripción del agua). */
  avisos: string[];
}

/** Reporte del acueducto o del laboratorio → iones en mg/L. */
export function ionesDesdeReporte(e: EntradaReporte): ResultadoConversion {
  const avisos: string[] = [];
  const meq = e.unidad === "meq";
  const ion = (clave: ClaveIon, v: number) => (meq ? v * PESO_EQUIVALENTE[clave] : v);
  let ca = ion("ca", e.ca);
  let mg = ion("mg", e.mg);
  const durezaCaCO3 = meq ? e.dureza * CACO3_POR_MEQ : e.dureza;
  if (durezaCaCO3 > 0 && ca <= 0 && mg <= 0) {
    ca = durezaCaCO3 * FRACCION_CALCIO_DUREZA * CA_POR_CACO3;
    mg = durezaCaCO3 * (1 - FRACCION_CALCIO_DUREZA) * MG_POR_CACO3;
    avisos.push("calcio y magnesio estimados con la dureza (70 % calcio, 30 % magnesio)");
  } else if (durezaCaCO3 > 0 && ca > 0 && mg <= 0) {
    mg = Math.max(0, durezaCaCO3 - ca / CA_POR_CACO3) * MG_POR_CACO3;
    avisos.push("magnesio calculado con la dureza menos el calcio");
  } else if (durezaCaCO3 > 0 && mg > 0 && ca <= 0) {
    ca = Math.max(0, durezaCaCO3 - mg / MG_POR_CACO3) * CA_POR_CACO3;
    avisos.push("calcio calculado con la dureza menos el magnesio");
  }
  const hco3 =
    e.formaAlcalinidad === "hco3"
      ? ion("hco3", e.alcalinidad)
      : (meq ? e.alcalinidad * CACO3_POR_MEQ : e.alcalinidad) * HCO3_POR_CACO3;
  return {
    iones: { ca: r1(ca), mg: r1(mg), na: r1(ion("na", e.na)), so4: r1(ion("so4", e.so4)), cl: r1(ion("cl", e.cl)), hco3: r1(hco3) },
    avisos,
  };
}

export type UnidadKit = "dh" | "ppm";

/**
 * Kit de dureza y alcalinidad (GH/KH de acuario) → iones estimados.
 * GH = dureza total, KH = alcalinidad (ambas como CaCO₃). La dureza se reparte 70/30 entre calcio
 * y magnesio. Sodio, sulfato y cloruro no se miden: se pone poco sodio y el resto de la carga se
 * reparte en partes iguales entre sulfato y cloruro.
 */
export function ionesDesdeKit(gh: number, kh: number, unidad: UnidadKit): ResultadoConversion {
  const durezaCaCO3 = Math.max(0, unidad === "dh" ? gh * PPM_POR_DH : gh);
  const alcalinidadCaCO3 = Math.max(0, unidad === "dh" ? kh * PPM_POR_DH : kh);
  const ca = durezaCaCO3 * FRACCION_CALCIO_DUREZA * CA_POR_CACO3;
  const mg = durezaCaCO3 * (1 - FRACCION_CALCIO_DUREZA) * MG_POR_CACO3;
  const na = 10;
  const hco3 = alcalinidadCaCO3 * HCO3_POR_CACO3;
  const cationes = ca / PESO_EQUIVALENTE.ca + mg / PESO_EQUIVALENTE.mg + na / PESO_EQUIVALENTE.na;
  const resto = Math.max(0, cationes - hco3 / PESO_EQUIVALENTE.hco3);
  return {
    iones: {
      ca: r1(ca),
      mg: r1(mg),
      na,
      so4: r1((resto / 2) * PESO_EQUIVALENTE.so4),
      cl: r1((resto / 2) * PESO_EQUIVALENTE.cl),
      hco3: r1(hco3),
    },
    avisos: ["estimada con un kit GH/KH: calcio y magnesio 70/30; sodio, sulfato y cloruro supuestos"],
  };
}

/** Cationes y aniones en meq/L y la diferencia en % (un reporte sano queda por debajo de ~10 %). */
export function balanceIonico(i: Iones): { cationes: number; aniones: number; errorPct: number } {
  const cationes = i.ca / PESO_EQUIVALENTE.ca + i.mg / PESO_EQUIVALENTE.mg + i.na / PESO_EQUIVALENTE.na;
  const aniones = i.so4 / PESO_EQUIVALENTE.so4 + i.cl / PESO_EQUIVALENTE.cl + i.hco3 / PESO_EQUIVALENTE.hco3;
  const suma = cationes + aniones;
  return {
    cationes: Number(cationes.toFixed(2)),
    aniones: Number(aniones.toFixed(2)),
    errorPct: suma > 0 ? Math.round((Math.abs(cationes - aniones) / suma) * 1000) / 10 : 0,
  };
}

/** Datos del formulario a partir de un agua guardada (para editarla). */
export function reporteDesdePerfil(p: PerfilIonicoAgua): EntradaReporte {
  return {
    unidad: "mgl",
    ca: p.ca,
    mg: p.mg,
    na: p.na,
    so4: p.so4,
    cl: p.cl,
    alcalinidad: Math.round(p.hco3 / HCO3_POR_CACO3),
    formaAlcalinidad: "caco3",
    dureza: 0,
    ph: p.phBase,
  };
}

/* ───────── «Mis aguas» ───────── */

export function esAguaMia(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(PREFIJO_AGUA_MIA);
}

export function nuevoIdAgua(ahoraMs: number, existentes: readonly PerfilIonicoAgua[]): string {
  let n = ahoraMs;
  while (existentes.some((a) => a.id === `${PREFIJO_AGUA_MIA}${n}`)) n++;
  return `${PREFIJO_AGUA_MIA}${n}`;
}

const numero = (x: unknown, min: number, max: number, defecto: number) =>
  typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : defecto;
const texto = (x: unknown, defecto: string, max = 200) =>
  typeof x === "string" && x.trim() ? x.trim().slice(0, max) : defecto;

/** Lee «Mis aguas» guardadas (de otra versión o editadas a mano). Lo que no sirve se descarta. */
export function leerAguasTexto(t: string | null): PerfilIonicoAgua[] {
  if (!t) return [];
  let x: unknown;
  try {
    x = JSON.parse(t);
  } catch {
    return [];
  }
  const lista = Array.isArray(x) ? x : [];
  const vistos = new Set<string>();
  const aguas: PerfilIonicoAgua[] = [];
  for (const a of lista) {
    if (typeof a !== "object" || a === null) continue;
    const o = a as Record<string, unknown>;
    if (!esAguaMia(o.id as string) || vistos.has(o.id as string)) continue;
    vistos.add(o.id as string);
    aguas.push({
      id: o.id as string,
      nombre: texto(o.nombre, "Mi agua", 60),
      descripcion: texto(o.descripcion, ""),
      ca: numero(o.ca, 0, 1500, 0),
      mg: numero(o.mg, 0, 1500, 0),
      na: numero(o.na, 0, 1500, 0),
      so4: numero(o.so4, 0, 1500, 0),
      cl: numero(o.cl, 0, 1500, 0),
      hco3: numero(o.hco3, 0, 1500, 0),
      phBase: numero(o.phBase, 3, 11, 7.2),
    });
    if (aguas.length >= MAX_AGUAS_MIAS) break;
  }
  return aguas;
}

/** Agrega o reemplaza (mismo id) un agua en la lista. */
export function guardarAguaEnLista(lista: readonly PerfilIonicoAgua[], agua: PerfilIonicoAgua): PerfilIonicoAgua[] {
  const i = lista.findIndex((a) => a.id === agua.id);
  if (i >= 0) return lista.map((a, j) => (j === i ? agua : a));
  return [agua, ...lista].slice(0, MAX_AGUAS_MIAS);
}

/* ───────── Elegir el agua de una receta ───────── */

/**
 * Cambio de `planta` para usar un agua: "" = la de la zona; un id del catálogo (ósmosis, «No sé»,
 * acueductos); o un agua de «Mis aguas», que se copia en la receta.
 */
export function plantaConAgua(
  planta: Partial<AjustesPlanta> | undefined,
  eleccion: string,
  mias: readonly PerfilIonicoAgua[]
): Partial<AjustesPlanta> {
  if (eleccion === "") return { ...planta, perfilOrigenId: null };
  if (esAguaMia(eleccion)) {
    const mia = mias.find((a) => a.id === eleccion);
    if (!mia) return { ...planta };
    return { ...planta, perfilOrigenId: ID_AGUA_PROPIA, aguaPropia: { ...mia } };
  }
  return { ...planta, perfilOrigenId: eleccion };
}

/** Valor de la lista para la receta: su agua de «Mis aguas», su copia suelta, un id o "" (zona). */
export function eleccionDeReceta(planta: Partial<AjustesPlanta> | undefined): string {
  const id = planta?.perfilOrigenId ?? null;
  if (id === null) return "";
  if (id === ID_AGUA_PROPIA) return esAguaMia(planta?.aguaPropia?.id) ? planta!.aguaPropia!.id : ID_AGUA_PROPIA;
  return id;
}
