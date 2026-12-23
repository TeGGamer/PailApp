/**
 * Lo que decide la pantalla de baches (spec `ola2-7a-baches`), sin React: el contexto de cada escritura,
 * qué se pregunta antes de guardar y cómo se nombra un bache.
 */
import { asegurarSinCuenta, CambioDeCuenta, leerCerveceriaVisible } from "./almacen-cerveceria";
import {
  borrarBache, cambiarBache, leerBaches, mismaReceta, parecidos, registrarBache,
  type BacheLocal, type CambiosBache, type EntradaBache,
} from "./almacen-baches";
import type { ContextoLocal } from "./almacen-insumos-propios";
import { alcoholBallingHall } from "./brewing/calculos";
import { litrosFrios, type CoccionRegistrada } from "./brewing/eficiencia";
import { pedirPersistencia, type BaseLocal } from "./db/base-local";
import { CLAVE_SIN_CUENTA, ETAPAS_INSUMO, LIMITES_TEXTO, type EstadoBache, type EtapaInsumo } from "./db/tipos-bd";
import { litrosAMl } from "./db/unidades";
import type { CodigoMoneda } from "./regiones/monedas";

/**
 * Antes de cada escritura: la cervecería que se ve (creando la «sin cuenta» si no hay ninguna) con la
 * moneda de la región de ahora.
 */
export async function contextoLocal(base: BaseLocal, moneda: CodigoMoneda): Promise<ContextoLocal> {
  let visible = await leerCerveceriaVisible(base);
  if (!visible) {
    await asegurarSinCuenta(base, moneda);
    visible = await leerCerveceriaVisible(base);
  }
  // Con una activa que falta no se escribe en la «sin cuenta».
  if (!visible) throw new CambioDeCuenta();
  return { base, cerveceria: { ...visible, moneda } };
}

/** Los de la cervecería que se ve. Leer no crea nada. */
export async function leerBachesVisibles(base: BaseLocal): Promise<BacheLocal[]> {
  const cerveceria = await leerCerveceriaVisible(base);
  return cerveceria ? leerBaches({ base, cerveceria }) : [];
}

/**
 * La lista se vuelve a leer después de cada cambio. `deFuera`: llegó de la nube o cambió la cuenta; no hay
 * nada nuevo que subir.
 */
const oyentes = new Set<(deFuera: boolean) => void>();
export function alCambiarBaches(f: (deFuera: boolean) => void) {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}
export const avisarCambioBaches = (deFuera = false) => oyentes.forEach((f) => f(deFuera));

export interface Fallo {
  que: "error";
  motivo: string;
  /** La cuenta cambió en otra pestaña: hay que volver a cargar. */
  recargar: boolean;
}

export const comoFallo = (error: unknown): Fallo => ({
  que: "error", recargar: error instanceof CambioDeCuenta,
  motivo: error instanceof Error ? error.message : "No se pudo guardar.",
});

export const FRASE_DOS_COCCIONES = "Lote de 2 cocciones: los ingredientes guardados son los de una.";

export function conFraseDosCocciones(notas: string): string {
  if (notas.includes(FRASE_DOS_COCCIONES)) return notas;
  return notas.trim() ? `${notas.trimEnd()}\n${FRASE_DOS_COCCIONES}` : FRASE_DOS_COCCIONES;
}

