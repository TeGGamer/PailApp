/** La base se inyecta (lib/db/base-local.ts). Sin selección global de cervecería. */
import { exigirVisible } from "./almacen-cerveceria";
import { transaccion, type BaseLocal, type Filas, type TablaLocal } from "./db/base-local";
import {
  ALERGENOS_SIN_REVISAR, erroresAlergenos, LIMITES_TEXTO, TABLAS_LOCALES,
  TIPOS_INSUMO_PROPIO, UNIDADES_COSTO,
  type AlergenosDeInsumo, type CampoSync, type Cerveceria, type EstadoSincronizacion,
  type InsumoPropioGuardado, type OperacionCola,
} from "./db/tipos-bd";

/** Una fila de la cola en la base: `numero` lo pone la base y no sale de los almacenes. */
export type FilaCola = OperacionCola & { numero?: number };

export interface ContextoLocal {
  base: BaseLocal;
  cerveceria: Pick<Cerveceria, "id" | "localId" | "moneda">;
}

export function idCerveceria({ cerveceria }: ContextoLocal): string {
  const id = cerveceria.id || cerveceria.localId;
  if (!id?.trim()) throw new Error("Falta identificar la cervecería.");
  return id;
}

export function pertenece(ctx: ContextoLocal, breweryId: string) {
  return breweryId === idCerveceria(ctx) || (!!ctx.cerveceria.localId && breweryId === ctx.cerveceria.localId);
}

export function recortar(texto: string, limite: number): string {
  return Array.from(texto.trim()).slice(0, limite).join("");
}

export function copiarAlergenos(a: AlergenosDeInsumo = ALERGENOS_SIN_REVISAR): AlergenosDeInsumo {
  const copia = {
    estado: a.estado, codigos: [...a.codigos],
    detalleOtros: recortar(a.detalleOtros ?? "", LIMITES_TEXTO.alergenosDetalle) || null,
  };
  const errores = erroresAlergenos(copia);
  if (errores.length) throw new Error(errores.join(". "));
  return copia;
}

/**
 * Al recibir el id remoto se conserva la misma cervecería. Los filtros admiten
 * ambas claves. Las tres tablas cambian juntas: si la clave nueva ya existe, no cambia nada.
 */
export async function adoptarIdCerveceria({ base, cerveceria: { id, localId } }: ContextoLocal) {
  if (!id.trim() || !localId.trim() || id === localId) return;
  const tablas: TablaLocal[] = ["insumos", "baches", "cola"];
  await transaccion(base, tablas, "readwrite", (filas) => {
    for (const tabla of tablas) {
      for (const fila of filas[tabla] as { breweryId: string; payload?: unknown }[]) {
        if (fila.breweryId !== localId) continue;
        fila.breweryId = id;
        if (tabla === "cola" && fila.payload && typeof fila.payload === "object" &&
            "breweryId" in fila.payload && fila.payload.breweryId === localId) {
          fila.payload.breweryId = id;
        }
      }
    }
  });
}

/** Los registros de esta cervecería, sin orden garantizado: el orden lo pone la pantalla. */
export function delaCerveceria<T extends CampoSync>(ctx: ContextoLocal, lista: T[], incluirBajas = false): T[] {
  return lista.filter((r) => pertenece(ctx, r.breweryId) && (incluirBajas || !r.deletedAt));
}

export function leerLocales<T extends CampoSync>(
  ctx: ContextoLocal, tabla: "insumos" | "baches", incluirBajas = false
): Promise<T[]> {
  return transaccion(ctx.base, [tabla], "readonly", (filas) => delaCerveceria(ctx, filas[tabla] as T[], incluirBajas));
}

function sinNumero(fila: FilaCola): OperacionCola {
  const op = { ...fila };
  delete op.numero;
  return op;
}

/** La cola sale siempre en orden de envío. */
export function leerCola(ctx: ContextoLocal): Promise<OperacionCola[]> {
  return transaccion(ctx.base, ["cola"], "readonly", (filas) =>
    (filas.cola as FilaCola[]).filter((o) => pertenece(ctx, o.breweryId)).map(sinNumero));
}

