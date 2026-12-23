/** Pedir a la nube con la llave de una persona concreta. Lo comparten entrar y salir, y la subida. */
import { crearClienteNube, type ClienteNube, type DatosContexto } from "./cliente";
import type { ConfigNube } from "./config";
import type { Resultado } from "./respuestas";
import { ErrorSesion, type Sesion, type SesionActual } from "./sesion";

const MENSAJES = {
  sin_sesion: "Vuelve a entrar",
  otro_usuario: "Entró otra cuenta. Vuelve a empezar",
  sin_red: "No se pudo conectar con la nube. Inténtalo de nuevo",
  nube: "La nube no pudo completarlo",
} as const;

export class ErrorCuenta extends Error {
  /** `codigo` es el de la base o el HTTP; nunca su mensaje. */
  constructor(readonly tipo: keyof typeof MENSAJES, readonly codigo = "") {
    super(MENSAJES[tipo]);
    this.name = "ErrorCuenta";
  }
}

export interface DependenciasPedir {
  sesion: Sesion;
  config: ConfigNube | null;
  fetch: typeof fetch;
}

/** Por qué no se pudo pedir con esa persona; null: es otro error. */
export function motivoDeCorte(error: unknown): "sin_sesion" | "otro_usuario" | "sin_red" | null {
  if (error instanceof ErrorSesion) return "sin_red";
  if (!(error instanceof ErrorCuenta)) return null;
  return error.tipo === "otro_usuario" ? "otro_usuario" : "sin_sesion";
}

/** La sesión, solo si es de `usuarioId`. */
export function suya(actual: SesionActual | null, usuarioId: string): SesionActual {
  if (!actual) throw new ErrorCuenta("sin_sesion");
  if (actual.usuarioId !== usuarioId) throw new ErrorCuenta("otro_usuario");
  return actual;
}

/**
 * Cada petición va con la llave de `usuarioId`, nunca con la de quien haya entrado después. Cuando
 * `vigente` deja de serlo, ya nadie espera la respuesta: no se pide ni se renueva nada más.
 */
export function crearPedirComo({ sesion, config, fetch: pedirConFetch }: DependenciasPedir) {
  return async function pedirComo<T>(
    usuarioId: string, pedir: (cliente: ClienteNube, datos: DatosContexto) => Promise<Resultado<T>>,
    vigente: () => boolean = () => true
  ): Promise<Resultado<T>> {
    let actual = await sesion.obtenerSesion();
    for (let sesionRenovada = false; ; sesionRenovada = true) {
      if (!vigente()) throw new ErrorCuenta("sin_red");
      const { llave } = suya(actual, usuarioId);
      const cliente = crearClienteNube({ config, fetch: pedirConFetch, obtenerLlaveDeSesion: async () => llave });
      const resultado = await pedir(cliente, { sesionRenovada });
      if (!vigente() || resultado.clase !== "fallo" || resultado.sigue !== "renovar_sesion") return resultado;
      actual = await sesion.renovar();
    }
  };
}
