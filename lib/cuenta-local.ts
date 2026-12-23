/**
 * Entrar y salir de una cuenta en este equipo (spec `ola2-cliente-nube` 5b, contrato §2). No sabe de
 * red ni de sesión: el usuario y lo que respondió el servidor llegan como datos. Cada paso es una
 * transacción, así que un corte lo deja entero o sin hacer. Ante la duda, se queda y se oculta.
 */
import type { BacheLocal } from "./almacen-baches";
import { CambioDeCuenta } from "./almacen-cerveceria";
import type { FilaCola } from "./almacen-insumos-propios";
import { transaccion, type BaseLocal, type Filas } from "./db/base-local";
import {
  CLAVE_AJUSTES,
  type AjustesLocales, type CampoSync, type CerveceriaLocal, type InsumoPropioGuardado,
} from "./db/tipos-bd";
import type { FilaCerveceria } from "./nube/respuestas";
import type { CodigoMoneda } from "./regiones/monedas";
import { cerveceriaValida } from "./respaldo-local";

export interface UsuarioCuenta {
  id: string;
  correo: string;
}

const TODAS = ["insumos", "baches", "cola", "cervecerias", "ajustes"] as const;
const CUENTA = ["cervecerias", "ajustes"] as const;

function ajustesDe(filas: Filas): AjustesLocales {
  return (filas.ajustes as AjustesLocales[])[0]
    ?? { clave: CLAVE_AJUSTES, activa: null, saliendo: false, noSonDe: {} };
}

function guardarAjustes(filas: Filas, ajustes: AjustesLocales) {
  filas.ajustes[0] = ajustes;
}

/** Los pasos de entrar solo valen sin salida a medias y sin otra cuenta abierta (§1.9). */
function exigirLibre(filas: Filas, clave: string): AjustesLocales {
  const ajustes = ajustesDe(filas);
  if (ajustes.saliendo || (ajustes.activa !== null && ajustes.activa !== clave)) throw new CambioDeCuenta();
  return ajustes;
}

const cerveceria = (filas: Filas, clave: string) =>
  (filas.cervecerias as CerveceriaLocal[]).find((c) => c.clave === clave);

function cuentaDe(filas: Filas, clave: string): CerveceriaLocal {
  const fila = cerveceria(filas, clave);
  if (!fila || fila.id === "") throw new Error("Esa cervecería no está en este equipo.");
  return fila;
}

/** Para abrir la cuenta: paso libre, y la cervecería es de quien tiene la sesión. */
function exigirSuya(filas: Filas, clave: string, usuarioId: string): AjustesLocales {
  const ajustes = exigirLibre(filas, clave);
  if (!usuarioId || cuentaDe(filas, clave).usuarioId !== usuarioId) {
    throw new Error("La sesión es de otro usuario: no se abre la cervecería.");
  }
  return ajustes;
}

/** Los registros «sin cuenta», también los dados de baja. */
function esSinCuenta(filas: Filas) {
  const fila = (filas.cervecerias as CerveceriaLocal[]).find((c) => c.id === "");
  return (r: { breweryId: string }) => !!fila && (r.breweryId === fila.clave || r.breweryId === fila.localId);
}

const activosSinCuenta = (filas: Filas) => {
  const sin = esSinCuenta(filas);
  return (filas.baches as BacheLocal[]).filter((b) => !b.deletedAt && sin(b));
};

/**
 * La cervecería que devolvió el servidor. Si ya estaba por una restauración, se refresca con lo que
 * el servidor dice hoy y se completan su usuario y su correo; lo que ya bajó no se toca.
 */
export function guardarCerveceria(
  base: BaseLocal, fila: FilaCerveceria, usuario: UsuarioCuenta
): Promise<CerveceriaLocal> {
  return transaccion(base, CUENTA, "readwrite", (filas) => {
    if (!usuario.id) throw new Error("Falta identificar la cuenta.");
    exigirLibre(filas, fila.id);
    const delServidor = {
      nombre: fila.nombre, pais: fila.pais, zonaHoraria: fila.zona_horaria,
      moneda: fila.moneda as CodigoMoneda, archivadaEn: fila.archivada_en,
    };
    // Lo que se guarde aquí tiene que poder volver desde una copia.
    if (!cerveceriaValida({ ...delServidor, clave: fila.id, id: fila.id, localId: fila.id })) {
      throw new Error("La cervecería llegó incompleta de la nube: no se guardó.");
    }
    const previa = cerveceria(filas, fila.id);
    if (!previa) {
      const nueva: CerveceriaLocal = {
        clave: fila.id, id: fila.id, localId: fila.id, ...delServidor,
        usuarioId: usuario.id, correo: usuario.correo, marca: 0, epoca: null, completa: false,
      };
      filas.cervecerias.push(nueva);
      return nueva;
    }
    if (previa.usuarioId && previa.usuarioId !== usuario.id) {
      throw new Error("Esa cervecería está en este equipo con otro usuario.");
    }
    return Object.assign(previa, delServidor, {
      usuarioId: usuario.id, correo: previa.correo || usuario.correo,
    });
  });
}

