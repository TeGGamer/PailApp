/**
 * La cuenta dentro de la app (spec `ola2-7b-cuenta`): en qué orden se entra, se sale y se sincroniza, y
 * qué se le enseña a la persona. Sin React ni `window`: la pantalla pone los disparadores.
 *
 * Todo lo que cambia de cuenta pasa por `sinVueltas`.
 */
import { CambioDeCuenta, leerCerveceriaVisible } from "../almacen-cerveceria";
import { bachesPorPreguntar, queQuedoAMedias } from "../cuenta-local";
import { ErrorAlmacenLocal, type BaseLocal } from "../db/base-local";
import { paraContar } from "../sync-local";
import { leerConfigNube, type ConfigNube } from "./config";
import { crearBajada } from "./bajar";
import { crearCuenta, type DatosCerveceriaNueva, type PasoEntrada } from "./cuenta";
import { ErrorCuenta } from "./pedir";
import type { FilaCerveceria } from "./respuestas";
import { crearSesion, ErrorSesion, type AlmacenSesion } from "./sesion";
import { crearSincronizacion, type Candados, type Reloj } from "./sincronizar";

export const ESPERA_OTRO_CODIGO_MS = 60_000;
/** En `sessionStorage`: a quién se le pidió el código. El código, nunca. */
export const CLAVE_ESPERA = "taphaus_sesion_espera";

export type PasoPendiente = Exclude<PasoEntrada, { falta: "nada" }>;

export type Vista =
  | { que: "cargando" }
  /** Pide el correo. */
  | { que: "fuera" }
  /** `fijo`: es la cuenta cuya sesión se perdió; el correo no se cambia. */
  | { que: "codigo"; correo: string; pedirDesde: number; fijo: boolean }
  /** Hay sesión, pero no se terminó de entrar (sin red). */
  | { que: "a_medias" }
  | { que: "falta"; paso: PasoPendiente }
  | { que: "dentro"; clave: string; correo: string; nombre: string; archivada: boolean; sinCuenta: number }
  /** «Vuelve a entrar para sincronizar». */
  | { que: "perdida"; clave: string; correo: string; nombre: string };

export interface EstadoCuenta {
  vista: Vista;
  /** Hay un paso de cuenta corriendo: los botones se apagan. */
  ocupado: boolean;
  aviso: string | null;
}

/** La forma de un `BroadcastChannel`. */
export interface Canal {
  postMessage(mensaje: unknown): void;
  onmessage: ((evento: { data: unknown }) => void) | null;
  close?(): void;
}

export interface DependenciasApp {
  base: BaseLocal;
  config: ConfigNube;
  /** Donde la librería guarda la sesión (localStorage). */
  almacen: AlmacenSesion;
  /** Lo de esta pestaña (sessionStorage). */
  pestana: AlmacenSesion;
  fetch: typeof fetch;
  reloj: Reloj;
  candados?: Candados;
  canal?: Canal;
  /** La lista se vuelve a leer: cambió la cuenta o llegó algo de la nube. */
  alCambiarBaches: () => void;
  /** Solo para las pruebas. */
  limiteMs?: number;
}

const conPunto = (texto: string) => (texto.endsWith(".") ? texto : `${texto}.`);

const motivo = (error: unknown) => {
  if (error instanceof ErrorSesion) return [error.message, error.aviso].filter(Boolean).map((t) => conPunto(t!)).join(" ");
  if (error instanceof ErrorCuenta || error instanceof CambioDeCuenta || error instanceof ErrorAlmacenLocal) {
    return conPunto(error.message);
  }
  // El texto de otro error puede traer datos.
  return "No se pudo completar. Inténtalo de nuevo.";
};

