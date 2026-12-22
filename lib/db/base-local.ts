/**
 * Base local en IndexedDB: baches, insumos propios y cola. Una sola puerta, `transaccion`, lee,
 * decide y escribe en la misma transacción, así dos pestañas no se pisan y un corte no deja nada a
 * medias. La base se inyecta: en las pruebas es una en memoria (pruebas/base-en-memoria.ts).
 */
import type { TABLAS_LOCALES } from "./tipos-bd";

export const NOMBRE_BASE = "taphaus_bitacora_local";
export const VERSION_BASE = 1;

export type TablaLocal = keyof typeof TABLAS_LOCALES;
export type ClaveLocal = number | string | [string, string];
export type ModoLocal = "readonly" | "readwrite";

/** La cola se ordena por un número que crece solo (el orden de envío) y no repite `operacionId`. */
export const ESQUEMA_BASE: Record<TablaLocal, { keyPath: string | string[]; autoIncrement?: boolean; unico?: string }> = {
  insumos: { keyPath: ["breweryId", "localId"] },
  baches: { keyPath: ["breweryId", "localId"] },
  cola: { keyPath: "numero", autoIncrement: true, unico: "operacionId" },
  cervecerias: { keyPath: "clave" },
  ajustes: { keyPath: "clave" },
};

export type Filas = Record<TablaLocal, object[]>;
export type Cambio = { tabla: TablaLocal; borrar: ClaveLocal } | { tabla: TablaLocal; poner: object };

export interface BaseLocal {
  /**
   * Una transacción: lee las tablas en orden de clave, llama a `trabajo` (síncrono) y aplica sus
   * cambios en el orden dado. Resuelve cuando quedó guardado. Si algo falla, no queda nada.
   */
  ejecutar(tablas: readonly TablaLocal[], modo: ModoLocal, trabajo: (filas: Filas) => Cambio[]): Promise<void>;
}

export type MotivoAlmacen = "sin_espacio" | "no_disponible" | "bloqueado" | "otro";

const MENSAJES: Record<MotivoAlmacen, string> = {
  sin_espacio: "No hay espacio en el dispositivo: no se guardó nada.",
  no_disponible: "Este navegador no deja usar el almacén local.",
  bloqueado: "Otra pestaña tiene ocupado el almacén local. Ciérrala y vuelve a intentar.",
  otro: "No se pudo usar el almacén local.",
};

export class ErrorAlmacenLocal extends Error {
  constructor(readonly motivo: MotivoAlmacen, causa?: unknown) {
    super(MENSAJES[motivo], { cause: causa });
    this.name = "ErrorAlmacenLocal";
  }
}

export function errorAlmacen(error: unknown): ErrorAlmacenLocal {
  if (error instanceof ErrorAlmacenLocal) return error;
  const nombre = (error as { name?: unknown } | null | undefined)?.name;
  if (nombre === "QuotaExceededError") return new ErrorAlmacenLocal("sin_espacio", error);
  if (nombre === "SecurityError" || nombre === "InvalidStateError") return new ErrorAlmacenLocal("no_disponible", error);
  return new ErrorAlmacenLocal("otro", error);
}

function claveDe(tabla: TablaLocal, fila: object): ClaveLocal | undefined {
  const f = fila as { breweryId: string; localId: string; numero?: number; clave?: string };
  if (tabla === "cola") return f.numero;
  return tabla === "cervecerias" || tabla === "ajustes" ? f.clave : [f.breweryId, f.localId];
}

/** Las filas que cambiaron respecto a la copia tomada antes de `fn`. Primero todos los borrados. */
function cambiosDe(tablas: readonly TablaLocal[], antes: Map<string, string>[], despues: Filas): Cambio[] {
  const borrados: Cambio[] = [];
  const puestos: Cambio[] = [];
  tablas.forEach((tabla, i) => {
    const quedan = new Set<string>();
    for (const fila of despues[tabla]) {
      const clave = claveDe(tabla, fila);
      if (clave === undefined) {
        puestos.push({ tabla, poner: fila });
        continue;
      }
      const texto = JSON.stringify(clave);
      if (quedan.has(texto)) throw new Error("Ya existe un registro con la misma clave: no se guarda nada.");
      quedan.add(texto);
      if (antes[i].get(texto) !== JSON.stringify(fila)) puestos.push({ tabla, poner: fila });
    }
    for (const texto of antes[i].keys()) {
      if (!quedan.has(texto)) borrados.push({ tabla, borrar: JSON.parse(texto) });
    }
  });
  return [...borrados, ...puestos];
}

/**
 * `fn` recibe las filas, las modifica y devuelve el resultado. Tiene que ser síncrona: con un
 * `await` en medio, IndexedDB cierra la transacción. Sus errores salen tal cual; los de la base
 * salen como `ErrorAlmacenLocal`.
 */
