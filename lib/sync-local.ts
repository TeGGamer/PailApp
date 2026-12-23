/**
 * Las transacciones de la sincronización: todas las que tocan a la vez la cola y el registro (spec
 * `ola2-sincronizar`, contrato §3 y §4). Aquí no se pide nada a la red.
 *
 * Ninguna quita un registro ni sus líneas, y una respuesta o una página solo se guarda si nada cambió
 * desde que se pidió.
 */
import type { BacheLocal } from "./almacen-baches";
import { cerveceriaVisible } from "./almacen-cerveceria";
import { leToca, type FilaCola } from "./almacen-insumos-propios";
import { transaccion, type BaseLocal, type Filas } from "./db/base-local";
import type {
  AjustesLocales, CerveceriaLocal, EstadoSincronizacion, InsumoPropioGuardado, OperacionCola, ParamsRegistrarBache,
} from "./db/tipos-bd";
import { deFilaBache } from "./nube/convertir";
import type { FilaBache } from "./nube/respuestas";

export const YA_NO_ESTA = "Ya no está en la nube";

/** Con qué cuenta y en qué época salió una petición. */
export interface Sello {
  activa: string;
  epoca: string | null;
}

/** Una operación lista para salir, con lo que había en el equipo al tomarla. */
export interface Envio {
  sello: Sello;
  usuarioId: string;
  archivada: boolean;
  op: OperacionCola;
  registro: BacheLocal;
}

export type Tomada =
  | { que: "enviar"; envio: Envio }
  | { que: "espera_insumos" }
  /** No le toca, ya no está o no hay cuenta abierta. */
  | { que: "nada" };

/** `cambio`: otra cuenta u otra época. `cerrada`: la operación ya no está abierta. */
export type Guardado = "guardada" | "cambio" | "cerrada";

const mismoRegistro = (a: OperacionCola, b: OperacionCola) =>
  a.breweryId === b.breweryId && a.entidad === b.entidad && a.localId === b.localId;

const abierta = (o: OperacionCola) => o.sincronizacion.estado !== "sincronizado";

/** Las operaciones de baches de la cuenta abierta que esperan salir, en el orden de la cola. */
export function porSubir(base: BaseLocal): Promise<string[]> {
  return transaccion(base, ["cola", "cervecerias", "ajustes"], "readonly", (filas) => {
    const cuenta = cerveceriaVisible(filas);
    if (!cuenta?.usuarioId) return [];
    return (filas.cola as FilaCola[])
      .filter((o) => o.breweryId === cuenta.clave && o.entidad === "bache" &&
        (o.sincronizacion.estado === "pendiente" || o.sincronizacion.estado === "error"))
      .map((o) => o.operacionId);
  });
}

/**
 * La deja marcada como enviada y devuelve lo que hay que mandar. Un alta con insumos propios que no
 * han subido no se marca: todavía no sale.
 */
