/**
 * Puente de producción Paila → Hola Negocios (`hola_negocios_api`).
 *
 * Genera el paquete canónico `paila.produccion.hola.v1` a partir del cierre real de lote
 * (barriles 20/30/50/60 L y botellas 330/750 ml) y construye las operaciones exactas para
 * `POST /business/:businessId/sections/:sectionId/inventory/adjust` con `movementType: "production"`.
 */
import type { ResultadoCierreLote } from "@/lib/brewing/cierre-lote";
import type { ResultadoMetricasReceta } from "@/lib/brewing/calculos";
import { levaduraEfectivaDe } from "@/lib/brewing/catalogo-insumos";
import type { ResultadoCosteoLote } from "@/lib/brewing/planta";
import type { RecetaCervecera } from "@/lib/brewing/types";
import type { CodigoMoneda } from "@/lib/regiones/monedas";

export const FORMATO_PAILA_HOLA = "paila.produccion.hola.v1";
export const CLAVE_CONEXION_HOLA = "taphaus_bitacora_conexion_hola_v1";
export const CLAVE_LOTES_HOLA = "taphaus_bitacora_lotes_hola_v1";
export const URL_API_HOLA_DEFECTO = "https://api.holatienda.co";

export type ClavePresentacionHola =
  | "keg-20l"
  | "keg-30l"
  | "keg-50l"
  | "keg-60l"
  | "bottle-330ml"
  | "bottle-750ml";

export type UnidadHola = "keg" | "unit";

export interface DefinicionPresentacionHola {
  clave: ClavePresentacionHola;
  etiqueta: string;
  unidadHola: UnidadHola;
  volumenUnidadLitros: number;
}

export const PRESENTACIONES_HOLA: Record<ClavePresentacionHola, DefinicionPresentacionHola> = {
  "keg-20l": { clave: "keg-20l", etiqueta: "Barril 20 L", unidadHola: "keg", volumenUnidadLitros: 20 },
  "keg-30l": { clave: "keg-30l", etiqueta: "Barril 30 L", unidadHola: "keg", volumenUnidadLitros: 30 },
  "keg-50l": { clave: "keg-50l", etiqueta: "Barril 50 L", unidadHola: "keg", volumenUnidadLitros: 50 },
  "keg-60l": { clave: "keg-60l", etiqueta: "Barril 60 L", unidadHola: "keg", volumenUnidadLitros: 60 },
  "bottle-330ml": { clave: "bottle-330ml", etiqueta: "Botella 330 ml", unidadHola: "unit", volumenUnidadLitros: 0.33 },
  "bottle-750ml": { clave: "bottle-750ml", etiqueta: "Botella 750 ml", unidadHola: "unit", volumenUnidadLitros: 0.75 },
};

export interface ConexionHola {
  apiUrl: string;
  businessId: string;
  sectionId: string;
  itemIds: Partial<Record<ClavePresentacionHola, string>>;
}

export const CONEXION_HOLA_DEFECTO: ConexionHola = {
  apiUrl: URL_API_HOLA_DEFECTO,
  businessId: "",
  sectionId: "",
  itemIds: {},
};

export interface LineaInventarioHola {
  presentacionClave: ClavePresentacionHola;
  etiqueta: string;
  nombreSugerido: string;
  unidadHola: UnidadHola;
  volumenUnidadLitros: number;
  cantidad: number;
  litrosTotales: number;
  moneda: CodigoMoneda;
  costoUnitario: number;
  precioSugeridoPublico: number | null;
  holaItemId: string | null;
}

export interface OperacionApiHola {
  presentacionClave: ClavePresentacionHola;
  metodo: "POST";
  ruta: string;
  body: {
    itemId: string;
    quantityDelta: number;
    movementType: "production";
    notes: string;
  };
}

export interface PaqueteProduccionHola {
  formato: typeof FORMATO_PAILA_HOLA;
  loteId: string;
  fechaProduccion: string;
  cerradoEn: string;
  cerveza: {
    recetaId: string;
    nombre: string;
    subtitulo: string;
    estiloId: string;
    estiloNombre: string;
    levaduraNombre: string;
    abv: number;
    ibu: number;
    srm: number;
    og: number;
    fg: number;
  };
  rendimiento: {
    litrosLote: number;
    litrosEmbarrilados: number;
    mermaFermentadorLitros: number;
    mermaFermentadorPct: number;
    litrosAEnvase: number;
    litrosEmbotellados: number;
    mermaEnvasadoLitros: number;
    mermaEnvasadoPct: number;
    litrosBarrilNetos: number;
    litrosVendiblesTotales: number;
    mermaTotalLitros: number;
    rendimientoTotalPct: number;
    modoConteo: "estimado" | "real";
  };
  lineasInventario: LineaInventarioHola[];
  operacionesApiHola: OperacionApiHola[];
}

