/**
 * Los tres niveles de la Bitácora: Olla, Planta y Laboratorio (10-dic-2026).
 *
 * El nivel cambia lo que se ve y se llena, nunca cómo se calcula: el motor calcula todo siempre
 * y lo que no se llena toma su valor por defecto. Lo que se ajustó en un nivel más alto se sigue
 * aplicando en los otros aunque no se vea.
 *
 * Los ids internos («sencillo», «pro») son los de antes de los niveles: así no cambian lo guardado,
 * los enlaces viejos ni la app Tauri (que siempre abre en «/»).
 */
export type ModoBitacora = "sencillo" | "pro" | "laboratorio";

export interface Nivel {
  id: ModoBitacora;
  nombre: string;
  /** Para el botón de la cabecera en el celular. */
  corto: string;
  ruta: string;
}

export const NIVELES: readonly Nivel[] = [
  { id: "sencillo", nombre: "Olla", corto: "Olla", ruta: "/" },
  { id: "pro", nombre: "Planta", corto: "Planta", ruta: "/pro/" },
  { id: "laboratorio", nombre: "Laboratorio", corto: "Lab", ruta: "/laboratorio/" },
];

export const nombreNivel = (modo: ModoBitacora): string => NIVELES.find((n) => n.id === modo)?.nombre ?? "Olla";

export const esModo = (v: string | null): v is ModoBitacora => NIVELES.some((n) => n.id === v);

/** Planta y Laboratorio ven todo lo de Planta. */
export const esPlanta = (modo: ModoBitacora): boolean => modo !== "sencillo";

export const esLaboratorio = (modo: ModoBitacora): boolean => modo === "laboratorio";
