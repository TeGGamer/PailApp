"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Bell, BellOff, Check, FlaskConical, ListChecks, Pause, Play, RotateCcw, Timer, Volume2, X } from "lucide-react";
import { TEMP_WHIRLPOOL_DEFECTO_C, calcularFisicaAltitud, minutosWhirlpoolEfectivos } from "@/lib/brewing/calculos";
import type { AdicionHervor, RecetaCervecera } from "@/lib/brewing/types";
import { pideMedirPhEnOlla } from "@/lib/brewing/dia-olla";
import { CLAVE_HERVOR, mandaLoGuardado, type Memoria } from "@/lib/receta-propia";
import { cancelarAlarmasNativas, esAppMovil, esTauri, programarAlarmasNativas, type AlarmaNativa } from "@/lib/plataforma";

/* ─────────────────────────── Lógica pura (probada en pruebas/interfaz.test.ts) ─────────────────────────── */

/** Una carga concreta: un lúpulo de la receta o el fin del hervor. */
export interface ItemAdicion {
  /** Id del lúpulo en la receta ("fin" para el fin del hervor). */
  id: string;
  texto: string;
}

export interface EventoHervor {
  id: string;
  /** Segundos desde que arranca el hervor. */
  segundo: number;
  minutosRestantes: number;
  titulo: string;
  /** El mismo momento contado desde el arranque («minuto 60 de 90»), para recetas escritas así. */
  cuando: string;
  items: ItemAdicion[];
  detalle: string;
}

export interface EstadoHervor {
  version: 2;
  /** Receta a la que está ligado el hervor en curso (no cambia al abrir otra receta). */
  recetaId: string | null;
  recetaNombre: string;
  /** Momento (ms) en que arrancó el hervor, corregido por pausas y ±1 min. null = detenido. */
  inicioMs: number | null;
  /** La hora en que arrancó. A diferencia de `inicioMs`, no se mueve al seguir ni con ±1 min. */
  arrancadoMs: number | null;
  /** Segundos transcurridos al pausar. */
  pausadoEnSeg: number | null;
  /** Cargas que el cervecero confirmó con «Echado». Solo él las marca. */
  echados: string[];
  /** Cargas que ya sonaron (para no repetir la alarma). No significa que se echaron. */
  anunciados: string[];
  /** Alarmas nativas programadas (para cancelarlas tras recargar). */
  idsNativos: number[];
  silencio: boolean;
}

export const HERVOR_DETENIDO: EstadoHervor = {
  version: 2,
  arrancadoMs: null,
  recetaId: null,
  recetaNombre: "",
  inicioMs: null,
  pausadoEnSeg: null,
  echados: [],
  anunciados: [],
  idsNativos: [],
  silencio: false,
};

/** Minutos de reposo caliente (whirlpool / hop stand) después de apagar el fuego. 0 = sin reposo. */
export function minutosReposo(receta: Pick<RecetaCervecera, "minutosWhirlpool" | "lupulos">): number {
  // Mismo reposo que usa el cálculo de IBU: incluye el contacto de los lúpulos de whirlpool
  const m = minutosWhirlpoolEfectivos(receta);
  return Number.isFinite(m) ? Math.max(0, Math.round(m)) : 0;
}

/** Segundos del hervor con fuego (sin el reposo). */
export function segundosConFuego(receta: Pick<RecetaCervecera, "tiempoHervorMin">): number {
  return Math.max(1, receta.tiempoHervorMin) * 60;
}

/** Duración total del cronómetro: hervor + reposo del whirlpool, en segundos. */
export function duracionHervorSeg(receta: Pick<RecetaCervecera, "tiempoHervorMin" | "minutosWhirlpool" | "lupulos">): number {
  return segundosConFuego(receta) + minutosReposo(receta) * 60;
}

export type FaseHervor = "detenido" | "hervor" | "reposo" | "terminado";

export function faseHervor(
  receta: Pick<RecetaCervecera, "tiempoHervorMin" | "minutosWhirlpool" | "lupulos">,
  estado: EstadoHervor,
  seg: number
): FaseHervor {
  if (estado.inicioMs === null) return "detenido";
  if (seg >= duracionHervorSeg(receta)) return "terminado";
  return seg >= segundosConFuego(receta) ? "reposo" : "hervor";
}

/** Lo que muestra el reloj grande: lo que falta del hervor con fuego o, ya apagado, del reposo. */
export function restanteDeFase(receta: Pick<RecetaCervecera, "tiempoHervorMin" | "minutosWhirlpool" | "lupulos">, seg: number): number {
  const fuego = segundosConFuego(receta);
  return Math.max(0, (seg < fuego ? fuego : duracionHervorSeg(receta)) - seg);
}

/** «1 unidad de Whirlfloc», «5 g de nutriente», o solo el nombre si no lleva cantidad. */
export function textoAdicion(a: Pick<AdicionHervor, "nombre" | "cantidad" | "unidad">): string {
  const nombre = sinCortes(a.nombre.trim());
  if (!(a.cantidad > 0)) return nombre;
  const n = Number(a.cantidad.toFixed(2));
  const unidad = a.unidad === "unidad" ? (n === 1 ? "unidad" : "unidades") : a.unidad;
  return `${n} ${unidad} de ${nombre}`;
}

/** Id de la carga de una adición que no es lúpulo (no choca con los ids de lúpulo). */
export const idAdicion = (id: string) => `adic:${id}`;

/**
 * Arma las adiciones del hervor, agrupadas por minuto: los lúpulos de hervor, las otras adiciones
 * (clarificante, nutriente…) y, antes de todo, el lúpulo de primer mosto (FWH) para confirmarlo.
 */
export function eventosDeHervor(receta: RecetaCervecera): EventoHervor[] {
  const total = Math.max(1, receta.tiempoHervorMin);
  const reposo = minutosReposo(receta);
  const grupos = new Map<number, ItemAdicion[]>();
  const sumar = (minutos: number, item: ItemAdicion) => {
    const m = Math.max(0, Math.min(total, Math.round(minutos)));
    grupos.set(m, [...(grupos.get(m) ?? []), item]);
  };
  for (const l of receta.lupulos) {
    if (l.uso !== "hervor" || !(l.gramos > 0)) continue;
    sumar(l.minutos, { id: l.id, texto: `${l.gramos} g ${sinCortes(l.nombre)}` });
  }
  for (const a of receta.adicionesHervor ?? []) {
    if (!a.nombre.trim()) continue;
    sumar(a.minutos, { id: idAdicion(a.id), texto: textoAdicion(a) });
  }
  const eventos: EventoHervor[] = [];
  const fwh = receta.lupulos.filter((l) => l.uso === "fwh" && l.gramos > 0);
  if (fwh.length > 0) {
    const items = fwh.map((l) => ({ id: l.id, texto: `${l.gramos} g ${sinCortes(l.nombre)}` }));
    eventos.push({
      id: "fwh",
      segundo: 0,
      minutosRestantes: total,
      titulo: "Primer mosto (FWH)",
      cuando: "al llenar la olla, antes de que hierva",
      items,
      detalle: items.map((i) => i.texto).join(" · "),
    });
  }
  eventos.push(
    ...[...grupos.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([m, items]) => ({
        id: `hervor-${m}`,
        segundo: (total - m) * 60,
        minutosRestantes: m,
        // «A falta de 15 min» (para apagar): «Faltan 15 min» se leía como «dentro de 15 min»
        titulo: m === total ? "Arranque del hervor" : m === 0 ? "Al apagar" : `A falta de ${m} min`,
        cuando: `minuto ${total - m} de ${total}`,
        items,
        detalle: items.map((i) => i.texto).join(" · "),
      }))
  );

  const whirlpool = receta.lupulos.filter((l) => l.uso === "whirlpool" && l.gramos > 0);
  const tempReposo = Math.min(
    receta.tempWhirlpoolC ?? TEMP_WHIRLPOOL_DEFECTO_C,
    Math.floor(calcularFisicaAltitud(receta).puntoEbullicionC)
  );
  const quedaReposo = reposo > 0 ? ` y deja reposar ${reposo} min` : "";
  const detalleFin =
    whirlpool.length > 0
      ? `Apaga el fuego, baja a ${tempReposo} °C y echa ${whirlpool.map((l) => `${l.gramos} g ${l.nombre}`).join(" · ")}${quedaReposo}.`
      : reposo > 0
        ? `Apaga el fuego${quedaReposo}.`
        : "Apaga el fuego, enfría rápido y pasa al fermentador.";
  // En los estilos agriados en olla sí se mide el pH del mosto al apagar (en los demás casi nunca hace falta)
  const detalleFinConPh = pideMedirPhEnOlla(receta)
    ? `${detalleFin} Mide el pH del mosto (muestra fría) y anótalo.`
    : detalleFin;
  eventos.push({
    id: "fin",
    segundo: total * 60,
    minutosRestantes: 0,
    titulo: "Fin del hervor",
    cuando: `minuto ${total} de ${total}`,
    items: [{ id: "fin", texto: detalleFinConPh }],
    detalle: detalleFinConPh,
  });
  if (reposo > 0) {
    // El reposo caliente también suma IBU: el cronómetro lo cuenta y avisa cuándo enfriar
    const detalleReposo = "Enfría rápido y pasa al fermentador.";
    eventos.push({
      id: "reposo",
      segundo: (total + reposo) * 60,
      minutosRestantes: 0,
      titulo: `Fin del reposo (${reposo} min)`,
      cuando: `${reposo} min después de apagar`,
      items: [{ id: "reposo", texto: detalleReposo }],
      detalle: detalleReposo,
    });
  }
  return eventos;
}

