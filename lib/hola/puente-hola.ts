/**
 * Puente de producción Paila → Hola Negocios (`hola_negocios_api`).
 *
 * Genera el paquete canónico `paila.produccion.hola.v1.1` a partir del cierre real de lote
 * (barriles 20/30/50/60 L y botellas 330/750 ml) y construye las operaciones exactas para
 * `POST /business/:businessId/sections/:sectionId/inventory/adjust` con `movementType: "production"`.
 */
import type { ResultadoCierreLote } from "@/lib/brewing/cierre-lote";
import type { ResultadoMetricasReceta } from "@/lib/brewing/calculos";
import { levaduraEfectivaDe } from "@/lib/brewing/catalogo-insumos";
import type { ResultadoCosteoLote } from "@/lib/brewing/planta";
import type { RecetaCervecera } from "@/lib/brewing/types";
import type { CodigoMoneda } from "@/lib/regiones/monedas";

export const FORMATO_PAILA_HOLA = "paila.produccion.hola.v1.1";
export const CLAVE_CONEXION_HOLA = "taphaus_bitacora_conexion_hola_v1";
export const CLAVE_LOTES_HOLA = "taphaus_bitacora_lotes_hola_v1";
export const CLAVE_LOTES_HOLA_DANADOS = `${CLAVE_LOTES_HOLA}_danados`;
/** Vacía a propósito: ninguna versión publicada debe salir apuntando a un Hola de desarrollo. */
export const URL_API_HOLA_DEFECTO = "";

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
  operacionId: string;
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

export interface EstadoOperacionHola {
  operacionId: string;
  presentacionClave: ClavePresentacionHola;
  quantityDelta: number;
  estado: "pendiente" | "enviando" | "exito" | "error" | "dudosa";
  intentos: number;
  ultimoError: string | null;
  holaMovimientoId: string | null;
  holaNegocioId?: string;
  holaSeccionId?: string;
  currentStock: number | string | null;
  enviandoDesde: string | null;
  reintentarDesde?: number;
  confirmadoEn?: string;
}

export interface RegistroCierreHola {
  operaciones: EstadoOperacionHola[];
  apiUrl?: string;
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
  operacionesPrevias?: OperacionApiHola[];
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

function baseApiHola(url: string): URL | null {
  try {
    const base = new URL(url);
    if (base.username || base.password || base.href.includes("?") || base.href.includes("#")) return null;
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
    if (base.protocol === "https:" || (local && base.protocol === "http:")) return base;
  } catch {
    return null;
  }
  return null;
}

export const URL_HOLA_NO_VALIDA =
  "Usa una URL HTTPS sin credenciales, consulta ni fragmento. HTTP solo se permite en este equipo.";

export function urlHolaValida(url: string): boolean {
  return baseApiHola(normalizarApiUrlHola(url)) !== null;
}

export const ENVIO_HOLA_NO_DISPONIBLE = "El envío a Hola todavía no está disponible.";

/**
 * Hola no responde CORS, así que el envío directo no puede funcionar contra ella: solo se ofrece
 * fuera de producción y contra un servidor de este equipo (scripts/hola-simulado.ts). El envío
 * real irá desde el servidor. En la app compilada esto es siempre false.
 */
export function envioHolaDisponible(apiUrl: string): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const base = baseApiHola(normalizarApiUrlHola(apiUrl));
  return !!base && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
}

function nuevoIdHola(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  // En una LAN sin HTTPS no siempre hay randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (v, i) =>
    ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0")
  ).join("");
}

function conClave(operacionId: string, texto: string): string {
  const nota = `[paila:${operacionId}] ${texto.trim()}`;
  return nota.length <= 400 ? nota : `${nota.slice(0, 397)}...`;
}

function notaOperacionHola(
  operacionId: string,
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
  return conClave(operacionId, base);
}

