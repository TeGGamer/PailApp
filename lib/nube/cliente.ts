/**
 * Datos y RPC de Supabase con `fetch` (spec `ola2-cliente-nube`, 5a). No sabe de auth-js: la llave
 * de sesión llega de afuera. No reintenta ni renueva: clasifica y decide quien llama.
 * No escribe nada en la consola, y ninguna llave sale en un resultado.
 */
import type { ConfigNube } from "./config";
import {
  clasificar,
  lista,
  type Contexto,
  type Forma,
  type Operacion,
  type RespuestaCruda,
  type Resultado,
} from "./respuestas";

export const LIMITE_PETICION_MS = 20_000;

export interface DependenciasNube {
  /** null: la nube está apagada y no sale nada. */
  config: ConfigNube | null;
  fetch: typeof fetch;
  /** `null` solo si no hay sesión; si no se pudo saber (sin red al renovar), tiene que lanzar. */
  obtenerLlaveDeSesion: () => Promise<string | null>;
}

export interface Consulta {
  /** `select` de PostgREST; por defecto `*`. */
  columnas?: string;
  filtros?: readonly (readonly [columna: string, operador: "eq" | "gt", valor: string | number])[];
  orden?: string;
  limite?: number;
}

/** A qué fila se le aplica un cambio: solo si nadie la cambió desde que se vio su `revision`. */
export interface FilaACambiar {
  id: string;
  breweryId: string;
  revision: string;
}

export type DatosContexto = Partial<Omit<Contexto<unknown>, "forma">>;

const NOMBRE = /^[a-z_]+$/;

function ruta(nombre: string): string {
  if (!NOMBRE.test(nombre)) throw new Error("nombre de tabla o de función no válido");
  return nombre;
}

export function crearClienteNube({ config, fetch: pedirConFetch, obtenerLlaveDeSesion }: DependenciasNube) {
  async function pedir<T>(
    metodo: "GET" | "POST" | "PATCH",
    camino: string,
    cuerpo: object | null,
    contexto: Contexto<T>
  ): Promise<Resultado<T>> {
    if (!config) return clasificar({ tipo: "nube_apagada" }, contexto);
    let sesion: string | null;
    try {
      sesion = await obtenerLlaveDeSesion();
    } catch {
      // Falla al renovar sin red, no porque falte la sesión (eso es `null`). Su error no sale de aquí.
      return clasificar({ tipo: "sin_red" }, contexto);
    }
    if (!sesion) return clasificar({ tipo: "sin_sesion" }, contexto);

    const headers: Record<string, string> = {
      apikey: config.llave,
      Authorization: `Bearer ${sesion}`,
      Accept: "application/json",
    };
    if (cuerpo) headers["Content-Type"] = "application/json";
    // Sin la fila de vuelta no se distinguen cero filas de un cambio hecho.
    if (cuerpo && !camino.startsWith("rpc/")) headers.Prefer = "return=representation";
    const texto = cuerpo ? JSON.stringify(cuerpo) : undefined;

    const controlador = new AbortController();
    const reloj = setTimeout(() => controlador.abort(), LIMITE_PETICION_MS);
    let respuesta: RespuestaCruda;
    try {
      // `fetch` se llama suelto: como método de otro objeto, el navegador lo rechaza.
      const llegada = await pedirConFetch(`${config.url}/rest/v1/${camino}`, {
        method: metodo,
        headers,
        body: texto,
        signal: controlador.signal,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      });
      const recibido = await llegada.text();
      let json: unknown;
      try {
        json = JSON.parse(recibido);
      } catch {
        json = undefined;
      }
      respuesta = { tipo: "http", estado: llegada.status, cuerpo: json };
    } catch {
      respuesta = { tipo: "sin_red" };
    } finally {
      clearTimeout(reloj);
    }

    const resultado = clasificar(respuesta, contexto);
    // Por si algo del camino repite las cabeceras en su mensaje.
    if (resultado.clase === "fallo" && resultado.detalle) {
      resultado.detalle = resultado.detalle.split(sesion).join("[llave]").split(config.llave).join("[llave]");
    }
    return resultado;
  }

  function contextoDe<T>(operacion: Contexto<T>["operacion"], forma: Forma<T>, datos: DatosContexto): Contexto<T> {
    return {
      operacion,
      archivada: false,
      insumosSinSubir: false,
      tieneReceta: false,
      recetaReintentada: false,
      sesionRenovada: false,
      ...datos,
      forma,
    };
  }

  return {
    async leer<T>(tabla: string, consulta: Consulta, fila: Forma<T>, datos: DatosContexto = {}) {
      const parametros = new URLSearchParams({ select: consulta.columnas ?? "*" });
      for (const [columna, operador, valor] of consulta.filtros ?? []) {
        parametros.append(ruta(columna), `${operador}.${valor}`);
      }
      if (consulta.orden) parametros.set("order", consulta.orden);
      if (consulta.limite !== undefined) parametros.set("limit", String(consulta.limite));
      return pedir("GET", `${ruta(tabla)}?${parametros}`, null, contextoDe("lectura", lista(fila), datos));
    },

    async insertar<T>(tabla: string, valores: object, fila: Forma<T>, datos: DatosContexto = {}) {
      return pedir("POST", ruta(tabla), valores, contextoDe("alta", lista(fila), datos));
    },

    /** Cero filas es una respuesta válida: la lista vuelve vacía. */
    async cambiar<T>(
      tabla: string,
      de: FilaACambiar,
      valores: object,
      fila: Forma<T>,
      datos: DatosContexto = {}
    ): Promise<Resultado<T[]>> {
      if (!de.id || !de.breweryId || !de.revision) {
        throw new Error("un cambio sin id, brewery_id y revision no se envía");
      }
      const parametros = new URLSearchParams({
        id: `eq.${de.id}`,
        brewery_id: `eq.${de.breweryId}`,
        revision: `eq.${de.revision}`,
      });
      return pedir("PATCH", `${ruta(tabla)}?${parametros}`, valores, contextoDe("cambio", lista(fila), datos));
    },

    /**
     * La operación se dice siempre: una RPC que crea (`registrar_bache`, `crear_cerveceria`) es un
     * `alta`, y clasificada como otra cosa daría por rechazado lo que solo había que repetir.
     */
    async rpc<T>(
      nombre: string,
      argumentos: object,
      forma: Forma<T>,
      datos: DatosContexto & { operacion: Operacion }
    ) {
      return pedir("POST", `rpc/${ruta(nombre)}`, argumentos, contextoDe(datos.operacion, forma, datos));
    },
  };
}

export type ClienteNube = ReturnType<typeof crearClienteNube>;
