/**
 * Contratos de la base de datos de Paila · Fase 0 (congelados el 2026-12-21).
 *
 * Fuentes: `.aura/specs/plan-fase0.md`, `.aura/revisiones/diseno-fase0-arquitecto.md` (P5) y el
 * lote D21 aprobado por Deivis (`.aura/revisiones/d21-sintesis.md` parte 3, con los ajustes de
 * E-023 y E-024 en `.aura/emparejamiento.md`).
 *
 * Convenciones:
 * - camelCase aquí y snake_case en SQL.
 * - Montos como `string` decimal, siempre con `moneda` de 3 letras. Nunca `number`.
 * - Volúmenes en ml enteros (`litrosAMl` en `lib/db/unidades.ts`).
 * - Lo que pone el servidor va como `readonly`.
 *
 * Cualquier cambio después de congelar pasa por Cerebro y se avisa a todos.
 */
import type { RecetaCervecera } from "@/lib/brewing/types";
import type { CodigoMoneda } from "@/lib/regiones/monedas";

/* ───────── Nombres que se congelan ───────── */

/** Tablas y vistas que crea la Ola 1. `hola_items` pasa a la Ola 2 y cuelga del vínculo (E-019). */
export const TABLAS_OLA_1 = [
  "cervecerias",
  "cerveceria_miembros",
  "alergenos",
  "insumos_propios",
  "recetas",
  "baches",
  "bache_insumos",
  "bache_envases",
  "bache_consecutivos",
  "envios_hola",
  "bache_alergeno_correcciones",
] as const;

export const VISTAS_OLA_1 = ["bache_envases_neto", "bache_alergenos_efectivos"] as const;

/** Solo se reserva el nombre: la tabla llega en un lote posterior. */
export const NOMBRES_RESERVADOS = [
  "bache_memoria",
  "conexiones_hola",
  "barriles",
  "hola_items",
  "cerveceria_vinculos",
  "origen_pais",
  "origen_moneda",
] as const;

export const RPC_FASE_0 = [
  "es_miembro",
  "crear_cerveceria",
  "asignar_numero_bache",
  "registrar_bache",
  "buscar_baches_parecidos",
  "cerrar_envasado",
  "corregir_envasado",
  "consultar_bache_exacto",
  "historial_uso_insumo",
  "buscar_memoria_sensorial",
  "corregir_alergenos_bache",
] as const;

/** Tablas de la base local en IndexedDB (lib/db/base-local.ts). */
export const TABLAS_LOCALES = {
  insumos: "insumos",
  baches: "baches",
  cola: "cola",
  cervecerias: "cervecerias",
  ajustes: "ajustes",
} as const;

/** La cervecería «sin cuenta» de cada equipo: su clave no cambia. */
export const CLAVE_SIN_CUENTA = "sin-cuenta";
/** `ajustes` es una sola fila. */
export const CLAVE_AJUSTES = "ajustes";

/* ───────── Valores cerrados ───────── */

export const ROLES_MIEMBRO = ["owner", "cervecero", "lectura"] as const;
export type RolMiembro = (typeof ROLES_MIEMBRO)[number];

export const ESTADOS_BACHE = ["cocinando", "fermentando", "empacado", "cerrado"] as const;
export type EstadoBache = (typeof ESTADOS_BACHE)[number];

/** D21.3, respuesta (a) de Deivis. */
export const ETAPAS_INSUMO = [
  "macerado",
  "pre_hervor",
  "hervor",
  "whirlpool",
  "fermentacion",
  "maduracion",
  "envasado",
] as const;
export type EtapaInsumo = (typeof ETAPAS_INSUMO)[number];

/** `uso` que ya existe en `bache_insumos` (importa para el IBU). Sigue junto a `etapa`. */
export const USOS_LINEA = ["macerado", "hervor", "fwh", "whirlpool", "dryhop", "fermentacion"] as const;
export type UsoLinea = (typeof USOS_LINEA)[number];