function nuevoLoteId(recetaId: string, fecha: string): string {
  const limpio = recetaId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `paila-${limpio || "lote"}-${fecha}-${nuevoIdHola()}`;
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
    const operacionId = entrada.operacionesPrevias?.find((op) => op.presentacionClave === item.clave)?.operacionId
      ?? nuevoIdHola();
    operacionesApiHola.push({
      operacionId,
      presentacionClave: item.clave,
      metodo: "POST",
      ruta,
      body: {
        itemId: holaItemId ?? "",
        quantityDelta: item.cantidad,
        movementType: "production",
        notes: notaOperacionHola(operacionId, nombreCerveza, fechaProduccion, loteId, def.etiqueta, cierre),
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

export interface MovimientoHola {
  id: string;
  itemId: string;
  movementType: "production" | "adjustment" | "transfer" | "initial" | "sale" | "sale_void";
  quantity: string;
  notes: string | null;
  fromSectionId: string | null;
  toSectionId: string | null;
  actorId: string | null;
  createdAt: string;
}

export interface ConsultaMovimientosHola {
  buscarPorClave(clave: string, filtro: { itemId?: string; desde: string }): Promise<MovimientoHola[]>;
}

export function milesimasHola(quantity: string): number | null {
  if (typeof quantity !== "string" || !/^-?\d{1,9}(\.\d{1,3})?$/.test(quantity)) return null;
  const [entero, decimal = ""] = quantity.replace(/^-/, "").split(".");
  const valor = Number(entero) * 1000 + Number(decimal.padEnd(3, "0"));
  return quantity.startsWith("-") ? -valor : valor;
}

export function deltaParaSeccion(mov: MovimientoHola, sectionId: string): number | null {
  const valor = milesimasHola(mov.quantity);
  if (valor === null || mov.movementType !== "transfer") return valor;
  if (mov.fromSectionId === sectionId) return -valor;
  return mov.toSectionId === sectionId ? valor : null;
}

// Supuesto hasta conocer el timeout del servidor de Hola (E-014).
export const VENTANA_HOLA_MS = 5 * 60_000;

// Solo consulta. No se conecta al envío hasta verificar el GET real en desarrollo.
// Antes de un futuro reenvío automático hay que volver a consultar la misma clave.
export async function consultarOperacionHola(
  consulta: ConsultaMovimientosHola,
  op: OperacionApiHola,
  sectionId: string,
  desde: string,
  ahora = Date.now(),
  ventanaMs = VENTANA_HOLA_MS
) {
  const clave = `paila:${op.operacionId}`;
  const ilegible = { estado: "dudosa", aviso: "No se pudo leer el movimiento de Hola." } as const;
  try {
    const movimientos = await consulta.buscarPorClave(clave, { itemId: op.body.itemId, desde });
    if (movimientos.length === 0) {
      return { estado: ahora - Date.parse(desde) >= ventanaMs ? "pendiente" : "dudosa" } as const;
    }
    if (movimientos.some((m) =>
      !m.id || !m.notes?.startsWith(`[${clave}]`) || m.itemId !== op.body.itemId ||
      m.movementType !== op.body.movementType || m.toSectionId !== sectionId ||
      deltaParaSeccion(m, sectionId) !== op.body.quantityDelta * 1000
    )) return ilegible;
    return {
      estado: "exito",
      holaMovimientoId: movimientos[0].id,
      aviso: movimientos.length > 1 ? "Posible duplicado en Hola. Revisa los movimientos." : null,
    } as const;
  } catch {
    return ilegible;
  }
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
  // Antes de leer o marcar nada. La pantalla apaga los botones; esto cierra cualquier otro camino.
  if (!envioHolaDisponible(conexion.apiUrl)) return { ok: false, enviados: 0, errores: [ENVIO_HOLA_NO_DISPONIBLE] };
  if (typeof window === "undefined") return { ok: false, enviados: 0, errores: [FALLO_LOCAL] };

  const errores: string[] = [];
  const apiUrl = normalizarApiUrlHola(conexion.apiUrl);
  const businessId = conexion.businessId.trim();
  const sectionId = conexion.sectionId.trim();
  const token = bearerToken.trim();

  const base = baseApiHola(apiUrl)!; // disponible implica una URL válida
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
  try {
    return await exclusivo(async () => {
      const ruta = `/business/${businessId}/sections/${sectionId}/inventory/adjust`;
      for (const api of paquete.operacionesApiHola) {
        const lista = cargar();
        const r = buscarRegistro(lista, paquete.loteId);
        const op = r.operaciones.find((o) => o.operacionId === api.operacionId);
        if (!op || !mismasCantidades(r, paquete)) throw new Error("El cierre cambió. Revísalo antes de enviar.");
        const etiqueta = PRESENTACIONES_HOLA[op.presentacionClave].etiqueta;
        if (op.estado === "exito") continue;
        if (op.estado !== "pendiente" || (op.reintentarDesde ?? 0) > Date.now()) {
          errores.push(`${etiqueta}: ${op.ultimoError ?? "Verifica el movimiento en Hola."}`);
          continue;
        }

        const guardada = r.paquete.operacionesApiHola.find((o) => o.operacionId === op.operacionId)!;
        if (!guardada.body.notes.startsWith(`[paila:${op.operacionId}] `) || guardada.body.notes.length > 400) {
          throw new Error("No se pudo verificar la clave del movimiento guardado.");
        }
        const itemId = (conexion.itemIds[op.presentacionClave] ?? guardada.body.itemId).trim();
        if (!esUuidValido(itemId) || (r.apiUrl && r.apiUrl !== apiUrl) ||
            (op.holaNegocioId !== undefined && op.holaNegocioId !== businessId) ||
            (op.holaSeccionId !== undefined && op.holaSeccionId !== sectionId) ||
            (guardada.ruta !== ruta && !guardada.ruta.includes(":")) ||
            (guardada.body.itemId && guardada.body.itemId !== itemId)) {
          throw new Error("El destino cambió. Revisa la API, el negocio, la planta y los artículos del cierre.");
        }
        r.apiUrl = apiUrl;
        guardada.ruta = ruta;
        guardada.body.itemId = itemId;
        op.holaNegocioId ??= businessId;
        op.holaSeccionId ??= sectionId;
        op.estado = "enviando";
        op.intentos++;
        op.enviandoDesde = new Date().toISOString();
        op.ultimoError = null;
        delete op.reintentarDesde;
        guardar(lista);

        const respuesta = await enviarOperacion(base.href.replace(/\/+$/, "") + ruta, {
          itemId, quantityDelta: op.quantityDelta, movementType: "production", notes: guardada.body.notes,
        }, token, op, fetchImpl);
        // Otra pestaña pudo confirmar movimientos mientras esperábamos el POST.
        // Solo este intento puede completar su propia operación.
        const actual = cargar();
        const registro = buscarRegistro(actual, paquete.loteId);
        const vigente = registro.operaciones.find((o) => o.operacionId === op.operacionId);
        // Mientras tanto pudo quedar en duda, o darse por no llegada en otra pestaña.
        // Un 2xx, aun sin movimiento, dice que pudo llegar: no puede quedar para reenviar.
        const tardia = (vigente?.estado === "dudosa" && respuesta === "concluyente") ||
          (vigente?.estado === "pendiente" &&
            ((op.estado as EstadoOperacionHola["estado"]) === "exito" || respuesta === "sin_movimiento"));
        if (!vigente || vigente.intentos !== op.intentos || vigente.enviandoDesde !== op.enviandoDesde ||
            (vigente.estado !== "enviando" && !tardia)) {
          errores.push(`${etiqueta}: el intento cambió durante el envío. Verifica el movimiento en Hola.`);
          continue;
        }
        vigente.estado = op.estado;
        vigente.ultimoError = op.ultimoError;
        vigente.holaMovimientoId = op.holaMovimientoId;
        vigente.currentStock = op.currentStock;
        vigente.confirmadoEn = op.confirmadoEn;
        vigente.reintentarDesde = op.reintentarDesde;
        actualizarFecha(registro);
        guardar(actual);
        if (op.ultimoError) errores.push(`${etiqueta}: ${op.ultimoError}`);
        else enviados++;
      }
      return { ok: errores.length === 0, enviados, errores };
    });
  } catch (error) {
    errores.push(error instanceof Error ? error.message : FALLO_LOCAL);
    return { ok: false, enviados, errores };
  }
}

async function enviarOperacion(
  url: string, body: OperacionApiHola["body"], token: string, op: EstadoOperacionHola, fetchImpl: typeof fetch
): Promise<"concluyente" | "sin_movimiento" | "incierta"> {
  const controlador = new AbortController();
  const timer = setTimeout(() => controlador.abort(), 60_000);
  try {
    const resp = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controlador.signal,
      redirect: "error",
    });
    if (resp.ok) {
      const datos = await resp.json().catch(() => null);
      const id = datos?.movement?.id;
      const stock = datos?.currentStock;
      // Hola siempre devuelve el movimiento con su id: sin él, no se sabe si llegó.
      if (typeof id !== "string" || !id.trim() || id.includes(token)) {
        op.estado = "dudosa";
        op.ultimoError = "Hola respondió sin el movimiento. Verifica en Hola si llegó.";
        return "sin_movimiento";
      }
      op.estado = "exito";
      op.confirmadoEn = new Date().toISOString();
      op.holaMovimientoId = id;
      op.currentStock = typeof stock === "number" || (typeof stock === "string" && milesimasHola(stock) !== null)
        ? stock : null;
    } else if (resp.status === 401) {
      op.estado = "pendiente";
      op.ultimoError = "Ingresa un token de sesión nuevo y vuelve a enviar.";
    } else if (resp.status === 429) {
      const ahora = Date.now();
      const valor = resp.headers.get("Retry-After")?.trim() ?? "";
      const espera = /^\d+$/.test(valor) ? Number(valor) * 1000 : Date.parse(valor) - ahora;
      op.estado = "pendiente";
      op.reintentarDesde = ahora + (Number.isNaN(espera) ? 60_000 : Math.min(15 * 60_000, Math.max(1000, espera)));
      op.ultimoError = `Espera hasta ${new Date(op.reintentarDesde).toLocaleString()} para reintentar.`;
    } else if ([400, 403, 404].includes(resp.status)) {
      const detalle = await resp.text().catch(() => "");
      op.estado = "error";
      op.ultimoError = detalle.includes("INSUFFICIENT_ORIGIN_STOCK")
        ? "Stock insuficiente en la planta de origen. No se reintentará."
        : `Hola rechazó el movimiento (HTTP ${resp.status}). No se reintentará.`;
    } else {
      op.estado = "dudosa";
      op.ultimoError = `Respuesta HTTP ${resp.status}. Verifica en Hola si llegó.`;
    }
    return resp.ok || (resp.status >= 400 && resp.status < 500) ? "concluyente" : "incierta";
  } catch {
    op.estado = "dudosa";
    op.ultimoError = "Sin respuesta de Hola. Verifica si llegó antes de reintentar.";
    return "incierta";
  } finally {
    clearTimeout(timer);
  }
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
    // Con una URL a medias no se pierde el resto: se conserva la última guardada. Vacía sí se guarda.
    const valida = !conexion.apiUrl.trim() || urlHolaValida(conexion.apiUrl);
    const limpia: ConexionHola = {
      apiUrl: valida ? normalizarApiUrlHola(conexion.apiUrl) : leerConexionHola().apiUrl,
      businessId: conexion.businessId.trim(),
      sectionId: conexion.sectionId.trim(),
      itemIds: conexion.itemIds,
    };
    window.localStorage.setItem(CLAVE_CONEXION_HOLA, JSON.stringify(limpia));
    return valida;
  } catch {
    return false;
  }
}

function registroNuevo(paquete: PaqueteProduccionHola): RegistroCierreHola {
  return {
    loteId: paquete.loteId,
    fechaProduccion: paquete.fechaProduccion,
    cerradoEn: paquete.cerradoEn,
    enviadoEn: null,
    paquete,
    operaciones: paquete.operacionesApiHola.map(({ operacionId, presentacionClave, body }) => ({
      operacionId, presentacionClave, quantityDelta: body.quantityDelta,
      estado: "pendiente", intentos: 0, ultimoError: null, holaMovimientoId: null,
      currentStock: null, enviandoDesde: null,
    })),
  };
}

const FALLO_LOCAL = "No se pudo guardar o leer el cierre. Revisa el almacenamiento local antes de continuar.";
const OCUPADO = "Hay otra operación de Hola en curso. Espera a que termine.";
let enCurso = false;

// Una sola lista en localStorage. Evitar que dos pestañas sobrescriban cambios
// incluso cuando envían lotes distintos. No encolar un segundo clic de envío.
async function exclusivo<T>(accion: () => T | Promise<T>, esperar = false): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    // Devolver siempre una promesa, incluso si la validación falla sincrónicamente.
    return navigator.locks.request(CLAVE_LOTES_HOLA, { ifAvailable: !esperar }, async (lock) => {
      if (!lock) throw new Error(OCUPADO);
      return accion();
    });
  }
  if (enCurso) throw new Error(OCUPADO);
  enCurso = true;
  try {
    return await accion();
  } finally {
    enCurso = false;
  }
}

