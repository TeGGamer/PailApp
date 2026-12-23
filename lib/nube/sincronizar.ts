/**
 * Cuándo se sincroniza (spec `ola2-sincronizar` 6d; contrato `ola2-cuenta-sync` §3): sube, baja y relee,
 * una vuelta a la vez. Los disparadores, el reloj y el candado llegan de afuera: no toca `window`.
 *
 * Para salir o cambiar de cuenta hay que pasar por `sinVueltas`.
 */
import type { BaseLocal } from "../db/base-local";
import type { OperacionCola } from "../db/tipos-bd";
import { colaAbierta, porSubir, YA_NO_ESTA } from "../sync-local";
import { crearBajada, type ResultadoBajada } from "./bajar";
import type { DependenciasPedir } from "./pedir";
import { crearSubida } from "./subir";

/** Tras el primer, segundo y tercer fallo de una operación; del cuarto en adelante, la última. */
export const ESPERAS_MS = [5_000, 30_000, 120_000, 600_000];
export const CANDADO = "paila-sincronizar";

export type EstadoPantalla =
  | { que: "sin_cuenta" }
  | { que: "sincronizado" }
  | { que: "subiendo" }
  | { que: "sin_red" }
  | { que: "vuelve_a_entrar" }
  /** `cuantos`: baches con conflicto, rechazo, posible duplicado o que ya no están en la nube. */
  | { que: "decidir"; cuantos: number }
  /** Algo que no se conoce y no se arregla esperando (contrato §3, «cualquier otra»). */
  | { que: "fallo"; codigo: string };

export interface Reloj {
  ahora(): number;
  /** Devuelve cómo cancelarlo. */
  programar(ms: number, f: () => void): () => void;
}

/** La forma de `navigator.locks`. Sin él también es seguro: la cola y el sello lo cuidan. */
export interface Candados {
  request(nombre: string, f: () => Promise<unknown>): Promise<unknown>;
}

export interface DependenciasSincronizacion extends DependenciasPedir {
  base: BaseLocal;
  reloj: Reloj;
  candados?: Candados;
}

/** Cómo terminó una vuelta. `cortada`: salieron o cambió la cuenta. `frenada`: no se pide más por ahora. */
type Fin =
  | { que: "bien" | "cortada" | "frenada" | "sin_sesion" | "sin_red" }
  | { que: "fallo"; codigo: string };

const pideDecidir = ({ sincronizacion: s }: OperacionCola) =>
  s.estado === "conflicto" || s.estado === "rechazada" || s.estado === "posible_duplicado" ||
  (s.estado === "error" && s.mensaje === YA_NO_ESTA);

function deBajada(r: ResultadoBajada): Fin {
  if (r.que === "completa") return { que: "bien" };
  if (r.que === "sin_cuenta" || r.motivo === "cambio_cuenta") return { que: "cortada" };
  if (r.motivo === "sin_sesion" || r.motivo === "otro_usuario") return { que: "sin_sesion" };
  if (r.motivo === "sin_red" || r.pasajero) return { que: "sin_red" };
  return { que: "fallo", codigo: r.codigo ?? r.motivo };
}

