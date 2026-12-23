/**
 * La sesión de la cuenta (spec `ola2-cliente-nube`, 5c) sobre `@supabase/auth-js`, que solo se carga
 * con la nube encendida. Ningún error sale con el texto de la librería, el correo ni una llave.
 */
import type { GoTrueClient } from "@supabase/auth-js";
import { conLimite, PREFIJO_SESION } from "../respaldo-local";
import type { ConfigNube } from "./config";

/** Lo que se espera a saber si hay sesión. La librería, sin red, reintenta unos 30 s. */
export const LIMITE_SESION_MS = 10_000;
export const LIMITE_PETICION_SESION_MS = 20_000;
export const LARGO_CODIGO = 6;
/** La librería insiste sola: tras un 429 al renovar, esa renovación no vuelve a salir por un rato. */
export const PAUSA_TRAS_429_MS = 30_000;

const MENSAJES = {
  codigo: "El código no sirve o ya venció. Pide otro",
  espera: "Espera un poco antes de pedir otro",
  sin_red: "No hay conexión",
  apagada: "La nube no está configurada",
  otro: "No se pudo completar. Inténtalo de nuevo",
} as const;

export type TipoErrorSesion = keyof typeof MENSAJES;

export class ErrorSesion extends Error {
  constructor(readonly tipo: TipoErrorSesion, readonly aviso: string | null = null) {
    super(MENSAJES[tipo]);
    this.name = "ErrorSesion";
  }
}

/** La llave y su usuario van juntos: quien envía comprueba el usuario de la misma llave que usa. */
export interface SesionActual {
  llave: string;
  usuarioId: string;
  correo: string;
}

export type AlmacenSesion = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface DependenciasSesion {
  config: ConfigNube | null;
  almacen: AlmacenSesion;
  fetch: typeof fetch;
  cargar?: () => Promise<{ GoTrueClient: typeof GoTrueClient }>;
  limiteMs?: number;
  limitePeticionMs?: number;
  pausaMs?: number;
}

/** Un código pegado puede traer espacios. No se recorta: con otro largo fallarían todos sin explicación. */
export const codigoLimpio = (codigo: string) => codigo.replace(/\s+/g, "");

export function avisoDeLargo(codigo: string): string | null {
  const largo = codigoLimpio(codigo).length;
  return largo === LARGO_CODIGO ? null : `El código tiene ${LARGO_CODIGO} dígitos y escribiste ${largo}`;
}

interface ErrorDeLibreria {
  name?: string;
  status?: number;
  code?: string;
}

function tipoDe({ name, status, code }: ErrorDeLibreria): TipoErrorSesion {
  // Un 500 es del servidor (por ejemplo, no pudo mandar el correo): no es falta de red.
  if (name === "AuthRetryableFetchError") return status === 500 ? "otro" : "sin_red";
  if (status === 429) return "espera";
  if (code === "otp_expired") return "codigo";
  return "otro";
}

type SesionDeLibreria = { access_token: string; user?: { id?: string; email?: string } };

function deSesion(sesion: SesionDeLibreria, aviso: string | null = null): SesionActual {
  const { access_token: llave, user } = sesion;
  if (!user?.id) throw new ErrorSesion("otro", aviso);
  return { llave, usuarioId: user.id, correo: user.email ?? "" };
}

/**
 * Ante un rechazo que no sea de red, la librería borra la sesión. Al renovar, no dicen que la sesión no
 * sirva: pedir calma, agotar el tiempo, fallar el servidor, responder algo que no es JSON (el portal de
 * un wifi) o contestar bien sin traer sesión.
 */
async function noEsRechazo(respuesta: Response): Promise<boolean> {
  const { ok, status } = respuesta;
  if (status === 408 || status === 429 || status >= 500) return true;
  const cuerpo: unknown = await respuesta.clone().json().catch(() => undefined);
  if (cuerpo === undefined) return true;
  return ok && !(cuerpo as { access_token?: unknown } | null)?.access_token;
}

