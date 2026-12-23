/**
 * Lo que decide la pantalla de baches (spec `ola2-7a-baches`), sin React: el contexto de cada escritura,
 * qué se pregunta antes de guardar y cómo se nombra un bache.
 */
import { asegurarSinCuenta, CambioDeCuenta, leerCerveceriaVisible } from "./almacen-cerveceria";
import { mismaReceta, parecidos, registrarBache, type BacheLocal, type EntradaBache } from "./almacen-baches";
import type { ContextoLocal } from "./almacen-insumos-propios";
import { litrosFrios, type CoccionRegistrada } from "./brewing/eficiencia";
import { pedirPersistencia, type BaseLocal } from "./db/base-local";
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
  /** Baches que la persona ya vio y confirmó que son otros. */
  vistos: readonly string[];
}

export type Resultado =
  | { que: "guardado"; bache: BacheLocal; primero: boolean }
  | { que: "ya_es"; bache: BacheLocal }
  | { que: "fermentador"; bache: BacheLocal; vistos: string[] }
  | { que: "parecidos"; candidatos: BacheLocal[]; vistos: string[] }
  | { que: "error"; motivo: string; recargar: boolean };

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
  if (sinVer(delDia).length) return { que: "fermentador", bache: sinVer(delDia)[0], vistos: conLos(delDia) };
  const otros = parecidos(vivos, datos);
  if (sinVer(otros).length) return { que: "parecidos", candidatos: otros, vistos: conLos(otros) };
  return null;
}

export async function guardarBache(base: BaseLocal, moneda: CodigoMoneda, f: Formulario): Promise<Resultado> {
  try {
    const fecha = f.coccion?.fecha ?? f.fecha;
    if (!f.coccion && f.hoy && fecha > f.hoy) throw new Error("La fecha no puede ser futura.");
    let primero = false;
    const bache = await registrarBache(await contextoLocal(base, moneda), {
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
    return { que: "guardado", bache, primero };
  } catch (error) {
    if (error instanceof Pregunta) return error.resultado;
    return {
      que: "error", recargar: error instanceof CambioDeCuenta,
      motivo: error instanceof Error ? error.message : "No se pudo guardar.",
    };
  }
}
