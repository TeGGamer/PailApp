/**
 * Lo que se muestra de la nube en «Mis baches» (spec `ola2-7c-nube`), sin React: la línea de estado, qué
 * decisión pide cada bache trabado y cada salida. Las reglas son las de `conflicto` y `sync-local`: aquí
 * no se decide nada por la persona.
 */
import { leerBaches, confirmarBacheDistinto, type BacheLocal } from "./almacen-baches";
import { leerCerveceriaVisible } from "./almacen-cerveceria";
import {
  avisarCambioBaches, comoFallo, contextoLocal, fechaCorta, nombreBache, TEXTO_ESTADO, textoLitros,
} from "./baches-pantalla";
import { opcionesDe, resultado, type Eleccion, type Opciones } from "./conflicto";
import type { BaseLocal } from "./db/base-local";
import type { MotivoRechazoCola, OperacionCola, ResumenBacheCandidato } from "./db/tipos-bd";
import type { ResultadoEsEste } from "./nube/bajar";
import { camposDistintos, type Campo, type DatosEditables } from "./nube/convertir";
import type { EstadoPantalla } from "./nube/sincronizar";
import { esSuNube } from "./respaldo-local";
import { descartar, paraContar, resolver, volverAIntentar, type Mostrado } from "./sync-local";
import type { CodigoMoneda } from "./regiones/monedas";

/* ───────── La línea ───────── */

/** La de arriba de la lista. null: sin cuenta, o no hay nada que decir aparte de las decisiones. */
export function lineaNube(estado: EstadoPantalla): { texto: string; entrar: boolean } | null {
  const n = estado.porSubir;
  const linea = (texto: string, entrar = false) => ({ texto, entrar });
  switch (estado.que) {
    case "sin_cuenta": return null;
    case "sincronizado": return linea("Todo subido");
    case "subiendo": return linea(n ? `Subiendo ${n}` : "Revisando la nube");
    case "sin_red": return linea(n ? `Sin internet: ${n} por subir` : "Sin internet");
    case "vuelve_a_entrar": return linea("Vuelve a entrar para sincronizar", true);
    case "fallo": return linea(`No se pudo sincronizar (${estado.codigo})`);
    case "decidir": return n ? linea(`Subiendo ${n}`) : null;
  }
}

export const textoPorDecidir = (n: number) =>
  n === 1 ? "1 bache espera tu decisión" : `${n} baches esperan tu decisión`;

/* ───────── Datos ───────── */

export const TEXTO_CAMPO: Record<Campo, string> = {
  estado: "Estado", ogReal: "OG", fgReal: "FG", abvReal: "ABV", litrosFermentadorRealesMl: "Litros al fermentador",
  notasProceso: "Notas de proceso", notasCata: "Notas de cata", trazasNota: "Nota de trazas",
};

