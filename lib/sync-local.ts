/**
 * Las transacciones de la sincronización: todas las que tocan a la vez la cola y el registro (spec
 * `ola2-sincronizar`, contrato §3 a §5). Aquí no se pide nada a la red.
 *
 * Solo «es este» quita un registro, y sus líneas con él. Una respuesta, una página o una elección solo
 * se guarda si nada cambió desde que se pidió o se mostró.
 */
import { resumen, type BacheLocal } from "./almacen-baches";
import { cerveceriaVisible } from "./almacen-cerveceria";
import { leToca, nuevoIdLocal, type FilaCola } from "./almacen-insumos-propios";
import { resultado, seCierraSolo, type Eleccion } from "./conflicto";
import { transaccion, type BaseLocal, type Filas } from "./db/base-local";
import type {
  AjustesLocales, CerveceriaLocal, EstadoSincronizacion, InsumoPropioGuardado, OperacionCola, ParamsRegistrarBache,
} from "./db/tipos-bd";
import { deFilaBache, mismosOcho, type DatosEditables } from "./nube/convertir";
import type { FilaBache } from "./nube/respuestas";
import { esSuNube } from "./respaldo-local";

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

/**
 * `iguales`: había choque, pero los dos lados dicen lo mismo y se cerró solo. `cambio`: otra cuenta u
 * otra época. `cerrada`: la operación ya no está abierta.
 */
export type Guardado = "guardada" | "iguales" | "cambio" | "cerrada";

const mismoRegistro = (a: OperacionCola, b: OperacionCola) =>
  a.breweryId === b.breweryId && a.entidad === b.entidad && a.localId === b.localId;

const abierta = (o: OperacionCola) => o.sincronizacion.estado !== "sincronizado";

/** Las operaciones sin cerrar de un bache, en el orden de la cola. */
const abiertasDe = (cola: FilaCola[], clave: string, localId: string) =>
  cola.filter((o) => o.breweryId === clave && o.entidad === "bache" && o.localId === localId && abierta(o));

/** La cuenta abierta y sus operaciones de baches sin cerrar; null: no hay cuenta. */
export function colaAbierta(base: BaseLocal): Promise<{ activa: string; abiertas: OperacionCola[] } | null> {
  return transaccion(base, ["cola", "cervecerias", "ajustes"], "readonly", (filas) => {
    const cuenta = cerveceriaVisible(filas);
    if (!cuenta?.usuarioId) return null;
    return {
      activa: cuenta.clave,
      abiertas: (filas.cola as FilaCola[])
        .filter((o) => o.breweryId === cuenta.clave && o.entidad === "bache" && abierta(o)),
    };
  });
}

/**
 * Lo que el estado de la pantalla cuenta, en una sola lectura: lo que está sin cerrar y los baches que
 * la nube ya no tiene. Uno dado de baja que la nube no tiene no cuenta: no hay nada que decidir ni que
 * subir. Su baja sigue en la cola, por si restauran una copia que sí lo traiga.
 */
export function paraContar(
  base: BaseLocal
): Promise<{ activa: string; completa: boolean; abiertas: OperacionCola[]; perdidos: string[] } | null> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readonly", (filas) => {
    const cuenta = cerveceriaVisible(filas);
    if (!cuenta?.usuarioId) return null;
    const cola = filas.cola as FilaCola[];
    const sinNube = (filas.baches as BacheLocal[]).filter((b) => yaNoEsta(b, cuenta, cola));
    const deBaja = new Set(sinNube.filter((b) => b.deletedAt).map((b) => b.localId));
    return {
      activa: cuenta.clave,
      completa: cuenta.completa,
      abiertas: cola.filter(
        (o) => o.breweryId === cuenta.clave && o.entidad === "bache" && abierta(o) && !deBaja.has(o.localId)),
      perdidos: sinNube.filter((b) => !b.deletedAt).map((b) => b.localId),
    };
  });
}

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
function responder(
  base: BaseLocal, envio: Envio, guardar: (hallados: Hallados) => "iguales" | void
): Promise<Guardado> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Guardado => {
    if (!vigente(filas, envio.sello)) return "cambio";
    const cola = filas.cola as FilaCola[];
    const op = cola.find((o) => o.breweryId === envio.sello.activa && o.operacionId === envio.op.operacionId);
    const baches = filas.baches as BacheLocal[];
    const posicion = baches.findIndex((b) => b.breweryId === envio.sello.activa && b.localId === envio.op.localId);
    if (!op || !leToca(cola, op) || posicion < 0) return "cerrada";
    op.intentos++;
    return guardar({ op, cola, baches, posicion }) ?? "guardada";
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
    if (seCierraSolo(previo, nube)) {
      detras.forEach(cerrar);
      baches[posicion] = nube;
      return "iguales";
    }
    baches[posicion] = { ...previo, id: fila.id };
    for (const o of detras) {
      o.sincronizacion = { estado: "conflicto", versionLocal: previo.version, versionServidor: fila.version, nube };
    }
  });
}

