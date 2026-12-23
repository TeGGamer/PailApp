/**
 * Cuándo se sincroniza (spec `ola2-sincronizar` 6d; contrato `ola2-cuenta-sync` §3): sube, baja y relee,
 * una vuelta a la vez. Los disparadores, el reloj y el candado llegan de afuera: no toca `window`.
 *
 * Para salir o cambiar de cuenta hay que pasar por `sinVueltas`.
 */
import type { BaseLocal } from "../db/base-local";
import type { OperacionCola } from "../db/tipos-bd";
import { colaAbierta, paraContar, porSubir, YA_NO_ESTA } from "../sync-local";
import { crearBajada, type ResultadoBajada } from "./bajar";
import type { DependenciasPedir } from "./pedir";
import { crearSubida } from "./subir";

/** Tras el primer, segundo y tercer fallo de una operación; del cuarto en adelante, la última. */
export const ESPERAS_MS = [5_000, 30_000, 120_000, 600_000];
export const CANDADO = "paila-sincronizar";
/** Lo que `sinVueltas` espera a la vuelta en curso y al candado, juntos. */
export const TOPE_SALIR_MS = 5_000;

export type Principal =
  | { que: "sin_cuenta" }
  | { que: "sincronizado" }
  | { que: "subiendo" }
  | { que: "sin_red" }
  | { que: "vuelve_a_entrar" }
  | { que: "decidir" }
  /** Algo que no se conoce y no se arregla esperando (contrato §3, «cualquier otra»). */
  | { que: "fallo"; codigo: string };

/**
 * Las cuentas van siempre, tape lo que tape el estado: un conflicto se resuelve también sin red.
 * En baches: `porDecidir`, con conflicto, rechazo, posible duplicado o que ya no están en la nube;
 * `porSubir`, el resto de los que tienen algo sin subir.
 */
export interface Cuentas {
  porDecidir: number;
  porSubir: number;
}

export type EstadoPantalla = Principal & Cuentas;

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

type Cola = Awaited<ReturnType<typeof paraContar>>;

const pideDecidir = ({ sincronizacion: s }: OperacionCola) =>
  s.estado === "conflicto" || s.estado === "rechazada" || s.estado === "posible_duplicado" ||
  (s.estado === "error" && s.mensaje === YA_NO_ESTA);

function contar({ abiertas, perdidos }: { abiertas: OperacionCola[]; perdidos: string[] }): Cuentas {
  const decidir = new Set([...perdidos, ...abiertas.filter(pideDecidir).map((o) => o.localId)]);
  const subir = new Set(abiertas.map((o) => o.localId).filter((id) => !decidir.has(id)));
  return { porDecidir: decidir.size, porSubir: subir.size };
}

function deBajada(r: ResultadoBajada): Fin {
  if (r.que === "completa") return { que: "bien" };
  if (r.que === "sin_cuenta" || r.motivo === "cambio_cuenta") return { que: "cortada" };
  if (r.motivo === "sin_sesion" || r.motivo === "otro_usuario") return { que: "sin_sesion" };
  if (r.motivo === "sin_red" || r.pasajero) return { que: "sin_red" };
  return { que: "fallo", codigo: r.codigo ?? r.motivo };
}

