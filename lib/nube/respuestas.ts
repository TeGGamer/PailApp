/**
 * Lo que responde Supabase y qué se hace con cada respuesta (contrato `ola2-cuenta-sync` §3).
 * Todo aquí es puro: no lee nada, no escribe en la cola y no avisa a nadie.
 *
 * Las filas van como llegan de la base, en `snake_case`. PostgREST manda los `numeric` como número.
 */
import type {
  EstadoBache,
  EstadoSincronizacion,
  MotivoRechazoCola,
  ResumenBacheCandidato,
} from "../db/tipos-bd";

/* ───────── Filas ───────── */

export interface FilaInsumoDeBache {
  id: string;
  brewery_id: string;
  batch_id: string;
  tipo: string;
  insumo_catalogo_id: string | null;
  custom_ingredient_id: string | null;
  nombre: string;
  es_propio: boolean;
  cantidad: number;
  unidad: string;
  uso: string | null;
  etapa: string;
  dia_relativo: number | null;
  minutos: number | null;
  alfa_acidos: number | null;
  lovibond: number | null;
  atenuacion_pct: number | null;
  cultivo_tipo: string | null;
  cultivo_papel: string | null;
  costo_unitario: number | null;
  unidad_costo: string | null;
  costo_linea: number | null;
  nota: string | null;
  alergenos_estado: string;
  alergenos: string[];
  alergenos_detalle: string | null;
  /** Solo si se pidió con `insumos_propios(local_id)`. */
  insumos_propios?: { local_id: string } | null;
}

export interface FilaBache {
  id: string;
  brewery_id: string;
  local_id: string;
  recipe_id: string | null;
  numero_bache: number | null;
  numero_provisional: string;
  anio: number | null;
  codigo: string | null;
  nombre_receta: string;
  estilo_id: string;
  estilo_nombre: string | null;
  estilo_propio_nombre: string | null;
  estado: EstadoBache;
  fecha_coccion: string;
  fecha_empaque: string | null;
  coccion_local_id: string | null;
  confirmado_distinto_de: string[];
  litros_plan_ml: number;
  litros_fermentador_reales_ml: number | null;
  og_plan: number;
  og_real: number | null;
  fg_plan: number;
  fg_real: number | null;
  abv_real: number | null;
  ibu_real: number;
  srm: number;
  ph_macerado_real: number | null;
  eficiencia_real_pct: number | null;
  litros_lote_ml: number | null;
  merma_fermentador_ml: number | null;
  merma_envasado_ml: number | null;
  merma_confirmada_por: string | null;
  merma_confirmada_por_nombre: string | null;
  merma_confirmada_en: string | null;
  moneda: string;
  costo_total: number | null;
  costo_litro_vendible: number | null;
  costo_completo: boolean;
  trazas: string[];
  trazas_nota: string | null;
  receta_congelada: Record<string, unknown>;
  notas_proceso: string;
  notas_cata: string;
  resumen_agente: string;
  creado_por: string | null;
  creado_por_nombre: string;
  version: number;
  updated_at: string;
  deleted_at: string | null;
  ultima_operacion_id: string | null;
  cambio: number;
  revision: string;
  /** Solo si se pidieron con `select=*,bache_insumos(*)`. */
  bache_insumos?: FilaInsumoDeBache[];
  /** Solo si se pidieron con `recetas(local_id)`. */
  recetas?: { local_id: string } | null;
}

export interface FilaCerveceria {
  id: string;
  local_id: string;
  nombre: string;
  pais: string;
  zona_horaria: string;
  moneda: string;
  altitud_metros: number;
  umbral_merma_pct: number;
  creado_por: string;
  fundada_en: string | null;
  archivada_en: string | null;
  creado_en: string;
  updated_at: string;
}

export interface FilaCambios {
  brewery_id: string;
  ultimo: number;
  epoca: string;
}

export type RespuestaRegistrarBache =
  | { estado: "registrado" | "existente"; bache: FilaBache }
  | { estado: "posible_duplicado"; candidatos: ResumenBacheCandidato[] };