export function leerTextoCierresHola(): string {
  try {
    return window.localStorage.getItem(CLAVE_LOTES_HOLA) ?? "[]";
  } catch {
    throw new Error(FALLO_LOCAL);
  }
}

function validarCierre(r: RegistroCierreHola) {
  if (String(r.paquete.formato) === "paila.produccion.hola.v1") {
    r.paquete.formato = FORMATO_PAILA_HOLA;
    for (const op of r.paquete.operacionesApiHola) {
      op.operacionId = nuevoIdHola();
      op.body.notes = conClave(op.operacionId, op.body.notes);
    }
    r.operaciones = registroNuevo(r.paquete).operaciones;
    for (const op of r.operaciones) {
      op.estado = r.enviadoEn ? "exito" : "dudosa";
      op.intentos = 1; // v1 no distingue un fallo de una exportación sin envío
    }
  }
  // Todo lo que la pantalla dibuja: un objeto donde va un texto o un número la tumba entera.
  if (typeof r.loteId !== "string" || !r.loteId || typeof r.paquete.cerveza?.recetaId !== "string" ||
      typeof r.fechaProduccion !== "string" ||
      typeof r.paquete.cerveza.nombre !== "string" || !Array.isArray(r.paquete.lineasInventario) ||
      r.paquete.formato !== FORMATO_PAILA_HOLA || !Array.isArray(r.operaciones) ||
      !r.paquete.cerveza || !r.paquete.rendimiento || !Array.isArray(r.paquete.operacionesApiHola) ||
      r.operaciones.length !== r.paquete.operacionesApiHola.length ||
      r.paquete.lineasInventario.some((l) => !Object.hasOwn(PRESENTACIONES_HOLA, l.presentacionClave) ||
        typeof l.etiqueta !== "string" || !Number.isSafeInteger(l.cantidad) || l.cantidad < 1 ||
        !Number.isFinite(l.litrosTotales) || (l.costoUnitario !== null && !Number.isFinite(l.costoUnitario))) ||
      r.operaciones.some((o) => (o.ultimoError != null && typeof o.ultimoError !== "string") ||
        (o.currentStock != null && !["number", "string"].includes(typeof o.currentStock)) ||
        (o.confirmadoEn != null && typeof o.confirmadoEn !== "string")) ||
      r.operaciones.some((o, i) => !esUuidValido(o.operacionId) ||
        !Object.hasOwn(PRESENTACIONES_HOLA, o.presentacionClave) ||
        !["pendiente", "enviando", "dudosa", "exito", "error"].includes(o.estado) ||
        !Number.isSafeInteger(o.intentos) || o.intentos < 0 ||
        !Number.isSafeInteger(o.quantityDelta) || o.quantityDelta < 1 ||
        o.operacionId !== r.paquete.operacionesApiHola[i].operacionId ||
        o.presentacionClave !== r.paquete.operacionesApiHola[i].presentacionClave ||
        o.quantityDelta !== r.paquete.operacionesApiHola[i].body.quantityDelta)
  ) throw new Error(FALLO_LOCAL);
}