function reintentable(op: OperacionCola) {
  return op.sincronizacion.estado === "pendiente" || op.sincronizacion.estado === "error";
}

export async function operacionesPendientes(ctx: ContextoLocal) {
  return (await leerCola(ctx)).filter(reintentable);
}

function operacionReintentable(ctx: ContextoLocal, filas: Filas, operacionId: string) {
  const op = (filas.cola as FilaCola[]).find((o) => pertenece(ctx, o.breweryId) && o.operacionId === operacionId);
  return op && reintentable(op) ? op : null;
}

/**
 * La sincronización la llama antes de enviar, para que un corte no deje como nueva una operación
 * que ya salió. Devuelve null si ya no se puede enviar. En un reintento no cambia la hora.
 */
export function marcarEnviada(ctx: ContextoLocal, operacionId: string): Promise<OperacionCola | null> {
  return transaccion(ctx.base, ["cola"], "readwrite", (filas) => {
    const op = operacionReintentable(ctx, filas, operacionId);
    if (!op) return null;
    op.enviadaEn ??= new Date().toISOString();
    return sinNumero(op);
  });
}

/** Una operación rechazada sigue visible, pero ni siquiera una respuesta tardía la reactiva. */
export function registrarResultado(ctx: ContextoLocal, operacionId: string, resultado: EstadoSincronizacion) {
  return transaccion(ctx.base, ["cola"], "readwrite", (filas) => {
    const op = operacionReintentable(ctx, filas, operacionId);
    if (!op) return false;
    op.sincronizacion = resultado;
    op.intentos++;
    op.enviadaEn ??= new Date().toISOString();   // si hay un resultado, salió
    if (resultado.estado === "sincronizado") op.payload = null;
    return true;
  });
}

export function nuevoIdLocal() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (v, i) =>
    ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0")
  ).join("");
}

/** Solo una edición que nunca salió, y que es lo último de la cola, se junta con la siguiente. */
function seJunta(anterior: FilaCola | undefined, nueva: FilaCola): anterior is FilaCola {
  return nueva.accion === "cambio" && anterior?.accion === "cambio" && anterior.entidad === nueva.entidad &&
    anterior.localId === nueva.localId && anterior.sincronizacion.estado === "pendiente" &&
    anterior.enviadaEn === null && anterior.intentos === 0;
}

/**
 * La cola conserva el historial de operacionId, incluso cuando ya se aplicó un cambio posterior.
 * Todo pasa en una transacción: `construir` es síncrona y recibe las tablas ya leídas.
 */
export function cambiarLocal<T extends CampoSync>(
  ctx: ContextoLocal, entidad: "insumo_propio" | "bache", localId: string | undefined,
  operacionId: string, accion: OperacionCola["accion"],
  construir: (sync: CampoSync, previo: T | undefined, todos: T[], filas: Filas) => { registro: T; payload: unknown }
): Promise<T> {
  const tabla = entidad === "bache" ? "baches" : "insumos";
  const tablas: TablaLocal[] = [...(entidad === "bache" ? ["insumos", "baches"] as const : ["insumos"] as const),
    "cola", "cervecerias", "ajustes"];
  return transaccion(ctx.base, tablas, "readwrite", (filas) => {
    exigirVisible(filas, ctx.cerveceria);
    const breweryId = idCerveceria(ctx);
    if (!operacionId.trim()) throw new Error("Falta el identificador de operación.");
    const cola = filas.cola as FilaCola[];
    const lista = filas[tabla] as T[];
    const repetida = cola.find((op) => op.operacionId === operacionId || op.absorbidas.includes(operacionId));
    const id = localId ?? repetida?.localId ?? nuevoIdLocal();
    const previo = lista.find((r) => pertenece(ctx, r.breweryId) && r.localId === id);
    if (repetida) {
      if (!pertenece(ctx, repetida.breweryId) || repetida.entidad !== entidad || repetida.localId !== id ||
          repetida.accion !== accion || !previo) throw new Error("La operación pertenece a otro registro.");
      return previo;
    }
    if (accion === "alta" || accion === "rpc") {
      if (previo) throw new Error("Ya existe el registro local.");
    } else if (!previo || previo.deletedAt) {
      throw new Error("El registro no existe en esta cervecería.");
    }

    const ahora = new Date().toISOString();
    const sync: CampoSync = {
      breweryId, localId: id, id: previo?.id ?? "", version: previo?.version ?? 0,
      updatedAt: previo?.updatedAt ?? "", deletedAt: accion === "baja" ? ahora : null,
      ultimaOperacionId: operacionId,
    };
    const { registro, payload } = construir(sync, previo, delaCerveceria(ctx, lista, true), filas);
    const nueva: FilaCola = {
      operacionId, breweryId, entidad, localId: id, accion, payload, creadaEn: ahora,
      intentos: 0, sincronizacion: { estado: "pendiente" }, enviadaEn: null, absorbidas: [],
    };
    const anterior = cola.filter((op) => pertenece(ctx, op.breweryId)).pop();
    if (seJunta(anterior, nueva)) {
      nueva.numero = anterior.numero;
      nueva.absorbidas = [...anterior.absorbidas, anterior.operacionId];
      cola[cola.indexOf(anterior)] = nueva;
    } else {
      cola.push(nueva);
    }
    if (previo) lista[lista.indexOf(previo)] = registro;
    else lista.push(registro);
    return registro;
  });
}