/**
 * Los baches «sin cuenta» por los que hay que preguntar: todos, si alguno no se ha respondido.
 * Desde Cuenta, `volverAPreguntar` los trae aunque ya se hayan respondido.
 */
export function bachesPorPreguntar(base: BaseLocal, clave: string, volverAPreguntar = false): Promise<BacheLocal[]> {
  return transaccion(base, ["baches", "cervecerias", "ajustes"], "readonly", (filas) => {
    const baches = activosSinCuenta(filas);
    const respondidos = new Set(ajustesDe(filas).noSonDe[clave]);
    return volverAPreguntar || baches.some((b) => !respondidos.has(b.localId)) ? baches : [];
  });
}

function anotarNoSon(filas: Filas, ajustes: AjustesLocales, clave: string, localIds: readonly string[]) {
  const respondidos = [...new Set([...(ajustes.noSonDe[clave] ?? []), ...localIds])];
  guardarAjustes(filas, { ...ajustes, noSonDe: { ...ajustes.noSonDe, [clave]: respondidos } });
}

export type ResultadoPaso =
  /** `quedaron`: localId que la cervecería ya tenía; siguen «sin cuenta». */
  | { movidos: true; quedaron: string[] }
  | { movidos: false; baches: BacheLocal[] };

type Movible = { breweryId: string; localId: string };
type OpMovible = { breweryId: string; localId: string; entidad: string; payload: unknown };

/**
 * «Sí, son de aquí»: todo lo «sin cuenta» pasa a la cervecería con su cola, también lo dado de baja
 * y los insumos propios. La cuenta queda abierta en la misma transacción: un corte no puede dejar los
 * baches movidos y sin verse. Si ya no son los que se mostraron, no se mueve ni se abre nada.
 */
export function pasarSinCuenta(
  base: BaseLocal, clave: string, mostrados: readonly string[], usuarioId: string
): Promise<ResultadoPaso> {
  return transaccion(base, TODAS, "readwrite", (filas): ResultadoPaso => {
    const ajustes = exigirSuya(filas, clave, usuarioId);
    const activos = activosSinCuenta(filas);
    const vistos = new Set(mostrados);
    if (activos.length !== vistos.size || !activos.every((b) => vistos.has(b.localId))) {
      return { movidos: false, baches: activos };
    }
    const sin = esSinCuenta(filas);
    const baches = filas.baches as Movible[];
    const insumos = filas.insumos as Movible[];
    const cola = filas.cola as OpMovible[];
    const suyo = (entidad: string, localId: string) => `${entidad} ${localId}`;
    // Lo que la cervecería ya tiene, como registro o como huella: nunca se pisa ni se junta.
    const ocupados = new Set([
      ...baches.filter((b) => b.breweryId === clave).map((b) => suyo("bache", b.localId)),
      ...insumos.filter((i) => i.breweryId === clave).map((i) => suyo("insumo_propio", i.localId)),
      ...cola.filter((o) => o.breweryId === clave).map((o) => suyo(o.entidad, o.localId)),
    ]);
    const quedaron = new Set<string>();
    const pasa = (entidad: string, r: Movible) => {
      if (!sin(r)) return false;
      if (!ocupados.has(suyo(entidad, r.localId))) return true;
      quedaron.add(r.localId);
      return false;
    };
    for (const b of baches) if (pasa("bache", b)) b.breweryId = clave;
    for (const i of insumos) if (pasa("insumo_propio", i)) i.breweryId = clave;
    for (const op of cola) {
      if (!pasa(op.entidad, op)) continue;
      op.breweryId = clave;
      const payload = op.payload as { breweryId?: string } | null;   // null: ya sincronizada
      if (payload?.breweryId !== undefined) payload.breweryId = clave;
    }
    if (quedaron.size) anotarNoSon(filas, ajustes, clave, [...quedaron]);
    guardarAjustes(filas, { ...ajustesDe(filas), activa: clave });
    return { movidos: true, quedaron: [...quedaron] };
  });
}

/** «No son de aquí»: se quedan donde están y no se vuelve a preguntar por ellos. */
export function responderNoSon(base: BaseLocal, clave: string, mostrados: readonly string[]): Promise<void> {
  return transaccion(base, CUENTA, "readwrite", (filas) => {
    anotarNoSon(filas, exigirLibre(filas, clave), clave, mostrados);
  });
}

/** Abre la cuenta cuando no hubo nada que pasar: sin baches que preguntar, o la respuesta fue «no». */
export function activar(base: BaseLocal, clave: string, usuarioId: string): Promise<void> {
  return transaccion(base, CUENTA, "readwrite", (filas) => {
    guardarAjustes(filas, { ...exigirSuya(filas, clave, usuarioId), activa: clave });
  });
}

