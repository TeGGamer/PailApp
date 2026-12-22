/**
 * IndexedDB de mentira para probar el adaptador real (lib/db/base-local.ts) en Node. Sigue la norma
 * (W3C IndexedDB 3.0) solo en lo que ese adaptador usa:
 *   - cola de aperturas por base; upgradeneeded, versionchange y blocked;
 *   - close() espera a las transacciones vivas, y con la conexión cerrada no se abre ninguna más;
 *   - una transacción solo admite pedidos mientras está activa (su evento y sus microtareas);
 *   - las que escriben no corren a la vez sobre las mismas tablas;
 *   - todo o nada, y el fallo puede llegar al confirmar, cuando todos los put ya salieron bien.
 * Escrito a partir del simulador de Lupa (revisiones/ola2-almacen-a-lupa.md). Es una lectura de la
 * norma: no reemplaza la prueba en un navegador.
 */

type Fila = Record<string, unknown>;
type Clave = number | string | string[];
type RutaClave = string | string[];
type Guardado = { clave: Clave; valor: Fila };

interface Almacen {
  keyPath: RutaClave;
  autoIncrement: boolean;
  siguiente: number;
  unicos: string[];
  filas: Map<string, Guardado>;
}

interface Base {
  version: number;
  almacenes: Map<string, Almacen>;
  conexiones: Set<Conexion>;
  /** Las transacciones sin terminar, en el orden en que se crearon. */
  transacciones: Transaccion[];
  cola: Promise<void>;
}

/** Una vuelta del bucle de eventos: lo que separa un evento del siguiente. */
export const tarea = () => new Promise<void>((resolve) => setImmediate(resolve));
const microtareas = async () => {
  for (let i = 0; i < 20; i++) await null;
};
const errorDom = (nombre: string) => new DOMException(nombre, nombre);

function extraer(ruta: RutaClave, valor: Fila): Clave | undefined {
  const partes = [ruta].flat().map((campo) => valor[campo]);
  if (partes.some((p) => typeof p !== "string" && typeof p !== "number")) return undefined;
  return (Array.isArray(ruta) ? partes : partes[0]) as Clave;
}

function comparar(a: Clave, b: Clave): number {
  const [x, y] = [[a].flat(), [b].flat()];
  const i = x.findIndex((v, n) => v !== y[n]);
  return i < 0 ? 0 : x[i] < y[i] ? -1 : 1;
}

class Pedido {
  result: unknown;
  error: DOMException | null = null;
  onsuccess?: () => void;
  onerror?: () => void;
  onblocked?: () => void;
  onupgradeneeded?: () => void;
}

class Transaccion {
  oncomplete?: () => void;
  onabort?: () => void;
  error: DOMException | null = null;
  private activa = true;
  private terminada = false;
  empezada = false;
  private pedidos: { pedido: Pedido; hacer: () => unknown }[] = [];
  private copia: [Almacen, number, Map<string, Guardado>][] = [];

  constructor(readonly conexion: Conexion, readonly tablas: string[], readonly modo: string) {}

