/**
 * La app de verdad, sin tocar nada de verdad: antes de cargarla se cambian `localStorage`,
 * `sessionStorage`, `indexedDB` y `BroadcastChannel` de la ventana. Todo lo de memoria se pierde al recargar y la base de
 * prueba se borra al entrar, así que recargar es «empezar de cero».
 */
export const NOMBRE_PRUEBA = "taphaus_prueba_pantallas";

export interface Memoria extends Storage {
  datos: Map<string, string>;
}

export function memoria(): Memoria {
  const datos = new Map<string, string>();
  return {
    datos,
    get length() { return datos.size; },
    key: (i: number) => [...datos.keys()][i] ?? null,
    getItem: (clave: string) => datos.get(clave) ?? null,
    setItem: (clave: string, valor: string) => { datos.set(clave, String(valor)); },
    removeItem: (clave: string) => { datos.delete(clave); },
    clear: () => { datos.clear(); },
  };
}

/** Toda base que la app pida por su nombre abre una de prueba. */
export const nombreDePrueba = (nombre: string) =>
  nombre === "taphaus_bitacora_local" ? NOMBRE_PRUEBA : `taphaus_prueba_${nombre}`;

export async function aislar(ventana: Window) {
  const local = memoria();
  const sesion = memoria();
  const real = ventana.indexedDB;
  const fabrica = {
    open: (nombre: string, version?: number) => real.open(nombreDePrueba(nombre), version),
    deleteDatabase: (nombre: string) => real.deleteDatabase(nombreDePrueba(nombre)),
    cmp: (a: unknown, b: unknown) => real.cmp(a, b),
  };
  // Los canales también: la librería de la sesión avisa a las otras pestañas del mismo origen.
  const Real = (ventana as Window & typeof globalThis).BroadcastChannel;
  const canal = Real && class extends Real {
    constructor(nombre: string) {
      super(nombreDePrueba(nombre));
    }
  };
  const cambios = [
    ["localStorage", local], ["sessionStorage", sesion], ["indexedDB", fabrica], ["BroadcastChannel", canal],
  ] as const;
  for (const [nombre, valor] of cambios) {
    Object.defineProperty(ventana, nombre, { configurable: true, get: () => valor });
    // Sin esto no se carga la app: antes nada que escribir en lo real.
    if ((ventana as unknown as Record<string, unknown>)[nombre] !== valor) {
      throw new Error("Este navegador no deja aislar la prueba. No se abre nada.");
    }
  }
  await new Promise<void>((resolve, reject) => {
    const pedido = real.deleteDatabase(NOMBRE_PRUEBA);
    pedido.onsuccess = () => resolve();
    pedido.onerror = () => reject(new Error("No se pudo borrar la base de prueba."));
    pedido.onblocked = () => reject(new Error("Cierra la otra pestaña de la prueba y recarga."));
  });
  return { local, sesion };
}