export function crearSesion({
  config, almacen, fetch: pedirConFetch,
  cargar = () => import("@supabase/auth-js"),
  limiteMs = LIMITE_SESION_MS, limitePeticionMs = LIMITE_PETICION_SESION_MS, pausaMs = PAUSA_TRAS_429_MS,
}: DependenciasSesion) {
  const oyentes = new Set<() => void>();
  let libreria: ReturnType<typeof cargar> | null = null;
  let abierto: ReturnType<typeof crear> | null = null;
  let cerrando = false;
  // Va atada al pedido, que lleva la llave de renovación: otra sesión no la hereda.
  let frenada = { pedido: "", hasta: 0 };

  // El límite cubre también la lectura del cuerpo: sin él, una petición colgada traba las siguientes.
  const pedirConLimite: typeof fetch = async (url, init) => {
    const renueva = String(url).includes("/token?grant_type=refresh_token");
    const pedido = String(init?.body);
    if (renueva && pedido === frenada.pedido && Date.now() < frenada.hasta) throw new TypeError("sin red");
    const respuesta = await pedirConFetch(url, {
      ...init,
      signal: AbortSignal.timeout(limitePeticionMs),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    });
    // Para la librería, un `fetch` que falla es falta de red.
    if (renueva && await noEsRechazo(respuesta)) {
      if (respuesta.status === 429) frenada = { pedido, hasta: Date.now() + pausaMs };
      throw new TypeError("sin red");
    }
    return respuesta;
  };

  function crear({ url, llave }: ConfigNube, Cliente: typeof GoTrueClient) {
    // Un cliente desechado puede tener peticiones en vuelo: ya no lee ni escribe.
    let vivo = true;
    // Al cerrar solo ve la sesión de quien salía (`undefined`: sin restricción). La de otra persona ni se
    // lee ni se quita: `signOut` espera y renueva por dentro, y para entonces puede haber entrado otra.
    let soloDe: string | null | undefined;
    const ve = () => vivo && !(soloDe !== undefined && esDeOtro(soloDe));
    const cliente = new Cliente({
      url: `${url}/auth/v1`,
      headers: { apikey: llave },
      storageKey: PREFIJO_SESION,
      detectSessionInUrl: false,
      fetch: pedirConLimite,
      storage: {
        getItem: (clave) => (ve() ? almacen.getItem(clave) : null),
        setItem: (clave, valor) => { if (vivo) almacen.setItem(clave, valor); },
        removeItem: (clave) => { if (ve()) almacen.removeItem(clave); },
      },
    });
    cliente.onAuthStateChange((evento) => {
      // Solo avisa: perder la sesión nunca quita ni oculta datos. Si hay una guardada, no se perdió.
      if (evento === "SIGNED_OUT" && !cerrando && usuarioGuardado() === null) oyentes.forEach((avisar) => avisar());
    });
    return {
      cliente,
      limitarA: (usuarioId: string | null | undefined) => { soloDe = usuarioId; },
      apagar: async () => { vivo = false; await cliente.dispose(); },
    };
  }

  /**
   * Carga la librería dentro del límite. Si no llega, la siguiente vez se pide otra vez, y con la que
   * llegue tarde no se crea ningún cliente: nada lee ni escribe.
   */
  async function abrir() {
    if (!config) throw new ErrorSesion("apagada");
    if (abierto) return abierto;
    const carga = (libreria ??= cargar());
    const { GoTrueClient: Cliente } = await conLimite(carga, limiteMs).catch(() => {
      if (libreria === carga) libreria = null;
      throw new ErrorSesion("sin_red");
    });
    return (abierto ??= crear(config, Cliente));
  }

  /** Quién está en la sesión guardada: null si no hay nadie; `undefined` si no se pudo leer el almacén. */
  function usuarioGuardado(): string | null | undefined {
    let guardada: string | null;
    try {
      guardada = almacen.getItem(PREFIJO_SESION);
    } catch {
      return undefined;
    }
    try {
      return (JSON.parse(guardada ?? "null") as SesionDeLibreria | null)?.user?.id ?? null;
    } catch {
      return null;
    }
  }

  /** ¿Hay guardada la sesión de alguien que no es `usuarioId`? */
  function esDeOtro(usuarioId: string | null) {
    const hay = usuarioGuardado();
    return typeof hay === "string" && hay !== usuarioId;
  }

  /** La librería borra la sesión cuando ya no sirve. Si sigue guardada, no se pudo saber: lanza. */
  function leida(sesion: SesionDeLibreria | null, error: ErrorDeLibreria | null): SesionActual | null {
    if (sesion) return deSesion(sesion);
    if (error && almacen.getItem(PREFIJO_SESION) !== null) throw new ErrorSesion(tipoDe(error));
    // Sin error y con alguien guardado, contestó un cliente ya desechado: no se sabe.
    if (usuarioGuardado() !== null) throw new ErrorSesion("sin_red");
    return null;
  }

  /** Un solo límite para cargar la librería y usarla: `usar` recibe lo que quede. */
  async function conCliente<T>(usar: (cliente: GoTrueClient, queda: number) => Promise<T>): Promise<T> {
    const hasta = Date.now() + limiteMs;
    const { cliente } = await abrir();
    return usar(cliente, Math.max(0, hasta - Date.now()));
  }

  const aTiempo = <T>(promesa: Promise<T>, ms: number) =>
    conLimite(promesa, ms).catch(() => { throw new ErrorSesion("sin_red"); });

  /** `null` solo si no hay sesión. Si no se pudo saber (sin red, tiempo agotado), lanza. */
  async function obtenerSesion(): Promise<SesionActual | null> {
    if (!config) return null;
    const { data, error } = await conCliente((cliente, queda) => aTiempo(cliente.getSession(), queda));
    return leida(data.session, error);
  }

  return {
    obtenerSesion,

    /** Para el 401: se llama una vez. */
    async renovar(): Promise<SesionActual | null> {
      if (!config) return null;
      const { data, error } = await conCliente((cliente, queda) => aTiempo(cliente.refreshSession(), queda));
      // Otra pestaña la renovó primero: vale la que dejó guardada.
      if (error?.name === "AuthRefreshDiscardedError") return obtenerSesion();
      return leida(data.session, error);
    },

    async pedirCodigo(correo: string): Promise<void> {
      const { cliente } = await abrir();
      const { error } = await cliente.signInWithOtp({ email: correo.trim() })
        .catch(() => { throw new ErrorSesion("otro"); });
      if (error) throw new ErrorSesion(tipoDe(error));
    },

    /** `aviso` dice que el largo no coincide; el código se envía igual. */
    async confirmarCodigo(correo: string, codigo: string): Promise<SesionActual & { aviso: string | null }> {
      const { cliente, apagar } = await abrir();
      const aviso = avisoDeLargo(codigo);
      const { data, error } = await cliente
        .verifyOtp({ email: correo.trim(), token: codigoLimpio(codigo), type: "email" })
        .catch(() => { throw new ErrorSesion("otro", aviso); });
      if (error) throw new ErrorSesion(tipoDe(error), aviso);
      if (!data.session) throw new ErrorSesion("otro", aviso);
      // La librería junta las renovaciones: una frenada, aún en curso, se llevaría la de quien entra.
      if (Date.now() < frenada.hasta) {
        abierto = null;
        await apagar();
      }
      return { ...deSesion(data.session, aviso), aviso };
    },

    /** Solo en este equipo, y también sin red: al volver no queda sesión guardada. */
    async cerrarSesion(): Promise<void> {
      cerrando = true;
      const era = usuarioGuardado();
      try {
        await conCliente(async (cliente, queda) => {
          const usado = abierto!;
          usado.limitarA(era);
          // Por defecto la librería cierra todos los dispositivos.
          await conLimite(cliente.signOut({ scope: "local" }), queda).catch(() => {});
          abierto = null;
          await usado.apagar();
        });
      } catch {
        // Apagada o sin librería que la cierre: abajo se quita igual.
      } finally {
        cerrando = false;
      }
      // Sin red la librería puede no quitarla, o seguir intentando. Si mientras tanto entró otra
      // persona, la suya se queda.
      // Si al empezar no se pudo leer, no se sabe de quién es: se quita.
      if (era !== undefined && esDeOtro(era)) return;
      for (const clave of [PREFIJO_SESION, `${PREFIJO_SESION}-user`]) almacen.removeItem(clave);
    },

    /** Avisa cuando la librería da la sesión por perdida. Devuelve cómo dejar de escuchar. */
    alPerderLaSesion(aviso: () => void): () => void {
      oyentes.add(aviso);
      return () => { oyentes.delete(aviso); };
    },
  };
}

export type Sesion = ReturnType<typeof crearSesion>;
