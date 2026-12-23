/**
 * Subir los baches de la cola (spec `ola2-sincronizar` 6a; contrato `ola2-cuenta-sync` §3). Pide y
 * decide; lo que se guarda lo guarda `sync-local`. Cuándo corre y cuánto espera no está aquí.
 */
import type { BaseLocal } from "../db/base-local";
import type { CampoSync, EstadoSincronizacion, ParamsRegistrarBache } from "../db/tipos-bd";
import {
  aceptar, aceptarAjeno, anotar, chocar, porSubir, sigueVigente, tomarParaEnviar, type Envio, type Guardado,
} from "../sync-local";
import type { ClienteNube, DatosContexto } from "./cliente";
import { altaDeReceta, cambioDeBache, deFilaBache, mismosOcho, paraRegistrar, tieneLoEnviado } from "./convertir";
import { crearPedirComo, ErrorCuenta, type DependenciasPedir } from "./pedir";
import {
  formaFilaBache, formaFilaConId, formaRegistrarBache,
  type Fallo, type FilaBache, type Forma, type RespuestaRegistrarBache, type Resultado,
} from "./respuestas";
import { ErrorSesion } from "./sesion";

export const YA_NO_ESTA = "Ya no está en la nube";

export type ResultadoEnvio =
  /** La nube la hizo. */
  | { que: "subida" }
  /** Quedó escrita en la cola: conflicto, duplicado, rechazo o error. Las demás siguen. */
  | { que: "anotada"; estado: EstadoSincronizacion["estado"] }
  | { que: "espera_insumos" }
  /** No le tocaba o ya la había cerrado otra pestaña. */
  | { que: "nada" }
  /** No sale nada más hasta que alguien haga algo o vuelva la red. */
  | { que: "parar"; motivo: "sin_sesion" | "otro_usuario" | "sin_red" | "cambio_cuenta" | "cola"; codigo?: string };

const formaCerveceria: Forma<{ id: string; archivada_en: string | null }> = (c) =>
  formaFilaConId(c) && "archivada_en" in (c as object) ? (c as { id: string; archivada_en: string | null }) : null;

/** Corta la operación en curso con el resultado que hay que devolver. */
class Alto extends Error {
  constructor(readonly resultado: ResultadoEnvio) {
    super(resultado.que);
  }
}

export interface DependenciasSubida extends DependenciasPedir {
  base: BaseLocal;
}