// Solo para un arreglo ya parseado. Extraer el texto original conserva incluso
// los espacios y números que una segunda serialización podría cambiar.
function textosDeCierres(crudo: string) {
  const textos: string[] = [];
  let inicio = crudo.indexOf("[") + 1;
  let profundidad = 0;
  let enTexto = false;
  for (let i = inicio; i < crudo.length; i++) {
    const c = crudo[i];
    if (enTexto && c === "\\") i++;
    else if (c === '"') enTexto = !enTexto;
    else if (!enTexto) {
      if (profundidad === 0 && (c === "," || c === "]")) {
        textos.push(crudo.slice(inicio, i).trim());
        inicio = i + 1;
      } else if (c === "[" || c === "{") profundidad++;
      else if (c === "]" || c === "}") profundidad--;
    }
  }
  return textos;
}

function analizarCierres(crudo: string) {
  const validos: RegistroCierreHola[] = [];
  const recetas = new Set<string>();
  let lista: unknown;
  try {
    lista = JSON.parse(crudo);
  } catch {
    return { validos, apartar: [crudo], jsonIlegible: true, recetas };
  }
  if (!Array.isArray(lista)) {
    const id = (lista as Partial<RegistroCierreHola> | null)?.paquete?.cerveza?.recetaId;
    if (typeof id === "string" && id.trim()) recetas.add(id);
    return { validos, apartar: [crudo], jsonIlegible: false, recetas };
  }

  const indices: number[] = [];
  for (const [i, registro] of lista.entries()) {
    try {
      validarCierre(registro);
      validos.push(registro);
    } catch {
      indices.push(i);
      const id = registro?.paquete?.cerveza?.recetaId;
      if (typeof id === "string" && id.trim()) recetas.add(id);
    }
  }
  const textos = indices.length ? textosDeCierres(crudo) : [];
  if (indices.length && textos.length !== lista.length) throw new Error(FALLO_LOCAL);
  return { validos, apartar: indices.map((i) => textos[i]), jsonIlegible: false, recetas };
}