export function textoDato(campo: Campo, valor: DatosEditables[Campo]): string {
  if (valor === null || valor === "") return campo.startsWith("notas") || campo === "trazasNota" ? "vacío" : "sin medir";
  if (campo === "estado") return TEXTO_ESTADO[valor as BacheLocal["estado"]];
  if (campo === "ogReal" || campo === "fgReal") return Number(valor).toFixed(3);
  if (campo === "abvReal") return `${Number(valor).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
  if (campo === "litrosFermentadorRealesMl") return textoLitros(Number(valor));
  return `«${valor}»`;
}

const CAMPOS = Object.keys(TEXTO_CAMPO) as Campo[];
/** Los datos que el bache tiene puestos, uno por línea. */
const conDatos = (b: BacheLocal, campos: readonly Campo[] = CAMPOS) =>
  campos.map((c) => `${TEXTO_CAMPO[c]}: ${textoDato(c, b[c])}`);
const nombreEnFrase = (c: Campo) => {
  const t = TEXTO_CAMPO[c];
  return t === t.toUpperCase() ? t : t[0].toLowerCase() + t.slice(1);
};

/** Lo de este equipo, para decir qué se pierde o qué pasa: lo vacío también cuenta, en una línea. */
function loDeAqui(b: BacheLocal, campos: readonly Campo[] = CAMPOS) {
  const vacio = (c: Campo) => b[c] === null || b[c] === "";
  const vacios = campos.filter(vacio);
  return [
    ...conDatos(b, campos.filter((c) => !vacio(c))),
    ...(vacios.length ? [`Vacíos aquí: ${vacios.map(nombreEnFrase).join(", ")}`] : []),
  ];
}

/* ───────── Qué pide cada bache ───────── */

export interface Candidato extends ResumenBacheCandidato {
  texto: string;
  /** Los datos de este equipo que pasarían al de la nube si es este. */
  pasan: string[];
}

export type Caso =
  | { que: "conflicto"; visto: Mostrado & { revision: string }; opciones: Opciones; local: BacheLocal; nube: BacheLocal }
  /** El conflicto guardado no se puede leer. */
  | { que: "danado" }
  | { que: "repetido"; operacionId: string; candidatos: Candidato[] }
  | { que: "rechazado"; visto: Mostrado; motivo: string; detalle: string; pierde: string[]; aviso: string }
  | { que: "alta_rechazada"; visto: Mostrado; motivo: string; detalle: string }
  | { que: "perdido" };

export interface Decision {
  bache: BacheLocal;
  caso: Caso;
}

const MOTIVOS: Record<MotivoRechazoCola, string> = {
  archivada: "La cervecería está archivada en la nube.",
  sin_permiso: "Tu cuenta no tiene permiso para guardarlo.",
  invalida: "La nube no acepta uno de los datos.",
};

function candidato(c: ResumenBacheCandidato, bache: BacheLocal, todos: BacheLocal[]): Candidato {
  const bajado = todos.find((b) => b.id === c.batchId);
  const codigo = c.numeroBache === null ? "Sin número" : `Bache #${c.numeroBache}`;
  // Sin envasar no hay litros de lote: valen los del plan, si el bache ya bajó.
  const ml = c.litrosLoteMl ?? bajado?.litrosPlanMl;
  const litros = ml === undefined ? null : textoLitros(ml);
  return {
    ...c,
    texto: [codigo, fechaCorta(c.fechaCoccion), c.nombreReceta, litros].filter(Boolean).join(" · "),
    // Sin el de la nube a la mano se dice todo lo que hay aquí.
    pasan: bajado ? conDatos(bache, camposDistintos(bache, bajado)) : loDeAqui(bache),
  };
}

/** Manda la primera operación sin cerrar. null: no hay nada que decidir. */
export function casoDe(
  bache: BacheLocal, abiertas: OperacionCola[], perdido: boolean, todos: BacheLocal[]
): Caso | null {
  const primera = abiertas[0];
  const s = primera?.sincronizacion;
  // También el que la subida no encontró: `paraContar` ya lo trae entre los perdidos.
  if (perdido) return { que: "perdido" };
  if (!primera || !s) return null;
  const visto: Mostrado = { localId: bache.localId, operaciones: abiertas.map((o) => o.operacionId) };
  if (s.estado === "conflicto") {
    if (!esSuNube(s.nube, bache)) return { que: "danado" };
    const nube = s.nube as unknown as BacheLocal;
    return {
      que: "conflicto", visto: { ...visto, revision: nube.origen!.revision },
      opciones: opcionesDe(bache, nube), local: bache, nube,
    };
  }
  if (s.estado === "posible_duplicado") {
    return {
      que: "repetido", operacionId: primera.operacionId,
      candidatos: s.candidatos.map((c) => candidato(c, bache, todos)),
    };
  }
  if (s.estado !== "rechazada") return null;
  const comun = { visto, motivo: MOTIVOS[s.motivo], detalle: s.mensaje };
  // El alta es la única copia: no se descarta.
  if (primera.accion === "rpc") return { que: "alta_rechazada", ...comun };
  const borrado = abiertas.some((o) => o.accion === "baja");
  const edito = abiertas.some((o) => o.accion === "cambio");
  return {
    que: "rechazado", ...comun,
    pierde: [
      ...(borrado ? ["El borrado: el bache vuelve a aparecer."] : []),
      ...(edito ? loDeAqui(bache) : []),
    ],
    // La cola guarda el bache entero y no dice si era una recuperación: no se sabe, así que se avisa.
    aviso: "Si en la nube está borrado, desaparece de este equipo.",
  };
}

