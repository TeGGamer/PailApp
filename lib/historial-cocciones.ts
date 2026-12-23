"use client";

/**
 * Historial de cocciones (CRUD en localStorage): cada día de olla con lo que se midió.
 * De aquí sale «tu eficiencia» para las recetas nuevas. Vive en este dispositivo, como las recetas.
 */
import { useSyncExternalStore } from "react";
import {
  potencialPuntosLitro,
  metodoDe,
  type CoccionRegistrada,
  type MedicionPunto,
  type PuntoMedicion,
} from "./brewing/eficiencia";
import { nuevoIdLocal } from "./almacen-insumos-propios";
import { CLAVE_COCCIONES as CLAVE, type Memoria } from "./receta-propia";
import type { RecetaCervecera } from "./brewing/types";

const VACIO: CoccionRegistrada[] = [];

function esMedicion(x: unknown): x is MedicionPunto {
  const m = x as MedicionPunto;
  return !!m && typeof m === "object" && Number.isFinite(m.litros) && Number.isFinite(m.densidad) && typeof m.caliente === "boolean";
}

function cargar(): CoccionRegistrada[] {
  if (typeof window === "undefined") return VACIO;
  try {
    const crudo: unknown = JSON.parse(window.localStorage.getItem(CLAVE) ?? "[]");
    if (!Array.isArray(crudo)) return [];
    return crudo.filter(
      (c): c is CoccionRegistrada =>
        !!c &&
        typeof c === "object" &&
        typeof (c as CoccionRegistrada).id === "string" &&
        typeof (c as CoccionRegistrada).fecha === "string" &&
        Number.isFinite((c as CoccionRegistrada).potencial) &&
        ["prehervor", "apagar", "fermentador"].every((k) => {
          const v = (c as unknown as Record<string, unknown>)[k];
          return v === undefined || esMedicion(v);
        })
    );
  } catch {
    return [];
  }
}

let cache: CoccionRegistrada[] | null = null;
const oyentes = new Set<() => void>();

/** Desde la primera lectura se escucha a las otras pestañas: cada escritura guarda la lista entera. */
let escuchando = false;

export function obtenerCocciones(): CoccionRegistrada[] {
  if (cache === null) {
    cache = cargar();
    if (!escuchando && typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("storage", alGuardarOtra);
      escuchando = true;
    }
  }
  return cache;
}

/** Lo leído aquí ya no vale, salvo que haya algo sin guardar: eso es lo último. */
function alGuardarOtra(e: Pick<StorageEvent, "key">) {
  if ((e.key === null || e.key === CLAVE) && !sinEscribir) memoriaCocciones.recargar();
}

/**
 * Cuántas escrituras salieron bien. Cada una guarda la lista entera, así que un aviso de «no se pudo
 * guardar» solo vale mientras este número no cambie.
 */
let guardados = 0;
export const vecesGuardado = () => guardados;
/** La última escritura no entró: la memoria tiene algo que el disco no. */
let sinEscribir = false;

function fijar(lista: CoccionRegistrada[]): boolean {
  cache = lista;
  let ok = true;
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify(lista));
    guardados++;
  } catch {
    ok = false;
  }
  sinEscribir = !ok;
  oyentes.forEach((f) => f());
  return ok;
}

function suscribir(f: () => void) {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}

export const memoriaCocciones: Memoria = {
  asentar: () => !sinEscribir || fijar(obtenerCocciones()),
  recargar() {
    cache = null;
    oyentes.forEach((f) => f());
  },
};

export function useCocciones(): CoccionRegistrada[] {
  return useSyncExternalStore(suscribir, obtenerCocciones, () => VACIO);
}

export function useVecesGuardado(): number {
  return useSyncExternalStore(suscribir, vecesGuardado, () => 0);
}

export const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Las de una receta en una fecha, en el orden en que se empezaron. */
function coccionesDelDia(lista: CoccionRegistrada[], recetaId: string, fecha: string): CoccionRegistrada[] {
  return lista
    .filter((c) => c.recetaId === recetaId && c.fecha === fecha)
    .sort((a, b) => (a.empezada ?? 0) - (b.empezada ?? 0));
}

/** Las de hoy de esta receta: la última es la actual. */
export const coccionesDeHoy = (lista: CoccionRegistrada[], recetaId: string) =>
  coccionesDelDia(lista, recetaId, hoyIso());

/** Su número entre las de su receta y fecha, para distinguirlas; `null` si es la única. */
export function numeroEnSuDia(lista: CoccionRegistrada[], coccion: CoccionRegistrada): number | null {
  const delDia = coccionesDelDia(lista, coccion.recetaId, coccion.fecha);
  const i = delDia.findIndex((c) => c.id === coccion.id);
  return i < 0 || delDia.length < 2 ? null : i + 1;
}