export interface RespuestaCrearCerveceria {
  estado: "creada" | "existente";
  cerveceria: FilaCerveceria;
}

/* ───────── Formas: null si no es lo esperado (puede ser el portal de un wifi) ───────── */

export type Forma<T> = (cuerpo: unknown) => T | null;

function esObjeto(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
const esTexto = (x: unknown) => typeof x === "string" && x.length > 0;
/** `cambio` y `ultimo` son bigint: fuera del entero seguro, JavaScript ya habría perdido cifras. */
const esContador = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 1;
const esNumeroONull = (x: unknown) => x === null || typeof x === "number";

export const formaFilaConId: Forma<{ id: string }> = (c) =>
  esObjeto(c) && esTexto(c.id) ? (c as { id: string }) : null;

export const formaFilaBache: Forma<FilaBache> = (c) =>
  esObjeto(c) && esTexto(c.id) && esContador(c.version) && esTexto(c.revision) && esContador(c.cambio)
    ? (c as unknown as FilaBache)
    : null;

export const formaCambios: Forma<FilaCambios> = (c) =>
  esObjeto(c) && esTexto(c.epoca) && esContador(c.ultimo) ? (c as unknown as FilaCambios) : null;

const esCandidato = (c: unknown) =>
  esObjeto(c) && esTexto(c.batchId) && typeof c.nombreReceta === "string" && esTexto(c.fechaCoccion)
  && esNumeroONull(c.numeroBache) && esNumeroONull(c.litrosLoteMl)
  && typeof c.creadoPorNombre === "string";

export const formaRegistrarBache: Forma<RespuestaRegistrarBache> = (c) => {
  if (!esObjeto(c)) return null;
  if (c.estado === "posible_duplicado") {
    return Array.isArray(c.candidatos) && c.candidatos.length > 0 && c.candidatos.every(esCandidato)
      ? (c as unknown as RespuestaRegistrarBache)
      : null;
  }
  if (c.estado !== "registrado" && c.estado !== "existente") return null;
  return formaFilaBache(c.bache) ? (c as unknown as RespuestaRegistrarBache) : null;
};

export const formaCrearCerveceria: Forma<RespuestaCrearCerveceria> = (c) => {
  if (!esObjeto(c) || (c.estado !== "creada" && c.estado !== "existente")) return null;
  const fila = c.cerveceria;
  return esObjeto(fila) && esTexto(fila.id) && esTexto(fila.local_id) && esTexto(fila.nombre)
    && esTexto(fila.moneda) && esTexto(fila.pais) && esTexto(fila.zona_horaria)
    && (fila.archivada_en === null || esTexto(fila.archivada_en))
    ? (c as unknown as RespuestaCrearCerveceria)
    : null;
};

/** Una lista vacía es una respuesta válida: no hay filas. */
export function lista<T>(forma: Forma<T>): Forma<T[]> {
  return (c) => (Array.isArray(c) && c.every((fila) => forma(fila) !== null) ? (c as T[]) : null);
}

/* ───────── Clasificar ───────── */

export type Operacion = "alta" | "cambio" | "baja" | "lectura" | "rpc";

/** Lo que solo sabe quien llama. */
export interface Contexto<T> {
  operacion: Operacion;
  archivada: boolean;
  insumosSinSubir: boolean;
  tieneReceta: boolean;
  recetaReintentada: boolean;
  sesionRenovada: boolean;
  forma: Forma<T>;
}

export type RespuestaCruda =
  | { tipo: "nube_apagada" }
  | { tipo: "sin_sesion" }
  /** No hubo respuesta: sin red, tiempo agotado o redirección. */
  | { tipo: "sin_red" }
  /** `cuerpo` es `undefined` si lo que llegó no era JSON. */
  | { tipo: "http"; estado: number; cuerpo: unknown };

export type Sigue =
  | "reintentar"
  | "renovar_sesion"
  | "esperar_insumos"
  | "subir_receta"
  | "mostrar"
  | "parar_cola";

export interface Fallo {
  clase: "fallo";
  /** El estado que toma la operación en la cola; null = no cambia. */
  estadoCola: Extract<EstadoSincronizacion["estado"], "error" | "rechazada"> | null;
  sigue: Sigue;
  /** El código de la base, el HTTP, o por qué no hubo respuesta. */
  codigo: string;
  motivo: MotivoRechazoCola | null;
  /** El mensaje de la base. El texto para el cervecero lo pone la app. */
  detalle: string | null;
}

export type Resultado<T> =
  | { clase: "ok"; datos: T }
  | {
    clase: "posible_duplicado";
    estadoCola: "posible_duplicado";
    sigue: "mostrar";
    candidatos: ResumenBacheCandidato[];
  }
  | Fallo;

const CODIGOS_PASAJEROS = new Set(["40001", "40P01", "55P03", "57014"]);

function fallo(
  estadoCola: Fallo["estadoCola"],
  sigue: Sigue,
  codigo: string,
  detalle: string | null = null,
  motivo: MotivoRechazoCola | null = null
): Fallo {
  return { clase: "fallo", estadoCola, sigue, codigo, motivo, detalle };
}

export function clasificar<T>(respuesta: RespuestaCruda, contexto: Contexto<T>): Resultado<T> {
  if (respuesta.tipo === "nube_apagada") return fallo(null, "parar_cola", "nube_apagada");
  // Se renueva una vez; si la sesión sigue sin servir, se para toda la cola.
  const sinPermisoDeEntrar = contexto.sesionRenovada ? "parar_cola" : "renovar_sesion";
  if (respuesta.tipo === "sin_sesion") return fallo(null, sinPermisoDeEntrar, "sin_sesion");
  if (respuesta.tipo === "sin_red") return fallo("error", "reintentar", "sin_red");

  const { estado, cuerpo } = respuesta;
  const codigo = esObjeto(cuerpo) && typeof cuerpo.code === "string" ? cuerpo.code : "";
  const detalle = esObjeto(cuerpo) && typeof cuerpo.message === "string" ? cuerpo.message : null;
  const conCodigo = codigo || String(estado);

  // El 401 va antes que el código de la base: con la llave vencida, la base también opina.
  if (estado === 401) return fallo(null, sinPermisoDeEntrar, conCodigo, detalle);
  if (estado === 408 || estado === 429 || estado >= 500) {
    return fallo("error", "reintentar", conCodigo, detalle);
  }
  if (estado >= 200 && estado < 300) {
    const datos = contexto.forma(cuerpo);
    if (datos === null) return fallo("error", "reintentar", "respuesta_inesperada");
    if (esObjeto(datos) && datos.estado === "posible_duplicado") {
      return {
        clase: "posible_duplicado",
        estadoCola: "posible_duplicado",
        sigue: "mostrar",
        candidatos: datos.candidatos as ResumenBacheCandidato[],
      };
    }
    return { clase: "ok", datos };
  }
  // Un error que no es JSON no viene de la base: es la red del medio.
  if (!esObjeto(cuerpo)) return fallo("error", "reintentar", "respuesta_inesperada");

  if (CODIGOS_PASAJEROS.has(codigo) || (codigo === "23505" && contexto.operacion === "alta")) {
    return fallo("error", "reintentar", codigo, detalle);
  }
  if (codigo === "42501") {
    return fallo("rechazada", "mostrar", codigo, detalle, contexto.archivada ? "archivada" : "sin_permiso");
  }
  // El 23503 de un alta tiene tres causas con el mismo código: decide el contexto, no el texto.
  if (codigo === "23503" && contexto.operacion === "alta") {
    if (contexto.insumosSinSubir) return fallo(null, "esperar_insumos", codigo, detalle);
    if (contexto.tieneReceta && !contexto.recetaReintentada) {
      return fallo(null, "subir_receta", codigo, detalle);
    }
  }
  if (codigo === "23503" || codigo === "23514" || codigo === "23502" || /^22[0-9A-Z]{3}$/.test(codigo)) {
    return fallo("rechazada", "mostrar", codigo, detalle, "invalida");
  }
  // Cualquier otra: no se da por rechazada, pero la cola se para y se muestra.
  return fallo("error", "parar_cola", conCodigo, detalle);
}
