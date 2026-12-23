/**
 * Entrar, salir y abrir la app con cuenta (spec `ola2-cliente-nube` 5c; contrato §2). Une el cliente
 * de datos, lo que se guarda en el equipo y la sesión. No tiene pantalla: devuelve qué falta preguntar.
 */
import type { BacheLocal } from "../almacen-baches";
import { leerCerveceriaVisible } from "../almacen-cerveceria";
import {
  activar, bachesPorPreguntar, guardarCerveceria, pasarSinCuenta, queQuedoAMedias, responderNoSon,
  salirLocal, terminarSalida, type ResultadoSalida, type UsuarioCuenta,
} from "../cuenta-local";
import type { BaseLocal } from "../db/base-local";
import { conLimite } from "../respaldo-local";
import { crearClienteNube, type ClienteNube, type DatosContexto } from "./cliente";
import type { ConfigNube } from "./config";
import {
  formaCambios, formaCrearCerveceria,
  type FilaCerveceria, type Forma, type Resultado,
} from "./respuestas";
import type { Sesion, SesionActual } from "./sesion";

/** Lo que `salir` espera a saber la época: sesión, petición y renovación juntas. */
export const LIMITE_EPOCA_MS = 10_000;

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

export type PasoEntrada =
  | { falta: "nombres"; usuario: UsuarioCuenta }
  | { falta: "elegir"; usuario: UsuarioCuenta; cervecerias: FilaCerveceria[] }
  | { falta: "son_de_aqui"; usuario: UsuarioCuenta; clave: string; nombre: string; baches: BacheLocal[] }
  /** `quedaron`: localId que la cervecería ya tenía; siguen «sin cuenta». */
  | { falta: "nada"; clave: string; quedaron: string[] };

export interface DatosCerveceriaNueva {
  nombre: string;
  nombrePersona: string;
  /** Sin ellos, los pone la base: CO, America/Bogota y COP. */
  pais?: string;
  zonaHoraria?: string;
  moneda?: string;
}

export type AlAbrir =
  | { que: "normal" }
  | { que: "sin_cuenta" }
  /** Llamar a `entrar`. */
  | { que: "entrada_a_medias" }
  | { que: "sesion_perdida"; clave: string }
  /** No se pudo saber si hay sesión (sin red): se ve todo, sin pedir que vuelva a entrar. */
  | { que: "sin_saber"; clave: string };

export interface DependenciasCuenta {
  base: BaseLocal;
  sesion: Sesion;
  config: ConfigNube | null;
  fetch: typeof fetch;
  limiteEpocaMs?: number;
}

const formaCerveceria: Forma<FilaCerveceria> = (c) =>
  formaCrearCerveceria({ estado: "existente", cerveceria: c })?.cerveceria ?? null;

function datosDe<T>(resultado: Resultado<T>): T {
  if (resultado.clase === "ok") return resultado.datos;
  if (resultado.clase !== "fallo") throw new ErrorCuenta("nube");
  throw new ErrorCuenta(resultado.sigue === "reintentar" ? "sin_red" : "nube", resultado.codigo);
}

