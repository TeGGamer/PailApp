/** El almacenamiento se inyecta igual que en almacen-recetas. Sin selección global de cervecería. */
import type { AlmacenTexto } from "./almacen-recetas";
import {
  ALERGENOS_SIN_REVISAR, CLAVES_LOCALES, erroresAlergenos, LIMITES_TEXTO,
  TIPOS_INSUMO_PROPIO, UNIDADES_COSTO,
  type AlergenosDeInsumo, type CampoSync, type Cerveceria, type EstadoSincronizacion,
  type InsumoPropioGuardado, type OperacionCola,
} from "./db/tipos-bd";

export interface ContextoLocal {
  almacen: AlmacenTexto;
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

type Clave = (typeof CLAVES_LOCALES)[keyof typeof CLAVES_LOCALES];

export function leerLista<T>(almacen: AlmacenTexto, clave: Clave): T[] {
  const datos: unknown = JSON.parse(almacen.getItem(clave) ?? "[]");
  if (!Array.isArray(datos)) throw new Error("El almacén local no es una lista.");
  return datos;
}

/**
 * Al recibir el id remoto se conserva la misma cervecería. Los filtros admiten
 * ambas claves, así que tras un corte se puede retomar sin perder operaciones.
 */
export function adoptarIdCerveceria({ almacen, cerveceria: { id, localId } }: ContextoLocal) {
  if (!id.trim() || !localId.trim() || id === localId) return;
  for (const clave of Object.values(CLAVES_LOCALES)) {
    const filas = leerLista<{ breweryId: string; payload?: unknown }>(almacen, clave);
    let cambio = false;
    for (const fila of filas) {
      if (fila.breweryId !== localId) continue;
      fila.breweryId = id;
      cambio = true;
      if (clave === CLAVES_LOCALES.cola && fila.payload && typeof fila.payload === "object" &&
          "breweryId" in fila.payload && fila.payload.breweryId === localId) {
        fila.payload.breweryId = id;
      }
    }
    if (cambio) almacen.setItem(clave, JSON.stringify(filas));
  }
}

export function leerLocales<T extends CampoSync>(ctx: ContextoLocal, clave: Clave, incluirBajas = false): T[] {
  return leerLista<T>(ctx.almacen, clave).filter((r) => pertenece(ctx, r.breweryId) && (incluirBajas || !r.deletedAt));
}

export function leerCola(ctx: ContextoLocal): OperacionCola[] {
  return leerLista<OperacionCola>(ctx.almacen, CLAVES_LOCALES.cola).filter((o) => pertenece(ctx, o.breweryId));
}

function reintentable(op: OperacionCola) {
  return op.sincronizacion.estado === "pendiente" || op.sincronizacion.estado === "error";
}

export function operacionesPendientes(ctx: ContextoLocal) {
  return leerCola(ctx).filter(reintentable);
}

/** Una operación rechazada sigue visible, pero ni siquiera una respuesta tardía la reactiva. */
export function registrarResultado(ctx: ContextoLocal, operacionId: string, resultado: EstadoSincronizacion) {
  const lista = leerLista<OperacionCola>(ctx.almacen, CLAVES_LOCALES.cola);
  const op = lista.find((o) => pertenece(ctx, o.breweryId) && o.operacionId === operacionId);
  if (!op || !reintentable(op)) return false;
  op.sincronizacion = resultado;
  op.intentos++;
  ctx.almacen.setItem(CLAVES_LOCALES.cola, JSON.stringify(lista));
  return true;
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

/** Escribe los registros y la cola. localStorage no ofrece transacciones: si falla la segunda, se deshace la primera. */
export function escribirConCola(almacen: AlmacenTexto, clave: Clave, registros: unknown[], cola: OperacionCola[]) {
  const anterior = almacen.getItem(clave);
  const textoRegistros = JSON.stringify(registros);
  const textoCola = JSON.stringify(cola);
  almacen.setItem(clave, textoRegistros);
  try {
    almacen.setItem(CLAVES_LOCALES.cola, textoCola);
  } catch (error) {
    if (anterior === null) almacen.removeItem(clave);
    else almacen.setItem(clave, anterior);
    throw error;
  }
}

/** La cola conserva el historial de operacionId, incluso cuando ya se aplicó un cambio posterior. */
export function cambiarLocal<T extends CampoSync>(
  ctx: ContextoLocal, entidad: "insumo_propio" | "bache", localId: string | undefined,
  operacionId: string, accion: OperacionCola["accion"],
  construir: (sync: CampoSync, previo: T | undefined, todos: T[]) => { registro: T; payload: unknown }
): T {
  const { almacen } = ctx;
  const breweryId = idCerveceria(ctx);
  if (!operacionId.trim()) throw new Error("Falta el identificador de operación.");
  const clave = entidad === "bache" ? CLAVES_LOCALES.baches : CLAVES_LOCALES.insumos;
  const cola = leerLista<OperacionCola>(almacen, CLAVES_LOCALES.cola);
  const repetida = cola.find((op) => op.operacionId === operacionId);
  const lista = leerLista<T>(almacen, clave);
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
  const { registro, payload } = construir(sync, previo, lista.filter((r) => pertenece(ctx, r.breweryId)));
  cola.push({
    operacionId, breweryId, entidad, localId: id, accion, payload, creadaEn: ahora,
    intentos: 0, sincronizacion: { estado: "pendiente" },
  });
  escribirConCola(almacen, clave, [...lista.filter((r) => r !== previo), registro], cola);
  return registro;
}

type DatosInsumo = Omit<InsumoPropioGuardado, keyof CampoSync | "nombreNormalizado" | "alergenos"> & {
  alergenos?: AlergenosDeInsumo;
};

export function leerInsumosPropios(ctx: ContextoLocal, incluirBajas = false) {
  return leerLocales<InsumoPropioGuardado>(ctx, CLAVES_LOCALES.insumos, incluirBajas);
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
      return { registro, payload: registro };
    });
}

export function borrarInsumoPropio(ctx: ContextoLocal, localId: string, operacionId = nuevoIdLocal()) {
  return cambiarLocal<InsumoPropioGuardado>(ctx, "insumo_propio", localId, operacionId, "baja", (sync, previo) =>
    ({ registro: { ...previo!, ...sync }, payload: sync }));
}
