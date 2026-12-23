/**
 * Las transacciones de la sincronización: todas las que tocan a la vez la cola y el registro (spec
 * `ola2-sincronizar`, contrato §3). Aquí no se pide nada a la red.
 *
 * Ninguna quita un registro ni sus líneas, y una respuesta solo se guarda si nada cambió desde el envío.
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