export function crearCuenta({
  base, sesion, config, fetch: pedirConFetch, limiteEpocaMs = LIMITE_EPOCA_MS,
}: DependenciasCuenta) {
  function suya(actual: SesionActual | null, usuarioId: string): SesionActual {
    if (!actual) throw new ErrorCuenta("sin_sesion");
    if (actual.usuarioId !== usuarioId) throw new ErrorCuenta("otro_usuario");
    return actual;
  }
  const exigirMismo = async (usuarioId: string) => { suya(await sesion.obtenerSesion(), usuarioId); };

  /**
   * Cada petición va con la llave de `usuarioId`, nunca con la de quien haya entrado después. Cuando
   * `vigente` deja de serlo, ya nadie espera la respuesta: no se pide ni se renueva nada más.
   */
  async function pedirComo<T>(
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
  }

  async function abrirCon(usuario: UsuarioCuenta, fila: FilaCerveceria): Promise<PasoEntrada> {
    const { clave, nombre } = await guardarCerveceria(base, fila, usuario);
    const baches = await bachesPorPreguntar(base, clave);
    if (baches.length) return { falta: "son_de_aqui", usuario, clave, nombre, baches };
    await exigirMismo(usuario.id);
    await activar(base, clave, usuario.id);
    return { falta: "nada", clave, quedaron: [] };
  }

  return {
    /** Con la sesión ya confirmada por código. */
    async entrar(): Promise<PasoEntrada> {
      const actual = await sesion.obtenerSesion();
      if (!actual) throw new ErrorCuenta("sin_sesion");
      const usuario = { id: actual.usuarioId, correo: actual.correo };
      // Primero termina la salida de la cuenta anterior. La época no se lee: esta llave no la ve.
      const antes = await queQuedoAMedias(base, usuario.id);
      if (antes.que === "otro_usuario") await salirLocal(base, antes.clave, undefined);
      if (antes.que === "otro_usuario" || antes.que === "salida_a_medias") await terminarSalida(base);

      const filas = datosDe(await pedirComo(usuario.id, (cliente, datos) =>
        cliente.leer("cervecerias", { orden: "creado_en" }, formaCerveceria, datos)));
      if (!filas.length) return { falta: "nombres", usuario };
      if (filas.length > 1) return { falta: "elegir", usuario, cervecerias: filas };
      return abrirCon(usuario, filas[0]);
    },

    /** La primera cervecería. Repetirlo devuelve la misma. */
    async crear(usuario: UsuarioCuenta, datos: DatosCerveceriaNueva): Promise<PasoEntrada> {
      const pedir = () => pedirComo(usuario.id, (cliente, contexto) => cliente.rpc("crear_cerveceria", {
        p_local_id: "principal",
        p_nombre: datos.nombre,
        p_pais: datos.pais ?? null,
        p_zona_horaria: datos.zonaHoraria ?? null,
        p_moneda: datos.moneda ?? null,
        p_nombre_mostrado: datos.nombrePersona,
      }, formaCrearCerveceria, { ...contexto, operacion: "alta" }));
      let resultado = await pedir();
      // Otro equipo la estaba creando a la vez: ahora ya está y la devuelve.
      if (resultado.clase === "fallo" && resultado.codigo === "23505") resultado = await pedir();
      return abrirCon(usuario, datosDe(resultado).cerveceria);
    },

    /** Cuando había más de una. */
    elegir: abrirCon,

    async responder(
      paso: Extract<PasoEntrada, { falta: "son_de_aqui" }>, sonDeAqui: boolean
    ): Promise<PasoEntrada> {
      const { usuario, clave } = paso;
      const mostrados = paso.baches.map((b) => b.localId);
      await exigirMismo(usuario.id);
      if (!sonDeAqui) {
        await responderNoSon(base, clave, mostrados);
        await activar(base, clave, usuario.id);
        return { falta: "nada", clave, quedaron: [] };
      }
      const pasados = await pasarSinCuenta(base, clave, mostrados, usuario.id);
      // Ya no son los que se mostraron: se pregunta otra vez.
      if (!pasados.movidos) return { ...paso, baches: pasados.baches };
      return { falta: "nada", clave, quedaron: pasados.quedaron };
    },

    /**
     * `clave` es la cervecería que se está viendo, o null si todavía no hay ninguna abierta. Si no es
     * la activa, no se sale ni se cierra la sesión. Una salida a medias sí se termina.
     */
    async salir(clave: string | null): Promise<ResultadoSalida> {
      let epoca: string | null | undefined;
      let esperando = true;
      try {
        const cuenta = await leerCerveceriaVisible(base);
        if (clave && cuenta?.clave === clave && cuenta.usuarioId) {
          const leida = pedirComo(cuenta.usuarioId, (cliente, datos) =>
            cliente.leer("cerveceria_cambios", { filtros: [["brewery_id", "eq", clave]] }, formaCambios, datos),
          () => esperando);
          const filas = datosDe(await conLimite(leida, limiteEpocaMs));
          epoca = filas[0]?.epoca ?? null;
        }
      } catch {
        // Sin época se sale igual, con las reglas de sin red.
      } finally {
        esperando = false;
      }
      const resultado = await salirLocal(base, clave ?? "", epoca, clave !== null);
      await sesion.cerrarSesion();
      await terminarSalida(base);
      return resultado;
    },

    /** Termina lo que quedó a medias. Sin sesión o sin red no se borra ni se oculta nada. */
    async alAbrir(): Promise<AlAbrir> {
      let usuarioId: string | null = null;
      let seSabe = true;
      try {
        usuarioId = (await sesion.obtenerSesion())?.usuarioId ?? null;
      } catch {
        seSabe = false;
      }
      const antes = await queQuedoAMedias(base, usuarioId);
      switch (antes.que) {
        case "salida_a_medias":
          await sesion.cerrarSesion();
          await terminarSalida(base);
          return { que: "sin_cuenta" };
        case "otro_usuario":
          // La sesión es la del que entra: no se cierra, y con ella no se lee la época del anterior.
          await salirLocal(base, antes.clave, undefined);
          await terminarSalida(base);
          return { que: "entrada_a_medias" };
        case "sesion_perdida":
          return seSabe ? antes : { que: "sin_saber", clave: antes.clave };
        case "entrada_a_medias":
          return { que: "entrada_a_medias" };
        default:
          return { que: antes.que };
      }
    },
  };
}

export type Cuenta = ReturnType<typeof crearCuenta>;