export async function transaccion<T>(
  base: BaseLocal, tablas: readonly TablaLocal[], modo: ModoLocal, fn: (filas: Filas) => T
): Promise<T> {
  let resultado: T | undefined;
  const deFn: { fallo?: { error: unknown } } = {};
  try {
    await base.ejecutar(tablas, modo, (filas) => {
      try {
        const escribe = modo === "readwrite";
        const antes = !escribe ? [] : tablas.map((tabla) =>
          new Map(filas[tabla].map((fila) => [JSON.stringify(claveDe(tabla, fila)), JSON.stringify(fila)])));
        resultado = fn(filas);
        if (typeof (resultado as { then?: unknown } | undefined)?.then === "function") {
          throw new Error("La función de la transacción debe ser síncrona.");
        }
        return escribe ? cambiosDe(tablas, antes, filas) : [];
      } catch (error) {
        deFn.fallo = { error };
        throw error;
      }
    });
  } catch (error) {
    if (deFn.fallo) throw deFn.fallo.error;
    throw errorAlmacen(error);
  }
  return resultado as T;
}

/** Pide que el navegador no borre los datos. Si no existe o lo niega, devuelve false y se sigue. */
export async function pedirPersistencia(
  almacenamiento: Pick<StorageManager, "persist"> | undefined = globalThis.navigator?.storage
): Promise<boolean> {
  try {
    return !!(await almacenamiento?.persist?.());
  } catch {
    return false;
  }
}

export interface BaseIndexedDB extends BaseLocal {
  /** Respuesta de `navigator.storage.persist()`, o null si todavía no se ha escrito nada. */
  persistencia(): Promise<boolean> | null;
  cerrar(): Promise<void>;
}

/** La base real. No abre nada hasta la primera operación. */
export function crearBaseLocal(nombre = NOMBRE_BASE): BaseIndexedDB {
  let conexion: Promise<IDBDatabase> | null = null;
  let persistencia: Promise<boolean> | null = null;

  /** Solo olvida esa: una conexión vieja que se cierra tarde no puede llevarse la nueva. */
  function olvidar(vieja: Promise<IDBDatabase>) {
    if (conexion === vieja) conexion = null;
  }

  function abrir() {
    if (conexion) return conexion;
    const intento: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
      const fabrica = globalThis.indexedDB;
      if (!fabrica) throw new ErrorAlmacenLocal("no_disponible");
      const pedido = fabrica.open(nombre, VERSION_BASE);
      let abandonado = false;
      pedido.onupgradeneeded = () => {
        for (const [tabla, { keyPath, autoIncrement, unico }] of Object.entries(ESQUEMA_BASE)) {
          const almacen = pedido.result.createObjectStore(tabla, { keyPath, autoIncrement });
          if (unico) almacen.createIndex(unico, unico, { unique: true });
        }
      };
      pedido.onblocked = () => {
        abandonado = true;
        reject(new ErrorAlmacenLocal("bloqueado"));
      };
      pedido.onerror = () => reject(errorAlmacen(pedido.error));
      pedido.onsuccess = () => {
        const db = pedido.result;
        if (abandonado) return db.close();
        // Otra pestaña quiere actualizar la base: se cierra para no trabarla.
        db.onversionchange = () => {
          db.close();
          olvidar(intento);
        };
        db.onclose = () => olvidar(intento);
        resolve(db);
      };
    }).catch((error) => {
      olvidar(intento);
      throw errorAlmacen(error);
    });
    conexion = intento;
    return intento;
  }

  return {
    async ejecutar(tablas, modo, trabajo) {
      const crear = (db: IDBDatabase) => db.transaction([...tablas], modo, { durability: "strict" });
      const usada = abrir();
      let tx: IDBTransaction;
      try {
        tx = crear(await usada);
      } catch (error) {
        // El navegador puede cerrar la base por su cuenta y avisar después. Se abre otra una sola
        // vez: todavía no se ha leído ni escrito nada.
        if ((error as { name?: unknown }).name !== "InvalidStateError") throw error;
        olvidar(usada);
        tx = crear(await abrir());
      }
      // Sin esperar la respuesta: algunos navegadores preguntan al usuario.
      if (modo === "readwrite") persistencia ??= pedirPersistencia();
      await new Promise<void>((resolve, reject) => {
        let fallo: unknown;
        let faltan = tablas.length;
        const filas = {} as Filas;
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(fallo ?? tx.error);
        for (const tabla of tablas) {
          const lectura = tx.objectStore(tabla).getAll();
          lectura.onsuccess = () => {
            filas[tabla] = lectura.result;
            if (--faltan) return;
            try {
              for (const cambio of trabajo(filas)) {
                const almacen = tx.objectStore(cambio.tabla);
                if ("borrar" in cambio) almacen.delete(cambio.borrar);
                else almacen.put(cambio.poner);
              }
            } catch (error) {
              fallo = error;
              tx.abort();
            }
          };
        }
      });
    },
    persistencia: () => persistencia,
    async cerrar() {
      const abierta = conexion;
      conexion = null;
      (await abierta)?.close();
    },
  };
}