export function tomarParaEnviar(base: BaseLocal, operacionId: string): Promise<Tomada> {
  return transaccion(base, ["baches", "insumos", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Tomada => {
    const cuenta = cerveceriaVisible(filas);
    if (!cuenta?.usuarioId) return { que: "nada" };
    const cola = filas.cola as FilaCola[];
    const op = cola.find((o) => o.breweryId === cuenta.clave && o.operacionId === operacionId && o.entidad === "bache");
    if (!op || !leToca(cola, op)) return { que: "nada" };
    const registro = (filas.baches as BacheLocal[]).find((b) => b.breweryId === cuenta.clave && b.localId === op.localId);
    if (!registro) return { que: "nada" };
    if (op.accion === "rpc") {
      const insumos = filas.insumos as InsumoPropioGuardado[];
      const falta = (op.payload as ParamsRegistrarBache).insumos.some(({ customIngredientLocalId: ref }) =>
        ref !== null && !insumos.some((i) => i.breweryId === cuenta.clave && i.localId === ref && i.id !== ""));
      if (falta) return { que: "espera_insumos" };
    }
    op.enviadaEn ??= new Date().toISOString();
    const envio: Envio = {
      sello: { activa: cuenta.clave, epoca: cuenta.epoca }, usuarioId: cuenta.usuarioId,
      archivada: cuenta.archivadaEn !== null, op: structuredClone(op), registro: structuredClone(registro),
    };
    return { que: "enviar", envio };
  });
}

/** ¿Sigue la misma cuenta, en la misma época? */
function vigente(filas: Filas, { activa, epoca }: Sello) {
  if ((filas.ajustes as AjustesLocales[])[0]?.activa !== activa) return false;
  return (filas.cervecerias as CerveceriaLocal[]).find((c) => c.clave === activa)?.epoca === epoca;
}

export function sigueVigente(base: BaseLocal, sello: Sello): Promise<boolean> {
  return transaccion(base, ["cervecerias", "ajustes"], "readonly", (filas) => vigente(filas, sello));
}

interface Hallados {
  op: FilaCola;
  cola: FilaCola[];
  baches: BacheLocal[];
  posicion: number;
}

/** La puerta de toda respuesta: comprueba dentro de la transacción que todavía se puede guardar. */
function responder(base: BaseLocal, envio: Envio, guardar: (hallados: Hallados) => void): Promise<Guardado> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Guardado => {
    if (!vigente(filas, envio.sello)) return "cambio";
    const cola = filas.cola as FilaCola[];
    const op = cola.find((o) => o.breweryId === envio.sello.activa && o.operacionId === envio.op.operacionId);
    const baches = filas.baches as BacheLocal[];
    const posicion = baches.findIndex((b) => b.breweryId === envio.sello.activa && b.localId === envio.op.localId);
    if (!op || !leToca(cola, op) || posicion < 0) return "cerrada";
    op.intentos++;
    guardar({ op, cola, baches, posicion });
    return "guardada";
  });
}

function cerrar(op: FilaCola) {
  op.sincronizacion = { estado: "sincronizado" };
  op.payload = null;
}

/**
 * La nube hizo la operación. Sin más operaciones abiertas, el registro queda como la fila; con ellas,
 * toma lo que pone el servidor y conserva lo editado. Las líneas son las del equipo.
 */
export function aceptar(base: BaseLocal, envio: Envio, fila: FilaBache): Promise<Guardado> {
  return responder(base, envio, ({ op, cola, baches, posicion }) => {
    cerrar(op);
    const previo = baches[posicion];
    const nube = deFilaBache(fila, { epoca: envio.sello.epoca, previo });
    baches[posicion] = !cola.some((o) => mismoRegistro(o, op) && abierta(o)) ? nube : {
      ...nube,
      estado: previo.estado, ogReal: previo.ogReal, fgReal: previo.fgReal, abvReal: previo.abvReal,
      litrosFermentadorRealesMl: previo.litrosFermentadorRealesMl, notasProceso: previo.notasProceso,
      notasCata: previo.notasCata, trazasNota: previo.trazasNota, resumenAgente: previo.resumenAgente,
      deletedAt: previo.deletedAt, ultimaOperacionId: previo.ultimaOperacionId,
    };
  });
}

/**
 * El bache ya estaba en la nube y no es como salió de aquí: el alta se cierra y el registro toma su
 * `id`. Lo que venía detrás queda en conflicto; sin nada detrás, manda la fila y se vuelve a leer.
 */
export function aceptarAjeno(base: BaseLocal, envio: Envio, fila: FilaBache): Promise<Guardado> {
  return responder(base, envio, ({ op, cola, baches, posicion }) => {
    cerrar(op);
    const previo = baches[posicion];
    const nube = deFilaBache(fila, { epoca: envio.sello.epoca, previo });
    const detras = cola.filter((o) => mismoRegistro(o, op) && abierta(o));
    if (!detras.length) {
      baches[posicion] = { ...nube, releer: true };
      return;
    }
    baches[posicion] = { ...previo, id: fila.id };
    for (const o of detras) {
      o.sincronizacion = { estado: "conflicto", versionLocal: previo.version, versionServidor: fila.version, nube };
    }
  });
}

