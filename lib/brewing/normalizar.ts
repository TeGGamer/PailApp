/**
 * Validación y migración de recetas guardadas o importadas.
 *
 * Una receta mal formada (de otra versión, editada a mano o exportada por otra herramienta)
 * nunca debe llegar a los cálculos: cada campo se revisa uno por uno, los números escritos como
 * texto se convierten, lo que esté fuera de rango se ajusta al rango de la interfaz y lo que falte
 * se rellena con el valor de la receta base. Solo se descarta una receta si no tiene ni una malta
 * con kilos legibles (sin eso no hay receta que reparar).
 *
 * Funciones puras: sin window ni DOM (se van a portar a Rust con serde + tipos validados).
 */
import { CAPACIDAD_TERMICA_EQUIPO } from "./calculos";
import { FACTOR_AZUCAR_PRIMING, TUBOS_CHOPERA } from "./planta";
import {
  CATALOGO_FERMENTABLES,
  CATALOGO_LEVADURAS,
  CATALOGO_LUPULOS,
  ESTILOS_BJCP,
  LEVADURA_PROPIA_DEFECTO,
  RANGO_TEMP_FAMILIA_LEVADURA,
} from "./catalogo-insumos";
import { RECETAS_EJEMPLO } from "./recetas-ejemplo";
import {
  ID_LEVADURA_PROPIA,
  type AdicionHervor,
  type AjustesPlanta,
  type CanalVenta,
  type CategoriaFermentable,
  type FamiliaLevaduraPropia,
  type IdZonaColombia,
  type ItemFermentableReceta,
  type ItemLupuloReceta,
  type LevaduraPropia,
  type PerfilIonicoAgua,
  type RecetaCervecera,
  type TipoEquipoMacerador,
  type UnidadAdicion,
  type UsoLupulo,
} from "./types";
import { ZONAS_COLOMBIA } from "./zonas-colombia";
import {
  CULTIVO_PAPELES, CULTIVO_TIPOS, DIA_RELATIVO_MAX, ETAPAS_INSUMO, LIMITES_TEXTO, UNIDADES_LINEA,
  VERSION_ESQUEMA_RECETA_D21, type CultivoAdicionalReceta, type CultivoPapel, type CultivoTipo, type EtapaInsumo,
  type IngredienteLibreReceta, type UnidadLinea,
} from "../db/tipos-bd";
import { FORMAS_VASO, type FormaVaso } from "../carta/vasos";

/** Versión del esquema de receta que escribe esta app. Súbela al cambiar la forma de los datos. */
export const VERSION_ESQUEMA_RECETA = VERSION_ESQUEMA_RECETA_D21;
/** Prefijo del campo `formato` de los archivos exportados. */
export const PREFIJO_FORMATO = "TapHaus-Bitacora-de-Olla-v";
export const FORMATO_EXPORTACION = `${PREFIJO_FORMATO}${VERSION_ESQUEMA_RECETA}`;

type Objeto = Record<string, unknown>;
const esObjeto = (x: unknown): x is Objeto => typeof x === "object" && x !== null && !Array.isArray(x);

/**
 * Número de un JSON: acepta number finito o texto con un número decimal simple
 * ("5", "5.2", "5,2", " -3 "). Rechaza exponentes, hexadecimales, Infinity y vacío.
 */
/** Subtítulos automáticos de versiones anteriores de «Nueva» quedaban congelados (p. ej. «con equipo casero de 20 L»). */
function subtituloVigente(s: string): string {
  return /^(En la zona de «.*»(, con su equipo|, con equipo casero de 20 L)|Equipo casero de 20 L)$/.test(s) ? "" : s;
}

export function numeroDeJson(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t) && !/^-?\.\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Rango [mín, máx] de cada campo numérico: el mismo que aceptan los campos de la interfaz. */
const RANGOS_RECETA = {
  altitudManualM: [0, 4500],
  tempAmbienteManualC: [2, 40],
  volumenFinalLitros: [5, 5000],
  eficienciaBrewhousePct: [45, 92],
  tiempoHervorMin: [15, 180],
  relacionEmpasteLkg: [1.8, 6],
  tempMaceracionObjetivoC: [55, 76],
  absorcionGranoLkg: [0.4, 1.6],
  espacioMuertoLitros: [0, 200],
  tasaEvaporacionBaseLh: [0, 200],
  perdidaTrubLitros: [0, 500],
  sobresLevadura: [1, 400],
} as const satisfies Partial<Record<keyof RecetaCervecera, readonly [number, number]>>;

const RANGOS_PLANTA = {
  volCo2Objetivo: [1.2, 4],
  tempCamaraFriaC: [-2, 25],
  tempMaxFermentacionC: [0, 40],
  brixOriginal: [2, 35],
  brixActual: [0, 35],
  factorWcf: [0.98, 1.1],
  costoGasEnergiaCop: [0, 50_000_000],
  costoInsumosVariosCop: [0, 50_000_000],
  costoManoObraCop: [0, 50_000_000],
  costoEmpaqueUnidad330Cop: [0, 100_000],
  mermaEnvasadoPct: [0, 40],
  // Envasado y costos (opcionales): mismos rangos que los campos de calculos-planta.tsx
  alturaGrifoM: [-3, 5],
  usosLevadura: [1, 20],
  precioLadrillo500gCop: [0, 10_000_000],
  precioCo2KgCop: [0, 1_000_000],
  precioAzucarPrimingKgCop: [0, 1_000_000],
  costosFijosMesCop: [0, 1_000_000_000],
  litrosEnvasadosMes: [1, 10_000_000],
  impuestoConsumoPct: [0, 100],
  ivaPct: [0, 50],
  pctCostoObjetivo: [5, 90],
  impuestoBarPct: [0, 100],
  esquemaAgua: [0, 99],
  // Agua objetivo (lote 4): % de ósmosis en el agua del lote
  osmosisPct: [0, 100],
  // Botella 750 ml y cierre de lote / producción para Hola Negocios
  costoEmpaqueUnidad750Cop: [0, 200_000],
  cierreBarriles20: [0, 5000],
  cierreBarriles30: [0, 5000],
  cierreBarriles50: [0, 5000],
  cierreBarriles60: [0, 5000],
  cierreUsados20: [0, 5000],
  cierreUsados30: [0, 5000],
  cierreUsados50: [0, 5000],
  cierreUsados60: [0, 5000],
} as const satisfies Partial<Record<keyof AjustesPlanta, readonly [number, number]>>;