export function diagnosticarCierresHola() {
  const { validos, apartar, jsonIlegible } = analizarCierres(leerTextoCierresHola());
  return { validos, danados: apartar.length, jsonIlegible };
}

function cargar(): RegistroCierreHola[] {
  const { validos, danados } = diagnosticarCierresHola();
  if (danados) throw new Error("Registro dañado. Descarga una copia y revisa el historial antes de continuar.");
  return validos;
}

export function apartarCierresDanados(esperado?: string): Promise<string[]> {
  return exclusivo(() => {
    const crudo = leerTextoCierresHola();
    const { validos, apartar, recetas } = analizarCierres(crudo);
    if (esperado !== undefined && esperado !== crudo) {
      throw new Error("El historial cambió. Vuelve a revisarlo antes de confirmar.");
    }
    if (!apartar.length) return [];

    try {
      const anteriores = leerCopiaDanados();
      const apartadoEn = new Date().toISOString();
      const nuevos = apartar.map((texto) => ({ apartadoEn, crudo: texto }));
      window.localStorage.setItem(CLAVE_LOTES_HOLA_DANADOS, JSON.stringify([...anteriores, ...nuevos]));
    } catch {
      throw new Error("No se pudo guardar la copia de los registros dañados. El historial sigue intacto.");
    }

    // No aplicar aquí el límite de 50 ni reemplazar cambios de otra pestaña.
    if (leerTextoCierresHola() !== crudo) throw new Error("El historial cambió. Revisa los cierres nuevamente.");
    try {
      window.localStorage.setItem(CLAVE_LOTES_HOLA, JSON.stringify(validos));
    } catch {
      throw new Error("La copia quedó guardada, pero no se pudo actualizar el historial.");
    }
    return [...recetas];
  }, true);
}