/** La fila cambió desde que este equipo la vio: el registro no se toca. */
export function chocar(base: BaseLocal, envio: Envio, fila: FilaBache): Promise<Guardado> {
  return responder(base, envio, ({ op, baches, posicion }) => {
    const previo = baches[posicion];
    op.sincronizacion = {
      estado: "conflicto", versionLocal: previo.version, versionServidor: fila.version,
      nube: deFilaBache(fila, { epoca: envio.sello.epoca, previo }),
    };
  });
}

/** Un error, un rechazo o un posible duplicado: solo cambia la operación. */
export function anotar(base: BaseLocal, envio: Envio, estado: EstadoSincronizacion): Promise<Guardado> {
  return responder(base, envio, ({ op }) => { op.sincronizacion = estado; });
}

/* ───────── Bajar ───────── */

/** Dónde va la bajada de la cuenta abierta. */
export interface Bajada extends Sello {
  usuarioId: string;
  marca: number;
}

export function estadoBajada(base: BaseLocal): Promise<Bajada | null> {
  return transaccion(base, ["cervecerias", "ajustes"], "readonly", (filas) => {
    const cuenta = cerveceriaVisible(filas);
    return cuenta?.usuarioId
      ? { activa: cuenta.clave, epoca: cuenta.epoca, usuarioId: cuenta.usuarioId, marca: cuenta.marca }
      : null;
  });
}

/** `cambio`: ya es otra cuenta. `movida`: otra pestaña avanzó o cambió la época; hay que volver a pedir. */
export type Paso = "guardada" | "cambio" | "movida";

/** La cuenta del sello, si sigue abierta y en esa época. */
function cuentaDe(filas: Filas, { activa, epoca }: Sello): CerveceriaLocal | Exclude<Paso, "guardada"> {
  const cuenta = (filas.cervecerias as CerveceriaLocal[]).find((c) => c.clave === activa);
  if ((filas.ajustes as AjustesLocales[])[0]?.activa !== activa || !cuenta) return "cambio";
  return cuenta.epoca === epoca ? cuenta : "movida";
}

/** Al confirmar que sigue siendo miembro: si la cervecería está archivada en la nube. */
export function anotarArchivada(base: BaseLocal, activa: string, archivadaEn: string | null): Promise<Paso> {
  return transaccion(base, ["cervecerias", "ajustes"], "readwrite", (filas): Paso => {
    const cuenta = (filas.cervecerias as CerveceriaLocal[]).find((c) => c.clave === activa);
    if ((filas.ajustes as AjustesLocales[])[0]?.activa !== activa || !cuenta) return "cambio";
    cuenta.archivadaEn = archivadaEn;
    return "guardada";
  });
}

/**
 * La época que se ve en la nube. Al cambiar, lo bajado deja de estar completo hasta la próxima página
 * vacía; si además el equipo tenía otra (restauraron la nube), la marca vuelve a 0 y se baja todo.
 * Ningún registro se toca.
 */
export function ponerEpoca(base: BaseLocal, sello: Sello, epoca: string | null): Promise<Paso> {
  return transaccion(base, ["cervecerias", "ajustes"], "readwrite", (filas): Paso => {
    const cuenta = cuentaDe(filas, sello);
    if (typeof cuenta === "string") return cuenta;
    if (cuenta.epoca !== null) cuenta.marca = 0;
    cuenta.completa = false;
    cuenta.epoca = epoca;
    return "guardada";
  });
}

const sinCerrar = (cola: FilaCola[], clave: string, localId: string) =>
  cola.some((o) => o.breweryId === clave && o.entidad === "bache" && o.localId === localId && abierta(o));

/**
 * Una página de baches, con su marca, en una sola transacción. La página vacía dice que ya está todo.
 * Con operaciones sin cerrar los datos no se tocan: solo se enciende `releer`.
 */
