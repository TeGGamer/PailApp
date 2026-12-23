/**
 * Almacén de recetas en el navegador (localStorage), sin React ni DOM: el almacenamiento se
 * recibe como parámetro para poder probarlo en node (pruebas/datos-2.test.ts).
 *
 * - Escribir nunca falla en silencio: devuelve false si el navegador no guardó (cuota llena, modo
 *   privado). La interfaz lo avisa y no confirma nada que no quedó guardado (R-01).
 * - Varias pestañas (o la PWA y una pestaña): antes de escribir se fusiona, receta por receta, con
 *   lo que otra pestaña haya guardado, y lo que llega por el evento `storage` se fusiona igual (R-02).
 *   Si las dos editaron la misma receta, gana la de «actualizada en» más reciente y la otra se
 *   conserva como copia «(otra pestaña)»: nunca se pierde una edición.
 * - Cada receta se serializa una sola vez mientras no cambie (caché por objeto): teclear con 500
 *   recetas ya no vuelve a convertir 1 MB a texto en cada tecla (R-11).
 */
import { normalizarListaRecetas } from "./brewing/normalizar";
import type { RecetaCervecera } from "./brewing/types";

export const CLAVE_STORAGE_RECETAS = "taphaus_bitacora_recetas_v1";
export const CLAVE_STORAGE_ACTIVA = "taphaus_bitacora_activa_v1";
export const CLAVE_STORAGE_MODO = "taphaus_bitacora_modo_v1";
/** Recetas guardadas que no se pudieron reparar: se apartan aquí en vez de borrarlas. */
export const CLAVE_STORAGE_CUARENTENA = "taphaus_bitacora_cuarentena_v1";
export const PREFIJO_STORAGE = "taphaus_bitacora_";
/** Entradas que se conservan en la cuarentena (las más recientes). */
export const MAX_CUARENTENA = 5;

/** Lo que usamos de `Storage` (localStorage o un doble de prueba). */
export interface AlmacenTexto {
  getItem(clave: string): string | null;
  setItem(clave: string, valor: string): void;
  removeItem(clave: string): void;
}

export function leer(almacen: AlmacenTexto | null, clave: string): string | null {
  if (!almacen) return null;
  try {
    return almacen.getItem(clave);
  } catch {
    return null;
  }
}

/** true si quedó guardado. false: cuota excedida, modo privado o sin almacenamiento. */
export function escribir(almacen: AlmacenTexto | null, clave: string, valor: string): boolean {
  if (!almacen) return false;
  try {
    almacen.setItem(clave, valor);
    return true;
  } catch {
    return false;
  }
}

export function quitar(almacen: AlmacenTexto | null, clave: string): void {
  try {
    almacen?.removeItem(clave);
  } catch {
    // Sin acceso al almacenamiento
  }
}

/**
 * Aparta lo irreparable sin perderlo (se baja con el respaldo). No duplica entradas iguales y
 * guarda solo las últimas MAX_CUARENTENA (R-08). true si quedó guardado (o ya estaba).
 */
export function apartarEnCuarentena(almacen: AlmacenTexto | null, elementos: unknown[]): boolean {
  if (elementos.length === 0) return true;
  let previos: unknown[] = [];
  try {
    const raw = leer(almacen, CLAVE_STORAGE_CUARENTENA);
    const p: unknown = raw ? JSON.parse(raw) : [];
    previos = Array.isArray(p) ? p : [];
  } catch {
    previos = [];
  }
  const textos = new Set(previos.map((p) => JSON.stringify(p)));
  const nuevos = elementos.filter((e) => {
    const t = JSON.stringify(e);
    if (textos.has(t)) return false;
    textos.add(t);
    return true;
  });
  if (nuevos.length === 0) return true;
  return escribir(almacen, CLAVE_STORAGE_CUARENTENA, JSON.stringify([...previos, ...nuevos].slice(-MAX_CUARENTENA)));
}

export interface Aviso {
  texto: string;
  detalle?: string[];
  tono: "ok" | "alerta";
}

export interface CargaInicial {
  recetas: RecetaCervecera[];
  aviso: Aviso | null;
  /** Texto crudo leído (para la fusión entre pestañas). */
  raw: string | null;
  /** Texto de cada receta tal como está guardado (por id), para la caché del serializador. */
  textos: Map<string, string>;
}