/** Campos de planta que admiten null (null = el motor calcula su defecto). */
const RANGOS_PLANTA_ANULABLES = {
  litrosEmbotellar: [0.5, 20_000],
  tempBotellaC: [0, 40],
  precioPintaPublicoCop: [0, 1_000_000],
  precioBotellaPublicoCop: [0, 1_000_000],
  precioBotella750PublicoCop: [0, 2_000_000],
  precioSobreLevaduraCop: [0, 1_000_000],
  cierreBotellas330Reales: [0, 200_000],
  cierreBotellas750Reales: [0, 200_000],
} as const satisfies Partial<Record<keyof AjustesPlanta, readonly [number, number]>>;

/** Valores permitidos de los campos de planta con opciones: uno desconocido se quita (vuelve al defecto). */
const OPCIONES_PLANTA: Record<string, readonly string[]> = {
  azucarPriming: Object.keys(FACTOR_AZUCAR_PRIMING),
  tuboChopera: TUBOS_CHOPERA.map((t) => t.id),
  formatoLevadura: ["sobre", "ladrillo"],
  modoCostosOperativos: ["lote", "litro"],
  presentacionCaCl2: ["dihidrato", "anhidro"],
  canalVenta: ["taproom", "bar"] satisfies CanalVenta[],
  cierreFormatoEstimado: ["330", "750"],
};

/** Campos de planta que deben ser enteros. */
const ENTEROS_PLANTA = new Set([
  "usosLevadura",
  "esquemaAgua",
  "osmosisPct",
  "cierreBarriles20",
  "cierreBarriles30",
  "cierreBarriles50",
  "cierreBarriles60",
  "cierreUsados20",
  "cierreUsados30",
  "cierreUsados50",
  "cierreUsados60",
]);
const ENTEROS_PLANTA_ANULABLES = new Set(["cierreBotellas330Reales", "cierreBotellas750Reales"]);

/** Campos numéricos opcionales (si faltan, el motor usa su propio defecto). */
const RANGOS_OPCIONALES: Record<string, readonly [number, number]> = {
  minutosWhirlpool: [0, 180],
  minutosMacerado: [10, 180],
  // Una casa de cocción de 20 hL pasa de 1000 kg de acero (PP5)
  masaMaceradorKg: [0, 20_000],
  absorcionDryHopLkg: [0, 30],
};

/**
 * Nombres que no pueden ser id de malta o lúpulo: los cálculos usan los ids como claves de
 * objetos y `__proto__`, `constructor`, `toString`… chocan con las propiedades de Object (R-03).
 */
const IDS_PELIGROSOS = new Set(["__proto__", "prototype", "constructor", ...Object.getOwnPropertyNames(Object.prototype)]);
export const esIdPeligroso = (id: string) => IDS_PELIGROSOS.has(id);

/** Surrogates UTF-16 sueltos (rompen JSON estricto y el motor Rust los rechaza). */
const SURROGATE_SUELTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Copia profunda de un JSON con los textos bien formados (surrogates sueltos → «�») y sin claves
 * `__proto__` (que, asignadas, cambiarían el prototipo del objeto).
 */
export function sanearJson(x: unknown, profundidad = 0): unknown {
  if (typeof x === "string") return x.replace(SURROGATE_SUELTO, "\uFFFD");
  if (profundidad > 40 || typeof x !== "object" || x === null) return x;
  if (Array.isArray(x)) return x.map((v) => sanearJson(v, profundidad + 1));
  const out: Objeto = {};
  for (const [k, v] of Object.entries(x)) {
    const clave = k.replace(SURROGATE_SUELTO, "\uFFFD");
    if (clave === "__proto__") continue;
    out[clave] = sanearJson(v, profundidad + 1);
  }
  return out;
}

const CATEGORIAS: readonly CategoriaFermentable[] = ["base", "caramelo", "tostada", "adjunto", "azucar"];
const USOS: readonly UsoLupulo[] = ["hervor", "fwh", "whirlpool", "dryhop"];
const EQUIPOS = Object.keys(CAPACIDAD_TERMICA_EQUIPO) as TipoEquipoMacerador[];
const IONES = ["ca", "mg", "na", "so4", "cl", "hco3"] as const;

const acotar = (n: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, n));
const texto = (v: unknown, defecto: string) => (typeof v === "string" ? v : defecto);

/** Lleva las cuentas de lo reparado para avisarle al cervecero. */
class Bitacora {
  avisos: string[] = [];
  constructor(readonly nombre: string) {}
  anotar(campo: string) {
    this.avisos.push(`${this.nombre}: ${campo}`);
  }
}

/**
 * Lee un número con rango. Si falta, usa el defecto en silencio (campo de otra versión);
 * si está pero no se puede leer, usa el defecto y lo anota; si está fuera de rango, lo ajusta y lo anota.
 */
/** Nombre para el cervecero de los campos que se reportan al importar (antes salía «eficienciaBrewhousePct»). */
const NOMBRES_CAMPOS: Record<string, string> = {
  eficienciaBrewhousePct: "la eficiencia",
  volumenFinalLitros: "los litros al fermentador",
  tiempoHervorMin: "el tiempo de hervor",
  tempMaceracionObjetivoC: "la temperatura de macerado",
  relacionEmpasteLkg: "la relación de empaste",
  sobresLevadura: "los sobres de levadura",
  minutosWhirlpool: "los minutos de whirlpool",
  minutosMacerado: "los minutos de macerado",
  tempWhirlpoolC: "la temperatura de whirlpool",
  absorcionGranoLkg: "la absorción del grano",
  espacioMuertoLitros: "el espacio muerto",
  tasaEvaporacionBaseLh: "la evaporación",
  perdidaTrubLitros: "la pérdida por trub",
  osmosisPct: "el % de ósmosis",
};
const nombreCampo = (campo: string) => NOMBRES_CAMPOS[campo] ?? `«${campo}»`;