  objectStore(tabla: string) {
    if (this.terminada) throw errorDom("InvalidStateError");
    if (!this.tablas.includes(tabla)) throw errorDom("NotFoundError");
    const almacen = this.conexion.base.almacenes.get(tabla)!;
    const pedir = (hacer: () => unknown) => {
      if (!this.activa) throw errorDom("TransactionInactiveError");
      const pedido = new Pedido();
      this.pedidos.push({ pedido, hacer });
      return pedido;
    };
    const exigirEscritura = () => {
      if (!this.activa) throw errorDom("TransactionInactiveError");
      if (this.modo === "readonly") throw errorDom("ReadOnlyError");
    };
    return {
      getAll: () => pedir(() =>
        [...almacen.filas.values()].sort((a, b) => comparar(a.clave, b.clave)).map((g) => structuredClone(g.valor))),
      delete: (clave: Clave) => {
        exigirEscritura();
        return pedir(() => { almacen.filas.delete(JSON.stringify(clave)); });
      },
      put: (valor: Fila) => {
        exigirEscritura();
        const nueva = structuredClone(valor);
        let clave = extraer(almacen.keyPath, nueva);
        // El número se genera solo si el campo falta: un `null` es una clave no válida.
        if (clave === undefined && !(almacen.autoIncrement && !(String(almacen.keyPath) in nueva))) {
          throw errorDom("DataError");
        }
        return pedir(() => {
          const falla = this.conexion.fabrica.fallaPut?.(tabla);
          if (falla) throw errorDom(falla);
          if (clave === undefined) {
            clave = almacen.siguiente++;
            nueva[almacen.keyPath as string] = clave;
          } else if (almacen.autoIncrement && typeof clave === "number" && clave >= almacen.siguiente) {
            almacen.siguiente = clave + 1;
          }
          const texto = JSON.stringify(clave);
          for (const campo of almacen.unicos) {
            for (const [otra, guardado] of almacen.filas) {
              if (otra !== texto && guardado.valor[campo] === nueva[campo]) throw errorDom("ConstraintError");
            }
          }
          almacen.filas.set(texto, { clave, valor: nueva });
        });
      },
    };
  }

  abort() {
    if (this.terminada) throw errorDom("InvalidStateError");
    this.abortar(null);
  }

  /** Con `error` null es un abort() a mano; con error, lo abortó la base. */
  abortar(error: DOMException | null) {
    if (this.terminada) return;
    this.terminada = true;
    this.activa = false;
    this.error = error;
    for (const [almacen, siguiente, filas] of this.copia) Object.assign(almacen, { siguiente, filas });
    this.pedidos = [];
    void tarea().then(() => {
      this.onabort?.();
      this.conexion.terminar(this);
    });
  }

  async correr() {
    this.empezada = true;
    if (this.modo !== "readonly") {
      this.copia = this.tablas.map((tabla) => {
        const almacen = this.conexion.base.almacenes.get(tabla)!;
        return [almacen, almacen.siguiente, new Map(almacen.filas)];
      });
    }
    await tarea();
    this.activa = false;
    while (!this.terminada && this.pedidos.length) {
      const { pedido, hacer } = this.pedidos.shift()!;
      await tarea();
      if (this.terminada) return;
      let fallo: DOMException | null = null;
      try {
        pedido.result = hacer();
      } catch (error) {
        fallo = error as DOMException;
      }
      if (fallo) return this.abortar(fallo);
      this.activa = true;
      pedido.onsuccess?.();
      await microtareas();
      this.activa = false;
    }
    if (this.terminada) return;
    await this.conexion.fabrica.antesDeConfirmar?.();
    if (this.terminada) return;
    const falla = this.modo === "readonly" ? null : this.conexion.fabrica.fallaConfirmar;
    if (falla) return this.abortar(errorDom(falla));
    this.terminada = true;
    await tarea();
    this.oncomplete?.();
    this.conexion.terminar(this);
  }
}

export class Conexion {
  onversionchange?: () => void;
  onclose?: () => void;
  private cerrando = false;

  constructor(readonly base: Base, readonly fabrica: FabricaFalsa) {}

  createObjectStore(tabla: string, opciones: { keyPath: RutaClave; autoIncrement?: boolean }) {
    const almacen: Almacen = {
      keyPath: opciones.keyPath, autoIncrement: !!opciones.autoIncrement, siguiente: 1, unicos: [], filas: new Map(),
    };
    this.base.almacenes.set(tabla, almacen);
    return {
      createIndex: (_nombre: string, campo: string, indice?: { unique?: boolean }) => {
        if (indice?.unique) almacen.unicos.push(campo);
      },
    };
  }

  transaction(tablas: string[], modo: string, opciones?: { durability?: string }) {
    const falla = this.fabrica.fallaTransaccion ?? (this.cerrando ? "InvalidStateError" : null);
    if (falla) throw errorDom(falla);
    if (tablas.some((t) => !this.base.almacenes.has(t))) throw errorDom("NotFoundError");
    const tx = new Transaccion(this, tablas, modo);
    this.fabrica.transacciones.push({ modo, durability: opciones?.durability });
    this.base.transacciones.push(tx);
    this.planificar();
    return tx;
  }