export function crearSincronizacion({ base, reloj, candados, ...nube }: DependenciasSincronizacion) {
  let pausas = 0, apagada = false;
  const seguir = () => !pausas && !apagada;
  const subida = crearSubida({ base, ...nube });
  const bajada = crearBajada({ base, ...nube, seguir });

  /** Hasta cuándo no se reintenta cada operación que falló. No se guarda: al reabrir prueba una vez. */
  const esperas = new Map<string, number>();
  /** Las que dieron un código desconocido: se muestran mientras sigan con ese error. */
  const desconocidas = new Map<string, string>();
  const oyentes = new Set<(estado: EstadoPantalla) => void>();
  let estado: EstadoPantalla = { que: "sin_cuenta" };

  function publicar(nuevo: EstadoPantalla) {
    if (JSON.stringify(nuevo) === JSON.stringify(estado)) return;
    estado = nuevo;
    oyentes.forEach((avisar) => avisar(nuevo));
  }

  async function subirTodo(activa: string): Promise<Fin> {
    for (const operacionId of await porSubir(base)) {
      if (!seguir() || (await colaAbierta(base))?.activa !== activa) return { que: "cortada" };
      // Solo se salta la suya: las de otros baches siguen.
      if ((esperas.get(operacionId) ?? 0) > reloj.ahora()) continue;
      desconocidas.delete(operacionId);
      const r = await subida.subir(operacionId);
      const op = (await colaAbierta(base))?.abiertas.find((o) => o.operacionId === operacionId);
      const error = op?.sincronizacion.estado === "error" ? op.sincronizacion.mensaje : null;
      if (error === null) esperas.delete(operacionId);
      else esperas.set(operacionId, reloj.ahora() + ESPERAS_MS[Math.min(op!.intentos, ESPERAS_MS.length) - 1]);
      if (r.que === "parar") {
        if (r.motivo === "cambio_cuenta") return { que: "cortada" };
        if (r.motivo === "sin_red") return { que: "sin_red" };
        if (r.motivo !== "cola") return { que: "sin_sesion" };
        desconocidas.set(operacionId, r.codigo!);
        return { que: "frenada" };
      }
      // Sin red fallarían todas igual; y con un 429 no se insiste. La próxima vuelta se salta esta.
      if (error === "sin_red") return { que: "sin_red" };
      if (error === "429") return { que: "frenada" };
    }
    return { que: "bien" };
  }

  async function publicarFin(fin: Fin) {
    const cola = await colaAbierta(base);
    if (!cola) return publicar({ que: "sin_cuenta" });
    if (fin.que === "sin_sesion") return publicar({ que: "vuelve_a_entrar" });
    if (fin.que === "sin_red") return publicar({ que: "sin_red" });
    const codigo = fin.que === "fallo" ? fin.codigo : cola.abiertas
      .filter((o) => o.sincronizacion.estado === "error")
      .map((o) => desconocidas.get(o.operacionId)).find((c) => c !== undefined);
    if (codigo !== undefined) return publicar({ que: "fallo", codigo });
    const cuantos = new Set(cola.abiertas.filter(pideDecidir).map((o) => o.localId)).size;
    if (cuantos) return publicar({ que: "decidir", cuantos });
    publicar({ que: cola.abiertas.length ? "subiendo" : "sincronizado" });
  }

  async function vuelta() {
    if (!seguir()) return;
    const cola = await colaAbierta(base);
    if (!cola) {
      esperas.clear();
      return publicar({ que: "sin_cuenta" });
    }
    // Un problema se sigue mostrando mientras se prueba otra vez.
    if (estado.que === "sin_cuenta" || (estado.que === "sincronizado" && cola.abiertas.length)) {
      publicar({ que: "subiendo" });
    }
    let fin = await subirTodo(cola.activa);
    if (fin.que === "bien") fin = deBajada(await bajada.bajar());
    if (fin.que === "bien") fin = deBajada(await bajada.releer());
    if (fin.que !== "cortada") await publicarFin(fin);
  }

  // `async`: si el candado lanza al pedirlo, que llegue como promesa rechazada.
  const conCandado = async <T>(f: () => Promise<T>): Promise<T> =>
    candados ? candados.request(CANDADO, f) as Promise<T> : f();

  let corriendo: Promise<void> | null = null;
  let otra = false, olvidar = false;
  let cancelar: (() => void) | null = null;

  function sinReintento() {
    cancelar?.();
    cancelar = null;
  }

  function programarReintento() {
    sinReintento();
    if (!seguir()) return;
    const ahora = reloj.ahora();
    const proxima = Math.min(...[...esperas.values()].filter((hasta) => hasta > ahora));
    if (Number.isFinite(proxima)) cancelar = reloj.programar(proxima - ahora, () => { void disparar(); });
  }

  async function girar() {
    try {
      while (otra && seguir()) {
        otra = false;
        await conCandado(async () => {
          if (olvidar) {
            olvidar = false;
            esperas.clear();
          }
          await vuelta();
        });
      }
    } catch (error) {
      // Nada se escribe en la consola: el texto puede traer datos.
      publicar({ que: "fallo", codigo: (error as Error).name === "ErrorAlmacenLocal" ? "almacen" : "inesperado" });
    } finally {
      corriendo = null;
      programarReintento();
    }
  }

  /** Si ya hay una vuelta, al terminar se hace otra; una sola, lleguen los disparadores que lleguen. */
  function disparar(reintentarYa = false): Promise<void> {
    if (reintentarYa) olvidar = true;
    if (!seguir()) return Promise.resolve();
    otra = true;
    return corriendo ??= girar();
  }

  return {
    alAbrir: () => disparar(true),
    alGuardar: () => disparar(),
    alVolverLaRed: () => disparar(true),
    alVolverALaVentana: () => disparar(),
    /** Cada minuto, con la app a la vista. */
    cadaMinuto: () => disparar(),

    estado: () => estado,
    /** Devuelve cómo dejar de escuchar. */
    alCambiar(avisar: (estado: EstadoPantalla) => void): () => void {
      oyentes.add(avisar);
      return () => { oyentes.delete(avisar); };
    },
    /** La vuelta en curso, si la hay. */
    quieto: () => corriendo ?? Promise.resolve(),

    /**
     * Para salir o cambiar de cuenta: la vuelta se corta, se espera lo que ya salió y `f` corre sin
     * ninguna vuelta, tampoco de otra pestaña si hay candado.
     */
    async sinVueltas<T>(f: () => Promise<T>): Promise<T> {
      pausas++;
      sinReintento();
      try {
        await corriendo;
        return await conCandado(f);
      } finally {
        pausas--;
        void disparar();
      }
    },

    /** Al cerrar la app: no empieza ni reintenta nada más. */
    detener() {
      apagada = true;
      sinReintento();
      oyentes.clear();
      return corriendo ?? Promise.resolve();
    },
  };
}

export type Sincronizacion = ReturnType<typeof crearSincronizacion>;