/**
 * Mapeo fijo para las líneas que vienen de las listas viejas de la receta. Un dry hop viejo queda
 * como `fermentacion` aunque haya sido en maduración o en barril; desde el esquema 3 la etapa la
 * pone el cervecero.
 */
export const ETAPA_DESDE_USO: Readonly<Record<UsoLinea, EtapaInsumo>> = {
  macerado: "macerado",
  fwh: "pre_hervor",
  hervor: "hervor",
  whirlpool: "whirlpool",
  dryhop: "fermentacion",
  fermentacion: "fermentacion",
};

/** Días desde `fecha_coccion` (día 0 = cocción). Entero, NULL si no se sabe (E-023 B). */
export const DIA_RELATIVO_MAX = 3650;

export const TIPOS_INSUMO_PROPIO = ["fermentable", "lupulo", "levadura", "libre"] as const;
export type TipoInsumoPropio = (typeof TIPOS_INSUMO_PROPIO)[number];

export const TIPOS_LINEA_BACHE = ["fermentable", "lupulo", "levadura", "sal", "adicion", "libre"] as const;
export type TipoLineaBache = (typeof TIPOS_LINEA_BACHE)[number];

export const UNIDADES_LINEA = ["kg", "g", "sobre", "ml", "unidad"] as const;
export type UnidadLinea = (typeof UNIDADES_LINEA)[number];

export const UNIDADES_COSTO = ["kg", "sobre", "g", "ml", "unidad"] as const;
export type UnidadCosto = (typeof UNIDADES_COSTO)[number];

/** D21.6, con «mezcla» como tipo (respuesta d de Deivis). */
export const CULTIVO_TIPOS = ["cerveza", "vino_uva", "kveik", "brett", "bacteria", "salvaje", "mezcla"] as const;
export type CultivoTipo = (typeof CULTIVO_TIPOS)[number];

export const CULTIVO_PAPELES = ["primaria", "secundaria"] as const;
export type CultivoPapel = (typeof CULTIVO_PAPELES)[number];

/** Estilo base por defecto de un estilo propio: 34C. Nunca `sin-estilo` (respuesta b). */
export const ESTILO_BASE_PROPIO_DEFECTO = "experimental-beer";
export const ESTILO_SIN_ESTILO = "sin-estilo";

/**
 * Topes de largo de los textos libres (E-024). En SQL van como CHECK; en TS se recortan, salvo
 * `notasBache`: ahí no se recorta nunca, se rechaza con un error visible (E-026 L2).
 */
export const LIMITES_TEXTO = {
  estiloPropioNombre: 80,
  nombreInsumo: 120,
  nota: 500,
  /** `notasProceso` y `notasCata` del bache. */
  notasBache: 20000,
  alergenosDetalle: 200,
  trazasNota: 300,
  motivoCorreccionMin: 5,
  nombreMostrado: 80,
} as const;

/* ───────── Alérgenos (E-021, E-022, E-023 E, E-024) ───────── */

/** Código de la tabla `alergenos`. Es `string` a propósito: agregar uno es una fila, no un cambio de tipo. */
export type CodigoAlergeno = string;

export interface AlergenoCatalogo {
  readonly codigo: CodigoAlergeno;
  readonly nombre: string;
  readonly mostrarEnVitrina: boolean;
  readonly activo: boolean;
}

/**
 * Lista inicial. Un código no se renombra ni se borra: se marca `activo = false`.
 * `contratos-bd.test.ts` fija los códigos: se pueden agregar, no quitar.
 */