/** La foto de la receta ese día (potencial, método, eficiencia y OG previstas), sin mediciones. */
function coccionNueva(receta: RecetaCervecera, ogPlan: number, deHoy: CoccionRegistrada[]): CoccionRegistrada {
  return {
    id: nuevoIdLocal(),
    // Siempre después de las otras, aunque el reloj del equipo haya retrocedido.
    empezada: Math.max(Date.now(), (deHoy.at(-1)?.empezada ?? 0) + 1),
    fecha: hoyIso(),
    recetaId: receta.id,
    recetaNombre: receta.nombre.trim() || "Sin nombre",
    metodo: metodoDe(receta),
    potencial: potencialPuntosLitro(receta.fermentables),
    eficienciaPlanPct: receta.eficienciaBrewhousePct,
    ogPlan,
  };
}

/** «Empezar otra cocción»: queda creada aunque todavía no tenga mediciones. */
export function empezarCoccion(receta: RecetaCervecera, ogPlan: number): boolean {
  const lista = obtenerCocciones();
  return fijar([coccionNueva(receta, ogPlan, coccionesDeHoy(lista, receta.id)), ...lista]);
}

/**
 * Anota una medición (null la borra) en la cocción `id`, o en la actual de hoy; si no hay, la crea.
 * Sin mediciones solo se quita si es la única de hoy: con otras, lo siguiente iría a parar a ellas.
 */
export function anotarMedicion(
  receta: RecetaCervecera,
  ogPlan: number,
  punto: PuntoMedicion,
  medicion: MedicionPunto | null,
  id?: string
): boolean {
  const lista = obtenerCocciones();
  const deHoy = coccionesDeHoy(lista, receta.id);
  const previa = id ? lista.find((c) => c.id === id) : deHoy.at(-1);
  const nueva: CoccionRegistrada = { ...(previa ?? coccionNueva(receta, ogPlan, deHoy)) };
  if (medicion) nueva[punto] = medicion;
  else delete nueva[punto];
  const sinPuntos = !nueva.prehervor && !nueva.apagar && !nueva.fermentador;
  const resto = lista.filter((c) => c.id !== nueva.id);
  return fijar(sinPuntos && !deHoy.some((c) => c.id !== nueva.id) ? resto : [nueva, ...resto]);
}

/** «Anotar» y «Quitar»: en la cocción que se está viendo; sin ninguna todavía, se crea. */
export function anotarEnCoccion(
  receta: RecetaCervecera,
  ogPlan: number,
  punto: PuntoMedicion,
  coccion: CoccionRegistrada | undefined,
  medicion: MedicionPunto | null
): boolean {
  return anotarMedicion(receta, ogPlan, punto, medicion, coccion?.id);
}

/** Lo que está escrito en los campos es de una cocción: al pasar a otra, empiezan de nuevo. */
export function turnoDeCampos(previo: { id: string | undefined; turno: number }, id: string | undefined) {
  if (previo.id === id) return previo;
  // Crear la primera no borra lo escrito en los otros campos.
  return { id, turno: previo.id === undefined ? previo.turno : previo.turno + 1 };
}

/** Lo que muestran los campos de un punto, y de qué medición guardada salió. */
export interface CamposPunto {
  guardada: MedicionPunto | undefined;
  litros: number | null;
  densidad: number | null;
  caliente: boolean;
}

/** Vacíos hasta que alguien mida: lo esperado va al lado y nunca se anota solo. */
export function camposDe(guardada: MedicionPunto | undefined, caliente: boolean): CamposPunto {
  return {
    guardada,
    litros: guardada?.litros ?? null,
    densidad: guardada?.densidad ?? null,
    caliente: guardada?.caliente ?? caliente,
  };
}

/**
 * Se vuelven a leer cuando cambia lo guardado de ese punto (anotar, quitar, «Deshacer»). Lo escrito
 * en un punto que sigue igual no se toca.
 */
export function releerCampos(campos: CamposPunto, guardada: MedicionPunto | undefined, caliente: boolean): CamposPunto {
  return campos.guardada === guardada ? campos : camposDe(guardada, caliente);
}

export function borrarCoccion(id: string): boolean {
  return fijar(obtenerCocciones().filter((c) => c.id !== id));
}

/** Para «Deshacer»: vuelve a poner una cocción borrada. */
export function restaurarCoccion(c: CoccionRegistrada): boolean {
  const lista = obtenerCocciones();
  // Si ya volvió (un «Deshacer» sin guardar) pudo corregirse: se queda la de la lista y solo se guarda.
  return fijar(lista.some((x) => x.id === c.id) ? lista : [c, ...lista]);
}