/** Textos de cada elemento de la lista cruda, emparejados con las recetas normalizadas. */
function textosGuardados(datos: unknown, origen: { indice: number; mismoId: boolean }[], recetas: RecetaCervecera[]) {
  const textos = new Map<string, string>();
  if (!Array.isArray(datos)) return textos;
  origen.forEach((o, i) => {
    if (o.mismoId) textos.set(recetas[i].id, JSON.stringify(datos[o.indice]));
  });
  return textos;
}

/** Lee y repara las recetas guardadas (pueden venir de otra versión de la app). */
/**
 * @param porDefecto lo que se muestra si no hay nada guardado (o nada legible): la receta en blanco.
 */
export function cargarRecetasIniciales(almacen: AlmacenTexto | null, porDefecto: readonly RecetaCervecera[]): CargaInicial {
  const vacio = (aviso: Aviso | null): CargaInicial => ({ recetas: [...porDefecto], aviso, raw: null, textos: new Map() });
  const raw = leer(almacen, CLAVE_STORAGE_RECETAS);
  if (!raw) return vacio(null);
  let datos: unknown;
  try {
    datos = JSON.parse(raw);
  } catch {
    // Se aparta una sola vez: si quedó en la cuarentena, se quita de la clave de recetas (R-08)
    if (apartarEnCuarentena(almacen, [raw])) quitar(almacen, CLAVE_STORAGE_RECETAS);
    return vacio({
      tono: "alerta",
      texto: "Las recetas guardadas estaban dañadas: se apartaron y empiezas con una receta en blanco. Puedes bajar el respaldo en «Más acciones».",
    });
  }
  const { recetas, descartadas, reparadas, avisos, origen } = normalizarListaRecetas(datos);
  const apartadas = apartarEnCuarentena(almacen, descartadas);
  if (recetas.length === 0) {
    if (descartadas.length && apartadas) quitar(almacen, CLAVE_STORAGE_RECETAS);
    return vacio(
      descartadas.length ? { tono: "alerta", texto: "Ninguna receta guardada se pudo leer: se apartaron y empiezas con una receta en blanco.", detalle: avisos } : null
    );
  }
  if ((descartadas.length > 0 && apartadas) || reparadas > 0) {
    const partes = [
      reparadas > 0 ? `${reparadas} receta(s) de otra versión se repararon` : "",
      descartadas.length > 0 ? `${descartadas.length} no se pudieron leer y se apartaron (están en el respaldo)` : "",
    ].filter(Boolean);
    const texto = JSON.stringify(recetas);
    const ok = escribir(almacen, CLAVE_STORAGE_RECETAS, texto);
    return {
      recetas,
      aviso: { tono: descartadas.length ? "alerta" : "ok", texto: `${partes.join("; ")}.`, detalle: avisos },
      raw: ok ? texto : raw,
      textos: new Map(),
    };
  }
  return { recetas, aviso: null, raw, textos: textosGuardados(datos, origen, recetas) };
}

/* ─────────────────────────── Serializador con caché por receta ─────────────────────────── */

export class SerializadorRecetas {
  private cache = new WeakMap<RecetaCervecera, string>();
  /** Texto JSON de una receta (se calcula una vez por objeto: las recetas no se mutan). */
  texto(r: RecetaCervecera): string {
    let t = this.cache.get(r);
    if (t === undefined) {
      t = JSON.stringify(r);
      this.cache.set(r, t);
    }
    return t;
  }
  /** Asocia a un objeto el texto con que está guardado (para que no cuente como «cambiado»). */
  sembrar(r: RecetaCervecera, texto: string) {
    this.cache.set(r, texto);
  }
  lista(recetas: readonly RecetaCervecera[]): string {
    return `[${recetas.map((r) => this.texto(r)).join(",")}]`;
  }
}

/* ─────────────────────────── Fusión entre pestañas ─────────────────────────── */

export interface ResultadoFusion {
  recetas: RecetaCervecera[];
  /** Recetas que llegaron o cambiaron desde la otra pestaña. */
  actualizadas: string[];
  /** Recetas que se borraron en la otra pestaña (y aquí no tenían cambios). */
  borradas: string[];
  /** Recetas editadas en las dos pestañas: se conservaron las dos versiones. */
  conflictos: string[];
}