/* ───────── Llegar a cada una ───────── */

/** El botón de «esperan tu decisión». null: hay una abierta, y cambiar perdería lo marcado. */
export function alTocarDecisiones(
  decisiones: Decision[], abierta: boolean
): { abrir: string } | { lista: Decision[] } | null {
  if (abierta || !decisiones.length) return null;
  return decisiones.length === 1 ? { abrir: decisiones[0].bache.localId } : { lista: decisiones };
}

export function lineaDecision({ bache }: Decision): string {
  return [
    nombreBache(bache), bache.nombreReceta, fechaCorta(bache.fechaCoccion),
    bache.deletedAt ? "dado de baja en este equipo" : null,
  ].filter(Boolean).join(" · ");
}

/* ───────── Un conflicto con un borrado ───────── */

export interface SalidaBorrado {
  texto: string;
  lado: "equipo" | "nube";
  /** El bache sigue: cómo queda. */
  queda?: string[];
  /** Lo mío que no pasa, con su motivo. */
  noPasan: string[];
  /** El bache queda borrado: lo mío que se pierde. */
  pierde?: string[];
  /** No se puede: por qué. */
  motivo: string | null;
}

export function salidasDeBorrado({ opciones, local, nube }: Extract<Caso, { que: "conflicto" }>): SalidaBorrado[] {
  if (!opciones.borrado) return [];
  const distintos = camposDistintos(local, nube);
  const salida = (texto: string, lado: SalidaBorrado["lado"]): SalidaBorrado => {
    const r = resultado(local, nube, lado);
    if ("motivo" in r) return { texto, lado, noPasan: [], motivo: r.motivo };
    if (r.deletedAt !== null) return { texto, lado, noPasan: [], pierde: loDeAqui(local, distintos), motivo: null };
    return {
      texto, lado, motivo: null,
      queda: [...distintos.filter((c) => c !== "abvReal"), "abvReal" as const]
        .map((c) => `${TEXTO_CAMPO[c]}: ${textoDato(c, r.datos[c])}`),
      noPasan: lado === "equipo"
        ? opciones.datos.filter((d) => d.motivo).map((d) => `${TEXTO_CAMPO[d.campo]}: ${d.motivo}`) : [],
    };
  };
  return opciones.borrado === "en_la_nube"
    ? [salida("Dejarlo borrado", "nube"), salida("Recuperarlo con mis datos", "equipo")]
    : [salida("Borrarlo", "equipo"), salida("Conservarlo", "nube")];
}

export interface Pendientes {
  decisiones: Decision[];
  /** `localId` con algo sin subir que no espera decisión. */
  porSubir: Set<string>;
}

export const SIN_PENDIENTES: Pendientes = { decisiones: [], porSubir: new Set() };

/** De la cuenta abierta, también los dados de baja: pueden tener algo que decidir. */
export async function leerPendientes(base: BaseLocal): Promise<Pendientes> {
  const cola = await paraContar(base);
  const cerveceria = await leerCerveceriaVisible(base);
  if (!cola || cerveceria?.clave !== cola.activa) return SIN_PENDIENTES;
  const todos = await leerBaches({ base, cerveceria }, true);
  const perdidos = new Set(cola.perdidos);
  const decisiones: Decision[] = [];
  const porSubir = new Set<string>();
  for (const bache of todos) {
    const abiertas = cola.abiertas.filter((o) => o.localId === bache.localId);
    const caso = casoDe(bache, abiertas, perdidos.has(bache.localId), todos);
    if (caso) decisiones.push({ bache, caso });
    else if (abiertas.length) porSubir.add(bache.localId);
  }
  return { decisiones, porSubir };
}