/** Baches que se quitaron del equipo y que se quedaron en él, ocultos. */
export interface ResultadoSalida {
  quitados: number;
  ocultos: number;
}

/**
 * La primera mitad de salir de `clave`: quita lo que se sabe que está en la nube y deja `saliendo`.
 * Después se cierra la sesión y se llama `terminarSalida`. La huella de la cola no se toca.
 *
 * `epocaNube` es la que se acaba de leer (null: la nube no tiene); `undefined`, no se pudo leer.
 * `exigirAbierta`: quien sale cree tener `clave` abierta. Si ya no hay ninguna y no quedó una salida a
 * medias, otra pestaña ya salió: es un cambio de cuenta, y la sesión de ahora no es suya.
 */
export function salirLocal(
  base: BaseLocal, clave: string, epocaNube: string | null | undefined, exigirAbierta = false
): Promise<ResultadoSalida> {
  return transaccion(base, TODAS, "readwrite", (filas) => {
    const ajustes = ajustesDe(filas);
    if (ajustes.activa === null) {
      if (exigirAbierta && !ajustes.saliendo) throw new CambioDeCuenta();
      return { quitados: 0, ocultos: 0 };
    }
    if (ajustes.activa !== clave) throw new CambioDeCuenta();
    const cuenta = cerveceria(filas, clave);
    // Sin una época confirmada, o con otra en la nube (la restauraron), puede ser la única copia.
    const quitable = !!cuenta?.epoca && (epocaNube === undefined || epocaNube === cuenta.epoca);
    const abiertos = new Set((filas.cola as FilaCola[])
      .filter((o) => o.breweryId === clave && o.sincronizacion.estado !== "sincronizado")
      .map((o) => `${o.entidad} ${o.localId}`));
    const seVa = (entidad: string, r: CampoSync) =>
      quitable && r.breweryId === clave && r.id !== "" && !abiertos.has(`${entidad} ${r.localId}`)
      // Sin revisión es un descartado que falta releer: se guarda.
      && !!r.origen && r.origen.revision !== "" && r.origen.epoca === cuenta.epoca;

    const todos = filas.baches as BacheLocal[];
    const baches = todos.filter((b) => !seVa("bache", b));
    const quedan = baches.filter((b) => b.breweryId === clave);
    const usados = new Set(quedan.flatMap((b) => b.insumos.map((l) => l.customIngredientLocalId)));
    const activos = (lista: BacheLocal[]) => lista.filter((b) => !b.deletedAt).length;
    const resultado = {
      quitados: activos(todos.filter((b) => seVa("bache", b))), ocultos: activos(quedan),
    };
    filas.baches = baches;
    filas.insumos = (filas.insumos as InsumoPropioGuardado[]).filter(
      (i) => usados.has(i.localId) || !seVa("insumo_propio", i));

    if (cuenta) Object.assign(cuenta, { marca: 0, completa: false });
    guardarAjustes(filas, { ...ajustes, activa: null, saliendo: true });
    return resultado;
  });
}

/** La sesión ya está cerrada: la salida terminó. */
export function terminarSalida(base: BaseLocal): Promise<void> {
  return transaccion(base, ["ajustes"], "readwrite", (filas) => {
    const ajustes = ajustesDe(filas);
    if (ajustes.saliendo) guardarAjustes(filas, { ...ajustes, saliendo: false });
  });
}

export type AMedias =
  | { que: "normal" }
  | { que: "sin_cuenta" }
  | { que: "entrada_a_medias"; usuarioId: string }
  | { que: "sesion_perdida"; clave: string }
  | { que: "otro_usuario"; clave: string; usuarioId: string }
  | { que: "salida_a_medias" };

/** Al abrir la app: qué pasó antes (contrato §2, tabla). No cambia nada. */
export function queQuedoAMedias(base: BaseLocal, usuarioDeSesion: string | null): Promise<AMedias> {
  return transaccion(base, CUENTA, "readonly", (filas): AMedias => {
    const { activa, saliendo } = ajustesDe(filas);
    if (saliendo) return { que: "salida_a_medias" };
    if (activa === null) {
      return usuarioDeSesion ? { que: "entrada_a_medias", usuarioId: usuarioDeSesion } : { que: "sin_cuenta" };
    }
    // Sin sesión puede ser solo falta de red: se sigue viendo todo.
    if (!usuarioDeSesion) return { que: "sesion_perdida", clave: activa };
    const suyo = cerveceria(filas, activa)?.usuarioId;
    // Sin su fila o sin usuario: hay que volver a guardar la cervecería.
    if (!suyo) return { que: "entrada_a_medias", usuarioId: usuarioDeSesion };
    return suyo === usuarioDeSesion
      ? { que: "normal" }
      : { que: "otro_usuario", clave: activa, usuarioId: usuarioDeSesion };
  });
}