export interface RegistroCierreHola {
  loteId: string;
  fechaProduccion: string;
  cerradoEn: string;
  enviadoEn: string | null;
  paquete: PaqueteProduccionHola;
}

export interface EntradaPaqueteHola {
  receta: RecetaCervecera;
  metricas: Pick<ResultadoMetricasReceta, "abv" | "ibuRealAltura" | "srm" | "og" | "fg">;
  cierre: ResultadoCierreLote;
  costeo: ResultadoCosteoLote;
  moneda: CodigoMoneda;
  conexion?: Partial<ConexionHola>;
  loteId?: string;
  fechaProduccion?: string;
  cerradoEn?: string;
}

const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUuidValido(valor: string): boolean {
  return REGEX_UUID.test(valor.trim());
}

export function normalizarApiUrlHola(url: string): string {
  const limpia = url.trim().replace(/\/+$/, "");
  return limpia || URL_API_HOLA_DEFECTO;
}

function notaOperacionHola(
  nombreCerveza: string,
  fecha: string,
  loteId: string,
  etiqueta: string,
  cierre: ResultadoCierreLote
): string {
  const base =
    `Paila · ${nombreCerveza} (${fecha}) · ${etiqueta} · ` +
    `Lote ${cierre.litrosLote} L → ${cierre.litrosVendiblesTotales} L vendibles ` +
    `(merma total ${cierre.mermaTotalLitros} L) · ${loteId}`;
  return base.length <= 400 ? base : `${base.slice(0, 397)}...`;
}

function nuevoLoteId(recetaId: string, fecha: string): string {
  const limpio = recetaId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  const sufijo =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return `paila-${limpio || "lote"}-${fecha}-${sufijo}`;
}