export const ALERGENOS_INICIALES: readonly AlergenoCatalogo[] = [
  { codigo: "gluten", nombre: "Gluten", mostrarEnVitrina: true, activo: true },
  { codigo: "crustaceos", nombre: "Crustáceos", mostrarEnVitrina: true, activo: true },
  { codigo: "huevo", nombre: "Huevo", mostrarEnVitrina: true, activo: true },
  { codigo: "pescado", nombre: "Pescado", mostrarEnVitrina: true, activo: true },
  { codigo: "mani", nombre: "Maní", mostrarEnVitrina: true, activo: true },
  { codigo: "soya", nombre: "Soya", mostrarEnVitrina: true, activo: true },
  { codigo: "leche", nombre: "Leche (incluye lactosa)", mostrarEnVitrina: true, activo: true },
  { codigo: "nueces_arbol", nombre: "Frutos secos (nueces de árbol)", mostrarEnVitrina: true, activo: true },
  { codigo: "sulfitos", nombre: "Sulfitos (≥ 10 mg/kg)", mostrarEnVitrina: true, activo: true },
  { codigo: "moluscos", nombre: "Moluscos", mostrarEnVitrina: false, activo: true },
  { codigo: "sesamo", nombre: "Sésamo", mostrarEnVitrina: false, activo: true },
  { codigo: "otros", nombre: "Otros (con detalle)", mostrarEnVitrina: false, activo: true },
];

export const CODIGO_ALERGENO_OTROS = "otros";

export const ESTADOS_ALERGENOS = ["sin_revisar", "sin_alergenos", "con_alergenos"] as const;
export type EstadoAlergenos = (typeof ESTADOS_ALERGENOS)[number];

/**
 * Alérgenos de un insumo o de una línea de bache. Por defecto `sin_revisar`.
 * Reglas (iguales a los CHECK de SQL): `con_alergenos` ⇔ `codigos` no vacío; `otros` ⇔
 * `detalleOtros` con texto; sin códigos repetidos.
 */
export interface AlergenosDeInsumo {
  estado: EstadoAlergenos;
  codigos: readonly CodigoAlergeno[];
  detalleOtros: string | null;
}

export const ALERGENOS_SIN_REVISAR: AlergenosDeInsumo = Object.freeze({
  estado: "sin_revisar",
  codigos: Object.freeze([]) as readonly CodigoAlergeno[],
  detalleOtros: null,
});

/** Devuelve los errores de forma (vacío = válido). No mira si el código existe: eso lo hace el trigger. */
export function erroresAlergenos(a: AlergenosDeInsumo): string[] {
  const errores: string[] = [];
  if (!(ESTADOS_ALERGENOS as readonly string[]).includes(a.estado)) errores.push("estado desconocido");
  if ((a.estado === "con_alergenos") !== a.codigos.length > 0) {
    errores.push("con_alergenos exige códigos, y los otros estados no admiten códigos");
  }
  if (new Set(a.codigos).size !== a.codigos.length) errores.push("códigos repetidos");
  const tieneOtros = a.codigos.includes(CODIGO_ALERGENO_OTROS);
  const detalle = a.detalleOtros?.trim() ?? "";
  if (tieneOtros !== detalle.length > 0) errores.push("«otros» exige detalle, y el detalle exige «otros»");
  if (detalle.length > LIMITES_TEXTO.alergenosDetalle) errores.push("detalle demasiado largo");
  return errores;
}

/* ───────── Base común ───────── */

/**
 * El `id` (uuid) lo genera el servidor. El dispositivo identifica y referencia todo por
 * `localId`, y el servidor lo resuelve con `(brewery_id, local_id)` dentro de la cervecería.
 */
export interface CampoSync {
  readonly id: string;
  breweryId: string;
  localId: string;
  readonly version: number;
  /** Lo pone el servidor. */
  readonly updatedAt: string;
  deletedAt: string | null;
  ultimaOperacionId: string | null;
  /** Solo local: la fila de la nube que se vio por última vez. Ausente: nunca vino de la nube. */
  origen?: { epoca: string | null; revision: string };
  /** Solo local: hay que volver a leer la fila por su `id`. */
  releer?: boolean;
}

/* ───────── Cervecería y miembros (E-019 puntos 8 y 9) ───────── */