export function crearSincronizacion({ base, reloj, candados, ...nube }: DependenciasSincronizacion) {
  let pausas = 0, apagada = false;
  const puede = () => !pausas && !apagada;
  /** Cada `sinVueltas` deja cortada para siempre la vuelta que hubiera, aunque siga esperando algo. */
  let corte = 0, enCurso = 0;
  const seguir = () => puede() && enCurso === corte;
  const subida = crearSubida({ base, ...nube });
  const bajada = crearBajada({ base, ...nube, seguir });

  /** Hasta cuándo no se reintenta cada operación que falló. No se guarda: al reabrir prueba una vez. */
  const esperas = new Map<string, number>();
  /** Paradas seguidas que no tocaron la operación: alargan su espera como un intento más, sin sumarlo. */
  const paradas = new Map<string, number>();
  const olvidarEsperas = () => {
    esperas.clear();
    paradas.clear();
  };
  /** Las que dieron un código desconocido: se muestran mientras sigan con ese error. */
  const desconocidas = new Map<string, string>();
  const oyentes = new Set<(estado: EstadoPantalla) => void>();
  const SIN_CUENTA: EstadoPantalla = { que: "sin_cuenta", porDecidir: 0, porSubir: 0 };
  let estado = SIN_CUENTA as EstadoPantalla;

  /** La cuenta de la que habla `estado`. */
  let deQuien: string | null = null;
  /** Turnos de las lecturas de la cola: la pedida y la última que se publicó. */
  let pedidas = 0, publicada = 0;

  function publicar(nuevo: EstadoPantalla) {
    if (JSON.stringify(nuevo) === JSON.stringify(estado)) return;
    estado = nuevo;
    oyentes.forEach((avisar) => avisar(nuevo));
  }

  /** La última vuelta llegó hasta el final: las esperas que ya vencieron siguen debiéndose. */
  let entera = false;
  /** La última vuelta pidió volver a entrar: reintentar solo no sirve de nada. */
  let sinSesion = false;

  /** Se olvidan las de operaciones que ya no están en error: otra pestaña pudo resolverlas. */
  async function olvidarResueltas() {
    const enError = new Set((await colaAbierta(base))?.abiertas
      .filter((o) => o.sincronizacion.estado === "error").map((o) => o.operacionId));
    for (const operacionId of esperas.keys()) {
      if (enError.has(operacionId)) continue;
      esperas.delete(operacionId);
      paradas.delete(operacionId);
    }
  }

  /** Lee la cola y la publica, salvo que ya se haya publicado una pedida después: esta llega tarde. */
  async function leer(publicarla: (cola: Cola) => void): Promise<Cola> {
    const mia = ++pedidas;
    const cola = await paraContar(base);
    if (mia > publicada) {
      publicada = mia;
      publicarla(cola);
    }
    return cola;
  }

  async function subirTodo(activa: string): Promise<Fin> {
    for (const operacionId of await porSubir(base)) {
      const cola = await colaAbierta(base);
      if (!seguir() || cola?.activa !== activa) return { que: "cortada" };
      // Solo se salta la suya: las de otros baches siguen. Si falta más que la última espera, el reloj
      // del equipo se corrigió hacia atrás: se prueba ya.
      const falta = (esperas.get(operacionId) ?? 0) - reloj.ahora();
      if (falta > 0 && falta <= ESPERAS_MS.at(-1)!) continue;
      desconocidas.delete(operacionId);
      const antes = cola.abiertas.find((o) => o.operacionId === operacionId);
      const r = await subida.subir(operacionId);
      // Sin sesión no llegó a probarse: su espera no se toca y al volver a entrar le toca.
      if (r.que === "parar" && (r.motivo === "sin_sesion" || r.motivo === "otro_usuario")) return { que: "sin_sesion" };
      const op = (await colaAbierta(base))?.abiertas.find((o) => o.operacionId === operacionId);
      const error = op?.sincronizacion.estado === "error" ? op.sincronizacion.mensaje : null;
      if (error === null) {
        esperas.delete(operacionId);
        paradas.delete(operacionId);
      } else {
        const igual = r.que === "parar" && op!.intentos === antes?.intentos &&
          JSON.stringify(op!.sincronizacion) === JSON.stringify(antes.sincronizacion);
        const sinProbar = igual ? (paradas.get(operacionId) ?? 0) + 1 : 0;
        paradas.set(operacionId, sinProbar);
        esperas.set(operacionId, reloj.ahora() + ESPERAS_MS[Math.min(op!.intentos + sinProbar, ESPERAS_MS.length) - 1]);
      }
      if (r.que === "parar") {
        if (r.motivo === "cambio_cuenta") return { que: "cortada" };
        if (r.motivo === "sin_red") return { que: "sin_red" };
        desconocidas.set(operacionId, r.codigo!);
        return { que: "frenada" };
      }
      // Sin red fallarían todas igual; y con un 429 no se insiste. La próxima vuelta se salta esta.
      if (error === "sin_red") return { que: "sin_red" };
      if (error === "429") return { que: "frenada" };
    }
    return { que: "bien" };
  }

  const publicarFin = (fin: Fin, activa: string) => leer((cola) => {
    // Otra pestaña cambió de cuenta justo al final: de esa todavía no se bajó nada.
    if (cola?.activa !== activa) return publicarInicio(cola);
    deQuien = activa;
    const cuentas = contar(cola);
    if (fin.que === "sin_sesion") return publicar({ que: "vuelve_a_entrar", ...cuentas });
    if (fin.que === "sin_red") return publicar({ que: "sin_red", ...cuentas });
    const codigo = fin.que === "fallo" ? fin.codigo : cola.abiertas
      .filter((o) => o.sincronizacion.estado === "error")
      .map((o) => desconocidas.get(o.operacionId)).find((c) => c !== undefined);
    if (codigo !== undefined) return publicar({ que: "fallo", codigo, ...cuentas });
    if (cuentas.porDecidir) return publicar({ que: "decidir", ...cuentas });
    publicar({ que: cuentas.porSubir || !cola.completa ? "subiendo" : "sincronizado", ...cuentas });
  });

  /**
   * Antes de pedir nada: las cuentas de ahora, y un problema se sigue mostrando mientras se prueba. De
   * otra cuenta no se hereda nada: ni el problema ni «sincronizado». Este tampoco si la bajada no está
   * completa: en otra pestaña pueden haber salido y vuelto a entrar a la misma.
   */
  function publicarInicio(cola: Cola) {
    const misma = deQuien === cola?.activa;
    deQuien = cola?.activa ?? null;
    if (!cola) return publicar(SIN_CUENTA);
    const cuentas = contar(cola);
    if (misma && (estado.que === "sin_red" || estado.que === "vuelve_a_entrar" || estado.que === "fallo")) {
      return publicar({ ...estado, ...cuentas });
    }
    if (cuentas.porDecidir) return publicar({ que: "decidir", ...cuentas });
    if (!misma || !cola.completa || estado.que !== "sincronizado" || cuentas.porSubir) {
      publicar({ que: "subiendo", ...cuentas });
    }
  }

  async function vuelta() {
    if (!puede()) return;
    enCurso = corte;
    const cola = await leer(publicarInicio);
    if (!cola) return olvidarEsperas();
    let fin = await subirTodo(cola.activa);
    if (fin.que === "bien") fin = deBajada(await bajada.bajar());
    if (fin.que === "bien") fin = deBajada(await bajada.releer());
    if (fin.que === "cortada") return;
    sinSesion = fin.que === "sin_sesion";
    await publicarFin(fin, cola.activa);
    await olvidarResueltas();
    entera = true;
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
    // Volver a entrar dispara (`sinVueltas`), y siguen el minuto y volver a la ventana.
    if (!puede() || sinSesion) return;
    const ahora = reloj.ahora();
    // La que venció durante la vuelta se prueba en un rato, no al instante, para no girar sin parar.
    const horas = [...esperas.values()].flatMap((hasta) =>
      hasta > ahora ? [hasta] : entera ? [ahora + ESPERAS_MS[0]] : []);
    // Un disparador que llegó en una vuelta que falló no se pierde. Se espera, para no girar sin parar.
    if (otra) horas.push(ahora + ESPERAS_MS[0]);
    const proxima = Math.min(...horas);
    if (Number.isFinite(proxima)) cancelar = reloj.programar(proxima - ahora, () => { void disparar(); });
  }

  async function girar() {
    try {
      while (otra && puede()) {
        otra = false;
        entera = false;
        sinSesion = false;
        await conCandado(async () => {
          if (olvidar) {
            olvidar = false;
            olvidarEsperas();
          }
          await vuelta();
        });
      }
    } catch (error) {
      // Nada se escribe en la consola: el texto puede traer datos.
      publicar({ ...estado, que: "fallo", codigo: (error as Error).name === "ErrorAlmacenLocal" ? "almacen" : "inesperado" });
    } finally {
      corriendo = null;
      programarReintento();
    }
  }

  /** Si ya hay una vuelta, al terminar se hace otra; una sola, lleguen los disparadores que lleguen. */
  function disparar(reintentarYa = false): Promise<void> {
    if (reintentarYa) olvidar = true;
    if (!puede()) return Promise.resolve();
    otra = true;
    // Sin esperar el candado: lo recién guardado se ve ya. Si la base falla, lo dirá la vuelta.
    void leer(publicarInicio).catch(() => {});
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
     * ninguna vuelta, tampoco de otra pestaña si hay candado. Con tope: pasado `TOPE_SALIR_MS`, `f`
     * corre igual, que toda respuesta tardía comprueba la cuenta y la época antes de guardar.
     */
    async sinVueltas<T>(f: () => Promise<T>): Promise<T> {
      pausas++;
      corte++;
      sinReintento();
      try {
        return await new Promise<T>((listo, mal) => {
          let empezo = false;
          const correr = async () => {
            if (empezo) return;
            empezo = true;
            cancelarTope();
            try {
              listo(await f());
            } catch (error) {
              mal(error);
            }
          };
          const cancelarTope = reloj.programar(TOPE_SALIR_MS, () => { void correr(); });
          void Promise.resolve(corriendo).then(() => conCandado(correr)).catch(correr);
        });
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