  private planificar() {
    this.base.transacciones.forEach((tx, i) => {
      if (tx.empezada) return;
      const espera = this.base.transacciones.slice(0, i).some((otra) =>
        (otra.modo !== "readonly" || tx.modo !== "readonly") && otra.tablas.some((t) => tx.tablas.includes(t)));
      if (!espera) void tx.correr();
    });
  }

  terminar(tx: Transaccion) {
    this.base.transacciones = this.base.transacciones.filter((t) => t !== tx);
    this.planificar();
    this.soltar();
  }

  private propias() {
    return this.base.transacciones.filter((t) => t.conexion === this);
  }

  private soltar() {
    if (this.cerrando && !this.propias().length) this.base.conexiones.delete(this);
  }

  close() {
    this.cerrando = true;
    this.soltar();
  }

  /**
   * El navegador cierra la base por su cuenta (se borran los datos del sitio, se cae su proceso):
   * aborta las transacciones y avisa con `close` después.
   */
  cerrarALaFuerza() {
    this.cerrando = true;
    for (const tx of this.propias()) tx.abortar(errorDom("AbortError"));
    this.base.conexiones.delete(this);
    void tarea().then(tarea).then(tarea).then(() => this.onclose?.());
  }
}

/** Sustituye a `globalThis.indexedDB`. Los campos `falla…` provocan errores de la base. */
export class FabricaFalsa {
  private bases = new Map<string, Base>();
  aperturas = 0;
  transacciones: { modo: string; durability?: string }[] = [];
  fallaAbrir: string | null = null;
  fallaTransaccion: string | null = null;
  fallaPut: ((tabla: string) => string | null) | null = null;
  fallaConfirmar: string | null = null;
  /** Corre con los put ya hechos y la transacción todavía sin confirmar. */
  antesDeConfirmar: (() => void | Promise<void>) | null = null;

  base(nombre: string): Base {
    let base = this.bases.get(nombre);
    if (!base) {
      base = { version: 0, almacenes: new Map(), conexiones: new Set(), transacciones: [], cola: Promise.resolve() };
      this.bases.set(nombre, base);
    }
    return base;
  }

  filas(nombre: string, tabla: string): number {
    return this.base(nombre).almacenes.get(tabla)?.filas.size ?? 0;
  }

  /** La conexión abierta, para hacerle lo que haría el navegador u otra pestaña. */
  conexion(nombre: string): Conexion {
    return [...this.base(nombre).conexiones][0];
  }

  open(nombre: string, version: number) {
    const pedido = new Pedido();
    const base = this.base(nombre);
    base.cola = base.cola.then(async () => {
      await tarea();
      const falla = this.fallaAbrir ?? (version < base.version ? "VersionError" : null);
      if (falla) {
        pedido.error = errorDom(falla);
        pedido.onerror?.();
        return;
      }
      const conexion = new Conexion(base, this);
      pedido.result = conexion;
      if (version > base.version) {
        await this.avisar(base, pedido);
        base.conexiones.add(conexion);
        base.version = version;
        pedido.onupgradeneeded?.();
        await tarea();
      } else {
        base.conexiones.add(conexion);
      }
      this.aperturas++;
      pedido.onsuccess?.();
    });
    return pedido;
  }

  deleteDatabase(nombre: string) {
    const pedido = new Pedido();
    const base = this.base(nombre);
    base.cola = base.cola.then(async () => {
      await this.avisar(base, pedido);
      base.version = 0;
      base.almacenes = new Map();
      pedido.onsuccess?.();
    });
    return pedido;
  }

  /** versionchange a las abiertas; si alguna no se cierra, blocked y se espera. */
  private async avisar(base: Base, pedido: Pedido) {
    for (const conexion of [...base.conexiones]) conexion.onversionchange?.();
    await tarea();
    if (!base.conexiones.size) return;
    pedido.onblocked?.();
    while (base.conexiones.size) await tarea();
  }
}