/** El fin del hervor y el del reposo se confirman con «Listo», no con «Echado». */
export const esCierre = (e: Pick<EventoHervor, "id">) => e.id === "fin" || e.id === "reposo";

/* ───────── Lo que se anuncia al lector de pantalla: solo hitos, nunca cada segundo ───────── */

export interface ResumenHervor {
  activo: boolean;
  fase: FaseHervor;
  pausado: boolean;
  /** Ids de las cargas que ya tocaban y no se han confirmado. */
  pendientes: string[];
  /** Evento que llega en 5 minutos o menos (para avisar con tiempo). */
  pronto: string | null;
}

export const AVISO_PREVIO_SEG = 5 * 60;

/** Resumen que solo cambia en los hitos: arranque, pausa, aviso de 5 min, carga, reposo y fin. */
export function resumenHervor(
  receta: Pick<RecetaCervecera, "tiempoHervorMin" | "minutosWhirlpool" | "lupulos">,
  eventos: EventoHervor[],
  estado: EstadoHervor,
  seg: number
): ResumenHervor {
  const activo = estado.inicioMs !== null;
  const proximo = activo
    ? eventos.find((e) => e.segundo > seg && e.items.some((i) => !estado.echados.includes(i.id)))
    : undefined;
  return {
    activo,
    fase: faseHervor(receta, estado, seg),
    pausado: estado.pausadoEnSeg !== null,
    pendientes: pendientes(eventos, estado, seg).flatMap((p) => p.items.map((i) => i.id)),
    pronto: proximo && proximo.segundo - seg <= AVISO_PREVIO_SEG && proximo.segundo > 0 ? proximo.id : null,
  };
}

/**
 * Frase para la región viva cuando cambia un hito (null = no decir nada).
 * `urgente` va a la región assertive (cargas que tocan ya); lo demás, a la polite.
 */
export function anuncioHervor(
  previo: ResumenHervor | null,
  actual: ResumenHervor,
  eventos: EventoHervor[],
  nombre: string
): { texto: string; urgente: boolean } | null {
  if (previo === null) return null;
  if (!previo.activo && !actual.activo) return null;
  if (previo.activo && !actual.activo) return { texto: "Hervor cerrado.", urgente: false };
  if (!previo.activo && actual.activo) {
    return { texto: `Arrancó el hervor de «${nombre}».`, urgente: false };
  }
  const nuevos = actual.pendientes.filter((id) => !previo.pendientes.includes(id));
  if (nuevos.length > 0) {
    const partes = eventos
      .map((e) => ({ e, items: e.items.filter((i) => nuevos.includes(i.id)) }))
      .filter((x) => x.items.length > 0)
      .map(({ e, items }) => (esCierre(e) ? `${e.titulo}: ${items.map((i) => i.texto).join(" · ")}` : `Toca echar ${items.map((i) => i.texto).join(" · ")}.`));
    return { texto: partes.join(" "), urgente: true };
  }
  const frases: string[] = [];
  if (previo.pausado !== actual.pausado) frases.push(actual.pausado ? "Hervor en pausa." : "El hervor sigue.");
  if (actual.fase !== previo.fase && actual.fase === "terminado") frases.push("Hervor terminado.");
  if (actual.pronto && actual.pronto !== previo.pronto) {
    const e = eventos.find((x) => x.id === actual.pronto);
    if (e) frases.push(`En 5 min o menos: ${esCierre(e) ? e.titulo.toLowerCase() : e.items.map((i) => i.texto).join(" · ")}.`);
  }
  return frases.length > 0 ? { texto: frases.join(" "), urgente: false } : null;
}

export function transcurridoSeg(estado: EstadoHervor, ahoraMs: number): number {
  if (estado.pausadoEnSeg !== null) return estado.pausadoEnSeg;
  if (estado.inicioMs === null) return 0;
  return Math.max(0, (ahoraMs - estado.inicioMs) / 1000);
}

export interface Pendiente {
  evento: EventoHervor;
  /** Cargas de ese momento que todavía no se confirman. */
  items: ItemAdicion[];
  /** Segundos de atraso (0 = justo ahora). */
  atrasoSeg: number;
}

/** Cargas que ya tocaban y el cervecero no ha confirmado, cada momento por separado. */
export function pendientes(eventos: EventoHervor[], estado: EstadoHervor, seg: number): Pendiente[] {
  if (estado.inicioMs === null && estado.pausadoEnSeg === null) return [];
  return eventos
    .filter((e) => e.segundo <= seg)
    .map((e) => ({ evento: e, items: e.items.filter((i) => !estado.echados.includes(i.id)), atrasoSeg: seg - e.segundo }))
    .filter((p) => p.items.length > 0);
}

/** Pendientes que todavía no han sonado: hay que avisarlos (cada uno, aunque se hayan perdido varios). */
export function porAnunciar(eventos: EventoHervor[], estado: EstadoHervor, seg: number): Pendiente[] {
  return pendientes(eventos, estado, seg)
    .map((p) => ({ ...p, items: p.items.filter((i) => !estado.anunciados.includes(i.id)) }))
    .filter((p) => p.items.length > 0);
}

export function arrancarHervor(receta: Pick<RecetaCervecera, "id" | "nombre">, previo: EstadoHervor, ahoraMs: number): EstadoHervor {
  return {
    ...HERVOR_DETENIDO,
    silencio: previo.silencio,
    recetaId: receta.id,
    recetaNombre: receta.nombre,
    inicioMs: ahoraMs,
    arrancadoMs: ahoraMs,
  };
}

/** Lo que dura el rebote: el botón cambia de sitio y de oficio bajo el dedo. */
export const GRACIA_TOQUE_MS = 1000;

/** ¿Es el segundo toque de un doble toque? `ultimoMs`: cuándo se atendió el anterior. */
export function esRebote(ultimoMs: number | null, ahoraMs: number): boolean {
  return ultimoMs !== null && ahoraMs >= ultimoMs && ahoraMs - ultimoMs < GRACIA_TOQUE_MS;
}

export function pausarHervor(estado: EstadoHervor, ahoraMs: number): EstadoHervor {
  if (estado.inicioMs === null || estado.pausadoEnSeg !== null) return estado;
  return { ...estado, pausadoEnSeg: transcurridoSeg(estado, ahoraMs) };
}

export function seguirHervor(estado: EstadoHervor, ahoraMs: number): EstadoHervor {
  if (estado.pausadoEnSeg === null) return estado;
  return { ...estado, inicioMs: ahoraMs - estado.pausadoEnSeg * 1000, pausadoEnSeg: null };
}

/**
 * ±1 min de hervor. +1 = queda un minuto más (el reloj retrocede). Lo ya echado sigue echado y no
 * vuelve a sonar; lo que sonó pero no se echó y ahora queda en el futuro, vuelve a sonar a su hora.
 */
export function ajustarHervor(
  estado: EstadoHervor,
  eventos: EventoHervor[],
  deltaMin: number,
  ahoraMs: number,
  totalSeg: number
): EstadoHervor {
  if (estado.inicioMs === null) return estado;
  const nuevo = Math.max(0, Math.min(totalSeg, transcurridoSeg(estado, ahoraMs) - deltaMin * 60));
  const futuros = new Set(eventos.filter((e) => e.segundo > nuevo).flatMap((e) => e.items.map((i) => i.id)));
  const anunciados = estado.anunciados.filter((id) => estado.echados.includes(id) || !futuros.has(id));
  return estado.pausadoEnSeg !== null
    ? { ...estado, pausadoEnSeg: nuevo, anunciados }
    : { ...estado, inicioMs: ahoraMs - nuevo * 1000, anunciados };
}

export function marcarEchado(estado: EstadoHervor, ids: string[]): EstadoHervor {
  const echados = [...new Set([...estado.echados, ...ids])];
  const anunciados = [...new Set([...estado.anunciados, ...ids])];
  return { ...estado, echados, anunciados };
}

