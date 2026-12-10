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
import type { RecetaCervecera } from "./brewing/types";

const CLAVE = "taphaus_bitacora_cocciones_v1";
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

export function obtenerCocciones(): CoccionRegistrada[] {
  if (cache === null) cache = cargar();
  return cache;
}

function fijar(lista: CoccionRegistrada[]): boolean {
  cache = lista;
  let ok = true;
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify(lista));
  } catch {
    ok = false;
  }
  oyentes.forEach((f) => f());
  return ok;
}

export function useCocciones(): CoccionRegistrada[] {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    obtenerCocciones,
    () => VACIO
  );
}

const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const idCoccionDeHoy = (recetaId: string) => `${recetaId}|${hoyIso()}`;

/**
 * Crea o actualiza la cocción de hoy de esta receta con una medición (null la borra). Guarda la foto
 * de la receta ese día (potencial, método, eficiencia y OG previstas).
 */
export function anotarMedicion(
  receta: RecetaCervecera,
  ogPlan: number,
  punto: PuntoMedicion,
  medicion: MedicionPunto | null
): boolean {
  const id = idCoccionDeHoy(receta.id);
  const lista = obtenerCocciones();
  const previa = lista.find((c) => c.id === id);
  const base: CoccionRegistrada = previa ?? {
    id,
    fecha: hoyIso(),
    recetaId: receta.id,
    recetaNombre: receta.nombre.trim() || "Sin nombre",
    metodo: metodoDe(receta),
    potencial: potencialPuntosLitro(receta.fermentables),
    eficienciaPlanPct: receta.eficienciaBrewhousePct,
    ogPlan,
  };
  const nueva: CoccionRegistrada = { ...base };
  if (medicion) nueva[punto] = medicion;
  else delete nueva[punto];
  const sinPuntos = !nueva.prehervor && !nueva.apagar && !nueva.fermentador;
  const resto = lista.filter((c) => c.id !== id);
  return fijar(sinPuntos ? resto : [nueva, ...resto]);
}

export function borrarCoccion(id: string): boolean {
  return fijar(obtenerCocciones().filter((c) => c.id !== id));
}

/** Para «Deshacer»: vuelve a poner una cocción borrada. */
export function restaurarCoccion(c: CoccionRegistrada): boolean {
  return fijar([c, ...obtenerCocciones().filter((x) => x.id !== c.id)]);
}