function numeroCampo(
  v: unknown,
  rango: readonly [number, number],
  defecto: number,
  campo: string,
  b: Bitacora
): number {
  if (v === undefined || v === null) return defecto;
  const n = numeroDeJson(v);
  if (n === null) {
    b.anotar(`«${campo}» no se pudo leer y quedó en ${defecto}`);
    return defecto;
  }
  const a = acotar(n, rango);
  if (a !== n) b.anotar(`${nombreCampo(campo)} estaba fuera de rango (${n}) y quedó en ${a}`);
  return a;
}

function buscarEnCatalogo<T extends { id: string; nombre: string }>(
  catalogo: readonly T[],
  insumoId: unknown,
  nombre: unknown
): T | undefined {
  if (typeof insumoId === "string") {
    const porId = catalogo.find((c) => c.id === insumoId);
    if (porId) return porId;
  }
  if (typeof nombre === "string" && nombre.trim().length >= 3) {
    const n = nombre.trim().toLowerCase();
    return catalogo.find((c) => {
      const completo = c.nombre.toLowerCase();
      return empiezaPorPalabras(completo, n) || empiezaPorPalabras(n, completo);
    });
  }
  return undefined;
}

/** `corto` es el comienzo de `largo` en palabras completas: «Malt» no lo es de «Maltodextrina». */
export function empiezaPorPalabras(largo: string, corto: string): boolean {
  return largo.startsWith(corto) && !/^[\p{L}\p{M}\p{N}]/u.test(largo.slice(corto.length));
}

function normalizarFermentable(x: unknown, i: number, b: Bitacora, ids: Set<string>): ItemFermentableReceta | null {
  if (!esObjeto(x)) {
    b.anotar(`se quitó una malta ilegible (fila ${i + 1})`);
    return null;
  }
  const kg = numeroDeJson(x.kg);
  if (kg === null || kg < 0) {
    b.anotar(`se quitó «${texto(x.nombre, `malta ${i + 1}`)}»: sin kilos legibles`);
    return null;
  }
  const cat = buscarEnCatalogo(CATALOGO_FERMENTABLES, x.insumoId, x.nombre);
  const nombre = texto(x.nombre, cat?.nombre ?? `Malta ${i + 1}`);
  const sub = new Bitacora(`${b.nombre} · ${nombre}`);
  const ppgDefecto = cat?.ppg ?? 36;
  const lovDefecto = cat?.lovibond ?? 3;
  if (x.ppg === undefined) sub.anotar(`sin PPG, se usó ${ppgDefecto}`);
  if (x.lovibond === undefined) sub.anotar(`sin color, se usó ${lovDefecto} °L`);
  // El precio, solo de la ficha que es de verdad: por id o por el nombre entero. Un nombre que solo
  // empieza igual («Azúcar») tomaría el precio de otra sin avisar.
  const igual = (t: string) => t.trim().toLowerCase();
  const delPrecio = CATALOGO_FERMENTABLES.find((c) => c.id === x.insumoId) ?? CATALOGO_FERMENTABLES.find(
    (c) => typeof x.nombre === "string" && igual(c.nombre) === igual(x.nombre));
  if (!delPrecio && (x.costoKgCop === undefined || x.costoKgCop === null)) sub.anotar("sin precio, quedó en 0");
  let id = typeof x.id === "string" && x.id ? x.id : `ferm-${i + 1}`;
  if (esIdPeligroso(id)) {
    sub.anotar(`el id «${id}» no es seguro y se cambió`);
    id = `ferm-${id}`;
  }
  while (ids.has(id)) id = `${id}-b`;
  ids.add(id);
  const item: ItemFermentableReceta = {
    ...x,
    id,
    insumoId: typeof x.insumoId === "string" ? x.insumoId : (cat?.id ?? ""),
    nombre,
    categoria: CATEGORIAS.includes(x.categoria as CategoriaFermentable)
      ? (x.categoria as CategoriaFermentable)
      : (cat?.categoria ?? "base"),
    kg: acotar(kg, [0, 2000]),
    ppg: numeroCampo(x.ppg, [0, 46], ppgDefecto, "PPG", sub),
    lovibond: numeroCampo(x.lovibond, [0, 700], lovDefecto, "color", sub),
    costoKgCop: numeroCampo(x.costoKgCop, [0, 500_000], delPrecio?.costoKgCop ?? 0, "precio", sub),
  };
  b.avisos.push(...sub.avisos);
  return item;
}