/** El número de la nube si lo tiene; si no, el provisional («2026-#4»). */
export function nombreBache(b: Pick<BacheLocal, "numeroBache" | "anio" | "numeroProvisional">, conAnio = true): string {
  const [anio, numero] = b.numeroProvisional.split("-#");
  return `Bache #${b.numeroBache ?? numero}${conAnio ? ` de ${b.anio ?? anio}` : ""}`;
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «22 dic», sin pasar por la zona horaria. */
export function fechaCorta(fecha: string): string {
  const [, mes, dia] = fecha.split("-").map(Number);
  return MESES[mes - 1] ? `${dia} ${MESES[mes - 1]}` : fecha;
}

export const textoLitros = (ml: number) => `${(ml / 1000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} L`;

/** Lo medido al fermentador, que es lo que pasa al bache. */
export function textoMedido(coccion: CoccionRegistrada | undefined): string {
  const f = coccion?.fermentador;
  return f ? `OG ${f.densidad.toFixed(3)} · ${textoLitros(litrosAMl(litrosFrios(f)))} al fermentador` : "Sin mediciones";
}

/** «La cocción 1 de hoy ya es el Bache #4.» */
export function fraseYaHayUno(
  bache: BacheLocal, cocciones: CoccionRegistrada[], numero: (c: CoccionRegistrada) => number | null, hoy: string
): string {
  const dia = bache.fechaCoccion === hoy ? "de hoy" : `del ${fechaCorta(bache.fechaCoccion)}`;
  const coccion = cocciones.find((c) => c.id === bache.coccionLocalId);
  return coccion
    ? `La cocción ${numero(coccion) ?? 1} ${dia} ya es el ${nombreBache(bache, false)}.`
    : `El ${nombreBache(bache, false)} ya es de esta receta, ${dia}.`;
}

/** Las cocciones de la receta que todavía no son un bache, de cualquier fecha; la última, al final. */
export function coccionesSinBache(
  cocciones: CoccionRegistrada[], baches: BacheLocal[], recetaId: string
): CoccionRegistrada[] {
  const usadas = new Set(baches.filter((b) => !b.deletedAt).map((b) => b.coccionLocalId));
  return cocciones
    .filter((c) => c.recetaId === recetaId && !usadas.has(c.id))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.empezada ?? 0) - (b.empezada ?? 0));
}

/** La opción «Sin mediciones», junto a las cocciones: el bache de hoy aunque quede una vieja sin guardar. */
export const SIN_MEDICIONES = "sin-mediciones";

/** La que se eligió; sin elegir, la última. */
export const coccionElegida = (opciones: CoccionRegistrada[], id: string | null) =>
  id === SIN_MEDICIONES ? undefined : opciones.find((c) => c.id === id) ?? opciones.at(-1);

export interface Formulario {
  /** Uno por formulario abierto: dos toques o un reintento dejan un solo bache. */
  operacionId: string;
  receta: EntradaBache["receta"];
  metricas: EntradaBache["metricas"];
  coccion?: CoccionRegistrada;
  /** La de la cocción, si hay; si no, la que escribió la persona. */
  fecha: string;
  hoy?: string;
  notas: string;
  /** La clave de la que se veía al abrir el formulario: en otra cuenta no se guarda. */
  cerveceria?: string;
  /** Baches que la persona ya vio y confirmó que son otros. */
  vistos: readonly string[];
}

export type Resultado =
  | { que: "guardado"; bache: BacheLocal; primero: boolean }
  | { que: "ya_es"; bache: BacheLocal }
  | { que: "fermentador"; baches: BacheLocal[]; vistos: string[] }
  | { que: "parecidos"; candidatos: BacheLocal[]; vistos: string[] }
  | Fallo;

/** Para salir de la transacción sin escribir: todavía falta una respuesta. */
class Pregunta extends Error {
  constructor(readonly resultado: Resultado) {
    super("Falta una respuesta.");
  }
}

/** Lo que hay que preguntar antes de guardar, en el orden de la spec §1.6. */
function antesDeGuardar(baches: BacheLocal[], f: Formulario, fecha: string): Resultado | null {
  const vivos = baches.filter((b) => !b.deletedAt);
  const yaEs = f.coccion && vivos.find((b) => b.coccionLocalId === f.coccion!.id);
  if (yaEs) return { que: "ya_es", bache: yaEs };
  const datos = {
    fechaCoccion: fecha, recipeLocalId: f.receta.id, nombreReceta: f.receta.nombre,
    litrosPlanMl: litrosAMl(f.receta.volumenFinalLitros),
  };
  const sinVer = (lista: BacheLocal[]) => lista.filter((b) => !f.vistos.includes(b.localId));
  const conLos = (lista: BacheLocal[]) => [...new Set([...f.vistos, ...lista.map((b) => b.localId)])];
  // Por receta y fecha, aunque los litros no se parezcan.
  const delDia = vivos.filter((b) => b.fechaCoccion === fecha && mismaReceta(b, datos));
  // Van todos a la pantalla: solo así se puede dar cada uno por visto.
  if (sinVer(delDia).length) return { que: "fermentador", baches: ordenarBaches(delDia).reverse(), vistos: conLos(delDia) };
  const otros = parecidos(vivos, datos);
  if (sinVer(otros).length) return { que: "parecidos", candidatos: otros, vistos: conLos(otros) };
  return null;
}