/**
 * La fila cambió desde que este equipo la vio: el registro no se toca. Salvo que los dos lados digan ya
 * lo mismo (o los dos lo hayan borrado): entonces se cierra solo.
 */
export function chocar(base: BaseLocal, envio: Envio, fila: FilaBache): Promise<Guardado> {
  return responder(base, envio, ({ op, cola, baches, posicion }) => {
    const previo = baches[posicion];
    const nube = deFilaBache(fila, { epoca: envio.sello.epoca, previo });
    if (seCierraSolo(previo, nube)) {
      cola.filter((o) => mismoRegistro(o, op) && abierta(o)).forEach(cerrar);
      baches[posicion] = nube;
      return "iguales";
    }
    op.sincronizacion = { estado: "conflicto", versionLocal: previo.version, versionServidor: fila.version, nube };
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

const sinCerrar = (cola: FilaCola[], clave: string, localId: string) => abiertasDe(cola, clave, localId).length > 0;

/** Cómo queda un registro sin nada en cola al llegar su fila: una vieja nunca pisa una nueva. */
function comoBajada(previo: BacheLocal | undefined, fila: FilaBache, epoca: string | null): BacheLocal {
  // Tras restaurar, la versión de la nube puede ser menor.
  return !previo || previo.origen?.epoca !== epoca || !previo.origen.revision || fila.version > previo.version
    ? deFilaBache(fila, { epoca, previo })
    : previo;
}

/**
 * Tras restaurar, otro equipo pudo volver a subir el bache: la fila es otra, y con el id viejo no se
 * encontraría nunca. También cambia en lo que está en cola, que es lo que la copia de seguridad compara.
 */
function tomarId(registro: BacheLocal, abiertas: FilaCola[], id: string) {
  Object.assign(registro, { id });
  for (const o of abiertas) {
    const payload = o.payload as { id?: string } | null;
    if (o.accion !== "rpc" && payload?.id) payload.id = id;
  }
}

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
      if (!previo) baches.push(comoBajada(undefined, fila, sello.epoca));
      else if (sinCerrar(cola, cuenta.clave, previo.localId)) {
        previo.releer = true;
        // Un alta sin `id` no se toca: al subir dirá que ya estaba.
        if (previo.id !== "" && previo.id !== fila.id) {
          tomarId(previo, abiertasDe(cola, cuenta.clave, previo.localId), fila.id);
        }
      } else baches[baches.indexOf(previo)] = comoBajada(previo, fila, sello.epoca);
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
    const nueva = previo.origen?.epoca !== sello.epoca || !previo.origen.revision || fila.version > previo.version;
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

/* ───────── Conflictos ───────── */

/** Lo que la pantalla enseñó de un bache: si la cola ya no es esa, no se hace nada y se vuelve a mostrar. */
export interface Mostrado {
  localId: string;
  /** Las operaciones sin cerrar, en el orden de la cola. */
  operaciones: string[];
}

export type Resolucion =
  | { que: "resuelta" }
  | { que: "volver_a_mostrar" }
  | { que: "no_se_puede"; motivo: string };

function loMostrado(filas: Filas, { localId, operaciones }: Mostrado) {
  const cuenta = cerveceriaVisible(filas);
  if (!cuenta) return null;
  const cola = filas.cola as FilaCola[];
  const baches = filas.baches as BacheLocal[];
  const posicion = baches.findIndex((b) => b.breweryId === cuenta.clave && b.localId === localId);
  const abiertas = abiertasDe(cola, cuenta.clave, localId);
  const igual = abiertas.length === operaciones.length &&
    abiertas.every((o, i) => o.operacionId === operaciones[i]);
  return posicion >= 0 && abiertas.length && igual ? { cola, baches, posicion, abiertas } : null;
}

/**
 * La operación que reemplaza a `anteriores`: va en el lugar de la primera y guarda sus ids. Con un id
 * nuevo, para que la respuesta tardía de un envío viejo no la cierre sin haberla enviado.
 */
function reemplazar(
  cola: FilaCola[], anteriores: FilaCola[], registro: BacheLocal, accion: "cambio" | "baja",
  operacionId: string, sincronizacion: EstadoSincronizacion = { estado: "pendiente" }
) {
  registro.ultimaOperacionId = operacionId;
  registro.resumenAgente = resumen(registro);
  const { breweryId, localId, id, version, updatedAt, deletedAt } = registro;
  let payload: unknown = { breweryId, localId, id, version, updatedAt, deletedAt, ultimaOperacionId: operacionId };
  if (accion === "cambio") {
    // `origen` y `releer` son del equipo: no viajan en la operación.
    const entero: BacheLocal = { ...registro };
    delete entero.origen;
    delete entero.releer;
    payload = entero;
  }
  const nueva: FilaCola = {
    numero: anteriores[0].numero, operacionId, breweryId, entidad: "bache", localId, accion, payload,
    creadaEn: new Date().toISOString(), intentos: 0, sincronizacion, enviadaEn: null,
    absorbidas: anteriores.flatMap((o) => [...o.absorbidas, o.operacionId]),
  };
  cola.splice(cola.indexOf(anteriores[0]), 1, nueva);
  for (const o of anteriores.slice(1)) cola.splice(cola.indexOf(o), 1);
}

/**
 * Lo elegido en un conflicto (contrato §5). El registro queda como la fila de la nube que se mostró más
 * lo elegido, y esa fila pasa a ser su base. Si algo es de este equipo, sale una operación nueva; si
 * todo es de la nube, las mostradas se cierran sin enviar.
 */
export function resolver(
  base: BaseLocal, visto: Mostrado & { revision: string }, eleccion: Eleccion, operacionId = nuevoIdLocal()
): Promise<Resolucion> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Resolucion => {
    const hallado = loMostrado(filas, visto);
    const estado = hallado?.abiertas[0].sincronizacion;
    if (!hallado || estado?.estado !== "conflicto") return { que: "volver_a_mostrar" };
    const { cola, baches, posicion, abiertas } = hallado;
    const previo = baches[posicion];
    if (!esSuNube(estado.nube, previo)) {
      return { que: "no_se_puede", motivo: "Los datos de la nube de este conflicto están dañados." };
    }
    const nube = estado.nube as unknown as BacheLocal;
    if (nube.origen?.revision !== visto.revision) return { que: "volver_a_mostrar" };
    const queda = resultado(previo, nube, eleccion);
    if ("motivo" in queda) return { que: "no_se_puede", motivo: queda.motivo };
    // La identidad, la del registro. El `id` de la fila mostrada pudo quedar viejo.
    const { breweryId, localId, id } = previo;
    const registro: BacheLocal = { ...nube, ...queda.datos, breweryId, localId, id, deletedAt: queda.deletedAt };
    // Si la bajada se saltó una versión mientras tanto, se sigue debiendo leer.
    if (previo.releer) registro.releer = true;
    else delete registro.releer;
    const borra = queda.deletedAt !== null, borrado = nube.deletedAt !== null;
    if (borra === borrado && mismosOcho(queda.datos, nube)) abiertas.forEach(cerrar);
    else reemplazar(cola, abiertas, registro, borra && !borrado ? "baja" : "cambio", operacionId);
    baches[posicion] = registro;
    return { que: "resuelta" };
  });
}

/**
 * «Descartar mi cambio», para lo que la nube rechazó. Se pierden todas las mostradas, también las de
 * detrás, y el registro se vuelve a leer: hasta entonces se ve lo local.
 */
export function descartar(base: BaseLocal, visto: Mostrado): Promise<Exclude<Resolucion, { motivo: string }>> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas) => {
    const hallado = loMostrado(filas, visto);
    if (!hallado) return { que: "volver_a_mostrar" as const };
    const { baches, posicion, abiertas } = hallado;
    if (abiertas.some((o) => o.accion !== "cambio" && o.accion !== "baja")) {
      throw new Error("Un alta no se descarta: este equipo tiene la única copia.");
    }
    if (abiertas[0].sincronizacion.estado !== "rechazada") return { que: "volver_a_mostrar" as const };
    abiertas.forEach(cerrar);
    baches[posicion].releer = true;
    // Sin revisión, la relectura o la bajada pisan el registro aunque la versión de la nube sea la misma.
    // La época se queda: con ella se sabe si la nube ya no lo tiene.
    const { origen } = baches[posicion];
    if (origen) baches[posicion].origen = { epoca: origen.epoca, revision: "" };
    return { que: "resuelta" as const };
  });
}