export function crearAppCuenta({
  base, config, almacen, pestana, fetch: pedirConFetch, reloj, candados, canal, alCambiarBaches, limiteMs,
}: DependenciasApp) {
  const sesion = crearSesion({ config, almacen, fetch: pedirConFetch, limiteMs });
  const cuenta = crearCuenta({ base, sesion, config, fetch: pedirConFetch });
  const sinc = crearSincronizacion({ base, sesion, config, fetch: pedirConFetch, reloj, candados });
  const bajada = crearBajada({ base, sesion, config, fetch: pedirConFetch });

  let estado: EstadoCuenta = { vista: { que: "cargando" }, ocupado: false, aviso: null };
  const oyentes = new Set<() => void>();
  let detenida = false;

  function publicar(cambio: Partial<EstadoCuenta>) {
    estado = { ...estado, ...cambio };
    oyentes.forEach((f) => f());
  }

  function esperando(): { correo: string; pedirDesde: number } | null {
    try {
      const x = JSON.parse(pestana.getItem(CLAVE_ESPERA) ?? "null") as { correo?: unknown; pedirDesde?: unknown } | null;
      return typeof x?.correo === "string" && typeof x.pedirDesde === "number"
        ? { correo: x.correo, pedirDesde: x.pedirDesde } : null;
    } catch {
      return null;
    }
  }

  /** Sin `sessionStorage` solo se pierde volver a donde se estaba al recargar. */
  function anotarEspera(espera: { correo: string; pedirDesde: number } | null) {
    try {
      if (espera) pestana.setItem(CLAVE_ESPERA, JSON.stringify(espera));
      else pestana.removeItem(CLAVE_ESPERA);
    } catch {
      // Se sigue sin recordarlo.
    }
  }

  /** La cervecería abierta, con o sin sesión. */
  async function abierta(que: "dentro" | "perdida"): Promise<Vista> {
    const c = await leerCerveceriaVisible(base);
    if (!c?.id) return { que: "fuera" };
    const comun = { clave: c.clave, correo: c.correo ?? "", nombre: c.nombre };
    if (que === "perdida") return { que, ...comun };
    const sinCuenta = (await bachesPorPreguntar(base, c.clave, true)).length;
    return { que, ...comun, archivada: c.archivadaEn !== null, sinCuenta };
  }

  /** Cómo está ahora, sin terminar nada: otra pestaña puede estar a mitad de un paso. */
  async function mirar(): Promise<Vista> {
    let usuarioId: string | null = null;
    let seSabe = true;
    try {
      usuarioId = (await sesion.obtenerSesion())?.usuarioId ?? null;
    } catch {
      seSabe = false;
    }
    const antes = await queQuedoAMedias(base, usuarioId);
    if (antes.que === "sesion_perdida") return abierta(seSabe ? "perdida" : "dentro");
    if (antes.que === "normal") return abierta("dentro");
    return antes.que === "entrada_a_medias" ? { que: "a_medias" } : { que: "fuera" };
  }

  /** La vista de ahora, respetando un código o una pregunta que ya están en pantalla. */
  async function releer() {
    const vista = await mirar();
    const actual = estado.vista;
    if (actual.que === "codigo" && vista.que !== "dentro") return;
    if (actual.que === "falta" && vista.que === "a_medias") return;
    publicar({ vista });
  }

  /** Se deja lo que hubiera en pantalla y se mira otra vez. */
  const remirar = async () => publicar({ vista: await mirar() });

  /** Cambió la cuenta aquí: la lista y las otras pestañas se enteran. */
  function cambioDeCuenta() {
    canal?.postMessage("cuenta");
    alCambiarBaches();
  }

  /** Tras una vuelta puede haber llegado algo. */
  const trasLaVuelta = (vuelta: Promise<void>) => vuelta.then(() => {
    if (!detenida) alCambiarBaches();
  });

  /** Uno a la vez: un segundo toque no hace nada. */
  async function unPaso(f: () => Promise<void>) {
    if (estado.ocupado) return;
    publicar({ ocupado: true, aviso: null });
    try {
      await f();
    } catch (error) {
      publicar({ aviso: motivo(error) });
    } finally {
      publicar({ ocupado: false });
    }
  }

  async function seguir(paso: PasoEntrada) {
    if (paso.falta !== "nada") return publicar({ vista: { que: "falta", paso } });
    publicar({
      vista: await abierta("dentro"),
      aviso: paso.quedaron.length
        ? `${paso.quedaron.length === 1 ? "1 bache ya estaba" : `${paso.quedaron.length} baches ya estaban`} en la cervecería y ${paso.quedaron.length === 1 ? "sigue" : "siguen"} sin cuenta.`
        : null,
    });
    cambioDeCuenta();
  }

  /** Los pasos de entrar, sin ninguna vuelta de sincronizar en medio. */
  async function pasoDeEntrada(f: () => Promise<PasoEntrada>) {
    await sinc.sinVueltas(async () => seguir(await f()));
    void trasLaVuelta(sinc.quieto());
  }

  async function entrarConSesion() {
    try {
      await pasoDeEntrada(() => cuenta.entrar());
    } catch (error) {
      // La sesión ya está: lo que falta se reintenta sin pedir otro código.
      await remirar();
      throw error;
    }
  }

  const dejarDeEscuchar = [
    sesion.alPerderLaSesion(() => { void releer(); }),
    sinc.alCambiar((s) => {
      if (s.que === "vuelve_a_entrar" && estado.vista.que === "dentro") void releer();
    }),
  ];
  if (canal) {
    canal.onmessage = () => {
      void releer();
      alCambiarBaches();
      void trasLaVuelta(sinc.alVolverALaVentana());
    };
  }

  /** Cuántos baches de la cervecería abierta no han subido; los que esperan decisión también. */
  async function faltanPorSubir(): Promise<number> {
    const cola = await paraContar(base);
    return cola ? new Set([...cola.abiertas.map((o) => o.localId), ...cola.perdidos]).size : 0;
  }

  /** Al abrir la app. Lo que se ve en la lista no espera por esto. */
  const abrir = () => unPaso(async () => {
    const antes = await sinc.sinVueltas(() => cuenta.alAbrir());
    if (antes.que === "entrada_a_medias") return entrarConSesion();
    let vista: Vista = antes.que === "sesion_perdida" ? await abierta("perdida")
      : antes.que === "sin_cuenta" ? { que: "fuera" } : await abierta("dentro");
    const espera = esperando();
    if (espera && vista.que !== "dentro") {
      vista = { que: "codigo", ...espera, fijo: vista.que === "perdida" };
    }
    publicar({ vista });
    void trasLaVuelta(sinc.alAbrir());
  });

  return {
    /** Para las pruebas: la única sesión de la pestaña. */
    sesion,

    estado: () => estado,
    alCambiar(f: () => void) {
      oyentes.add(f);
      return () => { oyentes.delete(f); };
    },

    abrir,

    pedirCodigo: (correo: string) => unPaso(async () => {
      const actual = estado.vista;
      // Con la sesión perdida el correo es el de esa cuenta: para otra, primero se sale.
      const fijo = actual.que === "perdida" || (actual.que === "codigo" && actual.fijo);
      const para = fijo ? (actual as { correo: string }).correo : correo.trim();
      await sesion.pedirCodigo(para);
      const espera = { correo: para, pedirDesde: reloj.ahora() + ESPERA_OTRO_CODIGO_MS };
      anotarEspera(espera);
      publicar({ vista: { que: "codigo", ...espera, fijo } });
    }),

    /** Confirmar y entrar van en la misma llamada: entre medias no corre ninguna vuelta. */
    confirmar: (codigo: string) => unPaso(async () => {
      const actual = estado.vista;
      if (actual.que !== "codigo") return;
      let confirmado = false;
      try {
        await pasoDeEntrada(async () => {
          await sesion.confirmarCodigo(actual.correo, codigo);
          confirmado = true;
          anotarEspera(null);
          return cuenta.entrar();
        });
      } catch (error) {
        // Con la sesión ya puesta no se vuelve a pedir el código.
        if (confirmado) await remirar();
        throw error;
      }
    }),

    /** Deja de esperar el código. */
    cancelarCodigo: () => unPaso(async () => {
      anotarEspera(null);
      await remirar();
    }),

    /** Sale sin haber abierto ninguna cervecería: no hay nada que ocultar. */
    cancelarEntrada: () => unPaso(async () => {
      await sinc.sinVueltas(() => sesion.cerrarSesion());
      await remirar();
      cambioDeCuenta();
    }),

    /** Con la cuenta a medias, se termina de entrar; si falló al abrir, se abre otra vez. */
    reintentar: () => (estado.vista.que === "cargando" ? abrir() : unPaso(entrarConSesion)),

    crear: (datos: DatosCerveceriaNueva) => unPaso(async () => {
      const actual = estado.vista;
      if (actual.que !== "falta" || actual.paso.falta !== "nombres") return;
      const { usuario } = actual.paso;
      await pasoDeEntrada(() => cuenta.crear(usuario, datos));
    }),

    elegir: (fila: FilaCerveceria) => unPaso(async () => {
      const actual = estado.vista;
      if (actual.que !== "falta" || actual.paso.falta !== "elegir") return;
      const { usuario } = actual.paso;
      await pasoDeEntrada(() => cuenta.elegir(usuario, fila));
    }),

    responder: (sonDeAqui: boolean) => unPaso(async () => {
      const actual = estado.vista;
      if (actual.que !== "falta" || actual.paso.falta !== "son_de_aqui") return;
      const { paso } = actual;
      await pasoDeEntrada(() => cuenta.responder(paso, sonDeAqui));
    }),

    /** Desde «Cuenta», aunque ya se haya respondido. */
    volverAPreguntar: () => unPaso(async () => {
      const c = await leerCerveceriaVisible(base);
      if (!c?.usuarioId) return;
      const baches = await bachesPorPreguntar(base, c.clave, true);
      if (!baches.length) return publicar({ vista: await abierta("dentro") });
      const usuario = { id: c.usuarioId, correo: c.correo ?? "" };
      publicar({ vista: { que: "falta", paso: { falta: "son_de_aqui", usuario, clave: c.clave, nombre: c.nombre, baches } } });
    }),

    faltanPorSubir,

    /** Una vuelta ya, sin esperar las pausas, y se cuenta otra vez. */
    async intentarSubir(): Promise<number> {
      await sinc.alVolverLaRed();
      await sinc.quieto();
      alCambiarBaches();
      return faltanPorSubir();
    },

    /** Funciona sin internet. */
    salir: () => unPaso(async () => {
      const actual = estado.vista;
      const clave = actual.que === "dentro" || actual.que === "perdida" ? actual.clave
        : actual.que === "codigo" && actual.fijo ? (await leerCerveceriaVisible(base))?.clave ?? null : null;
      if (!clave) return;
      const { ocultos } = await sinc.sinVueltas(() => cuenta.salir(clave));
      anotarEspera(null);
      publicar({
        vista: { que: "fuera" },
        aviso: ocultos
          ? `Saliste. ${ocultos === 1 ? "1 bache quedó guardado y oculto" : `${ocultos} baches quedaron guardados y ocultos`} en este equipo.`
          : "Saliste.",
      });
      cambioDeCuenta();
    }),

    /** Para «Borrar todos los datos»: ninguna vuelta mientras se borra. */
    sinVueltas: <T>(f: () => Promise<T>) => sinc.sinVueltas(f),

    alGuardar: () => trasLaVuelta(sinc.alGuardar()),
    alVolverLaRed: () => trasLaVuelta(sinc.alVolverLaRed()),
    async alVolverALaVentana() {
      if (estado.vista.que === "cargando") return abrir();
      if (!estado.ocupado) await releer();
      await trasLaVuelta(sinc.alVolverALaVentana());
    },
    cadaMinuto: () => trasLaVuelta(sinc.cadaMinuto()),

    /** La vuelta en curso, si la hay. */
    quieto: () => sinc.quieto(),

    /** Para la línea de «Mis baches». */
    sincronizacion: { estado: sinc.estado, alCambiar: sinc.alCambiar },

    /** «Es este»: sin ninguna vuelta en medio. Necesita internet. */
    async esEste(operacionId: string, batchId: string) {
      const r = await sinc.sinVueltas(() => bajada.esEste(operacionId, batchId));
      alCambiarBaches();
      return r;
    },

    detener() {
      detenida = true;
      dejarDeEscuchar.forEach((f) => f());
      if (canal) canal.onmessage = null;
      canal?.close?.();
      oyentes.clear();
      return sinc.detener();
    },
  };
}

export type AppCuenta = ReturnType<typeof crearAppCuenta>;

/**
 * La de la app de verdad: la sesión en `localStorage`, lo de la pestaña en `sessionStorage`, y el
 * candado y el canal entre pestañas si el navegador los tiene. null: la configuración no sirve.
 */
export function crearAppDeNavegador(base: BaseLocal, alCambiarBaches: () => void): AppCuenta | null {
  const config = leerConfigNube();
  if (!config) return null;
  return crearAppCuenta({
    base, config, alCambiarBaches,
    almacen: window.localStorage,
    pestana: window.sessionStorage,
    fetch: (url, init) => window.fetch(url, init),
    reloj: {
      ahora: () => Date.now(),
      programar(ms, f) {
        const id = window.setTimeout(f, ms);
        return () => window.clearTimeout(id);
      },
    },
    candados: navigator.locks,
    canal: typeof BroadcastChannel === "undefined"
      ? undefined : (new BroadcastChannel("paila-cuenta") as unknown as Canal),
  });
}