export function construirPaqueteHola(entrada: EntradaPaqueteHola): PaqueteProduccionHola {
  const { receta, metricas, cierre, costeo, moneda } = entrada;
  const ahora = new Date();
  const cerradoEn = entrada.cerradoEn ?? ahora.toISOString();
  const fechaProduccion = entrada.fechaProduccion ?? cerradoEn.slice(0, 10);
  const loteId = entrada.loteId ?? nuevoLoteId(receta.id, fechaProduccion);
  const nombreCerveza = receta.nombre.trim() || "Cerveza sin nombre";
  const conexion: ConexionHola = {
    apiUrl: normalizarApiUrlHola(entrada.conexion?.apiUrl ?? URL_API_HOLA_DEFECTO),
    businessId: (entrada.conexion?.businessId ?? "").trim(),
    sectionId: (entrada.conexion?.sectionId ?? "").trim(),
    itemIds: entrada.conexion?.itemIds ?? {},
  };

  const candidatos: Array<{
    clave: ClavePresentacionHola;
    cantidad: number;
    costoUnitario: number;
    precioSugeridoPublico: number | null;
  }> = [
    { clave: "keg-20l", cantidad: cierre.barriles20Netos, costoUnitario: costeo.costoBarril20LCop, precioSugeridoPublico: null },
    { clave: "keg-30l", cantidad: cierre.barriles30Netos, costoUnitario: costeo.costoBarril30LCop, precioSugeridoPublico: null },
    { clave: "keg-50l", cantidad: cierre.barriles50Netos, costoUnitario: costeo.costoBarril50LCop, precioSugeridoPublico: null },
    { clave: "keg-60l", cantidad: cierre.barriles60Netos, costoUnitario: costeo.costoBarril60LCop, precioSugeridoPublico: null },
    {
      clave: "bottle-330ml",
      cantidad: cierre.botellas330Netas,
      costoUnitario: costeo.costoBotella330Cop,
      precioSugeridoPublico: costeo.botella.precioPublicoCop,
    },
    {
      clave: "bottle-750ml",
      cantidad: cierre.botellas750Netas,
      costoUnitario: costeo.costoBotella750Cop,
      precioSugeridoPublico: costeo.botella750.precioPublicoCop,
    },
  ];

  const bId = conexion.businessId || ":businessId";
  const sId = conexion.sectionId || ":sectionId";
  const ruta = `/business/${bId}/sections/${sId}/inventory/adjust`;

  const lineasInventario: LineaInventarioHola[] = [];
  const operacionesApiHola: OperacionApiHola[] = [];

  for (const item of candidatos) {
    if (!(item.cantidad > 0)) continue;
    const def = PRESENTACIONES_HOLA[item.clave];
    const itemIdCrudo = (conexion.itemIds[item.clave] ?? "").trim();
    const holaItemId = itemIdCrudo || null;
    lineasInventario.push({
      presentacionClave: item.clave,
      etiqueta: def.etiqueta,
      nombreSugerido: `${nombreCerveza} · ${def.etiqueta}`,
      unidadHola: def.unidadHola,
      volumenUnidadLitros: def.volumenUnidadLitros,
      cantidad: item.cantidad,
      litrosTotales: Number((item.cantidad * def.volumenUnidadLitros).toFixed(3)),
      moneda,
      costoUnitario: item.costoUnitario,
      precioSugeridoPublico: item.precioSugeridoPublico,
      holaItemId,
    });
    operacionesApiHola.push({
      presentacionClave: item.clave,
      metodo: "POST",
      ruta,
      body: {
        itemId: holaItemId ?? "",
        quantityDelta: item.cantidad,
        movementType: "production",
        notes: notaOperacionHola(nombreCerveza, fechaProduccion, loteId, def.etiqueta, cierre),
      },
    });
  }

  return {
    formato: FORMATO_PAILA_HOLA,
    loteId,
    fechaProduccion,
    cerradoEn,
    cerveza: {
      recetaId: receta.id,
      nombre: nombreCerveza,
      subtitulo: receta.subtitulo.trim(),
      estiloId: receta.estiloId,
      estiloNombre: receta.estiloNombre,
      levaduraNombre: levaduraEfectivaDe(receta).nombre,
      abv: metricas.abv,
      ibu: metricas.ibuRealAltura,
      srm: metricas.srm,
      og: metricas.og,
      fg: metricas.fg,
    },
    rendimiento: {
      litrosLote: cierre.litrosLote,
      litrosEmbarrilados: cierre.litrosEmbarrilados,
      mermaFermentadorLitros: cierre.mermaFermentadorLitros,
      mermaFermentadorPct: cierre.mermaFermentadorPct,
      litrosAEnvase: cierre.litrosAEnvase,
      litrosEmbotellados: cierre.litrosEmbotellados,
      mermaEnvasadoLitros: cierre.mermaEnvasadoLitros,
      mermaEnvasadoPct: cierre.mermaEnvasadoPct,
      litrosBarrilNetos: cierre.litrosBarrilNetos,
      litrosVendiblesTotales: cierre.litrosVendiblesTotales,
      mermaTotalLitros: cierre.mermaTotalLitros,
      rendimientoTotalPct: cierre.rendimientoTotalPct,
      modoConteo: cierre.modoConteo,
    },
    lineasInventario,
    operacionesApiHola,
  };
}

export interface ResultadoEnvioHola {
  ok: boolean;
  enviados: number;
  errores: string[];
}