/* ───────── Salidas ───────── */

export type Respuesta =
  | { que: "lista" }
  /** La cola ya no es la que se mostró: se vuelve a leer. */
  | { que: "cambio" }
  | { que: "error"; motivo: string };

export const CAMBIO_MIENTRAS = "Cambió mientras decidías.";

async function salida(
  f: () => Promise<{ que: "resuelta" | "volver_a_mostrar" } | { que: "no_se_puede"; motivo: string }>
): Promise<Respuesta> {
  try {
    const r = await f();
    if (r.que === "no_se_puede") return { que: "error", motivo: r.motivo };
    if (r.que === "volver_a_mostrar") return { que: "cambio" };
    // Lo decidido tiene que subir.
    avisarCambioBaches();
    return { que: "lista" };
  } catch (error) {
    return { que: "error", motivo: comoFallo(error).motivo };
  }
}

export const decidirConflicto = (base: BaseLocal, visto: Mostrado & { revision: string }, eleccion: Eleccion) =>
  salida(() => resolver(base, visto, eleccion));

export const descartarCambio = (base: BaseLocal, visto: Mostrado) => salida(() => descartar(base, visto));

export const reintentarAlta = (base: BaseLocal, visto: Mostrado) => salida(() => volverAIntentar(base, visto));

/** «Es otro»: solo si los candidatos siguen siendo los que se mostraron. */
export async function esOtro(
  base: BaseLocal, moneda: CodigoMoneda, operacionId: string, vistos: readonly string[]
): Promise<Respuesta> {
  try {
    await confirmarBacheDistinto(await contextoLocal(base, moneda), operacionId, vistos);
    avisarCambioBaches();
    return { que: "lista" };
  } catch (error) {
    const sigue = (await leerPendientes(base)).decisiones.some(({ caso }) =>
      caso.que === "repetido" && caso.operacionId === operacionId &&
      caso.candidatos.every((c) => vistos.includes(c.batchId)));
    return sigue ? { que: "error", motivo: comoFallo(error).motivo } : { que: "cambio" };
  }
}

/** La frase de cada final de «Es este». `listo`: ya no hay nada que decidir de ese alta. */
export function fraseEsEste(r: ResultadoEsEste): { listo: boolean; texto: string } {
  const listo = (texto: string) => ({ listo: true, texto });
  const falta = (texto: string) => ({ listo: false, texto });
  switch (r.que) {
    case "enlazado": return listo("Listo: quedó el bache de la nube.");
    case "en_conflicto": return listo("Quedó el bache de la nube. Elige qué hacer con los datos distintos.");
    case "ya_no_esta": return listo("Ese bache ya no está en la nube. El tuyo se vuelve a enviar.");
    case "cambios_sin_subir": return falta("Primero sube o resuelve los cambios de ese bache.");
    case "local_borrado":
      return falta("Lo borraste en este equipo: no se enlaza, para no borrar el de la nube. Puedes elegir «Es otro».");
    case "volver_a_mostrar": return falta(CAMBIO_MIENTRAS);
    case "sin_cuenta": return falta("Vuelve a entrar para sincronizar.");
    case "parar":
      if (r.motivo === "sin_red") return falta("Necesita internet.");
      if (r.motivo === "sin_sesion" || r.motivo === "otro_usuario") return falta("Vuelve a entrar para sincronizar.");
      if (r.motivo === "cambio_cuenta") return falta(CAMBIO_MIENTRAS);
      if (r.motivo === "sin_acceso") return falta("Ya no tienes acceso a esa cervecería.");
      return falta(`No se pudo (${r.codigo ?? r.motivo}). Inténtalo de nuevo.`);
  }
}
