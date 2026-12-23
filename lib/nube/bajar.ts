/**
 * Leer los baches de la nube: la bajada (spec `ola2-sincronizar` 6b; contrato `ola2-cuenta-sync` §4) y
 * «es este» (§5), que necesita la fila entera del candidato. Pide y comprueba; lo que se guarda lo
 * guarda `sync-local`. Cuándo corre no está aquí.
 */
import type { BaseLocal } from "../db/base-local";
import {
  anotarArchivada, enlazar, estadoBajada, guardarPagina, guardarRelectura, ponerEpoca, porReleer,
  type Bajada, type Enlace,
} from "../sync-local";
import type { ClienteNube, DatosContexto } from "./cliente";
import { crearPedirComo, motivoDeCorte, type DependenciasPedir } from "./pedir";
import {
  formaCambios, formaFilaBache, formaFilaConId,
  type Fallo, type FilaBache, type Forma, type Resultado,
} from "./respuestas";

export const PAGINA = 200;
/**
 * Las líneas y los ids locales de la receta y de los insumos propios (la fila solo guarda sus uuid).
 * `total` es la cuenta de líneas: el servidor entrega hasta cierto número de filas y la lista podría
 * venir cortada sin error. Es el `count` sin paréntesis, que PostgREST da sin configurar nada.
 */
const COLUMNAS = "*,bache_insumos(*,insumos_propios(local_id)),total:bache_insumos(count),recetas(local_id)";
/** Páginas descartadas seguidas antes de dejarlo para la próxima vuelta. */
const MAX_DESCARTADAS = 5;

export type ResultadoBajada =
  | { que: "completa" }
  | { que: "sin_cuenta" }
  | {
    que: "parar";
    motivo: "sin_sesion" | "otro_usuario" | "sin_red" | "cambio_cuenta" | "sin_acceso" | "lineas_cortadas" | "nube";
    codigo?: string;
    /** Se arregla solo: la próxima vuelta lo intenta. */
    pasajero?: true;
  };

type Parada = Extract<ResultadoBajada, { que: "parar" }>;

export type ResultadoEsEste =
  | { que: Exclude<Enlace, "cambio" | "movida"> }
  | { que: "sin_cuenta" }
  | Parada;

class Alto extends Error {
  constructor(readonly parada: Parada) {
    super(parada.motivo);
  }
}

const parar = (motivo: Parada["motivo"], codigo?: string, pasajero?: boolean) =>
  new Alto({ que: "parar", motivo, ...(codigo && { codigo }), ...(pasajero && { pasajero: true as const }) });

type BacheBajado = FilaBache & { total: [{ count: number }] };

/** La fila con lo que se pidió junto: sin sus líneas y su cuenta no se guarda. */
const formaBacheBajado: Forma<BacheBajado> = (c) => {
  const fila = formaFilaBache(c) as BacheBajado | null;
  return fila && typeof fila.local_id === "string" && typeof fila.receta_congelada === "object" &&
    fila.receta_congelada !== null && Array.isArray(fila.bache_insumos) &&
    typeof fila.total?.[0]?.count === "number" ? fila : null;
};

const entera = (f: BacheBajado) => f.bache_insumos!.length === f.total[0].count;

const formaMembresia: Forma<{ id: string; archivada_en: string | null }> = (c) => {
  const fila = formaFilaConId(c) as { id: string; archivada_en: string | null } | null;
  return fila && (fila.archivada_en === null || typeof fila.archivada_en === "string") ? fila : null;
};