function normalizarLupulo(
  x: unknown,
  i: number,
  b: Bitacora,
  ids: Set<string>,
  tiempoHervor: number,
  renombrados: Map<string, string>
): ItemLupuloReceta | null {
  if (!esObjeto(x)) {
    b.anotar(`se quitó un lúpulo ilegible (fila ${i + 1})`);
    return null;
  }
  const gramos = numeroDeJson(x.gramos);
  if (gramos === null || gramos < 0) {
    b.anotar(`se quitó «${texto(x.nombre, `lúpulo ${i + 1}`)}»: sin gramos legibles`);
    return null;
  }
  const cat = buscarEnCatalogo(CATALOGO_LUPULOS, x.insumoId, x.nombre);
  const nombre = texto(x.nombre, cat?.nombre ?? `Lúpulo ${i + 1}`);
  const sub = new Bitacora(`${b.nombre} · ${nombre}`);
  const alfaDefecto = cat?.alfaAcidos ?? 8;
  if (x.alfaAcidos === undefined) sub.anotar(`sin % alfa, se usó ${alfaDefecto}`);
  const uso: UsoLupulo = USOS.includes(x.uso as UsoLupulo) ? (x.uso as UsoLupulo) : "hervor";
  if (x.uso !== undefined && x.uso !== uso) sub.anotar(`uso desconocido, quedó en hervor`);
  let id = typeof x.id === "string" && x.id ? x.id : `lup-${i + 1}`;
  const idOriginal = id;
  if (esIdPeligroso(id)) {
    sub.anotar(`el id «${id}» no es seguro y se cambió`);
    id = `lup-${id}`;
  }
  while (ids.has(id)) id = `${id}-b`;
  ids.add(id);
  if (id !== idOriginal && esIdPeligroso(idOriginal)) renombrados.set(idOriginal, id);
  const item: ItemLupuloReceta = {
    ...x,
    id,
    insumoId: typeof x.insumoId === "string" ? x.insumoId : (cat?.id ?? ""),
    nombre,
    gramos: acotar(gramos, [0, 50_000]),
    alfaAcidos: numeroCampo(x.alfaAcidos, [0, 25], alfaDefecto, "% alfa", sub),
    minutos: numeroCampo(x.minutos, [0, 180], uso === "hervor" ? tiempoHervor : 0, "minutos", sub),
    uso,
    costoKgCop: numeroCampo(x.costoKgCop, [0, 2_000_000], cat?.costoKgCop ?? 0, "precio", sub),
  };
  b.avisos.push(...sub.avisos);
  return item;
}

const UNIDADES_ADICION: readonly UnidadAdicion[] = ["g", "ml", "unidad"];

/** Otras adiciones del hervor: se quitan las que no tienen nombre; lo demás vuelve a su defecto. */
function normalizarAdiciones(x: unknown, b: Bitacora): AdicionHervor[] {
  if (!Array.isArray(x)) {
    b.anotar("la lista de otras adiciones no se pudo leer");
    return [];
  }
  const ids = new Set<string>();
  const salida: AdicionHervor[] = [];
  x.forEach((a, i) => {
    if (!esObjeto(a)) return;
    const nombre = typeof a.nombre === "string" ? a.nombre.trim() : "";
    if (!nombre) return;
    let id = typeof a.id === "string" && a.id && !esIdPeligroso(a.id) ? a.id : `adic-${i + 1}`;
    while (ids.has(id)) id = `${id}-b`;
    ids.add(id);
    const cantidad = numeroDeJson(a.cantidad);
    const minutos = numeroDeJson(a.minutos);
    salida.push({
      id,
      nombre: nombre.slice(0, 80),
      cantidad: cantidad === null ? 0 : acotar(cantidad, [0, 100_000]),
      unidad: UNIDADES_ADICION.includes(a.unidad as UnidadAdicion) ? (a.unidad as UnidadAdicion) : "g",
      minutos: minutos === null ? 15 : acotar(Math.round(minutos), [0, 180]),
    });
  });
  return salida;
}

/* ───────── Esquema 3: ingredientes libres y cultivos adicionales ───────── */

/** Recorta por caracteres, no por unidades UTF-16: un emoji no queda partido. */
const recortado = (v: unknown, limite: number) =>
  typeof v === "string" ? Array.from(v.trim()).slice(0, limite).join("").trimEnd() : "";
const referencia = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

function idUnico(v: unknown, defecto: string, ids: Set<string>): string {
  let id = typeof v === "string" && v && !esIdPeligroso(v) ? v : defecto;
  while (ids.has(id)) id = `${id}-b`;
  ids.add(id);
  return id;
}

/** Dato opcional: si no vale, queda sin dato (null) y se avisa. No se ajusta ni se inventa. */
function datoOpcional(v: unknown, vale: (n: number) => boolean, aviso: string, b: Bitacora): number | null {
  if (v === null || v === undefined) return null;
  const n = numeroDeJson(v);
  if (n !== null && vale(n)) return n;
  b.anotar(aviso);
  return null;
}

/**
 * Lo que comparten las dos listas. Sin nombre, cantidad, unidad o etapa válidos la línea se descarta
 * con un aviso que la nombra: nunca se le pone un valor por defecto.
 */
function lineaD21(l: Objeto, fila: number, b: Bitacora) {
  const nombre = recortado(l.nombre, LIMITES_TEXTO.nombreInsumo);
  if (!nombre) {
    b.anotar(`se quitó un ingrediente sin nombre (fila ${fila})`);
    return null;
  }
  const cantidad = numeroDeJson(l.cantidad);
  const falta = cantidad === null || cantidad <= 0 ? "una cantidad válida"
    : !UNIDADES_LINEA.includes(l.unidad as UnidadLinea) ? "una unidad válida"
    : !ETAPAS_INSUMO.includes(l.etapa as EtapaInsumo) ? "una etapa válida"
    : null;
  if (falta) {
    b.anotar(`se quitó «${nombre}»: sin ${falta}`);
    return null;
  }
  return {
    nombre,
    cantidad: cantidad as number,
    unidad: l.unidad as UnidadLinea,
    etapa: l.etapa as EtapaInsumo,
    diaRelativo: datoOpcional(l.diaRelativo, (n) => Number.isInteger(n) && n >= 0 && n <= DIA_RELATIVO_MAX,
      `«${nombre}» quedó sin día: el que traía no vale`, b),
  };
}

function normalizarListaD21<T>(x: unknown, lista: string, b: Bitacora, una: (l: Objeto, fila: number) => T | null): T[] {
  if (!Array.isArray(x)) {
    b.anotar(`la lista de ${lista} no se pudo leer`);
    return [];
  }
  return x.flatMap((l, i) => {
    if (!esObjeto(l)) {
      b.anotar(`se quitó una línea ilegible de ${lista} (fila ${i + 1})`);
      return [];
    }
    const linea = una(l, i + 1);
    return linea ? [linea] : [];
  });
}