/** Sin `owner_user_id` (el dueño es un rol) y sin `hola_store_id` ni `hola_api_url` (van al vínculo, Ola 2). */
export interface Cerveceria {
  readonly id: string;
  /** Lo genera el dispositivo. `UNIQUE (creado_por, local_id)` hace idempotente `crear_cerveceria`. */
  readonly localId: string;
  nombre: string;
  /** ISO 3166-1 alfa-2, por defecto CO. */
  pais: string;
  /** IANA, por defecto America/Bogota. */
  zonaHoraria: string;
  moneda: CodigoMoneda;
  altitudMetros: number;
  /** numeric(5,2) entre 0 y 100, como texto decimal. Por defecto "10". */
  umbralMermaPct: string;
  /** Quién la creó (sin FK). Impide que otro reclame una cervecería archivada sin miembros. */
  readonly creadoPor: string;
  /** Política H: si el único miembro borra su cuenta, la cervecería se archiva. */
  readonly archivadaEn: string | null;
  /** Cuándo entró el primer `owner`. Después, el creador ya no puede volver a agregarse solo. */
  readonly fundadaEn: string | null;
  readonly creadoEn: string;
  readonly updatedAt: string;
}

/** Toda cervecería tiene al menos un `owner`. Quitar un alérgeno de un bache cerrado: solo `owner`. */
export interface MiembroCerveceria {
  breweryId: string;
  userId: string;
  rol: RolMiembro;
  /** De aquí sale el nombre de autoría; nunca lo manda el cliente en cada fila. */
  nombreMostrado: string;
  readonly creadoEn: string;
}

/**
 * Autoría: las columnas de autor no llevan FK a `auth.users` (borrar una cuenta no puede
 * bloquearse) y guardan el nombre del momento.
 */
export interface Autoria {
  readonly creadoPor: string | null;
  readonly creadoPorNombre: string;
}

/** Una cervecería guardada en el equipo (tabla `cervecerias`). La «sin cuenta» tiene `id` vacío. */
export interface CerveceriaLocal {
  readonly clave: string;
  readonly id: string;
  readonly localId: string;
  nombre: string;
  pais: string;
  zonaHoraria: string;
  moneda: CodigoMoneda;
  usuarioId: string | null;
  correo: string | null;
  archivadaEn: string | null;
  /** Hasta dónde bajó. */
  marca: number;
  epoca: string | null;
  /** Si ya bajó todo en esa época. */
  completa: boolean;
}

export interface AjustesLocales {
  readonly clave: typeof CLAVE_AJUSTES;
  /** Clave de la cervecería de la cuenta, o null. */
  activa: string | null;
  saliendo: boolean;
  /** Por cervecería, los `localId` a los que se respondió «no son de aquí». */
  noSonDe: Record<string, string[]>;
}

/* ───────── Insumos propios y recetas ───────── */

export interface InsumoPropioGuardado extends CampoSync {
  tipo: TipoInsumoPropio;
  nombre: string;
  /** Minúsculas y sin tildes, lo calcula el servidor. Índice NO único: se avisa «¿Es este?» (E-023 C). */
  readonly nombreNormalizado: string;
  fabricante: string | null;
  parametros: Record<string, unknown>;
  costoUnitario: string | null;
  unidadCosto: UnidadCosto;
  moneda: CodigoMoneda;
  notas: string;
  alergenos: AlergenosDeInsumo;
}

export interface RecetaNube extends CampoSync {
  nombre: string;
  /** Siempre del catálogo; los ids del catálogo no se renombran ni se borran (D21.1). */
  estiloId: string;
  estiloNombre: string | null;
  estiloPropioNombre: string | null;
  volumenMl: number;
  esquemaVersion: number;
  payload: RecetaCervecera;
}

/* ───────── Campos nuevos de la receta, esquema 3 (los implementa la Ola 1) ───────── */

export const VERSION_ESQUEMA_RECETA_D21 = 3;