export async function guardarBache(base: BaseLocal, moneda: CodigoMoneda, f: Formulario): Promise<Resultado> {
  try {
    const fecha = f.coccion?.fecha ?? f.fecha;
    if (!f.coccion && f.hoy && fecha > f.hoy) throw new Error("La fecha no puede ser futura.");
    let primero = false;
    const ctx = await contextoLocal(base, moneda);
    if (f.cerveceria !== undefined) exigirMismaCuenta(f.cerveceria, ctx);
    const bache = await registrarBache(ctx, {
      receta: f.receta, metricas: f.metricas, coccion: f.coccion, fechaCoccion: fecha, notasProceso: f.notas,
      confirmadoDistinto: f.vistos.length > 0,
      // Dentro de la transacción: otra pestaña no puede guardar entre la pregunta y la escritura.
      revisar(baches) {
        const pregunta = antesDeGuardar(baches, f, fecha);
        if (pregunta) throw new Pregunta(pregunta);
        primero = !baches.length;
      },
    }, f.operacionId);
    // Sin esperar la respuesta: algunos navegadores preguntan al usuario.
    if (primero) void pedirPersistencia();
    avisarCambioBaches();
    return { que: "guardado", bache, primero };
  } catch (error) {
    return error instanceof Pregunta ? error.resultado : comoFallo(error);
  }
}

/* ───────── Lista ───────── */

export const TEXTO_ESTADO: Record<EstadoBache, string> = {
  cocinando: "Cocinando", fermentando: "Fermentando", empacado: "Empacado", cerrado: "Cerrado",
};

const numeroDe = (b: BacheLocal) => b.numeroBache ?? Number(b.numeroProvisional.split("-#")[1]);

/** Del más nuevo al más viejo: fecha y después número. */
export const ordenarBaches = (baches: BacheLocal[]) =>
  [...baches].sort((a, b) => b.fechaCoccion.localeCompare(a.fechaCoccion) || numeroDe(b) - numeroDe(a));

/** Los años que hay, del más nuevo al más viejo. */
export const aniosDe = (baches: BacheLocal[]) =>
  [...new Set(baches.map((b) => b.fechaCoccion.slice(0, 4)))].sort().reverse();

const sinTildes = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function filtrarBaches(baches: BacheLocal[], anio: string, texto: string) {
  const busca = sinTildes(texto);
  return baches.filter((b) => b.fechaCoccion.startsWith(anio) && sinTildes(b.nombreReceta).includes(busca));
}

/* ───────── Detalle ───────── */

/** Los ocho datos que se pueden cambiar; litros como se escriben. */
export interface DatosDetalle {
  estado: EstadoBache;
  ogReal: number | null;
  fgReal: number | null;
  abvReal: number | null;
  litros: number | null;
  notasProceso: string;
  notasCata: string;
  trazasNota: string;
}

export const datosDe = (b: BacheLocal): DatosDetalle => ({
  estado: b.estado, ogReal: b.ogReal, fgReal: b.fgReal, abvReal: b.abvReal,
  litros: b.litrosFermentadorRealesMl === null ? null : b.litrosFermentadorRealesMl / 1000,
  notasProceso: b.notasProceso, notasCata: b.notasCata, trazasNota: b.trazasNota ?? "",
});

export type Densidades = Pick<DatosDetalle, "ogReal" | "fgReal">;

const mismasDensidades = (a: Densidades, b: Densidades) => a.ogReal === b.ogReal && a.fgReal === b.fgReal;

const abvDe = (ogReal: number, fgReal: number) => Number(alcoholBallingHall(ogReal, fgReal).abv.toFixed(2));

/** Decimales que muestra cada campo: redondear a ellos al salir de un campo no es cambiarlo. */
export const DECIMALES = { ogReal: 3, fgReal: 3, abvReal: 2, litros: 3 } as const;

