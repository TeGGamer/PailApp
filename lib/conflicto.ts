/**
 * Qué se puede elegir en un conflicto de bache y en qué queda la elección (contrato `ola2-cuenta-sync`
 * §5). Todo puro: la pantalla muestra con esto y `sync-local` guarda con esto.
 */
import type { BacheLocal } from "./almacen-baches";
import { alcoholBallingHall } from "./brewing/calculos";
import { LIMITES_TEXTO } from "./db/tipos-bd";
import { camposDistintos, comoLaBase, mismosOcho, type Campo, type DatosEditables } from "./nube/convertir";

export type Lado = "equipo" | "nube" | "juntar";
/** «Todo lo de este equipo», «Todo lo de la nube» o dato por dato. Nada viene marcado. */
export type Eleccion = "equipo" | "nube" | Partial<Record<Campo, Lado>>;

export interface DatoDistinto {
  campo: Campo;
  equipo: DatosEditables[Campo];
  nube: DatosEditables[Campo];
  /** Por qué no se puede elegir lo de este equipo; null: se puede. */
  motivo: string | null;
  /** Solo en las notas escritas en los dos lados: por qué no se pueden juntar, o null si se puede. */
  juntar?: string | null;
}

export interface Opciones {
  /** Con un borrado solo se elige un lado entero: borrarlo, recuperarlo o conservarlo. */
  borrado: "en_la_nube" | "aqui" | null;
  datos: DatoDistinto[];
}

export interface Resultado {
  datos: DatosEditables;
  deletedAt: string | null;
}

/** Las dos de §5: borrado en los dos lados, o activo en los dos con los 8 datos iguales. */
export function seCierraSolo(local: BacheLocal, nube: BacheLocal): boolean {
  if (local.deletedAt !== null || nube.deletedAt !== null) return local.deletedAt !== null && nube.deletedAt !== null;
  return mismosOcho(local, nube);
}

const NOTAS = ["notasProceso", "notasCata"] as const;
const esNota = (campo: Campo): campo is (typeof NOTAS)[number] => (NOTAS as readonly string[]).includes(campo);
const largo = (texto: unknown) => Array.from(String(texto ?? "")).length;
const fuera = (valor: unknown, minimo: number, maximo: number) =>
  valor !== null && !(Number(valor) >= minimo && Number(valor) <= maximo);

/** Lo que la base rechazaría de ese dato, según el estado en que está el bache en la nube. */
function rechazo(campo: Campo, valor: DatosEditables[Campo], nube: BacheLocal): string | null {
  if (nube.estado === "cerrado" && campo !== "notasCata") {
    return "El bache está cerrado en la nube: solo cambian las notas de cata.";
  }
  if (campo === "estado") {
    if (nube.estado === "empacado") return "El bache ya está empacado en la nube: no se reabre.";
    return valor === "cocinando" || valor === "fermentando" ? null : "A ese estado se llega con el envasado.";
  }
  const numero = comoLaBase(valor, campo === "abvReal" ? 2 : campo === "litrosFermentadorRealesMl" ? 0 : 4);
  const fueraDeRango =
    campo === "ogReal" || campo === "fgReal" ? fuera(numero, 0.0001, 99.9999) :
    campo === "abvReal" ? fuera(numero, 0, 100) :
    campo === "litrosFermentadorRealesMl" ? fuera(numero, 0, 2_147_483_647) : false;
  if (fueraDeRango) return "La base no admite ese número.";
  const tope = esNota(campo) ? LIMITES_TEXTO.notasBache : campo === "trazasNota" ? LIMITES_TEXTO.trazasNota : null;
  return tope !== null && largo(valor) > tope ? `Pasa de ${tope} caracteres.` : null;
}

const juntas = (equipo: string, nube: string) => `${equipo}\n\n${nube}`;