export interface IngredienteLibreReceta {
  id: string;
  /** La línea `libre` del bache exige el insumo propio al crearse. */
  insumoPropioLocalId: string | null;
  nombre: string;
  cantidad: number;
  unidad: UnidadLinea;
  etapa: EtapaInsumo;
  diaRelativo: number | null;
  nota: string | null;
}

export interface CultivoAdicionalReceta {
  id: string;
  nombre: string;
  insumoCatalogoId: string | null;
  insumoPropioLocalId: string | null;
  tipo: CultivoTipo;
  papel: CultivoPapel;
  cantidad: number;
  unidad: UnidadLinea;
  /** 0 a 100. Lo pone el cervecero; el motor no lo usa (la levadura primaria sigue en `levaduraId`). */
  atenuacionPct: number | null;
  etapa: EtapaInsumo;
  diaRelativo: number | null;
}

/** Campos opcionales de primer nivel (ahí se conservan los desconocidos). No cambian el motor. */
export interface CamposRecetaD21 {
  estiloPropioNombre?: string;
  ingredientesLibres?: IngredienteLibreReceta[];
  cultivosAdicionales?: CultivoAdicionalReceta[];
  cultivoPrimarioTipo?: CultivoTipo;
}

/* ───────── Baches ───────── */

export interface BacheRegistrado extends CampoSync, Autoria {
  // Identidad
  recipeId: string | null;
  readonly numeroBache: number | null;
  numeroProvisional: string;
  readonly anio: number | null;
  readonly codigo: string | null;
  nombreReceta: string;
  /** NOT NULL. Con estilo propio, nunca `sin-estilo`. */
  estiloId: string;
  estiloNombre: string | null;
  estiloPropioNombre: string | null;
  estado: EstadoBache;
  fechaCoccion: string;
  fechaEmpaque: string | null;
  coccionLocalId: string | null;
  confirmadoDistintoDe: string[];
  // Mediciones
  litrosPlanMl: number;
  litrosFermentadorRealesMl: number | null;
  ogPlan: number;
  ogReal: number | null;
  fgPlan: number;
  fgReal: number | null;
  abvReal: number | null;
  ibuReal: number;
  srm: number;
  phMaceradoReal: number | null;
  eficienciaRealPct: number | null;
  // Mermas en ml (la de envasado la calcula `cerrar_envasado`)
  litrosLoteMl: number | null;
  mermaFermentadorMl: number | null;
  readonly mermaEnvasadoMl: number | null;
  readonly mermaConfirmadaPor: string | null;
  readonly mermaConfirmadaPorNombre: string | null;
  readonly mermaConfirmadaEn: string | null;
  // Costos
  moneda: CodigoMoneda;
  costoTotal: string | null;
  costoLitroVendible: string | null;
  /** `false` mientras haya líneas cuyo costo no suma el motor (p. ej. libres). */
  costoCompleto: boolean;
  // Alérgenos del bache (respuesta g + E-024)
  trazas: readonly CodigoAlergeno[];
  trazasNota: string | null;
  // Memoria (sin `embedding`: decisión 4)
  recetaCongelada: RecetaCervecera;
  notasProceso: string;
  notasCata: string;
  resumenAgente: string;
}