function normalizarLibres(x: unknown, b: Bitacora): IngredienteLibreReceta[] {
  const ids = new Set<string>();
  return normalizarListaD21(x, "ingredientes libres", b, (l, fila) => {
    const comun = lineaD21(l, fila, b);
    if (!comun) return null;
    return {
      id: idUnico(l.id, `libre-${fila}`, ids),
      insumoPropioLocalId: referencia(l.insumoPropioLocalId),
      ...comun,
      nota: recortado(l.nota, LIMITES_TEXTO.nota) || null,
    };
  });
}

function normalizarCultivos(x: unknown, b: Bitacora): CultivoAdicionalReceta[] {
  const ids = new Set<string>();
  return normalizarListaD21(x, "cultivos adicionales", b, (l, fila) => {
    const comun = lineaD21(l, fila, b);
    if (!comun) return null;
    const tipo = l.tipo as CultivoTipo;
    const papel = l.papel as CultivoPapel;
    if (!CULTIVO_TIPOS.includes(tipo) || !CULTIVO_PAPELES.includes(papel)) {
      b.anotar(`se quitó «${comun.nombre}»: sin ${CULTIVO_TIPOS.includes(tipo) ? "un papel válido" : "un tipo válido"}`);
      return null;
    }
    return {
      id: idUnico(l.id, `cultivo-${fila}`, ids),
      insumoCatalogoId: referencia(l.insumoCatalogoId),
      insumoPropioLocalId: referencia(l.insumoPropioLocalId),
      tipo,
      papel,
      ...comun,
      atenuacionPct: datoOpcional(l.atenuacionPct, (n) => n >= 0 && n <= 100,
        `«${comun.nombre}» quedó sin atenuación: la que traía no vale`, b),
    };
  });
}

function normalizarAgua(x: unknown, b: Bitacora): PerfilIonicoAgua | null {
  if (!esObjeto(x)) return null;
  const agua: PerfilIonicoAgua = {
    ...(x as object),
    id: texto(x.id, "propia"),
    nombre: texto(x.nombre, "Mi reporte de agua"),
    descripcion: texto(x.descripcion, ""),
    ca: 0,
    mg: 0,
    na: 0,
    so4: 0,
    cl: 0,
    hco3: 0,
    phBase: numeroCampo(x.phBase, [3, 11], 7.2, "pH del agua", b),
  } as PerfilIonicoAgua;
  for (const ion of IONES) agua[ion] = numeroCampo(x[ion], [0, 1500], 0, ion, b);
  return agua;
}

function normalizarLevaduraPropia(x: unknown, b: Bitacora): LevaduraPropia {
  if (!esObjeto(x)) return { ...LEVADURA_PROPIA_DEFECTO };
  const nombre = texto(x.nombre, "").trim().slice(0, 80) || "Levadura propia";
  const familia: FamiliaLevaduraPropia = (["ale", "lager", "kveik"] as const).includes(
    x.familia as FamiliaLevaduraPropia
  )
    ? (x.familia as FamiliaLevaduraPropia)
    : "ale";
  const [defMin, defMax] = RANGO_TEMP_FAMILIA_LEVADURA[familia];
  const atenuacionPct = Math.round(numeroCampo(x.atenuacionPct, [50, 95], 75, "atenuación de la levadura", b));
  const tempMinC = numeroCampo(x.tempMinC, [0, 42], defMin, "temperatura mínima de levadura", b);
  const tempMaxC = Math.max(
    tempMinC,
    numeroCampo(x.tempMaxC, [0, 45], defMax, "temperatura máxima de levadura", b)
  );
  return { nombre, familia, atenuacionPct, tempMinC, tempMaxC };
}

function normalizarPlanta(x: unknown, b: Bitacora): Partial<AjustesPlanta> | undefined {
  if (x === undefined || x === null) return undefined;
  if (!esObjeto(x)) {
    b.anotar("los ajustes de planta no se pudieron leer y volvieron a los de fábrica");
    return undefined;
  }
  const p: Objeto = { ...x };
  for (const [campo, rango] of Object.entries(RANGOS_PLANTA)) {
    if (p[campo] === undefined) continue;
    const n = numeroDeJson(p[campo]);
    if (n === null) {
      b.anotar(`«${campo}» no se pudo leer`);
      delete p[campo];
      continue;
    }
    let a = acotar(n, rango);
    if (ENTEROS_PLANTA.has(campo)) a = Math.round(a);
    if (a !== n) b.anotar(`${nombreCampo(campo)} estaba fuera de rango (${n}) y quedó en ${a}`);
    p[campo] = a;
  }
  for (const [campo, rango] of Object.entries(RANGOS_PLANTA_ANULABLES)) {
    if (p[campo] === undefined || p[campo] === null) continue;
    const n = numeroDeJson(p[campo]);
    if (n === null) {
      b.anotar(`«${campo}» no se pudo leer`);
      p[campo] = null;
      continue;
    }
    let a = acotar(n, rango);
    if (ENTEROS_PLANTA_ANULABLES.has(campo)) a = Math.round(a);
    if (a !== n) b.anotar(`${nombreCampo(campo)} estaba fuera de rango (${n}) y quedó en ${a}`);
    p[campo] = a;
  }
  for (const [campo, opciones] of Object.entries(OPCIONES_PLANTA)) {
    if (p[campo] === undefined) continue;
    if (typeof p[campo] !== "string" || !opciones.includes(p[campo])) {
      b.anotar(`«${campo}» tenía un valor desconocido y volvió al de fábrica`);
      delete p[campo];
    }
  }
  for (const campo of ["perfilOrigenId", "perfilObjetivoId"]) {
    if (p[campo] !== undefined && p[campo] !== null && typeof p[campo] !== "string") delete p[campo];
  }
  if (p.acidoId !== undefined && typeof p.acidoId !== "string") delete p.acidoId;
  if (p.sales !== undefined && p.sales !== null) {
    if (!esObjeto(p.sales)) p.sales = null;
    else {
      const s: Objeto = {};
      for (const [k, v] of Object.entries(p.sales)) {
        if (esIdPeligroso(k)) continue;
        const n = numeroDeJson(v);
        s[k] = n === null ? 0 : acotar(n, [0, 5000]);
      }
      p.sales = s;
    }
  }
  if (p.aguaPropia !== undefined && p.aguaPropia !== null) p.aguaPropia = normalizarAgua(p.aguaPropia, b);
  return p as Partial<AjustesPlanta>;
}