export function crearBajada({ base, seguir = () => true, ...dependencias }: DependenciasPedir & {
  base: BaseLocal;
  /** Se pregunta antes de cada petición: con false la bajada se para. */
  seguir?: () => boolean;
}) {
  const pedirComo = crearPedirComo(dependencias);

  /** Cada petición: la cuenta sigue abierta, y va con la llave de su usuario. */
  async function leer<T>(cuenta: Bajada, consulta: (cliente: ClienteNube, datos: DatosContexto) => Promise<Resultado<T>>) {
    if (!seguir() || (await estadoBajada(base))?.activa !== cuenta.activa) throw parar("cambio_cuenta");
    const r = await pedirComo(cuenta.usuarioId, consulta);
    if (r.clase === "ok") return r.datos;
    const f = r as Fallo;
    if (f.codigo === "sin_red") throw parar("sin_red");
    if (f.codigo === "PGRST301" || f.sigue === "renovar_sesion") throw parar("sin_sesion", f.codigo);
    throw parar("nube", f.codigo, f.sigue === "reintentar");
  }

  /**
   * Sin esto, a quien sacaron la nube le responde vacío, sin error, y parecería que no queda nada.
   * De paso se guarda si la cervecería está archivada.
   */
  async function exigirMiembro(cuenta: Bajada) {
    const [fila] = await leer(cuenta, (cliente, datos) =>
      cliente.leer("cervecerias", { filtros: [["id", "eq", cuenta.activa]] }, formaMembresia, datos));
    if (!fila) throw parar("sin_acceso");
    if (await anotarArchivada(base, cuenta.activa, fila.archivada_en) === "cambio") throw parar("cambio_cuenta");
  }

  /** La época de la nube; null: todavía no hay ningún cambio. */
  async function leerEpoca(cuenta: Bajada) {
    const filas = await leer(cuenta, (cliente, datos) =>
      cliente.leer("cerveceria_cambios", { filtros: [["brewery_id", "eq", cuenta.activa]] }, formaCambios, datos));
    return filas[0]?.epoca ?? null;
  }

  const leerBaches = (cuenta: Bajada, filtros: [string, "eq" | "gt", string | number][], paginado: boolean) =>
    leer(cuenta, (cliente, datos) => cliente.leer("baches", {
      columnas: COLUMNAS, filtros: [["brewery_id", "eq", cuenta.activa], ...filtros],
      ...(paginado && { orden: "cambio.asc", limite: PAGINA }),
    }, formaBacheBajado, datos));

  /**
   * A la que llegó sin todas sus líneas se la pide sola. Conserva el `cambio` de la página: el de la
   * relectura puede ser posterior y la marca saltaría lo que hay en medio.
   */
  async function completar(cuenta: Bajada, filas: BacheBajado[]) {
    const completas: BacheBajado[] = [];
    for (const fila of filas) {
      if (entera(fila)) {
        completas.push(fila);
        continue;
      }
      const [sola] = await leerBaches(cuenta, [["id", "eq", fila.id]], false);
      if (!sola || !entera(sola)) throw parar("lineas_cortadas");
      completas.push({ ...sola, cambio: fila.cambio });
    }
    return completas;
  }

  async function todo(inicio: Bajada): Promise<ResultadoBajada> {
    await exigirMiembro(inicio);
    let epoca = await leerEpoca(inicio);
    for (let descartadas = 0; descartadas < MAX_DESCARTADAS;) {
      const cuenta = await estadoBajada(base);
      if (cuenta?.activa !== inicio.activa) throw parar("cambio_cuenta");
      if (cuenta.epoca !== epoca) {
        // Época vacía donde había una: antes de anotarlo, que no sea que ya no es miembro.
        if (epoca === null) await exigirMiembro(cuenta);
        if (await ponerEpoca(base, cuenta, epoca) === "cambio") throw parar("cambio_cuenta");
        continue;
      }
      const filas = await completar(cuenta, await leerBaches(cuenta, [["cambio", "gt", cuenta.marca]], true));
      // La época se lee después de las filas: entre una y otra pudieron restaurar la nube.
      const despues = await leerEpoca(cuenta);
      if (despues !== epoca) {
        epoca = despues;
        descartadas++;
        continue;
      }
      // Una fila que no pasa de la marca no la haría avanzar nunca.
      if (filas.some((f) => f.cambio <= cuenta.marca)) throw parar("nube", "respuesta_inesperada");
      if (epoca === null && !filas.length) await exigirMiembro(cuenta);
      const paso = await guardarPagina(base, cuenta, cuenta.marca, filas);
      if (paso === "cambio") throw parar("cambio_cuenta");
      if (paso === "movida") descartadas++;
      else if (!filas.length) return { que: "completa" };
      else descartadas = 0;                    // solo cuentan las seguidas
    }
    throw parar("nube", "no_se_asienta", true);
  }

  async function releerTodo(inicio: Bajada): Promise<ResultadoBajada> {
    for (const { localId, id } of await porReleer(base)) {
      const cuenta = await estadoBajada(base);
      if (cuenta?.activa !== inicio.activa) throw parar("cambio_cuenta");
      const [fila] = await leerBaches(cuenta, [["id", "eq", id]], false);
      if (fila && !entera(fila)) throw parar("lineas_cortadas");
      // Con otra época primero hay que bajar: la lectura se deja para después.
      if (await leerEpoca(cuenta) !== cuenta.epoca) continue;
      if (fila && await guardarRelectura(base, cuenta, localId, fila) === "cambio") throw parar("cambio_cuenta");
    }
    return { que: "completa" };
  }

  async function esEsteDe(inicio: Bajada, operacionId: string, batchId: string): Promise<ResultadoEsEste> {
    // A quien sacaron el candidato «no le aparece», y su alta volvería a la cola para ser rechazada.
    await exigirMiembro(inicio);
    for (let descartadas = 0; descartadas < MAX_DESCARTADAS; descartadas++) {
      const cuenta = await estadoBajada(base);
      if (cuenta?.activa !== inicio.activa) throw parar("cambio_cuenta");
      const [fila] = await completar(cuenta, await leerBaches(cuenta, [["id", "eq", batchId]], false));
      const epoca = await leerEpoca(cuenta);
      if (epoca !== cuenta.epoca) {
        if (await ponerEpoca(base, cuenta, epoca) === "cambio") throw parar("cambio_cuenta");
        continue;
      }
      const que = await enlazar(base, cuenta, operacionId, batchId, fila ?? null);
      if (que === "cambio") throw parar("cambio_cuenta");
      if (que !== "movida") return { que };
    }
    throw parar("nube", "no_se_asienta", true);
  }

  async function correr<T>(
    trabajo: (cuenta: Bajada) => Promise<T>
  ): Promise<T | Parada | { que: "sin_cuenta" }> {
    const cuenta = await estadoBajada(base);
    if (!cuenta) return { que: "sin_cuenta" };
    try {
      return await trabajo(cuenta);
    } catch (error) {
      if (error instanceof Alto) return error.parada;
      const motivo = motivoDeCorte(error);
      if (motivo) return { que: "parar", motivo };
      throw error;
    }
  }

  return {
    /** Todo lo que cambió desde la última vez, página por página, hasta una vacía. */
    bajar: () => correr(todo),
    /** «Es este»: el candidato de un posible duplicado es el mismo bache. Necesita red. */
    esEste: (operacionId: string, batchId: string) =>
      correr((cuenta) => esEsteDe(cuenta, operacionId, batchId)),
    /** Los marcados con `releer` que ya no tienen nada sin cerrar, uno por uno por su `id`. */
    releer: () => correr(releerTodo),
  };
}

export type Bajador = ReturnType<typeof crearBajada>;