/** Los datos que la persona cambió. */
function cambiados(original: DatosDetalle, actual: DatosDetalle) {
  return (Object.keys(original) as (keyof DatosDetalle)[]).filter((k) =>
    k === "ogReal" || k === "fgReal" || k === "abvReal" || k === "litros"
      ? actual[k]?.toFixed(DECIMALES[k]) !== original[k]?.toFixed(DECIMALES[k])
      : actual[k] !== original[k]);
}

/** Solo lo que la persona cambió, listo para `cambiarBache`. */
export function cambiosDe(original: DatosDetalle, actual: DatosDetalle): CambiosBache {
  const cambios: Record<string, unknown> = {};
  for (const k of cambiados(original, actual)) {
    if (k === "litros") cambios.litrosFermentadorRealesMl = actual.litros === null ? null : litrosAMl(actual.litros);
    else cambios[k] = actual[k];
  }
  return cambios as CambiosBache;
}

export const editable = (estado: EstadoBache) => estado === "cocinando" || estado === "fermentando";

/** El detalle abierto. */
export interface Borrador {
  localId: string;
  /** La clave de su cervecería. Dos cuentas pueden tener el mismo `localId` (una copia restaurada). */
  breweryId: string;
  /** Como estaba al abrirlo o la última vez que se leyó. */
  original: DatosDetalle;
  datos: DatosDetalle;
  /** El del próximo guardado; tras guardar se estrena otro. */
  operacionId: string;
  /** El ABV que hay lo escribió la persona: no se recalcula solo. */
  abvAMano: boolean;
}

export const abrirBorrador = (b: BacheLocal, operacionId: string): Borrador =>
  ({ localId: b.localId, breweryId: b.breweryId, original: datosDe(b), datos: datosDe(b), operacionId, abvAMano: false });

/** Lo «sin cuenta» puede pasar a la cuenta que entra; lo de una cuenta no pasa a otra. */
const deLaMisma = (antes: string, ahora: string) => antes === CLAVE_SIN_CUENTA || antes === ahora;

function exigirMismaCuenta(antes: string, ctx: ContextoLocal) {
  if (!deLaMisma(antes, ctx.cerveceria.id || ctx.cerveceria.localId)) throw new CambioDeCuenta();
}

/** El bache del detalle abierto, si todavía se ve. */
export const bacheDe = (br: Borrador, baches: BacheLocal[]): BacheLocal | undefined =>
  baches.find((b) => b.localId === br.localId && deLaMisma(br.breweryId, b.breweryId));

/** Lo que se escribe en un campo. */
export const escribirDato = (br: Borrador, cambio: Partial<DatosDetalle>): Borrador =>
  ({ ...br, datos: { ...br.datos, ...cambio }, abvAMano: br.abvAMano || "abvReal" in cambio });

/**
 * Al salir de OG o FG: si cambiaron desde que se entró y están las dos, se recalcula el ABV. No con cada
 * tecla: a medio escribir son otros números.
 */
export function salirDeDensidad(br: Borrador, alEntrar: Densidades): Borrador {
  const { ogReal, fgReal } = br.datos;
  if (mismasDensidades(br.datos, alEntrar) || ogReal === null || fgReal === null) return br;
  return { ...br, datos: { ...br.datos, abvReal: abvDe(ogReal, fgReal) }, abvAMano: false };
}

export const sinGuardar = (br: Borrador | null) => !!br && cambiados(br.original, br.datos).length > 0;

/** Deja la frase de las dos cocciones al final de las notas, sin guardar. */
export const anotarDosCocciones = (br: Borrador): Borrador => editable(br.original.estado)
  ? { ...br, datos: { ...br.datos, notasProceso: conFraseDosCocciones(br.datos.notasProceso) } } : br;

/** Al volver a leer: lo que no se ha tocado se pone al día; lo escrito no se pisa. */
export function rebasar(br: Borrador | null, baches: BacheLocal[]): Borrador | null {
  if (!br) return null;
  const bache = bacheDe(br, baches);
  // Ya no está: sin nada escrito se cierra; con algo, se queda a la vista.
  if (!bache) return sinGuardar(br) ? br : null;
  const fresco = datosDe(bache);
  const suyos = Object.fromEntries(cambiados(br.original, br.datos).map((k) => [k, br.datos[k]]));
  const datos: DatosDetalle = { ...fresco, ...suyos };
  // Llegó otra OG o FG: el ABV que no se puso a mano es el de la pareja que queda.
  if (!br.abvAMano && !mismasDensidades(datos, br.datos)) {
    if (mismasDensidades(datos, fresco)) datos.abvReal = fresco.abvReal;
    else if (datos.ogReal !== null && datos.fgReal !== null) datos.abvReal = abvDe(datos.ogReal, datos.fgReal);
  }
  return { ...br, breweryId: bache.breweryId, original: fresco, datos };
}