/**
 * «Volver a intentar» un alta que la nube rechazó: vuelve a la cola tal cual, con su mismo
 * `operacionId`, así que si la nube ya la tenía no se duplica. El registro y lo de detrás no se tocan.
 * Solo la llama la pantalla: nada la reintenta por su cuenta.
 */
export function volverAIntentar(base: BaseLocal, visto: Mostrado): Promise<Exclude<Resolucion, { motivo: string }>> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas) => {
    const alta = loMostrado(filas, visto)?.abiertas[0];
    if (alta?.accion !== "rpc" || alta.sincronizacion.estado !== "rechazada") return { que: "volver_a_mostrar" as const };
    alta.sincronizacion = { estado: "pendiente" };
    return { que: "resuelta" as const };
  });
}

/**
 * `ya_no_esta`: el alta volvió a la cola y la nube contestará de nuevo. `cambio` y `movida` como en
 * la bajada.
 */
export type Enlace =
  | "enlazado" | "en_conflicto" | "cambios_sin_subir" | "ya_no_esta" | "local_borrado" | "volver_a_mostrar"
  | Exclude<Paso, "guardada">;

const EDITADOS = [
  "estado", "ogReal", "fgReal", "abvReal", "litrosFermentadorRealesMl", "notasProceso", "notasCata", "trazasNota",
] as const satisfies readonly (keyof DatosEditables)[];