/** Una línea congelada del bache. Copia nombre, unidad, costo y alérgenos: no depende del insumo. */
export interface InsumoDeBache {
  readonly id: string;
  breweryId: string;
  batchId: string;
  tipo: TipoLineaBache;
  insumoCatalogoId: string | null;
  /** FK compuesta (custom_ingredient_id, brewery_id), ON DELETE SET NULL (custom_ingredient_id). */
  customIngredientId: string | null;
  nombre: string;
  esPropio: boolean;
  cantidad: number;
  unidad: UnidadLinea;
  uso: UsoLinea | null;
  etapa: EtapaInsumo;
  diaRelativo: number | null;
  minutos: number | null;
  alfaAcidos: number | null;
  lovibond: number | null;
  /** 0 a 100. */
  atenuacionPct: number | null;
  cultivoTipo: CultivoTipo | null;
  cultivoPapel: CultivoPapel | null;
  /** Precio por `unidadCosto`, que puede no ser la `unidad` de la línea (lúpulo: g, a precio por kg). */
  costoUnitario: string | null;
  /** NULL si y solo si `costoUnitario` es NULL. Nunca se multiplica sin convertir `unidad` (E-026 L1). */
  unidadCosto: UnidadCosto | null;
  costoLinea: string | null;
  nota: string | null;
  /** En la copia al bache el código solo tiene que existir, aunque esté retirado (E-023 E). */
  alergenos: AlergenosDeInsumo;
}

/** Vista `bache_alergenos_efectivos`: líneas congeladas + correcciones. No se guarda en `baches`. */
export interface AlergenosEfectivosBache {
  readonly batchId: string;
  readonly codigos: readonly CodigoAlergeno[];
  readonly codigosVisibles: readonly CodigoAlergeno[];
  /** `false` si alguna línea quedó `sin_revisar` sin una corrección `confirmar_revision`. */
  readonly alergenosRevisados: boolean;
  /** `true` si hay códigos con `mostrar_en_vitrina = false`. Obliga a la línea «Puede contener…». */
  readonly tieneAlergenosOcultos: boolean;
  /** Detalles de «otros» de las líneas y de las correcciones. Solo para el panel de Paila. */
  readonly detallesOtros: readonly string[];
  /** La vitrina nunca dice «sin trazas»: una lista vacía también puede ser «nadie lo miró». */
  readonly trazas: readonly CodigoAlergeno[];
}

export const ACCIONES_CORRECCION_ALERGENO = ["agregar", "quitar", "confirmar_revision"] as const;
export type AccionCorreccionAlergeno = (typeof ACCIONES_CORRECCION_ALERGENO)[number];

/**
 * Tabla `bache_alergeno_correcciones` (Ola 1). Solo admite agregar: INSERT con RLS y triggers que
 * validan todo; la RPC `corregir_alergenos_bache` es la vía cómoda.
 * `quitar` solo `owner`; `agregar`, `owner` o `cervecero` (Deivis, 21-dic).
 * `confirmar_revision`: pendiente de Deivis (Arquitecto propone solo `owner`).
 */
export interface CorreccionAlergenoBache extends Autoria {
  readonly id: string;
  /** Orden de las correcciones de un bache; lo pone el servidor. */
  readonly secuencia: number;
  breweryId: string;
  batchId: string;
  operacionId: string;
  accion: AccionCorreccionAlergeno;
  codigo: CodigoAlergeno | null;
  detalleOtros: string | null;
  motivo: string;
  readonly creadoEn: string;
}

/* ───────── Envases ───────── */

export type MovimientoEnvase = "alta" | "reversa";
export type TipoEnvase = "barril" | "botella" | "lata" | "caja";

export interface EnvaseDeBache {
  readonly id: string;
  breweryId: string;
  batchId: string;
  operacionId: string;
  movimiento: MovimientoEnvase;
  revierteId: string | null;
  tipo: TipoEnvase;
  volumenMl: number;
  unidadEnCaja: "botella" | "lata" | null;
  unidadesPorCaja: number | null;
  cantidad: number;
  barrilId: string | null;
  readonly creadoPor: string | null;
  readonly creadoPorNombre: string;
  readonly creadoEn: string;
}

export interface EnvaseNeto {
  readonly tipoUnidad: "barril" | "botella" | "lata";
  readonly volumenMl: number;
  readonly unidades: number;
  readonly litrosMl: number;
}

/* ───────── Envíos a Hola ───────── */

export type TipoEnvioHola = "produccion" | "reversa";
export type EstadoEnvioHola = "pendiente" | "enviando" | "exito" | "error" | "dudosa";