/** Una entrada de la copia de dañados. `crudo` es el texto original y no se toca. */
interface CierreApartado {
  apartadoEn: string;
  crudo: string;
  revisadoEn?: string;
}

/** Si la copia no se puede leer como lista, su texto es una entrada más: ni se pierde ni bloquea. */
function leerCopiaDanados(): CierreApartado[] {
  const texto = window.localStorage.getItem(CLAVE_LOTES_HOLA_DANADOS);
  if (texto === null) return [];
  try {
    const lista: unknown = JSON.parse(texto);
    if (Array.isArray(lista)) return lista;
  } catch {
    // Se conserva abajo.
  }
  return [{ apartadoEn: new Date().toISOString(), crudo: texto }];
}

const sinRevisar = (e: CierreApartado) => !!e && typeof e === "object" && !e.revisadoEn;

/** Lo apartado que todavía no se verificó en Hola. `hasta` es lo que se está mostrando. */
export function leerApartadosHola() {
  const lista = leerCopiaDanados();
  const recetas = new Map<string, string>();
  let sinReceta = 0;
  for (const entrada of lista.filter(sinRevisar)) {
    let cerveza: Partial<PaqueteProduccionHola["cerveza"]> | undefined;
    try {
      cerveza = JSON.parse(entrada.crudo)?.paquete?.cerveza;
    } catch {
      cerveza = undefined;
    }
    const { recetaId, nombre } = cerveza ?? {};
    if (typeof recetaId !== "string" || !recetaId.trim()) sinReceta++;
    else recetas.set(recetaId, typeof nombre === "string" && nombre.trim() ? nombre : recetaId);
  }
  return { hasta: lista.length, recetas: [...recetas.values()], sinReceta };
}