/**
 * «Es este»: queda el registro de la nube, con `fila` recién leída (null: no apareció). El local se
 * quita solo cuando sus 8 datos ya están guardados: iguales en la nube, o en un conflicto sobre aquel.
 */
export function enlazar(
  base: BaseLocal, sello: Sello, operacionId: string, batchId: string, fila: FilaBache | null,
  nuevaOperacionId = nuevoIdLocal()
): Promise<Enlace> {
  return transaccion(base, ["baches", "cola", "cervecerias", "ajustes"], "readwrite", (filas): Enlace => {
    const cuenta = cuentaDe(filas, sello);
    if (typeof cuenta === "string") return cuenta;
    const cola = filas.cola as FilaCola[];
    const baches = filas.baches as BacheLocal[];
    const alta = cola.find((o) => o.breweryId === cuenta.clave && o.operacionId === operacionId &&
      o.entidad === "bache" && o.accion === "rpc");
    if (alta?.sincronizacion.estado !== "posible_duplicado" ||
        !alta.sincronizacion.candidatos.some((c) => c.batchId === batchId)) return "volver_a_mostrar";
    const suyos = (b: BacheLocal) => b.breweryId === cuenta.clave;
    const local = baches.find((b) => suyos(b) && b.localId === alta.localId);
    if (!local || local.id) return "volver_a_mostrar";
    // La baja que está en cola borraría en la nube el bache de otra persona.
    if (local.deletedAt) return "local_borrado";
    if (!fila || fila.id !== batchId || fila.deleted_at !== null) {
      alta.sincronizacion = { estado: "pendiente" };
      return "ya_no_esta";
    }
    const bajado = baches.find((b) => b !== local && suyos(b) && b.id === fila.id)
      ?? baches.find((b) => b !== local && suyos(b) && b.localId === fila.local_id);
    if (bajado && sinCerrar(cola, cuenta.clave, bajado.localId)) return "cambios_sin_subir";
    const nube = comoBajada(bajado, fila, sello.epoca);
    // Aquí ya se bajó que lo borraron, después de leer la fila.
    if (nube.deletedAt !== null) {
      alta.sincronizacion = { estado: "pendiente" };
      return "ya_no_esta";
    }
    const mias = abiertasDe(cola, cuenta.clave, local.localId);
    let registro = nube;
    if (mismosOcho(local, nube)) {
      mias.forEach(cerrar);
    } else {
      registro = { ...nube, ...Object.fromEntries(EDITADOS.map((campo) => [campo, local[campo]])) };
      reemplazar(cola, mias, registro, "cambio", nuevaOperacionId,
        { estado: "conflicto", versionLocal: local.version, versionServidor: nube.version, nube });
    }
    if (bajado) baches[baches.indexOf(bajado)] = registro;
    else baches.push(registro);
    baches.splice(baches.indexOf(local), 1);
    return registro === nube ? "enlazado" : "en_conflicto";
  });
}