const masReciente = (a: RecetaCervecera, b: RecetaCervecera) => (a.actualizadaEn || "") >= (b.actualizadaEn || "");

/**
 * Fusión a tres vías, receta por receta: `local` (esta pestaña), `remoto` (lo guardado ahora) y
 * `base` (texto de cada receta en la última sincronización). Lo que solo cambió en un lado se toma
 * de ese lado; lo que cambió en los dos se conserva dos veces.
 */
export function fusionarRecetas(
  local: readonly RecetaCervecera[],
  remoto: readonly RecetaCervecera[],
  base: ReadonlyMap<string, string>,
  ser: SerializadorRecetas,
  selloCopia: string
): ResultadoFusion {
  const mapaR = new Map(remoto.map((r) => [r.id, r]));
  const idsL = new Set(local.map((r) => r.id));
  const actualizadas: string[] = [];
  const borradas: string[] = [];
  const conflictos: string[] = [];
  const cambio = (r: RecetaCervecera) => ser.texto(r) !== base.get(r.id);

  // Recetas nuevas de la otra pestaña (o editadas allá y borradas aquí): al principio, como «Nueva»
  const primero: RecetaCervecera[] = [];
  for (const r of remoto) {
    if (idsL.has(r.id)) continue;
    if (!base.has(r.id) || cambio(r)) {
      primero.push(r);
      actualizadas.push(r.nombre);
    }
    // Estaba en la base, aquí se borró y allá no cambió: queda borrada
  }

  const resto: RecetaCervecera[] = [];
  for (const l of local) {
    const r = mapaR.get(l.id);
    if (!r) {
      if (base.has(l.id) && !cambio(l)) {
        // Allá solo le dieron id propio: es la misma, no una borrada más una nueva.
        // Sobre el texto guardado: al leer, una receta de otra versión se completa y ya no es igual.
        const i = primero.findIndex((n) =>
          !base.has(n.id) && JSON.stringify({ ...JSON.parse(ser.texto(n)), id: l.id }) === base.get(l.id));
        if (i < 0) borradas.push(l.nombre);
        else {
          resto.push(...primero.splice(i, 1));
          actualizadas.splice(actualizadas.indexOf(l.nombre), 1);
        }
      } else resto.push(l); // nueva aquí, o editada aquí aunque allá se borró
      continue;
    }
    const cambioL = cambio(l);
    const cambioR = cambio(r);
    if (!cambioR || ser.texto(l) === ser.texto(r)) resto.push(l);
    else if (!cambioL) {
      resto.push(r);
      actualizadas.push(r.nombre);
    } else {
      // Las dos pestañas la editaron: gana la más reciente y la otra queda como copia
      const [gana, pierde] = masReciente(l, r) ? [l, r] : [r, l];
      resto.push(gana, { ...pierde, id: `${pierde.id}-otra-${selloCopia}`, nombre: `${pierde.nombre} (otra pestaña)` });
      conflictos.push(gana.nombre);
    }
  }
  return { recetas: [...primero, ...resto], actualizadas, borradas, conflictos };
}

/** Lee la lista guardada (normalizada) y siembra en la caché el texto de cada receta. */
export function interpretarGuardadas(raw: string | null, ser: SerializadorRecetas): RecetaCervecera[] | null {
  if (raw === null) return [];
  let datos: unknown;
  try {
    datos = JSON.parse(raw);
  } catch {
    return null;
  }
  const { recetas, origen } = normalizarListaRecetas(datos);
  if (Array.isArray(datos)) {
    origen.forEach((o, i) => {
      if (o.mismoId) ser.sembrar(recetas[i], JSON.stringify(datos[o.indice]));
    });
  }
  return recetas;
}

export interface ResultadoGuardado {
  /** false: el navegador no guardó (cuota llena…). La lista sigue en memoria. */
  ok: boolean;
  /** Lista que queda (con lo de otras pestañas ya fusionado). */
  recetas: RecetaCervecera[];
  fusion: ResultadoFusion | null;
}

/**
 * Sincroniza la lista de recetas de una pestaña con el almacenamiento. Guarda la última versión
 * conocida (`raw`) y el texto de cada receta en ese momento (`base`).
 */