/** OG y FG iguales a la base: el ABV se puede elegir; si no, sale de ellas. */
const mismaDensidad = (a: DatosEditables, b: DatosEditables) =>
  !camposDistintos(a, b).some((c) => c === "ogReal" || c === "fgReal");

/** Solo los datos que difieren, con lo que se puede elegir de cada uno. */
export function opcionesDe(local: BacheLocal, nube: BacheLocal): Opciones {
  // Borrado en los dos: no hay nada que elegir, y elegir un dato de aquí lo reviviría.
  if (local.deletedAt !== null && nube.deletedAt !== null) return { borrado: null, datos: [] };
  const densidadIgual = mismaDensidad(local, nube);
  const datos = camposDistintos(local, nube)
    .filter((campo) => campo !== "abvReal" || densidadIgual)
    .map((campo): DatoDistinto => {
      const motivo = rechazo(campo, local[campo], nube);
      const dato: DatoDistinto = { campo, equipo: local[campo], nube: nube[campo], motivo };
      if (esNota(campo) && local[campo] && nube[campo]) {
        const total = largo(juntas(local[campo], nube[campo]));
        dato.juntar = motivo ?? (total > LIMITES_TEXTO.notasBache
          ? `Juntas pasan de ${LIMITES_TEXTO.notasBache} caracteres.` : null);
      }
      return dato;
    });
  const aqui = local.deletedAt !== null, alla = nube.deletedAt !== null;
  return { borrado: aqui === alla ? null : alla ? "en_la_nube" : "aqui", datos };
}

/**
 * En qué queda el bache con lo elegido, para enseñarlo antes de confirmar; o por qué no se puede.
 * Parte de la fila de la nube. Si OG y FG quedan mezclados, el ABV se recalcula.
 */
export function resultado(local: BacheLocal, nube: BacheLocal, eleccion: Eleccion): Resultado | { motivo: string } {
  const { borrado, datos: distintos } = opcionesDe(local, nube);
  if (borrado && typeof eleccion !== "string") return { motivo: "Con un borrado se elige un lado entero." };
  const datos: DatosEditables = {
    estado: nube.estado, ogReal: nube.ogReal, fgReal: nube.fgReal, abvReal: nube.abvReal,
    litrosFermentadorRealesMl: nube.litrosFermentadorRealesMl, notasProceso: nube.notasProceso,
    notasCata: nube.notasCata, trazasNota: nube.trazasNota,
  };
  const poner = (campo: Campo, valor: DatosEditables[Campo]) => Object.assign(datos, { [campo]: valor });
  for (const d of distintos) {
    // «Todo lo de este equipo» respeta los mismos límites: lo que no se puede queda como en la nube.
    const lado = eleccion === "equipo" ? (d.motivo ? "nube" : "equipo") : eleccion === "nube" ? "nube" : eleccion[d.campo];
    if (!lado) return { motivo: "Falta elegir un dato." };
    if (lado === "equipo") {
      if (d.motivo) return { motivo: d.motivo };
      poner(d.campo, d.equipo);
    } else if (lado === "juntar") {
      if (d.juntar !== null) return { motivo: d.juntar ?? "Ese dato no se puede juntar." };
      poner(d.campo, juntas(String(d.equipo), String(d.nube)));
    }
  }
  if (!mismaDensidad(local, nube)) {
    if (mismaDensidad(datos, local)) datos.abvReal = local.abvReal;
    else if (!mismaDensidad(datos, nube)) {
      const og = comoLaBase(datos.ogReal, 4) as number | null, fg = comoLaBase(datos.fgReal, 4) as number | null;
      datos.abvReal = og === null || fg === null ? null : comoLaBase(alcoholBallingHall(og, fg).abv, 2) as number;
    }
    if (fuera(datos.abvReal, 0, 100)) return { motivo: "Con esa mezcla de densidades el ABV sale fuera de 0 a 100." };
  }
  const deletedAt = borrado && eleccion === "equipo" ? local.deletedAt : nube.deletedAt;
  return { datos, deletedAt };
}