/**
 * Tras guardar `enviado`: se estrena el id de operación y lo escrito mientras guardaba sigue sin guardar.
 * Si ya se abrió otro, no se toca.
 */
export function trasGuardar(
  br: Borrador | null, enviado: Borrador, bache: BacheLocal, operacionId: string
): Borrador | null {
  // Ya hay otro abierto (o el mismo id en otra cuenta): no se toca.
  if (!br || !bacheDe(br, [bache])) return br;
  const alDia = rebasar({ ...br, original: enviado.datos }, [bache]);
  return alDia && { ...alDia, operacionId };
}

export async function guardarDetalle(
  base: BaseLocal, moneda: CodigoMoneda, br: Borrador
): Promise<{ que: "guardado"; bache: BacheLocal } | Fallo> {
  try {
    const ctx = await contextoLocal(base, moneda);
    exigirMismaCuenta(br.breweryId, ctx);
    const bache = await cambiarBache(ctx, br.localId, cambiosDe(br.original, br.datos), br.operacionId);
    avisarCambioBaches();
    return { que: "guardado", bache };
  } catch (error) {
    return comoFallo(error);
  }
}

export async function borrarDetalle(
  base: BaseLocal, moneda: CodigoMoneda, br: Pick<Borrador, "localId" | "breweryId">, operacionId: string
): Promise<{ que: "borrado" } | Fallo> {
  try {
    const ctx = await contextoLocal(base, moneda);
    exigirMismaCuenta(br.breweryId, ctx);
    await borrarBache(ctx, br.localId, operacionId);
    avisarCambioBaches();
    return { que: "borrado" };
  } catch (error) {
    return comoFallo(error);
  }
}

/** Lo que pasa el tope de la base: no se recorta, se avisa. */
export function excesos(datos: DatosDetalle): string[] {
  const topes = [
    ["notasProceso", "Las notas de proceso", LIMITES_TEXTO.notasBache],
    ["notasCata", "Las notas de cata", LIMITES_TEXTO.notasBache],
    ["trazasNota", "La nota de trazas", LIMITES_TEXTO.trazasNota],
  ] as const;
  return topes.filter(([k, , maximo]) => Array.from(datos[k].trim()).length > maximo)
    .map(([, que, maximo]) => `${que}: máximo ${maximo} caracteres.`);
}

const ETAPAS: Record<EtapaInsumo, string> = {
  macerado: "Macerado", pre_hervor: "Antes del hervor", hervor: "Hervor", whirlpool: "Whirlpool",
  fermentacion: "Fermentación", maduracion: "Maduración", envasado: "Envasado",
};

/** Sin precios. «0 min» solo dice algo en el hervor (al apagar). */
export function textoInsumo(l: BacheLocal["insumos"][number]): string {
  const minutos = l.minutos == null || (l.minutos === 0 && l.etapa !== "hervor") ? null : `${l.minutos} min`;
  return [
    `${l.cantidad.toLocaleString("es-CO", { maximumFractionDigits: 3 })} ${l.unidad} ${l.nombre}`,
    ETAPAS[l.etapa], minutos, l.diaRelativo == null ? null : `día ${l.diaRelativo}`,
  ].filter(Boolean).join(" · ");
}

/** Orden fijo: etapa, minutos de mayor a menor, día, nombre. */
export function ordenarInsumos(lineas: BacheLocal["insumos"]) {
  return [...lineas].sort((a, b) =>
    ETAPAS_INSUMO.indexOf(a.etapa) - ETAPAS_INSUMO.indexOf(b.etapa) ||
    (b.minutos ?? -1) - (a.minutos ?? -1) ||
    (a.diaRelativo ?? -1) - (b.diaRelativo ?? -1) ||
    a.nombre.localeCompare(b.nombre, "es"));
}