export class SincronizadorRecetas {
  readonly ser = new SerializadorRecetas();
  private base = new Map<string, string>();
  private raw: string | null;

  constructor(
    private readonly almacen: AlmacenTexto | null,
    inicial: CargaInicial
  ) {
    this.raw = inicial.raw;
    for (const r of inicial.recetas) {
      const t = inicial.textos.get(r.id);
      if (t !== undefined) this.ser.sembrar(r, t);
    }
    this.fijarBase(inicial.recetas);
  }

  private fijarBase(recetas: readonly RecetaCervecera[]) {
    this.base = new Map(recetas.map((r) => [r.id, this.ser.texto(r)]));
  }

  /** Fusiona con un texto que otra pestaña guardó. null si no hubo nada que fusionar. */
  private fusionarCon(local: readonly RecetaCervecera[], rawNuevo: string | null): ResultadoFusion | null {
    if (rawNuevo === this.raw) return null;
    const remoto = interpretarGuardadas(rawNuevo, this.ser);
    if (remoto === null) return null; // ilegible: no se fusiona (se sobrescribirá con lo bueno)
    const fusion = fusionarRecetas(local, remoto, this.base, this.ser, String(Date.now()));
    this.raw = rawNuevo;
    this.fijarBase(remoto);
    return fusion;
  }

  /** Evento `storage` de otra pestaña: fusiona sin escribir (lo pendiente de aquí se guarda luego). */
  recibir(local: readonly RecetaCervecera[], rawNuevo: string | null): ResultadoFusion | null {
    return this.fusionarCon(local, rawNuevo);
  }

  /** Revisa si otra pestaña guardó algo (al volver a esta pestaña, por si se perdió un evento). */
  revisar(local: readonly RecetaCervecera[]): ResultadoFusion | null {
    return this.fusionarCon(local, leer(this.almacen, CLAVE_STORAGE_RECETAS));
  }

  /**
   * Esta pestaña reescribió la lista guardada a propósito (id propio): es la nueva base, sin fusionar.
   * null: no se pudo leer y no cambia nada.
   */
  releer(): RecetaCervecera[] | null {
    const raw = leer(this.almacen, CLAVE_STORAGE_RECETAS);
    const lista = interpretarGuardadas(raw, this.ser);
    if (lista) {
      this.raw = raw;
      this.fijarBase(lista);
    }
    return lista;
  }

  /** Guarda la lista: primero fusiona con lo que haya guardado otra pestaña. */
  guardar(local: readonly RecetaCervecera[]): ResultadoGuardado {
    const fusion = this.revisar(local);
    const recetas = fusion ? fusion.recetas : [...local];
    const texto = this.ser.lista(recetas);
    if (texto === this.raw) {
      this.fijarBase(recetas);
      return { ok: true, recetas, fusion };
    }
    const ok = escribir(this.almacen, CLAVE_STORAGE_RECETAS, texto);
    if (ok) {
      this.raw = texto;
      this.fijarBase(recetas);
    }
    return { ok, recetas, fusion };
  }

  /** true si la lista en memoria tiene cambios que aún no están guardados. */
  pendiente(local: readonly RecetaCervecera[]): boolean {
    return this.ser.lista(local) !== this.raw;
  }
}

/** Frase corta para avisar lo que llegó de otra pestaña. */
export function textoFusion(f: ResultadoFusion): Aviso | null {
  const partes: string[] = [];
  if (f.actualizadas.length) partes.push(`${f.actualizadas.length === 1 ? `«${f.actualizadas[0]}» cambió` : `${f.actualizadas.length} recetas cambiaron`} en otra pestaña`);
  if (f.borradas.length) partes.push(`${f.borradas.length === 1 ? `«${f.borradas[0]}» se borró` : `${f.borradas.length} recetas se borraron`} en otra pestaña`);
  if (f.conflictos.length) {
    partes.push(
      `${f.conflictos.map((n) => `«${n}»`).join(", ")} se editó aquí y en otra pestaña: quedó la versión más reciente y la otra se guardó como «(otra pestaña)»`
    );
  }
  if (partes.length === 0) return null;
  return { tono: f.conflictos.length || f.borradas.length ? "alerta" : "ok", texto: `${partes.join(". ")}.` };
}
