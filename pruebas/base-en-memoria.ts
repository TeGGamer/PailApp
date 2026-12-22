/**
 * Doble de la base local para Node. Cumple las reglas de IndexedDB que usan los almacenes:
 * transacciones en fila, todo o nada, copias al leer y al guardar, orden por clave, índice único en
 * la cola, número que no se reutiliza y sin escribir en modo lectura ni fuera de sus tablas.
 */
import { nuevaSinCuenta } from "../lib/almacen-cerveceria";
import { ESQUEMA_BASE, type BaseLocal, type ClaveLocal, type Filas, type TablaLocal } from "../lib/db/base-local";
import type { CerveceriaLocal } from "../lib/db/tipos-bd";

type Fila = Record<string, unknown>;
type Tablas = Record<TablaLocal, Map<string, Fila>>;

export interface BaseEnMemoria extends BaseLocal {
  filas<T = Fila>(tabla: TablaLocal): T[];
  /** Cambia una tabla a mano: estados que solo produciría una sincronización futura. */
  retocar<T = Fila>(tabla: TablaLocal, cambio: (filas: T[]) => void): void;
  /** Toda escritura en `tabla` falla con ese error de IndexedDB, hasta llamar con null. */
  fallarAlPoner(tabla: TablaLocal | null, error?: string): void;
}

function claveDe(tabla: TablaLocal, fila: Fila): ClaveLocal {
  const { keyPath } = ESQUEMA_BASE[tabla];
  const partes = [keyPath].flat().map((k) => fila[k]);
  if (partes.some((p) => typeof p !== "string" && typeof p !== "number")) throw new DOMException("Sin clave", "DataError");
  return (Array.isArray(keyPath) ? partes : partes[0]) as ClaveLocal;
}

function comparar(a: ClaveLocal, b: ClaveLocal): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const [x, y] = [[a].flat() as string[], [b].flat() as string[]];
  const i = x.findIndex((v, n) => v !== y[n]);
  return i < 0 ? 0 : x[i] < y[i] ? -1 : 1;
}

const ordenadas = <T>(tabla: TablaLocal, mapa: Map<string, Fila>) =>
  [...mapa.values()].sort((a, b) => comparar(claveDe(tabla, a), claveDe(tabla, b))).map((f) => structuredClone(f) as T);

/** Con la fila «sin cuenta», como la deja la app antes de escribir sin cuenta. */
export function baseConSinCuenta(localId = "sin-cuenta"): BaseEnMemoria {
  const base = baseEnMemoria();
  base.retocar<CerveceriaLocal>("cervecerias", (f) => { f.push({ ...nuevaSinCuenta("COP"), localId }); });
  return base;
}

export function baseEnMemoria(): BaseEnMemoria {
  let datos: Tablas = { insumos: new Map(), baches: new Map(), cola: new Map(), cervecerias: new Map(), ajustes: new Map() };
  let siguiente = 1;
  let fila: Promise<void> = Promise.resolve();
  let falla: { tabla: TablaLocal; error: string } | null = null;

  return {
    ejecutar(tablas, modo, trabajo) {
      const turno = fila.then(() => {
        const copia = Object.fromEntries(Object.entries(datos).map(([t, m]) => [t, new Map(m)])) as Tablas;
        let numero = siguiente;
        const leidas = {} as Filas;
        for (const tabla of tablas) leidas[tabla] = ordenadas(tabla, copia[tabla]);
        for (const cambio of trabajo(leidas)) {
          const { tabla } = cambio;
          if (modo !== "readwrite") throw new DOMException("Solo lectura", "ReadOnlyError");
          if (!tablas.includes(tabla)) throw new DOMException("Tabla fuera de la transacción", "NotFoundError");
          if ("borrar" in cambio) {
            copia[tabla].delete(JSON.stringify(cambio.borrar));
            continue;
          }
          if (falla?.tabla === tabla) throw new DOMException("Fallo provocado", falla.error);
          const nueva = structuredClone(cambio.poner) as Fila;
          if (ESQUEMA_BASE[tabla].autoIncrement) {
            if (!("numero" in nueva)) nueva.numero = numero++;
            else if (typeof nueva.numero === "number") numero = Math.max(numero, nueva.numero + 1);
          }
          const clave = JSON.stringify(claveDe(tabla, nueva));
          const { unico } = ESQUEMA_BASE[tabla];
          if (unico && [...copia[tabla]].some(([otra, f]) => otra !== clave && f[unico] === nueva[unico])) {
            throw new DOMException("Índice único", "ConstraintError");
          }
          copia[tabla].set(clave, nueva);
        }
        datos = copia;
        siguiente = numero;
      });
      fila = turno.catch(() => {});
      return turno;
    },
    filas: <T>(tabla: TablaLocal) => ordenadas<T>(tabla, datos[tabla]),
    retocar<T>(tabla: TablaLocal, cambio: (filas: T[]) => void) {
      const lista = ordenadas<T>(tabla, datos[tabla]);
      cambio(lista);
      datos[tabla] = new Map(lista.map((f) => [JSON.stringify(claveDe(tabla, f as Fila)), structuredClone(f) as Fila]));
    },
    fallarAlPoner(tabla, error = "QuotaExceededError") {
      falla = tabla ? { tabla, error } : null;
    },
  };
}