export interface ResultadoNormalizacion {
  /** null si la receta no tenía arreglo (no es un objeto o no tiene ni una malta legible). */
  receta: RecetaCervecera | null;
  /** Lo que se reparó o descartó, en frases cortas para mostrar. */
  avisos: string[];
}

/**
 * Revisa una receta campo por campo. Conserva los campos que no conoce (pueden venir de una
 * versión más nueva) pero garantiza que todos los que usan los cálculos tengan tipo y rango válidos.
 */
export function normalizarReceta(
  entrada: unknown,
  base: RecetaCervecera = RECETAS_EJEMPLO[0]
): ResultadoNormalizacion {
  if (!esObjeto(entrada)) return { receta: null, avisos: ["Un elemento guardado no es una receta."] };
  const x = sanearJson(entrada) as Objeto;
  const nombre = typeof x.nombre === "string" && x.nombre.trim() ? x.nombre : "Receta sin nombre";
  const b = new Bitacora(`«${nombre}»`);

  if (!Array.isArray(x.fermentables)) {
    return { receta: null, avisos: [`«${nombre}» no tiene lista de maltas: se descartó.`] };
  }
  const idsF = new Set<string>();
  const fermentables = x.fermentables
    .map((f, i) => normalizarFermentable(f, i, b, idsF))
    .filter((f): f is ItemFermentableReceta => f !== null);
  // Una receta sin maltas es válida (se está armando desde cero). Solo se descarta si traía
  // maltas y ninguna se pudo leer: eso es un dato dañado, no una receta en blanco.
  if (fermentables.length === 0 && x.fermentables.length > 0) {
    return { receta: null, avisos: [...b.avisos, `«${nombre}» no tiene ni una malta legible: se descartó.`] };
  }

  const num: Partial<Record<keyof typeof RANGOS_RECETA, number>> = {};
  for (const [campo, rango] of Object.entries(RANGOS_RECETA) as [keyof typeof RANGOS_RECETA, readonly [number, number]][]) {
    num[campo] = numeroCampo(x[campo], rango, base[campo], campo, b);
  }
  const tiempoHervorMin = num.tiempoHervorMin ?? base.tiempoHervorMin;

  const idsL = new Set<string>();
  const lupulosRenombrados = new Map<string, string>();
  if (x.lupulos !== undefined && !Array.isArray(x.lupulos)) b.anotar("la lista de lúpulos no se pudo leer");
  const lupulos = (Array.isArray(x.lupulos) ? x.lupulos : [])
    .map((l, i) => normalizarLupulo(l, i, b, idsL, tiempoHervorMin, lupulosRenombrados))
    .filter((l): l is ItemLupuloReceta => l !== null);

  const estilo = ESTILOS_BJCP.find((e) => e.id === x.estiloId);
  const estiloId = estilo?.id ?? base.estiloId;
  if (x.estiloId !== undefined && !estilo) b.anotar("estilo desconocido, quedó el de la receta base");

  const zonaId: IdZonaColombia = ZONAS_COLOMBIA.some((z) => z.id === x.zonaId) || x.zonaId === "manual"
    ? (x.zonaId as IdZonaColombia)
    : base.zonaId;
  const equipoMacerador: TipoEquipoMacerador = EQUIPOS.includes(x.equipoMacerador as TipoEquipoMacerador)
    ? (x.equipoMacerador as TipoEquipoMacerador)
    : base.equipoMacerador;
  const levaduraId =
    x.levaduraId === ID_LEVADURA_PROPIA || CATALOGO_LEVADURAS.some((l) => l.id === x.levaduraId)
      ? (x.levaduraId as string)
      : base.levaduraId;
  if (x.levaduraId !== undefined && levaduraId !== x.levaduraId) b.anotar("levadura desconocida, quedó la de la receta base");
  const formaVasoOverride: FormaVaso | "auto" =
    x.formaVasoOverride === "auto" || FORMAS_VASO.includes(x.formaVasoOverride as FormaVaso)
      ? (x.formaVasoOverride as FormaVaso | "auto")
      : "auto";

  let tempGranoPersonalizadaC: number | null = null;
  if (x.tempGranoPersonalizadaC !== null && x.tempGranoPersonalizadaC !== undefined) {
    const n = numeroDeJson(x.tempGranoPersonalizadaC);
    tempGranoPersonalizadaC = n === null ? null : acotar(n, [2, 40]);
  }
  let tempWhirlpoolC: number | undefined;
  if (x.tempWhirlpoolC !== undefined && x.tempWhirlpoolC !== null) {
    const n = numeroDeJson(x.tempWhirlpoolC);
    tempWhirlpoolC = n === null ? undefined : acotar(n, [60, 100]);
  }
  let compensacionAltitud: Record<string, number> | null = null;
  if (esObjeto(x.compensacionAltitud)) {
    compensacionAltitud = {};
    for (const [k, v] of Object.entries(x.compensacionAltitud)) {
      const n = numeroDeJson(v);
      // Las claves son ids de lúpulo: si el id se cambió por peligroso, la clave lo sigue
      const clave = esIdPeligroso(k) ? lupulosRenombrados.get(k) : k;
      if (clave !== undefined && n !== null && n >= 0) compensacionAltitud[clave] = n;
    }
  }

  const receta: RecetaCervecera = {
    ...(x as object),
    ...(num as Pick<RecetaCervecera, keyof typeof RANGOS_RECETA>),
    id: typeof x.id === "string" && x.id ? x.id : `lote-${nombre.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    nombre,
    subtitulo: subtituloVigente(texto(x.subtitulo, "")),
    estiloId,
    estiloNombre: typeof x.estiloNombre === "string" ? x.estiloNombre : (estilo?.nombre ?? base.estiloNombre),
    zonaId,
    equipoMacerador,
    tempGranoPersonalizadaC,
    fermentables,
    lupulos,
    levaduraId,
    formaVasoOverride,
    notasCervecero: texto(x.notasCervecero, ""),
    actualizadaEn: texto(x.actualizadaEn, ""),
    compensacionAltitud,
    planta: normalizarPlanta(x.planta, b),
    esquema: VERSION_ESQUEMA_RECETA,
  } as RecetaCervecera;
  if (tempWhirlpoolC === undefined) delete receta.tempWhirlpoolC;
  else receta.tempWhirlpoolC = tempWhirlpoolC;
  if (receta.planta === undefined) delete receta.planta;
  if (levaduraId === ID_LEVADURA_PROPIA || esObjeto(x.levaduraPropia)) {
    receta.levaduraPropia = normalizarLevaduraPropia(x.levaduraPropia, b);
  } else {
    delete receta.levaduraPropia;
  }

  // Campos opcionales más nuevos: si vienen con un tipo equivocado se quitan (vuelven al defecto).
  const r = receta as unknown as Objeto;
  for (const [campo, rango] of Object.entries(RANGOS_OPCIONALES)) {
    if (r[campo] === undefined) continue;
    const n = numeroDeJson(r[campo]);
    if (n === null) {
      b.anotar(`«${campo}» no se pudo leer`);
      delete r[campo];
      continue;
    }
    let a = acotar(n, rango);
    if (ENTEROS_PLANTA_ANULABLES.has(campo)) a = Math.round(a);
    if (a !== n) b.anotar(`${nombreCampo(campo)} estaba fuera de rango (${n}) y quedó en ${a}`);
    r[campo] = a;
  }
  if (r.modoMacerado !== undefined && r.modoMacerado !== "lavado" && r.modoMacerado !== "sin-lavado") delete r.modoMacerado;
  if (r.maceradorPrecalentado !== undefined && typeof r.maceradorPrecalentado !== "boolean") delete r.maceradorPrecalentado;
  if (r.midePh !== undefined && typeof r.midePh !== "boolean") delete r.midePh;
  if (r.adicionesHervor !== undefined) {
    r.adicionesHervor = normalizarAdiciones(r.adicionesHervor, b);
  }
  if (r.ingredientesLibres !== undefined) r.ingredientesLibres = normalizarLibres(r.ingredientesLibres, b);
  if (r.cultivosAdicionales !== undefined) r.cultivosAdicionales = normalizarCultivos(r.cultivosAdicionales, b);
  if (r.cultivoPrimarioTipo !== undefined && !CULTIVO_TIPOS.includes(r.cultivoPrimarioTipo as CultivoTipo)) {
    if (r.cultivoPrimarioTipo !== null) b.anotar("tipo de cultivo principal desconocido, se quitó");
    delete r.cultivoPrimarioTipo;
  }
  if (r.estiloPropioNombre !== undefined) {
    const propio = recortado(r.estiloPropioNombre, LIMITES_TEXTO.estiloPropioNombre);
    if (!propio && r.estiloPropioNombre !== null && typeof r.estiloPropioNombre !== "string") {
      b.anotar("el nombre del estilo propio no se pudo leer");
    }
    if (propio) r.estiloPropioNombre = propio;
    else delete r.estiloPropioNombre;
  }
  if (r.correccionesLote !== undefined) {
    r.correccionesLote = Array.isArray(r.correccionesLote)
      ? r.correccionesLote.filter((c) => esObjeto(c) && typeof c.texto === "string")
      : [];
  }
  return { receta, avisos: b.avisos };
}

export interface ResultadoLista {
  recetas: RecetaCervecera[];
  /** Elementos que no se pudieron reparar, tal cual venían (para guardarlos aparte, no perderlos). */
  descartadas: unknown[];
  /** Cuántas recetas necesitaron alguna reparación. */
  reparadas: number;
  avisos: string[];
  /** Para cada receta, su posición en la lista original (y si conservó su id). */
  origen: { indice: number; mismoId: boolean }[];
}

/** Normaliza una lista guardada. Garantiza ids únicos (el selector y el hervor dependen de eso). */
export function normalizarListaRecetas(x: unknown): ResultadoLista {
  const lista = Array.isArray(x) ? x : esObjeto(x) && Array.isArray(x.recetas) ? x.recetas : null;
  if (!lista) return { recetas: [], descartadas: x === null || x === undefined ? [] : [x], reparadas: 0, avisos: [], origen: [] };
  const recetas: RecetaCervecera[] = [];
  const descartadas: unknown[] = [];
  const avisos: string[] = [];
  const ids = new Set<string>();
  const origen: { indice: number; mismoId: boolean }[] = [];
  let reparadas = 0;
  for (const [indice, elemento] of lista.entries()) {
    const r = normalizarReceta(elemento);
    avisos.push(...r.avisos);
    if (!r.receta) {
      descartadas.push(elemento);
      continue;
    }
    if (r.avisos.length > 0) reparadas++;
    let id = r.receta.id;
    while (ids.has(id)) id = `${id}-2`;
    ids.add(id);
    recetas.push(id === r.receta.id ? r.receta : { ...r.receta, id });
    origen.push({ indice, mismoId: esObjeto(elemento) && elemento.id === id });
  }
  return { recetas, descartadas, reparadas, avisos, origen };
}

export interface ResultadoImportacion {
  recetas: RecetaCervecera[];
  avisos: string[];
  /** Mensaje para el usuario si no se importó nada. */
  error: string | null;
  /** Versión del formato del archivo (null si no la declara). */
  versionArchivo: number | null;
}

/**
 * Interpreta un archivo importado: una receta suelta, una exportación de una receta
 * ({ formato, receta }) o un respaldo de varias ({ formato, recetas }).
 * Revisa que el formato sea de esta app y avisa si viene de una versión más nueva.
 */
export function interpretarArchivoImportado(datos: unknown): ResultadoImportacion {
  const vacio = (error: string): ResultadoImportacion => ({ recetas: [], avisos: [], error, versionArchivo: null });
  if (!esObjeto(datos) && !Array.isArray(datos)) return vacio("Ese archivo no es una receta exportada desde Bitácora de Olla.");
  const avisos: string[] = [];
  let versionArchivo: number | null = null;
  if (esObjeto(datos) && datos.formato !== undefined) {
    const m = typeof datos.formato === "string" ? /^TapHaus-Bitacora-de-Olla-v(\d+)$/.exec(datos.formato) : null;
    if (!m) return vacio("Ese archivo es de otra aplicación: no es una receta de Bitácora de Olla.");
    versionArchivo = Number(m[1]);
    if (versionArchivo > VERSION_ESQUEMA_RECETA) {
      avisos.push("El archivo es de una versión más nueva de la app: puede faltar información.");
    }
  }
  const candidatas: unknown[] = Array.isArray(datos)
    ? datos
    : Array.isArray(datos.recetas)
      ? datos.recetas
      : ["receta" in datos ? datos.receta : datos];
  const { recetas, descartadas, avisos: avisosLista } = normalizarListaRecetas(candidatas);
  avisos.push(...avisosLista);
  if (recetas.length === 0) {
    return { recetas: [], avisos, error: "Ese archivo no tiene ninguna receta que se pueda leer.", versionArchivo };
  }
  if (descartadas.length > 0) avisos.push(`${descartadas.length} receta(s) del archivo no se pudieron leer.`);
  return { recetas, avisos, error: null, versionArchivo };
}

/** JSON con las claves ordenadas a todo nivel: dos recetas iguales dan el mismo texto. */
function canonico(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonico).join(",")}]`;
  if (esObjeto(x)) {
    return `{${Object.keys(x)
      .filter((k) => x[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(x[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(x) ?? "null";
}

/** Compara dos recetas ignorando id, fecha y versión del esquema (para saber si un ejemplo se editó). */
function mismaReceta(a: RecetaCervecera, b: RecetaCervecera): boolean {
  const limpio = (r: RecetaCervecera) => canonico({ ...r, id: undefined, actualizadaEn: undefined, esquema: undefined });
  return limpio(a) === limpio(b);
}

/**
 * «Reponer ejemplos» sin perder cambios: los ejemplos que falten se añaden; si el cervecero
 * editó un ejemplo, su versión se queda tal cual y el ejemplo original entra como receta nueva
 * con otro id. Si ya hay una copia sin cambios del ejemplo, no se duplica.
 */
export function reponerEjemplos(
  recetas: readonly RecetaCervecera[],
  ejemplos: readonly RecetaCervecera[],
  sufijoId: string
): { recetas: RecetaCervecera[]; anadidas: number } {
  const nuevas: RecetaCervecera[] = [];
  const ids = new Set(recetas.map((r) => r.id));
  for (const original of ejemplos) {
    const ej = normalizarReceta(original).receta ?? original;
    if (recetas.some((r) => mismaReceta(normalizarReceta(r).receta ?? r, ej))) continue;
    let id = ids.has(ej.id) ? `${ej.id}-${sufijoId}` : ej.id;
    while (ids.has(id)) id = `${id}-2`;
    ids.add(id);
    nuevas.push({ ...ej, id });
  }
  return { recetas: [...nuevas, ...recetas], anadidas: nuevas.length };
}

/**
 * Quita los ejemplos que siguen tal cual vinieron. Los que el cervecero editó se quedan
 * (son trabajo suyo) y se cuentan aparte para avisarle.
 */
export function quitarEjemplosSinCambios(
  recetas: readonly RecetaCervecera[],
  ejemplos: readonly RecetaCervecera[]
): { recetas: RecetaCervecera[]; quitadas: number; editados: number } {
  const originales = ejemplos.map((e) => normalizarReceta(e).receta ?? e);
  const idsEjemplo = new Set(ejemplos.map((e) => e.id));
  let quitadas = 0;
  let editados = 0;
  const quedan = recetas.filter((r) => {
    const n = normalizarReceta(r).receta ?? r;
    if (originales.some((e) => mismaReceta(n, e))) {
      quitadas++;
      return false;
    }
    if (idsEjemplo.has(r.id)) editados++;
    return true;
  });
  return { recetas: quedan, quitadas, editados };
}

/**
 * Nombre de archivo para exportar una receta: «pale-de-sabado-2026-11-22.json» (N11).
 * Sin tildes ni signos, para que sirva en cualquier sistema y en WhatsApp.
 */
export function nombreArchivoReceta(nombre: string, fecha: string): string {
  const base = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${base || "receta"}-${fecha}.json`;
}

/**
 * Recetas importadas cuyo nombre ya existe: se marcan «(importada)» (y «(importada 2)»… si hace
 * falta) para que no queden dos iguales en el selector (N11). Devuelve también los nombres cambiados.
 */
export function marcarNombresImportados(
  importadas: readonly RecetaCervecera[],
  existentes: readonly RecetaCervecera[]
): { recetas: RecetaCervecera[]; renombradas: string[] } {
  const clave = (n: string) => n.trim().toLowerCase();
  const usados = new Set(existentes.map((r) => clave(r.nombre)));
  const renombradas: string[] = [];
  const recetas = importadas.map((r) => {
    if (!usados.has(clave(r.nombre))) {
      usados.add(clave(r.nombre));
      return r;
    }
    let n = 1;
    let nombre = `${r.nombre} (importada)`;
    while (usados.has(clave(nombre))) nombre = `${r.nombre} (importada ${++n})`;
    usados.add(clave(nombre));
    renombradas.push(r.nombre);
    return { ...r, nombre };
  });
  return { recetas, renombradas };
}