export function crearSubida({ base, ...dependencias }: DependenciasSubida) {
  const pedirComo = crearPedirComo(dependencias);

  function guardado(que: Guardado, resultado: ResultadoEnvio): ResultadoEnvio {
    if (que === "guardada") return resultado;
    return que === "cambio" ? { que: "parar", motivo: "cambio_cuenta" } : { que: "nada" };
  }

  async function subida(envio: Envio, fila: FilaBache) {
    return guardado(await aceptar(base, envio, fila), { que: "subida" });
  }

  async function anotada(envio: Envio, estado: EstadoSincronizacion) {
    return guardado(await anotar(base, envio, estado), { que: "anotada", estado: estado.estado });
  }

  async function conflicto(envio: Envio, fila: FilaBache) {
    return guardado(await chocar(base, envio, fila), { que: "anotada", estado: "conflicto" });
  }

  async function fallar(envio: Envio, f: Fallo): Promise<ResultadoEnvio> {
    // Sin estado nuevo es la sesión o la nube apagada: la operación no cambia.
    if (f.estadoCola === null) {
      return { que: "parar", motivo: f.codigo === "nube_apagada" ? "cola" : "sin_sesion", codigo: f.codigo };
    }
    const escrito = await anotada(envio, f.estadoCola === "rechazada"
      ? { estado: "rechazada", motivo: f.motivo!, mensaje: f.detalle ?? f.codigo }
      : { estado: "error", mensaje: f.codigo });
    if (escrito.que !== "anotada" || f.sigue !== "parar_cola") return escrito;
    return { que: "parar", motivo: "cola", codigo: f.codigo };
  }

  /** Cada petición: la misma cuenta y época del envío, y la llave de su usuario. */
  async function pedir<T>(
    envio: Envio, hacer: (cliente: ClienteNube, datos: DatosContexto) => Promise<Resultado<T>>
  ): Promise<Resultado<T>> {
    if (!(await sigueVigente(base, envio.sello))) throw new Alto({ que: "parar", motivo: "cambio_cuenta" });
    return pedirComo(envio.usuarioId, (cliente, datos) => hacer(cliente, { ...datos, archivada: envio.archivada }));
  }

  /** Una lectura que falla nunca rechaza la operación: se reintenta. */
  async function leer<T>(envio: Envio, tabla: string, filtros: [string, string][], forma: Forma<T>): Promise<T[]> {
    const r = await pedir(envio, (cliente, datos) =>
      cliente.leer(tabla, { filtros: filtros.map(([columna, valor]) => [columna, "eq", valor] as const) }, forma, datos));
    if (r.clase === "ok") return r.datos;
    const f = r as Fallo;
    throw new Alto(await fallar(envio, f.estadoCola === "rechazada" ? { ...f, estadoCola: "error", sigue: "reintentar" } : f));
  }

  /** La receta va antes que su bache, y se busca cada vez: sin mirar, el segundo bache la repetiría. */
  async function asegurarReceta(envio: Envio, payload: ParamsRegistrarBache): Promise<Fallo | null> {
    const local = payload.bache.recipeLocalId;
    if (!local) return null;
    const buscar = () => leer(envio, "recetas", [["brewery_id", envio.sello.activa], ["local_id", local]], formaFilaConId);
    if ((await buscar()).length) return null;
    const alta = await pedir(envio, (cliente, datos) =>
      cliente.insertar("recetas", altaDeReceta(envio.sello.activa, payload), formaFilaConId, datos));
    if (alta.clase === "ok") return null;
    const fallo = alta as Fallo;
    // Otro equipo la creó entre la lectura y el alta.
    return fallo.codigo === "23505" && (await buscar()).length ? null : fallo;
  }

  async function registrar(envio: Envio): Promise<ResultadoEnvio> {
    const { op, sello } = envio;
    const payload = op.payload as ParamsRegistrarBache;
    for (let recetaReintentada = false; ; recetaReintentada = true) {
      const sinReceta = await asegurarReceta(envio, payload);
      if (sinReceta) return fallar(envio, sinReceta);
      const r = await pedir(envio, (cliente, datos) =>
        cliente.rpc("registrar_bache", paraRegistrar(sello.activa, op.operacionId, payload), formaRegistrarBache, {
          ...datos, operacion: "alta", tieneReceta: !!payload.bache.recipeLocalId, recetaReintentada,
        }));
      if (r.clase === "posible_duplicado") {
        return anotada(envio, { estado: "posible_duplicado", candidatos: r.candidatos });
      }
      if (r.clase === "fallo") {
        if (r.sigue === "subir_receta") continue;
        return fallar(envio, r);
      }
      // El posible duplicado ya salió por su rama.
      const { estado, bache: fila } = r.datos as Extract<RespuestaRegistrarBache, { bache: FilaBache }>;
      // «Existente» es la fila de ahora: solo es la mía si nadie la tocó desde mi alta.
      const mia = estado === "registrado" || (fila.ultima_operacion_id === op.operacionId && fila.deleted_at === null &&
        mismosOcho(deFilaBache(fila, { epoca: sello.epoca }), payload.bache));
      if (mia) return subida(envio, fila);
      return guardado(await aceptarAjeno(base, envio, fila), { que: "subida" });
    }
  }

  /** Cero filas no es un error: se mira qué hay. */
  async function sinCambiar(envio: Envio, enviado: Record<string, unknown>): Promise<ResultadoEnvio> {
    const { registro, sello } = envio;
    const [fila] = await leer(envio, "baches", [["id", registro.id], ["brewery_id", sello.activa]], formaFilaBache);
    if (fila && tieneLoEnviado(fila, enviado)) return subida(envio, fila);
    if (fila && fila.revision !== registro.origen?.revision) return conflicto(envio, fila);
    const [cerveceria] = await leer(envio, "cervecerias", [["id", sello.activa]], formaCerveceria);
    if (cerveceria && !fila) return anotada(envio, { estado: "error", mensaje: YA_NO_ESTA });
    const motivo = cerveceria?.archivada_en ? "archivada" : "sin_permiso";
    return anotada(envio, { estado: "rechazada", motivo, mensaje: motivo });
  }

  async function cambiar(envio: Envio): Promise<ResultadoEnvio> {
    const { op, registro, sello } = envio;
    const enviado = cambioDeBache(op.accion as "cambio" | "baja", op.payload as CampoSync, op.operacionId);
    if (!registro.id) return anotada(envio, { estado: "error", mensaje: "sin_id" });
    const revision = registro.origen?.revision;
    // Sin base no se envía: se mira primero la fila.
    if (!revision) return sinCambiar(envio, enviado);
    const r = await pedir(envio, (cliente, datos) =>
      cliente.cambiar("baches", { id: registro.id, breweryId: sello.activa, revision }, enviado, formaFilaBache, datos));
    if (r.clase !== "ok") return fallar(envio, r as Fallo);
    return r.datos.length ? subida(envio, r.datos[0]) : sinCambiar(envio, enviado);
  }

  async function subir(operacionId: string): Promise<ResultadoEnvio> {
    const tomada = await tomarParaEnviar(base, operacionId);
    if (tomada.que !== "enviar") return tomada;
    try {
      return await (tomada.envio.op.accion === "rpc" ? registrar(tomada.envio) : cambiar(tomada.envio));
    } catch (error) {
      if (error instanceof Alto) return error.resultado;
      if (error instanceof ErrorCuenta) {
        return { que: "parar", motivo: error.tipo === "otro_usuario" ? "otro_usuario" : "sin_sesion" };
      }
      if (error instanceof ErrorSesion) return { que: "parar", motivo: "sin_red" };
      throw error;
    }
  }

  return {
    subir,
    /** Una pasada en el orden de la cola. Devuelve por qué se paró, o null si la recorrió toda. */
    async subirCola(): Promise<Extract<ResultadoEnvio, { que: "parar" }> | null> {
      for (const operacionId of await porSubir(base)) {
        const resultado = await subir(operacionId);
        if (resultado.que === "parar") return resultado;
      }
      return null;
    },
  };
}

export type Subida = ReturnType<typeof crearSubida>;