/** Id entero estable (FNV-1a de 31 bits) para una alarma nativa. */
export function idNativo(clave: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < clave.length; i++) {
    h ^= clave.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) & 0x7fffffff;
}

/** Alarmas nativas de las cargas futuras sin confirmar (vacío si está detenido o en pausa). */
export function alarmasNativasDe(eventos: EventoHervor[], estado: EstadoHervor, ahoraMs: number): AlarmaNativa[] {
  if (estado.inicioMs === null || estado.pausadoEnSeg !== null) return [];
  const inicio = estado.inicioMs;
  const seg = transcurridoSeg(estado, ahoraMs);
  return eventos
    .filter((e) => e.segundo > seg)
    .map((e) => ({ e, items: e.items.filter((i) => !estado.echados.includes(i.id)) }))
    .filter(({ items }) => items.length > 0)
    .map(({ e, items }) => ({
      id: idNativo(`${estado.recetaId}|${e.id}`),
      titulo: `${e.titulo} · ${estado.recetaNombre}`,
      cuerpo: items.map((i) => i.texto).join(" · "),
      en: new Date(inicio + e.segundo * 1000),
    }));
}

/* ─────────────────────────── Almacén global del hervor (vive fuera de las pestañas) ─────────────────────────── */

const PREFIJO_V1 = "taphaus_bitacora_hervor_";

function cargarHervor(): EstadoHervor {
  if (typeof window === "undefined") return HERVOR_DETENIDO;
  try {
    const raw = window.localStorage.getItem(CLAVE_HERVOR);
    if (raw) {
      const p = JSON.parse(raw) as Partial<EstadoHervor>;
      const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
      return {
        ...HERVOR_DETENIDO,
        recetaId: typeof p.recetaId === "string" ? p.recetaId : null,
        recetaNombre: typeof p.recetaNombre === "string" ? p.recetaNombre : "",
        inicioMs: num(p.inicioMs),
        arrancadoMs: num(p.arrancadoMs),
        pausadoEnSeg: num(p.pausadoEnSeg),
        echados: lista(p.echados),
        anunciados: lista(p.anunciados),
        idsNativos: Array.isArray(p.idsNativos) ? p.idsNativos.filter((x) => Number.isInteger(x)) : [],
        silencio: p.silencio === true,
      };
    }
    // Versión anterior: un reloj por receta. Se toma el que esté corriendo y se borran los demás.
    let migrado: EstadoHervor = HERVOR_DETENIDO;
    const viejas: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(PREFIJO_V1) || k === CLAVE_HERVOR) continue;
      viejas.push(k);
      const v = JSON.parse(window.localStorage.getItem(k) ?? "null") as {
        inicioMs?: number | null;
        pausadoEnSeg?: number | null;
        avisados?: string[];
      } | null;
      if (v && typeof v.inicioMs === "number" && (migrado.inicioMs === null || v.inicioMs > migrado.inicioMs)) {
        migrado = {
          ...HERVOR_DETENIDO,
          recetaId: k.slice(PREFIJO_V1.length),
          inicioMs: v.inicioMs,
          pausadoEnSeg: typeof v.pausadoEnSeg === "number" ? v.pausadoEnSeg : null,
        };
      }
    }
    for (const k of viejas) window.localStorage.removeItem(k);
    if (migrado.inicioMs !== null) window.localStorage.setItem(CLAVE_HERVOR, JSON.stringify(migrado));
    return migrado;
  } catch {
    return HERVOR_DETENIDO;
  }
}

let estadoHervor: EstadoHervor | null = null;
const oyentes = new Set<() => void>();
/** La última escritura no entró: la memoria tiene algo que el disco no. */
let sinEscribir = false;

export function obtenerHervor(): EstadoHervor {
  if (estadoHervor === null) estadoHervor = cargarHervor();
  return estadoHervor;
}

function fijarHervor(nuevo: EstadoHervor) {
  estadoHervor = nuevo;
  try {
    window.localStorage.setItem(CLAVE_HERVOR, JSON.stringify(nuevo));
    sinEscribir = false;
  } catch {
    // Sin almacenamiento: el hervor sigue en memoria
    sinEscribir = true;
  }
  oyentes.forEach((f) => f());
}

export const memoriaHervor: Memoria = {
  asentar() {
    if (sinEscribir) fijarHervor(obtenerHervor());
    return !sinEscribir;
  },
  recargar() {
    estadoHervor = null;
    oyentes.forEach((f) => f());
  },
};

/**
 * Antes de cerrar el hervor porque su receta ya no está: otra pestaña pudo darle un id propio. true: se
 * tomó lo que ella guardó y no hay nada que cerrar.
 */
export function hervorDeOtraPestana(): boolean {
  const guardado = cargarHervor();
  if (!mandaLoGuardado(obtenerHervor().recetaId, guardado.recetaId, sinEscribir)) return false;
  estadoHervor = guardado;
  oyentes.forEach((f) => f());
  return true;
}

function suscribirHervor(f: () => void) {
  oyentes.add(f);
  return () => oyentes.delete(f);
}

/** Estado del hervor en curso. Solo cambia con acciones o avisos, no en cada segundo. */
export function useEstadoHervor(): EstadoHervor {
  return useSyncExternalStore(suscribirHervor, obtenerHervor, () => HERVOR_DETENIDO);
}

/** Reloj que avanza solo mientras haga falta (cada componente que lo usa se repinta, no la app). */
export function useAhora(activo: boolean, intervaloMs = 1000): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!activo) return;
    const tic = () => setAhora(Date.now());
    const primero = window.setTimeout(tic, 0);
    const id = window.setInterval(tic, intervaloMs);
    return () => {
      window.clearTimeout(primero);
      window.clearInterval(id);
    };
  }, [activo, intervaloMs]);
  return ahora;
}

/** Cancela las alarmas nativas anteriores y programa las nuevas; devuelve el estado con sus ids. */
function conAlarmasNativas(estado: EstadoHervor, eventos: EventoHervor[]): EstadoHervor {
  const alarmas = alarmasNativasDe(eventos, estado, Date.now());
  const ids = alarmas.map((a) => a.id);
  void cancelarAlarmasNativas(estado.idsNativos)
    .then(() => programarAlarmasNativas(alarmas))
    .catch(() => {});
  return { ...estado, idsNativos: ids };
}

/* ─────────────────────────── Sonido, vibración y notificación ─────────────────────────── */

let ctxAudio: AudioContext | null = null;
let audioListo = false;
const oyentesAudio = new Set<() => void>();
const avisarAudio = (listo: boolean) => {
  if (listo === audioListo) return;
  audioListo = listo;
  oyentesAudio.forEach((f) => f());
};

/**
 * Crea o reanuda el AudioContext. Debe llamarse dentro de un toque del usuario: los navegadores
 * no dejan sonar ni vibrar a una página recién cargada hasta que la tocan.
 */
export function desbloquearAudio() {
  try {
    const Contexto =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Contexto) return;
    if (!ctxAudio) {
      ctxAudio = new Contexto();
      ctxAudio.onstatechange = () => avisarAudio(ctxAudio?.state === "running");
    }
    if (ctxAudio.state !== "running") {
      void ctxAudio
        .resume()
        .then(() => avisarAudio(ctxAudio?.state === "running"))
        .catch(() => {});
    } else avisarAudio(true);
  } catch {
    // Sin Web Audio
  }
}