/** Cada envío copia a dónde fue (E-019 punto 8): la conciliación de una `dudosa` usa lo copiado. */
export interface EnvioHolaRegistrado extends Autoria {
  readonly id: string;
  breweryId: string;
  batchId: string;
  operacionId: string;
  /** `paila:<operacionId>`. */
  readonly idempotencyKey: string;
  tipoEnvio: TipoEnvioHola;
  /** Clave canónica `clavePresentacion()` de `lib/db/unidades.ts` (p. ej. `barril-20000ml`). */
  presentacionClave: string;
  holaItemId: string;
  /** NULL hasta que exista `cerveceria_vinculos` (Ola 2). */
  vinculoId: string | null;
  holaNegocioId: string;
  holaSeccionId: string;
  quantityDelta: number;
  estado: EstadoEnvioHola;
  intentos: number;
  /** `true` si la fila vino del registro local del Lote C (M1). Lo pone el servidor. */
  readonly importado: boolean;
  /** El servidor lo fija al primer paso a `enviando`; `since` de la consulta = este valor − 24 h. */
  readonly primerIntentoEn: string | null;
  /** El servidor lo fija en cada paso a `enviando`; la ventana segura se mide desde aquí. */
  readonly ultimoIntentoEn: string | null;
  ultimoError: string | null;
  holaMovimientoId: string | null;
  readonly creadoEn: string;
}

/**
 * Importar al servidor un envío que ya estaba en el registro local del Lote C (M1). Es la única vía
 * en la que el cliente manda estado e intentos: nunca `enviando`, y siempre con al menos un intento
 * (o `pendiente` sin intentos). El servidor marca la fila `importado = true`. Un envío nuevo nace
 * limpio: el servidor descarta estado, error, id de Hola y tiempos que mande el cliente.
 */
export interface ParamsImportarEnvioHola {
  breweryId: string;
  batchId: string;
  operacionId: string;
  tipoEnvio: TipoEnvioHola;
  /** Ya traducida con `CLAVE_PRESENTACION_DESDE_LOTE_C`. */
  presentacionClave: string;
  holaItemId: string;
  holaNegocioId: string;
  holaSeccionId: string;
  quantityDelta: number;
  estado: Exclude<EstadoEnvioHola, "enviando">;
  intentos: number;
  ultimoError: string | null;
  holaMovimientoId: string | null;
  /** Pista para `since`; se rechaza si está más de 1 día en el futuro. */
  primerIntentoEn: string | null;
  ultimoIntentoEn: string | null;
}

/* ───────── Sincronización y cola local (E-019 punto 10) ───────── */

export interface ResumenBacheCandidato {
  batchId: string;
  numeroBache: number | null;
  nombreReceta: string;
  fechaCoccion: string;
  litrosLoteMl: number | null;
  creadoPorNombre: string;
}

export type EstadoSincronizacion =
  | { estado: "pendiente" }
  | { estado: "sincronizado" }
  | { estado: "conflicto"; versionLocal: number; versionServidor: number; nube: CampoSync }
  | { estado: "posible_duplicado"; candidatos: ResumenBacheCandidato[] }
  /** Falla pasajera (red, 5xx): se reintenta. */
  | { estado: "error"; mensaje: string }
  /** La RLS o una regla la rechaza para siempre: no se reintenta y se muestra al cervecero. */
  | { estado: "rechazada"; motivo: MotivoRechazoCola; mensaje: string };

export const MOTIVOS_RECHAZO_COLA = ["sin_permiso", "archivada", "invalida"] as const;
export type MotivoRechazoCola = (typeof MOTIVOS_RECHAZO_COLA)[number];

export type EntidadCola =
  | "insumo_propio"
  | "receta"
  | "bache"
  | "envase"
  | "envio_hola"
  | "correccion_alergeno";

/**
 * Operación de la cola local. Lleva su `breweryId` y nunca cambia de cervecería; la cervecería
 * activa es solo un filtro de pantalla.
 */