export function marcarApartadosRevisados(hasta: number) {
  return exclusivo(() => {
    const revisadoEn = new Date().toISOString();
    const lista = leerCopiaDanados().map((e, i) => (i < hasta && sinRevisar(e) ? { ...e, revisadoEn } : e));
    try {
      window.localStorage.setItem(CLAVE_LOTES_HOLA_DANADOS, JSON.stringify(lista));
    } catch {
      throw new Error("No se pudo guardar que ya lo revisaste. El aviso se mantiene.");
    }
  }, true);
}

export function leerCierresHola(): RegistroCierreHola[] {
  try {
    return cargar();
  } catch {
    return []; // Solo vista. Las escrituras usan cargar() y fallan si no se pudo leer.
  }
}

function guardar(lista: RegistroCierreHola[]) {
  const conservar = (r: RegistroCierreHola) =>
    r.operaciones.some((o) => o.estado !== "exito" && o.estado !== "error");
  const siguiente = lista.filter((r, i) => i < 50 || conservar(r));
  try {
    window.localStorage.setItem(CLAVE_LOTES_HOLA, JSON.stringify(siguiente));
  } catch {
    throw new Error(FALLO_LOCAL);
  }
  return siguiente;
}

// Sin candado, otra pestaña todavía puede estar esperando el POST (60 s más 5 s de margen).
const ESPERA_SIN_CANDADO_MS = 65_000;
let revision: ReturnType<typeof setTimeout> | undefined;

function programarRevision(ms: number, alRevisar?: () => void) {
  clearTimeout(revision);
  revision = setTimeout(() => {
    recuperarCierresHola(alRevisar).then(() => alRevisar?.(), (error: Error) => {
      // Esta pestaña estaba escribiendo: se vuelve a mirar enseguida.
      if (error.message === OCUPADO) programarRevision(1000, alRevisar);
    });
  }, ms);
  // En Node (las pruebas) el temporizador no debe retener el proceso.
  (revision as unknown as { unref?: () => void }).unref?.();
}