const hayWebAudio = () =>
  typeof window !== "undefined" &&
  Boolean(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

export function useAudioListo(): boolean {
  return useSyncExternalStore(
    (f) => {
      oyentesAudio.add(f);
      return () => oyentesAudio.delete(f);
    },
    () => audioListo || !hayWebAudio(),
    () => true
  );
}

/** Qué suena: echar = tres pitidos agudos; medir = dos largos y graves; paso = dos cortos; previo = uno suave. */
export type TipoAviso = "echar" | "medir" | "paso" | "previo";

const PATRONES_SONIDO: Record<TipoAviso, { hz: number; veces: number; dura: number; paso: number; vol: number; vibrar: number[] }> = {
  echar: { hz: 880, veces: 3, dura: 0.25, paso: 0.35, vol: 0.4, vibrar: [300, 150, 300, 150, 300] },
  medir: { hz: 587, veces: 2, dura: 0.55, paso: 0.75, vol: 0.4, vibrar: [600, 250, 600] },
  paso: { hz: 740, veces: 2, dura: 0.2, paso: 0.3, vol: 0.35, vibrar: [250, 150, 250] },
  previo: { hz: 988, veces: 1, dura: 0.15, paso: 0.2, vol: 0.2, vibrar: [120] },
};

/** Pitidos con Web Audio y vibración, distintos según el tipo de aviso. Devuelve false si el navegador lo impidió. */
export function sonarAlarma(conSonido: boolean, tipo: TipoAviso = "echar"): boolean {
  const patron = PATRONES_SONIDO[tipo];
  let sono = false;
  if (conSonido && ctxAudio && ctxAudio.state === "running") {
    try {
      const ctx = ctxAudio;
      for (let i = 0; i < patron.veces; i++) {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.frequency.value = patron.hz;
        osc.connect(vol);
        vol.connect(ctx.destination);
        const t = ctx.currentTime + i * patron.paso;
        vol.gain.setValueAtTime(0.0001, t);
        vol.gain.exponentialRampToValueAtTime(patron.vol, t + 0.02);
        vol.gain.exponentialRampToValueAtTime(0.0001, t + patron.dura);
        osc.start(t);
        osc.stop(t + patron.dura + 0.05);
      }
      sono = true;
    } catch {
      // Sin audio
    }
  }
  try {
    // Sin un toque previo Chrome bloquea la vibración (y lo anota como error en consola)
    const activacion = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (conSonido && activacion?.hasBeenActive !== false) navigator.vibrate?.(patron.vibrar);
  } catch {
    // Sin vibración
  }
  return sono;
}

export function notificar(titulo: string, cuerpo: string, tag: string) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const opciones = { body: cuerpo, tag, requireInteraction: true };
    // Chrome en Android solo notifica desde el service worker
    const sw = navigator.serviceWorker;
    if (sw) {
      void sw
        .getRegistration()
        .then((reg) => {
          if (reg) return reg.showNotification(titulo, opciones);
          new Notification(titulo, opciones);
        })
        .catch(() => {});
    } else new Notification(titulo, opciones);
  } catch {
    // Algunos navegadores no notifican
  }
}

