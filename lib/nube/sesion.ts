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
 * Ante un rechazo que no sea de red, la librería borra la sesión. Al renovar, pedir calma, agotar el
 * tiempo o responder algo que no es JSON (el portal de un wifi) no dice que la sesión no sirva.
 */
async function noEsRechazo(respuesta: Response): Promise<boolean> {
  if (respuesta.ok) return false;
  if (respuesta.status === 408 || respuesta.status === 429) return true;
  return respuesta.clone().json().then(() => false, () => true);
}

export function crearSesion({
  config, almacen, fetch: pedirConFetch,
  cargar = () => import("@supabase/auth-js"),
  limiteMs = LIMITE_SESION_MS, limitePeticionMs = LIMITE_PETICION_SESION_MS,
}: DependenciasSesion) {
  const oyentes = new Set<() => void>();
  let abierto: Promise<{ cliente: GoTrueClient; apagar: () => Promise<void> }> | null = null;
  let cerrando = false;

  // El límite cubre también la lectura del cuerpo: sin él, una petición colgada traba las siguientes.
  const pedirConLimite: typeof fetch = async (url, init) => {
    const respuesta = await pedirConFetch(url, {
      ...init,
      signal: AbortSignal.timeout(limitePeticionMs),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
    });
    // Para la librería, un `fetch` que falla es falta de red.
    if (String(url).includes("/token?grant_type=refresh_token") && await noEsRechazo(respuesta)) {
      throw new TypeError("sin red");
    }
    return respuesta;
  };

  async function crear({ url, llave }: ConfigNube) {
    const { GoTrueClient: Cliente } = await cargar();
    // Un cliente desechado puede tener peticiones en vuelo: ya no lee ni escribe.
    let vivo = true;
    const cliente = new Cliente({
      url: `${url}/auth/v1`,
      headers: { apikey: llave },
      storageKey: PREFIJO_SESION,
      detectSessionInUrl: false,
      fetch: pedirConLimite,
      storage: {
        getItem: (clave) => (vivo ? almacen.getItem(clave) : null),
        setItem: (clave, valor) => { if (vivo) almacen.setItem(clave, valor); },
        removeItem: (clave) => { if (vivo) almacen.removeItem(clave); },
      },
    });
    cliente.onAuthStateChange((evento) => {
      // Solo avisa: perder la sesión nunca quita ni oculta datos.
      if (evento === "SIGNED_OUT" && !cerrando) oyentes.forEach((avisar) => avisar());
    });
    return { cliente, apagar: async () => { vivo = false; await cliente.dispose(); } };
  }

  async function abrir() {
    if (!config) throw new ErrorSesion("apagada");
    abierto ??= crear(config);
    try {
      return await abierto;
    } catch {
      abierto = null;
      throw new ErrorSesion("sin_red");
    }
  }

  /** La librería borra la sesión cuando ya no sirve. Si sigue guardada, no se pudo saber: lanza. */
  function leida(sesion: SesionDeLibreria | null, error: ErrorDeLibreria | null): SesionActual | null {
    if (sesion) return deSesion(sesion);
    if (error && almacen.getItem(PREFIJO_SESION) !== null) throw new ErrorSesion(tipoDe(error));
    return null;
  }

  const aTiempo = <T>(promesa: Promise<T>) =>
    conLimite(promesa, limiteMs).catch(() => { throw new ErrorSesion("sin_red"); });

  /** `null` solo si no hay sesión. Si no se pudo saber (sin red, tiempo agotado), lanza. */
  async function obtenerSesion(): Promise<SesionActual | null> {
    if (!config) return null;
    const { cliente } = await abrir();
    const { data, error } = await aTiempo(cliente.getSession());
    return leida(data.session, error);
  }

  return {
    obtenerSesion,

    /** Para el 401: se llama una vez. */
    async renovar(): Promise<SesionActual | null> {
      if (!config) return null;
      const { cliente } = await abrir();
      const { data, error } = await aTiempo(cliente.refreshSession());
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
      const { cliente } = await abrir();
      const aviso = avisoDeLargo(codigo);
      const { data, error } = await cliente
        .verifyOtp({ email: correo.trim(), token: codigoLimpio(codigo), type: "email" })
        .catch(() => { throw new ErrorSesion("otro", aviso); });
      if (error) throw new ErrorSesion(tipoDe(error), aviso);
      if (!data.session) throw new ErrorSesion("otro", aviso);
      return { ...deSesion(data.session, aviso), aviso };
    },

    /** Solo en este equipo, y también sin red: al volver no queda sesión guardada. */
    async cerrarSesion(): Promise<void> {
      cerrando = true;
      try {
        const { cliente, apagar } = await abrir();
        // Por defecto la librería cierra todos los dispositivos.
        await conLimite(cliente.signOut({ scope: "local" }), limiteMs).catch(() => {});
        abierto = null;
        await apagar();
      } catch {
        // Apagada o sin librería que la cierre: abajo se quita igual.
      } finally {
        cerrando = false;
      }
      // Sin red la librería puede no quitarla, o seguir intentando.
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