type DatosInsumo = Omit<InsumoPropioGuardado, keyof CampoSync | "nombreNormalizado" | "alergenos"> & {
  alergenos?: AlergenosDeInsumo;
};

export function leerInsumosPropios(ctx: ContextoLocal, incluirBajas = false) {
  return leerLocales<InsumoPropioGuardado>(ctx, TABLAS_LOCALES.insumos, incluirBajas);
}

export function guardarInsumoPropio(
  ctx: ContextoLocal, datos: DatosInsumo, operacionId = nuevoIdLocal(), localId?: string
) {
  return cambiarLocal<InsumoPropioGuardado>(ctx, "insumo_propio", localId, operacionId,
    localId === undefined ? "alta" : "cambio", (sync, previo) => {
      const nombre = recortar(datos.nombre, LIMITES_TEXTO.nombreInsumo);
      if (!nombre || !TIPOS_INSUMO_PROPIO.includes(datos.tipo) || !UNIDADES_COSTO.includes(datos.unidadCosto)) {
        throw new Error("Revisa el nombre, tipo y unidad del insumo.");
      }
      if (datos.costoUnitario !== null && (typeof datos.costoUnitario !== "string" ||
          !/^\d+(\.\d+)?$/.test(datos.costoUnitario))) throw new Error("Costo unitario inválido.");
      const parametros = JSON.parse(JSON.stringify(datos.parametros), (k, v) =>
        ["__proto__", "constructor", "prototype"].includes(k) ? undefined : v);
      const registro: InsumoPropioGuardado = {
        ...sync, tipo: datos.tipo, nombre, nombreNormalizado: previo?.nombreNormalizado ?? "",
        fabricante: recortar(datos.fabricante ?? "", LIMITES_TEXTO.nombreInsumo) || null,
        parametros, costoUnitario: datos.costoUnitario, unidadCosto: datos.unidadCosto, moneda: datos.moneda,
        notas: recortar(datos.notas, LIMITES_TEXTO.nota), alergenos: copiarAlergenos(datos.alergenos),
      };
      // `origen` y `releer` son del equipo: se quedan en el registro y no viajan en la operación.
      const local = {
        ...(previo?.origen && { origen: previo.origen }),
        ...(previo?.releer !== undefined && { releer: previo.releer }),
      };
      return { registro: { ...registro, ...local }, payload: registro };
    });
}

export function borrarInsumoPropio(ctx: ContextoLocal, localId: string, operacionId = nuevoIdLocal()) {
  return cambiarLocal<InsumoPropioGuardado>(ctx, "insumo_propio", localId, operacionId, "baja", (sync, previo) =>
    ({ registro: { ...previo!, ...sync }, payload: sync }));
}