export const mmss = (seg: number) => {
  const s = Math.max(0, Math.round(seg));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

export const haceTexto = (seg: number) => (seg < 60 ? "justo ahora" : `hace ${Math.floor(seg / 60)} min`);

/** Hora actual para los manejadores de eventos (fuera del render). */
const ahoraReal = () => Date.now();

export type CandadoPantalla = { release: () => Promise<void> };

/* ─────────────────────────── Capas fijas: alturas publicadas para scroll-padding ─────────────────────────── */

/**
 * Publica la altura de una capa fija en una variable CSS de <html>. estampa.css la usa en
 * `scroll-padding` para que el navegador no deje el foco ni un ancla debajo de la barra o la alarma.
 */
export function publicarAlto(variable: string, el: HTMLElement | null) {
  const raiz = document.documentElement;
  if (!el) {
    raiz.style.removeProperty(variable);
    return () => {};
  }
  const medir = () => raiz.style.setProperty(variable, `${Math.ceil(el.getBoundingClientRect().height)}px`);
  medir();
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
  ro?.observe(el);
  return () => {
    ro?.disconnect();
    raiz.style.removeProperty(variable);
  };
}

/** «Pellets T-90» no se parte en «T-» / «90»: guion que no corta línea (U+2011). */
function sinCortes(texto: string): string {
  return texto.replace(/(\w)-(\d)/g, "$1\u2011$2");
}

/** Altura de la cabecera solo mientras está fija (en ventanas bajas estampa.css la suelta). */
function useAltoCabecera() {
  useEffect(() => {
    const raiz = document.documentElement;
    let ro: ResizeObserver | null = null;
    let cab: HTMLElement | null = null;
    const medir = () => {
      if (!cab) return;
      const fija = ["sticky", "fixed"].includes(getComputedStyle(cab).position);
      raiz.style.setProperty("--th-alto-cabecera", fija ? `${Math.ceil(cab.getBoundingClientRect().height)}px` : "0px");
    };
    const enganchar = () => {
      cab = document.querySelector<HTMLElement>(".estampa-cabecera");
      if (!cab) return false;
      medir();
      if (typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver(medir);
        ro.observe(cab);
      }
      return true;
    };
    // La cabecera puede montarse después (pantalla de carga): se espera a que aparezca
    let mo: MutationObserver | null = null;
    if (!enganchar()) {
      mo = new MutationObserver(() => {
        if (enganchar()) mo?.disconnect();
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
    window.addEventListener("resize", medir);
    return () => {
      mo?.disconnect();
      ro?.disconnect();
      window.removeEventListener("resize", medir);
      raiz.style.removeProperty("--th-alto-cabecera");
    };
  }, []);
}

/* ─────────────────────────── Estado compartido entre la barra y la tarjeta ─────────────────────────── */

export function crearAlmacen<T>(inicial: T) {
  let valor = inicial;
  const fs = new Set<() => void>();
  return {
    leer: () => valor,
    fijar: (v: T) => {
      if (Object.is(v, valor)) return;
      valor = v;
      fs.forEach((f) => f());
    },
    suscribir: (f: () => void) => {
      fs.add(f);
      return () => {
        fs.delete(f);
      };
    },
  };
}

/** La lista del cronómetro (con sus botones «Echado») está a la vista: la alarma flotante sobra. */
const tarjetaALaVista = crearAlmacen(false);
/** El hervor en curso ya terminó (incluido el reposo): no bloquea arrancar otro. */
const hervorTerminado = crearAlmacen(false);

export const useAlmacen = <T,>(a: ReturnType<typeof crearAlmacen<T>>, servidor: T) =>
  useSyncExternalStore(a.suscribir, a.leer, () => servidor);

/** Enfoca lo que devuelva `buscar` cuando React ya pintó el cambio. */
export function enfocarLuego(buscar: () => HTMLElement | null | undefined) {
  window.setTimeout(() => buscar()?.focus(), 0);
}


/* ─────────────────────────── Motor: montado siempre en la app ─────────────────────────── */

/**
 * Corre el hervor sin importar la pestaña, el modo o la receta abierta: avisa cada carga,
 * mantiene la pantalla encendida y muestra la barra fija y la alarma arriba.
 */
export function MotorHervor({
  receta,
  alIrAlHervor,
}: {
  /** Receta ligada al hervor en curso (null si no hay hervor o la receta ya no existe). */
  receta: RecetaCervecera | null;
  alIrAlHervor: () => void;
}) {
  const estado = useEstadoHervor();
  const enMarcha = estado.inicioMs !== null;
  const corriendo = enMarcha && estado.pausadoEnSeg === null;
  const ahoraMs = useAhora(enMarcha);
  const audio = useAudioListo();
  const tarjetaVisible = useAlmacen(tarjetaALaVista, false);
  const franjaOculta = useAlmacen(franjaOcultaEn, null) === useAlmacen(contadorAvisos, 0);
  // Da un segundo al navegador para reanudar el audio antes de pedir el toque (evita un parpadeo)
  const [puedePedirToque, setPuedePedirToque] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setPuedePedirToque(true), 1200);
    return () => window.clearTimeout(id);
  }, []);
  const candado = useRef<CandadoPantalla | null>(null);
  const irRef = useRef<HTMLButtonElement | null>(null);
  const regionCalma = useRef<HTMLDivElement | null>(null);
  const regionUrgente = useRef<HTMLDivElement | null>(null);
  /** Cuántas veces sonó cada momento que sigue pendiente, y cuándo (solo en esta sesión). */
  const repetidas = useRef(new Map<string, { veces: number; ultimo: number }>());
  /** Momentos que ya tuvieron su aviso previo («En 2 min»). */
  const preavisados = useRef(new Set<string>());
  useAltoCabecera();

  const eventos = receta ? eventosDeHervor(receta) : [];
  const totalSeg = receta ? duracionHervorSeg(receta) : 3600;
  const seg = Math.min(totalSeg, transcurridoSeg(estado, ahoraMs));
  const lista = pendientes(eventos, estado, seg);
  const fase = receta ? faseHervor(receta, estado, seg) : "detenido";
  const terminado = fase === "terminado";

  // Los eventos se leen de un ref actualizado en cada render: un lúpulo agregado en pleno hervor sí suena
  const eventosRef = useRef(eventos);
  useEffect(() => {
    eventosRef.current = eventos;
  });

  // La tarjeta de otra receta necesita saber si este hervor ya terminó
  useEffect(() => {
    hervorTerminado.fijar(terminado);
  }, [terminado]);

  // La receta del hervor se borró: se cierra el hervor
  useEffect(() => {
    if (estado.recetaId !== null && receta === null) {
      if (hervorDeOtraPestana()) return;
      void cancelarAlarmasNativas(estado.idsNativos).catch(() => {});
      fijarHervor({ ...HERVOR_DETENIDO, silencio: estado.silencio });
    }
  }, [estado.recetaId, estado.idsNativos, estado.silencio, receta]);

  // Terminado y todo confirmado: se cierra solo al minuto (libera el cronómetro para otro lote)
  const listoParaCerrar = terminado && lista.length === 0;
  useEffect(() => {
    if (!listoParaCerrar) return;
    const id = window.setTimeout(() => cerrarHervor(obtenerHervor()), CIERRE_AUTOMATICO_MS);
    return () => window.clearTimeout(id);
  }, [listoParaCerrar]);

  // Región viva: habla solo en los hitos (arranque, pausa, 5 min antes, cargas, fin), nunca cada segundo
  const resumen = receta ? resumenHervor(receta, eventos, estado, seg) : null;
  const firmaResumen = resumen
    ? `${resumen.activo}|${resumen.fase}|${resumen.pausado}|${resumen.pendientes.join(",")}|${resumen.pronto}`
    : "sin";
  const resumenPrevio = useRef<ResumenHervor | null>(null);
  const nombrePrevio = useRef("");
  useEffect(() => {
    const actual = resumen ?? { activo: false, fase: "detenido", pausado: false, pendientes: [], pronto: null };
    const anuncio = anuncioHervor(resumenPrevio.current, actual, eventosRef.current, estado.recetaNombre || nombrePrevio.current);
    resumenPrevio.current = actual;
    if (estado.recetaNombre) nombrePrevio.current = estado.recetaNombre;
    if (!anuncio) return;
    const region = anuncio.urgente ? regionUrgente.current : regionCalma.current;
    if (!region) return;
    // Vaciar y volver a escribir: así el lector repite aunque el texto sea igual al anterior
    region.textContent = "";
    const id = window.setTimeout(() => {
      region.textContent = anuncio.texto;
    }, 60);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuando cambia un hito
  }, [firmaResumen]);

  // Cualquier toque reactiva el sonido (tras recargar, el navegador lo deja mudo)
  useTocarReactivaSonido();

  // Avisos: revisa cada segundo y al volver a la pestaña
  useEffect(() => {
    if (!corriendo) return;
    const revisar = () => {
      const actual = obtenerHervor();
      if (actual.inicioMs === null || actual.pausadoEnSeg !== null) return;
      const ahora = Date.now();
      const s = transcurridoSeg(actual, ahora);
      const ev = eventosRef.current;
      const nuevos = porAnunciar(ev, actual, s);
      for (const p of nuevos) repetidas.current.set(p.evento.id, { veces: 1, ultimo: ahora });
      // Lo que sigue pendiente vuelve a sonar cada minuto (hasta 3 veces); lo pospuesto, al vencer
      const repetir = nuevos.length > 0 ? [] : pendientes(ev, actual, s).filter((p) => debeRepetir(p.evento.id, repetidas.current, ahora));
      // Aviso previo: 2 min antes de cada momento, un pitido corto para tener la carga lista
      const proximo = ev.find((e) => e.segundo > s && e.items.some((i) => !actual.echados.includes(i.id)));
      const clavePrevio = proximo ? `${actual.inicioMs}|${proximo.id}` : "";
      const previo =
        proximo && proximo.segundo - s <= PREAVISO_SEG && !preavisados.current.has(clavePrevio) ? proximo : null;
      if (previo) preavisados.current.add(clavePrevio);

      const suenan = nuevos.length > 0 ? nuevos : repetir;
      if (suenan.length > 0) {
        const tipo: TipoAviso = suenan.every((p) => esCierre(p.evento)) ? "paso" : "echar";
        const sono = sonarAlarma(!actual.silencio, tipo);
        sinSonidoAviso.fijar(!actual.silencio && !sono);
        avisarNuevo();
        for (const p of suenan) {
          notificar(`${p.evento.titulo} · ${actual.recetaNombre}`, `${p.items.map((i) => i.texto).join(" · ")} (${p.evento.cuando})`, p.evento.id);
        }
      } else if (previo) {
        sonarAlarma(!actual.silencio, "previo");
        notificar(
          `En 2 min · ${actual.recetaNombre}`,
          esCierre(previo) ? previo.titulo : `Prepara ${previo.items.filter((i) => !actual.echados.includes(i.id)).map((i) => i.texto).join(" · ")}`,
          `previo-${previo.id}`
        );
      }
      if (nuevos.length > 0) {
        fijarHervor({ ...actual, anunciados: [...actual.anunciados, ...nuevos.flatMap((p) => p.items.map((i) => i.id))] });
      }
    };
    revisar();
    const id = window.setInterval(revisar, 1000);
    const alVolver = () => document.visibilityState === "visible" && revisar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [corriendo]);

  // Si la receta cambia en pleno hervor, se reprograman las alarmas nativas
  const firma = eventos.map((e) => `${e.segundo}:${e.items.map((i) => i.id).join(",")}`).join("|");
  const firmaPrevia = useRef(firma);
  useEffect(() => {
    if (firmaPrevia.current === firma) return;
    firmaPrevia.current = firma;
    const actual = obtenerHervor();
    if (actual.inicioMs !== null && actual.pausadoEnSeg === null) {
      fijarHervor(conAlarmasNativas(actual, eventosRef.current));
    }
  }, [firma]);

  // Pantalla siempre encendida mientras corre (si el navegador lo permite)
  const mantenerPantalla = corriendo && !terminado;
  useEffect(() => {
    if (!mantenerPantalla) return;
    const wakeLock = (navigator as Navigator & {
      wakeLock?: { request: (tipo: "screen") => Promise<CandadoPantalla> };
    }).wakeLock;
    if (!wakeLock) return;
    let cancelado = false;
    const pedir = () => {
      if (document.visibilityState !== "visible") return;
      wakeLock
        .request("screen")
        .then((c) => {
          if (cancelado) void c.release();
          else candado.current = c;
        })
        .catch(() => {});
    };
    pedir();
    document.addEventListener("visibilitychange", pedir);
    return () => {
      cancelado = true;
      document.removeEventListener("visibilitychange", pedir);
      void candado.current?.release().catch(() => {});
      candado.current = null;
    };
  }, [mantenerPantalla]);

  const hayHervor = enMarcha && receta !== null;

  const echarDesdeAlarma = (p: Pendiente) => {
    fijarHervor(conAlarmasNativas(marcarEchado(obtenerHervor(), p.items.map((i) => i.id)), eventos));
    repetidas.current.delete(p.evento.id);
    quitarPospuesto(p.evento.id);
  };

  // La franja de arriba muestra lo pendiente; si la lista del cronómetro está a la vista, sobra
  useEffect(() => {
    publicarTareas(
      "hervor",
      hayHervor && !tarjetaVisible ? lista.map((p) => tareaDeHervor(p, estado.recetaNombre, () => echarDesdeAlarma(p))) : []
    );
  });
  useEffect(() => () => publicarTareas("hervor", []), []);

  const regiones = (
    <>
      <div ref={regionCalma} className="sr-only" aria-live="polite" aria-atomic="true" />
      <div ref={regionUrgente} className="sr-only" aria-live="assertive" aria-atomic="true" />
    </>
  );

  if (!hayHervor) return regiones;

  const siguiente = eventos.find((e) => e.segundo > seg && e.items.some((i) => !estado.echados.includes(i.id)));
  const restante = restanteDeFase(receta, seg);
  const pausado = estado.pausadoEnSeg !== null;
  const pedirToque = puedePedirToque && corriendo && !terminado && !audio && !estado.silencio;
  const prepara = siguiente && siguiente.segundo - seg <= PREAVISO_SEG;

  return (
    <>
      {regiones}
      {/* Tras recargar: el navegador no deja sonar hasta que se toque la página */}
      {pedirToque && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/70 p-4" role="alertdialog" aria-modal="true" aria-labelledby="titulo-reactivar">
          <div className="th-papel th-hoja p-5 max-w-sm w-full space-y-3 text-center">
            <h2 id="titulo-reactivar" className="th-titulo-seccion justify-center">
              <Volume2 className="w-6 h-6" /> El hervor sigue: {mmss(restante)}
            </h2>
            <p className="text-sm">
              La página se recargó y el navegador la dejó <strong>sin sonido ni vibración</strong>. Mientras no la
              toques, las alarmas solo se ven en pantalla.
            </p>
            <button type="button" className="th-btn-primario w-full text-base" onClick={() => desbloquearAudio()} autoFocus>
              <Bell className="w-5 h-5" /> Toca para reactivar el sonido
            </button>
          </div>
        </div>
      )}

      {/* Barra del hervor: siempre visible mientras hay un hervor. No es región viva: el reloj cambia cada segundo */}
      <div
        ref={(el) => publicarAlto("--th-alto-abajo", el)}
        className="fixed inset-x-0 bottom-0 z-40 th-solo-pantalla"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        role="region"
        aria-label="Hervor en curso"
      >
        <div className="estampa-contenedor pb-2">
          <div className="th-faja flex-nowrap! py-2! px-3! shadow-2xl">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold opacity-85 truncate">
                {terminado ? "Hervor terminado" : pausado ? "En pausa" : fase === "reposo" ? "Reposo" : "Hirviendo"} ·{" "}
                {estado.recetaNombre}
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <span className="text-2xl font-extrabold tabular-nums">{mmss(restante)}</span>
                <span className="text-xs opacity-85 truncate">
                  {lista.length > 0
                    ? `${lista.length} pendiente${lista.length > 1 ? "s" : ""}`
                    : terminado
                      ? "Todo listo"
                      : siguiente
                        ? `${prepara ? "Prepara: " : ""}${esCierre(siguiente) ? siguiente.titulo : siguiente.items.map((i) => i.texto).join(" · ")} (dentro de ${mmss(siguiente.segundo - seg)})`
                        : ""}
                </span>
              </div>
            </div>
            {lista.length > 0 && (tarjetaVisible || franjaOculta) && (
              <button
                type="button"
                className="th-btn-primario shrink-0 min-h-[44px]! px-3!"
                onClick={() => (tarjetaVisible ? alIrAlHervor() : mostrarFranja())}
              >
                Ver
              </button>
            )}
            {terminado && lista.length === 0 ? (
              <button type="button" className="th-btn-secundario shrink-0 min-h-[44px]! px-3!" onClick={() => cerrarHervor(estado)}>
                <X className="w-4 h-4" aria-hidden /> Cerrar
              </button>
            ) : (
              <button ref={irRef} type="button" data-ir-dia className="th-btn-secundario shrink-0 min-h-[44px]! px-3!" onClick={alIrAlHervor}>
                <Timer className="w-4 h-4" aria-hidden /> Ir
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

/** Lo pendiente de un momento del hervor, dicho como tarea para la franja de arriba. */
export function tareaDeHervor(p: Pendiente, receta: string, alHacer: () => void): TareaAviso {
  const cierre = esCierre(p.evento);
  const texto = p.items.map((i) => i.texto).join(" · ");
  const fwh = p.evento.id === "fwh";
  return {
    clave: p.evento.id,
    tipo: cierre ? "paso" : "echar",
    titulo: cierre ? p.evento.titulo : fwh ? `¿Echaste el FWH? ${texto}` : `Echa ${texto}`,
    cuando: cierre || fwh ? p.evento.cuando : `${p.evento.titulo} · ${p.evento.cuando}`,
    detalle: cierre ? texto : undefined,
    receta,
    atrasoSeg: p.atrasoSeg,
    boton: cierre ? "Listo" : "Echado",
    alHacer,
  };
}

/* ─────────────────────────── Franja de avisos: macerado y hervor, arriba de todo ─────────────────────────── */

/** Una tarea que ya toca y espera al cervecero. La franja de arriba muestra las del macerado y las del hervor. */
export interface TareaAviso {
  /** Única entre todas las fuentes (sirve también para posponerla). */
  clave: string;
  tipo: "echar" | "medir" | "paso";
  /** Verbo y qué: «Echa 20 g Magnum», «Mide el pH del empaste». */
  titulo: string;
  /** Cuándo según la receta: «A falta de 30 min · minuto 60 de 90». */
  cuando: string;
  detalle?: string;
  receta: string;
  atrasoSeg: number;
  boton: string;
  alHacer: () => void;
}

export type FuenteAviso = "macerado" | "hervor";
const SIN_TAREAS: Record<FuenteAviso, TareaAviso[]> = { macerado: [], hervor: [] };
/** Tareas pendientes publicadas por cada motor (el del macerado y el del hervor). */
const tareasAviso = crearAlmacen<Record<FuenteAviso, TareaAviso[]>>(SIN_TAREAS);
export function publicarTareas(fuente: FuenteAviso, lista: TareaAviso[]) {
  const actual = tareasAviso.leer();
  if (lista.length === 0 && actual[fuente].length === 0) return;
  tareasAviso.fijar({ ...actual, [fuente]: lista });
}

/** «En 2 min»: clave → hasta cuándo (ms) no se muestra ni suena. */
const pospuestos = crearAlmacen<Record<string, number>>({});
export function posponer(clave: string, ms = POSPONER_MS) {
  pospuestos.fijar({ ...pospuestos.leer(), [clave]: Date.now() + ms });
}
export function quitarPospuesto(clave: string) {
  const actual = pospuestos.leer();
  if (!(clave in actual)) return;
  pospuestos.fijar(Object.fromEntries(Object.entries(actual).filter(([k]) => k !== clave)));
}
/** Cuenta los avisos que sonaron: si el cervecero ocultó la franja, uno nuevo la vuelve a mostrar. */
const contadorAvisos = crearAlmacen(0);
export const avisarNuevo = () => contadorAvisos.fijar(contadorAvisos.leer() + 1);
/** La franja se ocultó en este conteo de avisos (null = visible). */
const franjaOcultaEn = crearAlmacen<number | null>(null);
export const mostrarFranja = () => franjaOcultaEn.fijar(null);
/** El navegador no dejó sonar el último aviso. */
export const sinSonidoAviso = crearAlmacen(false);

export const VECES_ALARMA = 3;
export const REPETIR_CADA_MS = 60_000;
export const POSPONER_MS = 2 * 60_000;
export const PREAVISO_SEG = 2 * 60;

/**
 * ¿Vuelve a sonar un momento que sigue pendiente? Cada minuto hasta 3 veces en total; uno
 * pospuesto suena una vez al vencer el plazo, aunque ya hubiera sonado 3 veces.
 */
export function debeRepetir(clave: string, repetidas: Map<string, { veces: number; ultimo: number }>, ahora: number): boolean {
  const r = repetidas.get(clave);
  if (!r) return false;
  const hasta = pospuestos.leer()[clave];
  if (hasta !== undefined) {
    if (ahora < hasta) return false;
    quitarPospuesto(clave);
    r.ultimo = ahora;
    return true;
  }
  if (r.veces >= VECES_ALARMA || ahora - r.ultimo < REPETIR_CADA_MS) return false;
  r.veces++;
  r.ultimo = ahora;
  return true;
}

/** Cualquier toque reactiva el sonido (tras recargar, el navegador lo deja mudo). */
export function useTocarReactivaSonido() {
  useEffect(() => {
    const tocar = () => desbloquearAudio();
    window.addEventListener("pointerdown", tocar, true);
    window.addEventListener("keydown", tocar, true);
    window.addEventListener("touchend", tocar, true);
    return () => {
      window.removeEventListener("pointerdown", tocar, true);
      window.removeEventListener("keydown", tocar, true);
      window.removeEventListener("touchend", tocar, true);
    };
  }, []);
}

const ICONO_TAREA = { echar: Bell, medir: FlaskConical, paso: ListChecks } as const;

/**
 * Franja fija arriba: una línea por tarea (verbo, qué y cuándo según la receta) con su botón
 * grande y «En 2 min». Con varias tareas muestra la primera y «+N más». No tapa la cabecera entera.
 */
export function FranjaAvisos() {
  const tareas = useAlmacen(tareasAviso, SIN_TAREAS);
  const pos = useAlmacen(pospuestos, {} as Record<string, number>);
  const contador = useAlmacen(contadorAvisos, 0);
  const ocultaEn = useAlmacen(franjaOcultaEn, null);
  const sinSonido = useAlmacen(sinSonidoAviso, false);
  const audio = useAudioListo();
  const hay = tareas.macerado.length + tareas.hervor.length > 0;
  const ahora = useAhora(hay);
  const [expandida, setExpandida] = useState(false);
  const franjaRef = useRef<HTMLDivElement | null>(null);

  const lista = [...tareas.macerado, ...tareas.hervor]
    .filter((t) => !((pos[t.clave] ?? 0) > ahora))
    .sort((a, b) => b.atrasoSeg - a.atrasoSeg);
  if (lista.length === 0 || ocultaEn === contador) return null;
  const visibles = expandida ? lista : lista.slice(0, 1);
  const siguienteFoco = () =>
    franjaRef.current?.querySelector<HTMLElement>("[data-echar]") ?? document.querySelector<HTMLElement>("[data-ir-dia]");

  return (
    <div
      ref={(el) => {
        franjaRef.current = el;
        const soltar = publicarAlto("--th-alto-alarma", el);
        return () => {
          soltar();
          if (franjaRef.current === el) franjaRef.current = null;
        };
      }}
      className="th-alarma-hervor fixed inset-x-0 top-0 z-50 px-2 pt-1.5 th-solo-pantalla"
      role="region"
      aria-label="Avisos del día de olla"
    >
      <div className="estampa-contenedor">
        <div className="th-papel th-hoja th-alarma-borde px-2.5 py-1.5 shadow-2xl">
          {sinSonido && !audio && (
            <p className="text-xs font-bold text-[color:var(--th-acento-papel)]">
              El navegador no dejó sonar el aviso. Toca la pantalla para reactivar el sonido.
            </p>
          )}
          <ul className="divide-y divide-[color:var(--th-texto-tenue-papel)]/30 max-h-[45vh] overflow-y-auto">
            {visibles.map((t, i) => {
              const Icono = ICONO_TAREA[t.tipo];
              return (
                <li key={t.clave} className="py-1">
                  <div className="flex items-start gap-2">
                    <Icono className="w-5 h-5 mt-0.5 shrink-0 text-[color:var(--th-acento-papel)]" aria-hidden />
                    <span className="flex-1 min-w-0 leading-tight">
                      <strong className="block text-sm">{t.titulo}</strong>
                      <span className="block text-xs th-tenue truncate">
                        {t.cuando} · {haceTexto(t.atrasoSeg)} · {t.receta}
                      </span>
                      {t.detalle && <span className="block text-xs mt-0.5">{t.detalle}</span>}
                    </span>
                    {i === 0 && (
                      <button
                        type="button"
                        className="th-btn-icono shrink-0 -mt-1"
                        aria-label="Ocultar el aviso (sigue pendiente)"
                        onClick={() => {
                          franjaOcultaEn.fijar(contador);
                          enfocarLuego(() => document.querySelector<HTMLElement>("[data-ir-dia]"));
                        }}
                      >
                        <X className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                  <div className="flex justify-end gap-2 mt-1">
                    <button
                      type="button"
                      className="th-btn-secundario min-h-[44px]! px-3! text-sm!"
                      aria-label={`Recordar en 2 minutos: ${t.titulo}`}
                      onClick={() => {
                        posponer(t.clave);
                        enfocarLuego(siguienteFoco);
                      }}
                    >
                      En 2 min
                    </button>
                    <button
                      type="button"
                      data-echar
                      className="th-btn-primario min-h-[44px]! px-4!"
                      onClick={() => {
                        t.alHacer();
                        enfocarLuego(siguienteFoco);
                      }}
                    >
                      {t.tipo !== "medir" && <Check className="w-4 h-4" aria-hidden />} {t.boton}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {lista.length >= 2 && (
            <button
              type="button"
              className="text-xs font-bold underline min-h-[36px] px-1"
              aria-expanded={expandida}
              onClick={() => setExpandida(!expandida)}
            >
              {expandida ? "Ver solo la primera" : `+${lista.length - 1} más`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Tiempo que queda a la vista «Hervor terminado» antes de cerrarse solo (con todo confirmado). */
export const CIERRE_AUTOMATICO_MS = 60_000;

function cerrarHervor(estado: EstadoHervor) {
  void cancelarAlarmasNativas(estado.idsNativos).catch(() => {});
  fijarHervor({ ...HERVOR_DETENIDO, silencio: estado.silencio });
}

/* ─────────────────────────── Tarjeta del cronómetro (en la pestaña de olla / Sencillo) ─────────────────────────── */

interface PropsCronometroHervor {
  receta: RecetaCervecera;
  /** Abre la receta del hervor en curso cuando es otra. */
  alIrAReceta: (id: string) => void;
}

/** Marca de la columna izquierda de cada fila del cronómetro. */
function marcaEvento(e: EventoHervor, reposo: number): string {
  if (e.id === "fwh") return "Antes";
  if (e.id === "reposo") return `+${reposo} min`;
  if (e.id === "fin") return "0 min";
  return `${e.minutosRestantes} min`;
}

export function CronometroHervor({ receta, alIrAReceta }: PropsCronometroHervor) {
  const estado = useEstadoHervor();
  const otroTerminado = useAlmacen(hervorTerminado, false);
  const esEsta = estado.recetaId === receta.id;
  const hayOtro = estado.inicioMs !== null && !esEsta;
  // Un hervor ajeno ya terminado no bloquea: se puede arrancar otro lote
  const otro = hayOtro && !otroTerminado;
  const enMarcha = esEsta && estado.inicioMs !== null;
  const pausado = enMarcha && estado.pausadoEnSeg !== null;
  const corriendo = enMarcha && !pausado;
  const ahoraMs = useAhora(enMarcha);
  const [confirmarReinicio, setConfirmarReinicio] = useState(false);
  const listaRef = useRef<HTMLOListElement | null>(null);
  const tituloRef = useRef<HTMLHeadingElement | null>(null);

  const eventos = eventosDeHervor(receta);
  const reposo = minutosReposo(receta);
  const totalSeg = duracionHervorSeg(receta);
  const seg = enMarcha ? Math.min(totalSeg, transcurridoSeg(estado, ahoraMs)) : 0;
  const fase = enMarcha ? faseHervor(receta, estado, seg) : "detenido";
  const terminado = fase === "terminado";
  const restante = enMarcha ? restanteDeFase(receta, seg) : segundosConFuego(receta);
  const pend = enMarcha ? pendientes(eventos, estado, seg) : [];
  const siguiente = eventos.find((e) => e.segundo > seg && e.items.some((i) => !(esEsta && estado.echados.includes(i.id))));

  // Avisa a la alarma flotante si la lista (con sus «Echado») está a la vista
  useEffect(() => {
    const ol = listaRef.current;
    if (!enMarcha || !ol || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entrada]) => {
        const alto = entrada.boundingClientRect.height;
        const visto = entrada.intersectionRect.height;
        tarjetaALaVista.fijar(entrada.isIntersecting && visto >= Math.min(alto * 0.6, window.innerHeight * 0.35));
      },
      { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] }
    );
    io.observe(ol);
    return () => {
      io.disconnect();
      tarjetaALaVista.fijar(false);
    };
  }, [enMarcha]);

  const aplicar = (nuevo: EstadoHervor) => fijarHervor(conAlarmasNativas(nuevo, eventos));

  /** Cuándo se atendió el último toque de arrancar, pausar, seguir, reiniciar o cerrar. */
  const ultimoToque = useRef<number | null>(null);
  const toqueValido = () => {
    const ahora = ahoraReal();
    if (esRebote(ultimoToque.current, ahora)) return false;
    ultimoToque.current = ahora;
    return true;
  };

  const iniciar = () => {
    if (!toqueValido()) return;
    desbloquearAudio();
    setConfirmarReinicio(false);
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => {});
    }
    const ahora = ahoraReal();
    aplicar(estado.pausadoEnSeg !== null && esEsta ? seguirHervor(estado, ahora) : arrancarHervor(receta, estado, ahora));
  };

  const pausar = () => {
    if (!toqueValido()) return;
    void cancelarAlarmasNativas(estado.idsNativos).catch(() => {});
    fijarHervor({ ...pausarHervor(estado, ahoraReal()), idsNativos: [] });
  };

  const ajustarMinuto = (delta: number) => aplicar(ajustarHervor(estado, eventos, delta, ahoraReal(), totalSeg));

  const reiniciar = () => {
    if (!toqueValido()) return;
    if (!confirmarReinicio && estado.inicioMs !== null && !(terminado && pend.length === 0)) {
      setConfirmarReinicio(true);
      return;
    }
    setConfirmarReinicio(false);
    cerrarHervor(estado);
    enfocarLuego(() => tituloRef.current);
  };

  const echar = (ids: string[]) => {
    fijarHervor(conAlarmasNativas(marcarEchado(obtenerHervor(), ids), eventos));
    // Foco al siguiente pendiente de la lista; si no queda, al título del cronómetro
    enfocarLuego(() => listaRef.current?.querySelector<HTMLElement>("[data-echar]") ?? tituloRef.current);
  };

  const dryHop = receta.lupulos.filter((l) => l.uso === "dryhop" && l.gramos > 0);
  const textoFase = terminado
    ? "Hervor terminado"
    : fase === "reposo"
      ? pausado
        ? "En pausa · reposo"
        : "Reposo con el fuego apagado · faltan"
      : enMarcha
        ? corriendo
          ? "Faltan"
          : "En pausa · faltan"
        : `Hervor de ${receta.tiempoHervorMin} min${reposo > 0 ? ` + ${reposo} min de reposo` : ""}`;

  return (
    <section id="cronometro-hervor" aria-labelledby="titulo-cronometro" className="th-papel th-hoja p-4 md:p-5 scroll-mt-40">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titulo-cronometro" ref={tituloRef} tabIndex={-1} className="th-titulo-seccion">
          <Timer className="w-5 h-5 text-[color:var(--th-tinta-verde)]" aria-hidden />
          <span className="th-solo-pantalla">Cronómetro de hervor</span>
          <span className="th-solo-impresion">
            Hervor: {receta.tiempoHervorMin} min{reposo > 0 ? ` + ${reposo} min de reposo` : ""}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => {
            desbloquearAudio();
            fijarHervor({ ...estado, silencio: !estado.silencio });
          }}
          aria-pressed={!estado.silencio}
          className="th-btn-secundario"
        >
          {estado.silencio ? <BellOff className="w-4 h-4" aria-hidden /> : <Bell className="w-4 h-4" aria-hidden />}
          {estado.silencio ? "Silencio" : "Con sonido"}
        </button>
      </div>

      {hayOtro && (
        <div role="status" className="th-aviso mt-3 th-solo-pantalla">
          <span className="flex-1">
            {otroTerminado ? (
              <>
                El hervor de <strong>«{estado.recetaNombre}»</strong> ya terminó. Puedes arrancar el de esta receta
                (el otro se cierra).
              </>
            ) : (
              <>
                Hay un hervor en marcha con <strong>«{estado.recetaNombre}»</strong>. Sigue corriendo y avisando aunque
                mires esta receta. Solo puede haber un hervor a la vez.
              </>
            )}
          </span>
          {otroTerminado ? (
            <button type="button" className="th-btn-secundario shrink-0" onClick={() => cerrarHervor(estado)}>
              Cerrarlo
            </button>
          ) : (
            estado.recetaId && (
              <button type="button" className="th-btn-secundario shrink-0" onClick={() => alIrAReceta(estado.recetaId as string)}>
                Ir a esa receta
              </button>
            )
          )}
        </div>
      )}

      <div className="th-faja mt-3 th-solo-pantalla">
        <div className="min-w-0">
          <div className="text-sm font-semibold opacity-85">{textoFase}</div>
          <div className="text-5xl font-extrabold tabular-nums">{mmss(restante)}</div>
          {siguiente && !terminado && (
            <div className="text-sm opacity-85">
              Próximo: {siguiente.titulo.toLowerCase()} — {siguiente.detalle}
              {enMarcha && ` (dentro de ${mmss(siguiente.segundo - seg)})`}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {terminado ? null : corriendo ? (
          <button type="button" onClick={pausar} className="th-btn-primario">
            <Pause className="w-4 h-4" aria-hidden /> Pausar
          </button>
        ) : (
          <button type="button" onClick={iniciar} className="th-btn-primario" disabled={otro}>
            <Play className="w-4 h-4" aria-hidden /> {pausado ? "Seguir" : "Arrancó el hervor"}
          </button>
        )}
        {enMarcha && !terminado && (
          <>
            <button type="button" onClick={() => ajustarMinuto(1)} className="th-btn-secundario" aria-label="Sumar un minuto de hervor">
              +1 min
            </button>
            <button type="button" onClick={() => ajustarMinuto(-1)} className="th-btn-secundario" aria-label="Restar un minuto de hervor">
              −1 min
            </button>
          </>
        )}
        {enMarcha && (
          <button
            type="button"
            onClick={reiniciar}
            className={confirmarReinicio || (terminado && pend.length === 0) ? "th-btn-primario" : "th-btn-secundario"}
          >
            {terminado && pend.length === 0 ? <X className="w-4 h-4" aria-hidden /> : <RotateCcw className="w-4 h-4" aria-hidden />}
            {confirmarReinicio
              ? terminado
                ? "Toca otra vez para cerrarlo"
                : "Toca otra vez para reiniciar"
              : terminado
                ? "Cerrar hervor"
                : "Reiniciar"}
          </button>
        )}
        {confirmarReinicio && (
          <button type="button" onClick={() => setConfirmarReinicio(false)} className="th-btn-secundario">
            Cancelar
          </button>
        )}
      </div>
      {terminado && pend.length === 0 && (
        <p className="th-ayuda th-solo-pantalla">Todo confirmado. El hervor se cierra solo en un minuto.</p>
      )}

      <ol ref={listaRef} className="mt-3 space-y-1.5" aria-label="Adiciones del hervor">
        {eventos.map((e) => {
          const vencido = enMarcha && e.segundo <= seg;
          const faltan = e.items.filter((i) => !(esEsta && estado.echados.includes(i.id)));
          const hecho = enMarcha && faltan.length === 0;
          const pendiente = vencido && faltan.length > 0;
          return (
            <li key={e.id} className="th-fila flex items-center gap-2" data-hecho={hecho || undefined}>
              <span className="th-casilla-impresa" aria-hidden />
              <span className="w-16 shrink-0 leading-tight">
                <span className="block tabular-nums font-extrabold">{marcaEvento(e, reposo)}</span>
                {e.id.startsWith("hervor-") && e.segundo > 0 && (
                  <span className="block text-xs th-tenue tabular-nums">min {e.segundo / 60}</span>
                )}
              </span>
              <span className="text-sm flex-1">
                {(esCierre(e) || e.segundo === 0) && <strong>{e.titulo}: </strong>}
                {e.detalle}
                {e.id === "fwh" && <span className="th-tenue"> ({e.cuando})</span>}
                {pendiente && (
                  <strong className="block text-[color:var(--th-acento-papel)]">Pendiente: {faltan.map((i) => i.texto).join(" · ")}</strong>
                )}
              </span>
              {pendiente && (
                <button
                  type="button"
                  data-echar
                  className="th-btn-primario shrink-0 min-h-[44px]! px-3!"
                  onClick={() => echar(faltan.map((i) => i.id))}
                >
                  {esCierre(e) ? "Listo" : "Echado"}
                </button>
              )}
              {hecho && (
                <span className="inline-flex items-center gap-1 text-xs font-bold shrink-0 text-[color:var(--th-tinta-verde)] th-solo-pantalla">
                  <Check className="w-4 h-4" aria-hidden /> {esCierre(e) ? "Listo" : "Echado"}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {dryHop.length > 0 && (
        <p className="th-ayuda th-imprimir">
          En el fermentador (dry hop), no en la olla: {dryHop.map((l) => `${l.gramos} g ${l.nombre}`).join(" · ")}.
        </p>
      )}
      {enMarcha ? null : esAppMovil() ? (
        <p className="th-ayuda th-solo-pantalla">
          Toca «Arrancó el hervor» cuando rompa a hervir. Cada adición queda programada en el teléfono:{" "}
          <strong>suena aunque bloquees la pantalla o salgas de la app</strong> (acepta las notificaciones la primera
          vez). Cada carga queda pendiente hasta que toques «Echado».
        </p>
      ) : esTauri() ? (
        <p className="th-ayuda th-solo-pantalla">
          Toca «Arrancó el hervor» cuando rompa a hervir. En el computador las alarmas suenan{" "}
          <strong>mientras la app esté abierta</strong> (puede estar minimizada). Cada carga queda pendiente hasta que
          toques «Echado».
        </p>
      ) : (
        <p className="th-ayuda th-solo-pantalla">
          Toca «Arrancó el hervor» cuando rompa a hervir. El tiempo se sigue contando aunque cambies de pestaña o de
          receta, recargues o cierres la página. Pero el navegador <strong>solo suena con la página abierta</strong>:
          con la pantalla bloqueada o la página cerrada no hay alarma. Al volver verás todo lo que quedó pendiente, y
          cada carga queda pendiente hasta que toques «Echado». Mientras corre, la pantalla se mantiene encendida si el
          teléfono lo permite: déjalo a la vista.
        </p>
      )}

      {/* Solo en papel: casillas para anotar lo medido en el día de olla */}
      <div className="th-solo-impresion th-anotaciones">
        <h3>Anotaciones del lote</h3>
        <table>
          <tbody>
            <tr>
              <td>Fecha</td>
              <td />
              <td>Hora en que rompió el hervor</td>
              <td />
            </tr>
            <tr>
              <td>pH del empaste (medido)</td>
              <td />
              <td>Ácido o bicarbonato echado</td>
              <td />
            </tr>
            <tr>
              <td>Litros y densidad antes de hervir</td>
              <td />
              <td>Densidad original (OG) medida</td>
              <td />
            </tr>
            <tr>
              <td>Litros al fermentador</td>
              <td />
              <td>Temperatura al inocular</td>
              <td />
            </tr>
          </tbody>
        </table>
        {(receta.correccionesLote ?? []).length > 0 && (
          <div className="mt-2 text-sm">
            <strong>Anotado en el día de olla:</strong>
            <ul className="list-disc pl-5">
              {(receta.correccionesLote ?? []).map((c) => (
                <li key={c.id}>
                  {c.fecha} · {c.texto}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="th-anotaciones-notas">Notas:</div>
      </div>
    </section>
  );
}