export async function enviarPaqueteAHola(
  paquete: PaqueteProduccionHola,
  conexion: ConexionHola,
  bearerToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<ResultadoEnvioHola> {
  const errores: string[] = [];
  const apiUrl = normalizarApiUrlHola(conexion.apiUrl);
  const businessId = conexion.businessId.trim();
  const sectionId = conexion.sectionId.trim();
  const token = bearerToken.trim();

  if (!apiUrl.startsWith("http://") && !apiUrl.startsWith("https://")) {
    errores.push("La URL de la API de Hola debe empezar por http:// o https://.");
  }
  if (!esUuidValido(businessId)) errores.push("El Business ID de Hola debe ser un UUID válido.");
  if (!esUuidValido(sectionId)) errores.push("El Section ID de la sede en Hola debe ser un UUID válido.");
  if (!token) errores.push("Falta el token de sesión (Bearer) para autenticar en Hola.");
  if (paquete.operacionesApiHola.length === 0) {
    errores.push("No hay unidades netas para subir en este cierre.");
  }

  for (const linea of paquete.lineasInventario) {
    const itemId = (conexion.itemIds[linea.presentacionClave] ?? linea.holaItemId ?? "").trim();
    if (!esUuidValido(itemId)) {
      errores.push(`Falta un Item ID UUID válido en Hola para «${linea.etiqueta}».`);
    }
  }

  if (errores.length > 0) return { ok: false, enviados: 0, errores };

  let enviados = 0;
  for (const op of paquete.operacionesApiHola) {
    const itemId = (conexion.itemIds[op.presentacionClave] ?? op.body.itemId).trim();
    const url = `${apiUrl}/business/${businessId}/sections/${sectionId}/inventory/adjust`;
    const controlador = new AbortController();
    const timer = setTimeout(() => controlador.abort(), 20_000);
    try {
      const resp = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...op.body,
          itemId,
        }),
        signal: controlador.signal,
      });
      if (!resp.ok) {
        const detalle = await resp.text().catch(() => "");
        errores.push(
          `${PRESENTACIONES_HOLA[op.presentacionClave].etiqueta}: HTTP ${resp.status}${detalle ? ` (${detalle.slice(0, 120)})` : ""}`
        );
        continue;
      }
      enviados += 1;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errores.push(`${PRESENTACIONES_HOLA[op.presentacionClave].etiqueta}: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: errores.length === 0 && enviados === paquete.operacionesApiHola.length, enviados, errores };
}

/* ───────── Persistencia local (sin guardar tokens en localStorage) ───────── */

export function leerConexionHola(): ConexionHola {
  if (typeof window === "undefined") return CONEXION_HOLA_DEFECTO;
  try {
    const raw = window.localStorage.getItem(CLAVE_CONEXION_HOLA);
    if (!raw) return CONEXION_HOLA_DEFECTO;
    const parsed = JSON.parse(raw) as Partial<ConexionHola>;
    const itemIds: Partial<Record<ClavePresentacionHola, string>> = {};
    if (parsed.itemIds && typeof parsed.itemIds === "object") {
      for (const k of Object.keys(PRESENTACIONES_HOLA) as ClavePresentacionHola[]) {
        const v = parsed.itemIds[k];
        if (typeof v === "string" && v.trim()) itemIds[k] = v.trim();
      }
    }
    return {
      apiUrl: typeof parsed.apiUrl === "string" ? normalizarApiUrlHola(parsed.apiUrl) : URL_API_HOLA_DEFECTO,
      businessId: typeof parsed.businessId === "string" ? parsed.businessId.trim() : "",
      sectionId: typeof parsed.sectionId === "string" ? parsed.sectionId.trim() : "",
      itemIds,
    };
  } catch {
    return CONEXION_HOLA_DEFECTO;
  }
}

export function guardarConexionHola(conexion: ConexionHola): boolean {
  if (typeof window === "undefined") return false;
  try {
    const limpia: ConexionHola = {
      apiUrl: normalizarApiUrlHola(conexion.apiUrl),
      businessId: conexion.businessId.trim(),
      sectionId: conexion.sectionId.trim(),
      itemIds: conexion.itemIds,
    };
    window.localStorage.setItem(CLAVE_CONEXION_HOLA, JSON.stringify(limpia));
    return true;
  } catch {
    return false;
  }
}

export function leerCierresHola(): RegistroCierreHola[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CLAVE_LOTES_HOLA);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is RegistroCierreHola =>
        !!x &&
        typeof x === "object" &&
        typeof (x as RegistroCierreHola).loteId === "string" &&
        typeof (x as RegistroCierreHola).paquete === "object" &&
        (x as RegistroCierreHola).paquete !== null
    );
  } catch {
    return [];
  }
}

function escribirCierresHola(lista: RegistroCierreHola[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(CLAVE_LOTES_HOLA, JSON.stringify(lista.slice(0, 50)));
    return true;
  } catch {
    return false;
  }
}

export function guardarCierreHola(paquete: PaqueteProduccionHola, enviadoEn: string | null = null): RegistroCierreHola[] {
  const actual = leerCierresHola().filter((r) => r.loteId !== paquete.loteId);
  const nuevo: RegistroCierreHola = {
    loteId: paquete.loteId,
    fechaProduccion: paquete.fechaProduccion,
    cerradoEn: paquete.cerradoEn,
    enviadoEn,
    paquete,
  };
  const siguiente = [nuevo, ...actual].slice(0, 50);
  escribirCierresHola(siguiente);
  return siguiente;
}

export function marcarCierreEnviado(loteId: string, enviadoEn = new Date().toISOString()): RegistroCierreHola[] {
  const siguiente = leerCierresHola().map((r) => (r.loteId === loteId ? { ...r, enviadoEn } : r));
  escribirCierresHola(siguiente);
  return siguiente;
}

export function borrarCierreHola(loteId: string): RegistroCierreHola[] {
  const siguiente = leerCierresHola().filter((r) => r.loteId !== loteId);
  escribirCierresHola(siguiente);
  return siguiente;
}