export interface OperacionCola {
  readonly operacionId: string;
  readonly breweryId: string;
  entidad: EntidadCola;
  localId: string;
  accion: "alta" | "cambio" | "baja" | "rpc";
  payload: unknown;
  readonly creadaEn: string;
  intentos: number;
  sincronizacion: EstadoSincronizacion;
  /** Hora en que salió por primera vez. Se guarda antes de enviar y no vuelve a null. Solo local. */
  enviadaEn: string | null;
  /** `operacionId` de las ediciones que se juntaron en esta. Solo local. */
  absorbidas: string[];
}

/* ───────── Parámetros y resultados de las RPC (todas con `breweryId`) ───────── */

/** Referencias por `localId`: sin conexión el dispositivo todavía no tiene los id del servidor. */
export interface ParamsRegistrarBache {
  breweryId: string;
  operacionId: string;
  bache: Omit<
    BacheRegistrado,
    | keyof CampoSync
    | keyof Autoria
    | "recipeId"
    | "numeroBache"
    | "anio"
    | "codigo"
    | "mermaEnvasadoMl"
    | "mermaConfirmadaPor"
    | "mermaConfirmadaPorNombre"
    | "mermaConfirmadaEn"
  > & { localId: string; recipeLocalId: string | null };
  insumos: (Omit<InsumoDeBache, "id" | "batchId" | "breweryId" | "customIngredientId"> & {
    customIngredientLocalId: string | null;
  })[];
  confirmadoDistinto?: boolean;
}

export interface ParamsCrearCerveceria {
  localId: string;
  nombre: string;
  pais: string;
  zonaHoraria: string;
  moneda: CodigoMoneda;
  nombreMostrado: string;
}

export interface ParamsCorregirAlergenosBache {
  breweryId: string;
  batchId: string;
  operacionId: string;
  accion: AccionCorreccionAlergeno;
  codigo: CodigoAlergeno | null;
  detalleOtros: string | null;
  motivo: string;
}

export interface EnvaseParaCerrar {
  tipo: TipoEnvase;
  volumenMl: number;
  unidadEnCaja: "botella" | "lata" | null;
  unidadesPorCaja: number | null;
  cantidad: number;
}

/** Reversa de filas existentes más altas nuevas, en una sola operación. */
export interface ParamsCorregirEnvasado {
  breweryId: string;
  batchId: string;
  operacionId: string;
  revertirIds: string[];
  envasesNuevos: EnvaseParaCerrar[];
  confirmarUmbral: boolean;
}

export interface ParamsCerrarEnvasado {
  breweryId: string;
  batchId: string;
  operacionId: string;
  litrosLoteMl: number;
  mermaFermentadorMl: number;
  envases: EnvaseParaCerrar[];
  confirmarUmbral: boolean;
}

export interface ResultadoVerificacionEnvasado {
  ok: boolean;
  bloqueos: string[];
  requiereConfirmacion: boolean;
  resumen: {
    litrosLoteMl: number;
    envasadoMl: number;
    mermaFermentadorMl: number;
    mermaEnvasadoMl: number;
    mermaTotalPct: string;
    umbralPct: string;
  };
}

export interface ParamsBuscarBachesParecidos {
  breweryId: string;
  recipeId: string | null;
  nombreReceta: string;
  fechaCoccion: string;
  litrosPlanMl: number;
}

export interface ParamsConsultarBacheExacto {
  breweryId: string;
  batchId?: string;
  codigo?: string;
}

export interface ParamsHistorialUsoInsumo {
  breweryId: string;
  insumoCatalogoId?: string;
  customIngredientId?: string;
  nombre?: string;
  desde?: string;
  hasta?: string;
}

/** Solo la firma (alcance A: sin embeddings). */
export interface ParamsBuscarMemoriaSensorial {
  breweryId: string;
  texto: string;
  limite?: number;
}