export function guardarPagina(base: BaseLocal, sello: Sello, marca: number, nube: FilaBache[]): Promise<Paso> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Paso => {
    const cuenta = cuentaDe(filas, sello);
    if (typeof cuenta === "string") return cuenta;
    if (cuenta.marca !== marca) return "movida";
    const baches = filas.baches as BacheLocal[];
    const cola = filas.cola as FilaCola[];
    for (const fila of nube) {
      const suyos = (b: BacheLocal) => b.breweryId === cuenta.clave;
      // Primero por `id`: tras «es este», el `localId` de aquí no es el de la nube.
      const previo = baches.find((b) => suyos(b) && b.id === fila.id)
        ?? baches.find((b) => suyos(b) && b.localId === fila.local_id);
      if (!previo) baches.push(deFilaBache(fila, { epoca: sello.epoca }));
      else if (sinCerrar(cola, cuenta.clave, previo.localId)) previo.releer = true;
      // Una página vieja nunca pisa una fila nueva; tras restaurar, la versión de la nube puede ser menor.
      else if (previo.origen?.epoca !== sello.epoca || fila.version > previo.version) {
        baches[baches.indexOf(previo)] = deFilaBache(fila, { epoca: sello.epoca, previo });
      }
    }
    if (nube.length) cuenta.marca = nube[nube.length - 1].cambio;
    else cuenta.completa = true;
    return "guardada";
  });
}

/** Los que hay que volver a leer: con `releer` y sin nada sin cerrar. */
export function porReleer(base: BaseLocal): Promise<{ localId: string; id: string }[]> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readonly", (filas) => {
    const cuenta = cerveceriaVisible(filas);
    if (!cuenta?.usuarioId) return [];
    return (filas.baches as BacheLocal[])
      .filter((b) => b.breweryId === cuenta.clave && b.releer && b.id !== "" &&
        !sinCerrar(filas.cola as FilaCola[], cuenta.clave, b.localId))
      .map(({ localId, id }) => ({ localId, id }));
  });
}

/**
 * La lectura de una fila por su `id`: lo único que apaga `releer`. Si es más nueva, se guarda; si es la
 * misma, los datos no cambian; una más vieja no la apaga.
 */
export function guardarRelectura(base: BaseLocal, sello: Sello, localId: string, fila: FilaBache): Promise<Paso> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Paso => {
    const cuenta = cuentaDe(filas, sello);
    if (typeof cuenta === "string") return cuenta;
    const baches = filas.baches as BacheLocal[];
    const previo = baches.find((b) => b.breweryId === cuenta.clave && b.localId === localId);
    if (!previo || previo.id !== fila.id || sinCerrar(filas.cola as FilaCola[], cuenta.clave, localId)) {
      return "guardada";
    }
    const nueva = previo.origen?.epoca !== sello.epoca || fila.version > previo.version;
    if (!nueva && previo.origen?.revision !== fila.revision) return "guardada";
    const registro = nueva ? deFilaBache(fila, { epoca: sello.epoca, previo }) : previo;
    delete registro.releer;
    baches[baches.indexOf(previo)] = registro;
    return "guardada";
  });
}

/**
 * ¿La nube ya no tiene este bache? Se sabe si ya se bajó todo y su época sigue siendo otra, o si al
 * subirlo no estaba. Con algo sin cerrar la bajada no toca su época: ahí solo lo dice la subida.
 * No se borra: este equipo puede tener la única copia.
 */
export function yaNoEsta(registro: BacheLocal, cuenta: CerveceriaLocal, cola: OperacionCola[]): boolean {
  const abiertas = cola.filter((o) => o.breweryId === cuenta.clave && o.entidad === "bache" &&
    o.localId === registro.localId && abierta(o));
  if (abiertas.length) {
    return abiertas.some((o) => o.sincronizacion.estado === "error" && o.sincronizacion.mensaje === YA_NO_ESTA);
  }
  return registro.breweryId === cuenta.clave && cuenta.completa && !!registro.origen &&
    registro.origen.epoca !== cuenta.epoca;
}