/** `alRevisar` corre si más tarde hace falta revisar otra vez, para refrescar la pantalla. */
export function recuperarCierresHola(alRevisar?: () => void) {
  return exclusivo(() => {
    clearTimeout(revision);
    const lista = cargar();
    const sinCandado = typeof navigator === "undefined" || !navigator.locks;
    let faltan = Infinity;
    for (const r of lista) {
      for (const op of r.operaciones) {
        if (op.estado !== "enviando") continue;
        const edad = sinCandado && op.enviandoDesde ? Date.now() - Date.parse(op.enviandoDesde) : NaN;
        // Una hora futura (reloj corregido hacia atrás) cuenta como vencida.
        if (edad >= 0 && edad < ESPERA_SIN_CANDADO_MS) {
          faltan = Math.min(faltan, ESPERA_SIN_CANDADO_MS - edad);
          continue;
        }
        op.estado = "dudosa";
        op.ultimoError = "Se interrumpió el envío. Verifica en Hola si llegó.";
      }
    }
    const guardada = lista.length ? guardar(lista) : lista;
    if (faltan < Infinity) programarRevision(faltan, alRevisar);
    return guardada;
  }, true);
}

export function cierreCongelado(r: RegistroCierreHola) {
  return r.operaciones.some((o) => o.estado !== "pendiente" || o.intentos > 0);
}

function mismasCantidades(r: RegistroCierreHola, paquete: PaqueteProduccionHola) {
  return r.operaciones.length === paquete.operacionesApiHola.length &&
    r.operaciones.every((o, i) => o.presentacionClave === paquete.operacionesApiHola[i].presentacionClave &&
      o.quantityDelta === paquete.operacionesApiHola[i].body.quantityDelta);
}

export function prepararCierreHola(entrada: EntradaPaqueteHola, nuevo = false) {
  return exclusivo(() => {
    const lista = cargar();
    const previo = nuevo ? undefined : lista.find((r) => r.paquete.cerveza.recetaId === entrada.receta.id);
    const paquete = construirPaqueteHola({
      ...entrada,
      loteId: previo?.loteId,
      cerradoEn: previo?.cerradoEn,
      fechaProduccion: previo?.fechaProduccion,
      operacionesPrevias: previo?.paquete.operacionesApiHola,
    });
    if (previo && cierreCongelado(previo)) {
      if (!mismasCantidades(previo, paquete)) {
        throw new Error("Las cantidades ya están congeladas. Para otra producción, inicia un cierre nuevo.");
      }
      return previo.paquete;
    }
    const registro = registroNuevo(paquete);
    guardar([registro, ...lista.filter((r) => r !== previo)]);
    return paquete;
  });
}

function buscarRegistro(lista: RegistroCierreHola[], loteId: string) {
  const r = lista.find((x) => x.loteId === loteId);
  if (!r) throw new Error("Ya no se encuentra este cierre.");
  return r;
}

function actualizarFecha(r: RegistroCierreHola) {
  if (r.operaciones.every((o) => o.estado === "exito")) r.enviadoEn ??= new Date().toISOString();
}

export function confirmarOperacionHola(loteId: string, operacionId: string, llego: boolean) {
  return exclusivo(() => {
    const lista = cargar();
    const r = buscarRegistro(lista, loteId);
    const op = r.operaciones.find((o) => o.operacionId === operacionId);
    if (op?.estado !== "dudosa") throw new Error("La operación ya no está en duda.");
    op.estado = llego ? "exito" : "pendiente";
    op.ultimoError = null;
    actualizarFecha(r);
    return guardar(lista);
  });
}

export function borrarCierreHola(loteId: string) {
  return exclusivo(() => {
    const lista = cargar();
    const r = buscarRegistro(lista, loteId);
    if (r.operaciones.some((o) => o.estado === "enviando" || o.estado === "dudosa")) {
      throw new Error("Confirma primero las operaciones en curso o dudosas.");
    }
    return guardar(lista.filter((x) => x !== r));
  });
}
