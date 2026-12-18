/**
 * Receta nueva «en blanco» (botón «Nueva»).
 * - Por defecto trae un equipo casero de 20 L (olla de ~30 L): nada del equipo de la receta abierta,
 *   que puede ser una planta de 10 hL (auditoría 2: N1, PP1).
 * - De la receta base solo toma la zona (altitud y clima). Con `conservarEquipo` toma además el
 *   volumen, el equipo y los ajustes de la planta (agua de partida, costos), nunca lo del lote.
 * - Nunca hereda lúpulos, whirlpool, compensación por altitud, correcciones ni sales (PP10).
 */
import { CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS, CATALOGO_LUPULOS, ESTILOS_BJCP } from "./catalogo-insumos";
import type {
  AjustesPlanta,
  ItemFermentableReceta,
  ItemLupuloReceta,
  RecetaCervecera,
} from "./types";

/** Litros que retiene cada kilo de grano: bolsa escurrida (BIAB) y macerador con lavado. */
export const ABSORCION_BIAB_LKG = 0.6;
export const ABSORCION_LAVADO_LKG = 1.0;

/** Equipo casero por defecto: lote de 20 L en una olla de ~30 L con lavado. Pre-hervor ≈ 25 L. */
export const EQUIPO_CASERO_DEFECTO = {
  volumenFinalLitros: 20,
  // Base usual con lavado (Brewfather y BeerSmith parten de ~72 %); la app la aprende con las cocciones
  eficienciaBrewhousePct: 72,
  relacionEmpasteLkg: 3.0,
  equipoMacerador: "olla-acero",
  absorcionGranoLkg: ABSORCION_LAVADO_LKG,
  espacioMuertoLitros: 1.0,
  tasaEvaporacionBaseLh: 3.0,
  perdidaTrubLitros: 1.5,
} as const satisfies Partial<RecetaCervecera>;

/** Campos del equipo que se copian con `conservarEquipo`. */
const CAMPOS_EQUIPO = [
  "volumenFinalLitros",
  "eficienciaBrewhousePct",
  "relacionEmpasteLkg",
  "equipoMacerador",
  "absorcionGranoLkg",
  "espacioMuertoLitros",
  "tasaEvaporacionBaseLh",
  "perdidaTrubLitros",
  "tempGranoPersonalizadaC",
  "masaMaceradorKg",
  "maceradorPrecalentado",
  "modoMacerado",
  "absorcionDryHopLkg",
] as const satisfies readonly (keyof RecetaCervecera)[];

/** Ajustes de planta que son del lote (no de la planta): no pasan a la receta nueva. */
const PLANTA_DEL_LOTE: readonly (keyof AjustesPlanta)[] = [
  "sales",
  "esquemaAgua",
  "perfilObjetivoId",
  "osmosisPct",
  "litrosEmbotellar",
  "brixOriginal",
  "brixActual",
  "volCo2Objetivo",
  "tempMaxFermentacionC",
  "tempBotellaC",
  "precioPintaPublicoCop",
  "precioBotellaPublicoCop",
  "precioBotella750PublicoCop",
  "cierreBarriles20",
  "cierreBarriles30",
  "cierreBarriles50",
  "cierreBarriles60",
  "cierreUsados20",
  "cierreUsados30",
  "cierreUsados50",
  "cierreUsados60",
  "cierreFormatoEstimado",
  "cierreBotellas330Reales",
  "cierreBotellas750Reales",
];

/** La plantilla es una American Pale Ale; la receta desde cero no tiene estilo hasta que se elige. */
const ESTILO_PLANTILLA = "american-pale-ale";
export const ID_SIN_ESTILO = "sin-estilo";

export interface OpcionesRecetaNueva {
  /** true = usar el volumen y el equipo de la receta base (el cervecero lo pidió). */
  conservarEquipo?: boolean;
  /** true = desde cero: sin maltas ni lúpulos (la plantilla APA queda como opción aparte). */
  vacia?: boolean;
  /** Para pruebas: id y fecha fijos. */
  id?: string;
  fecha?: string;
}

export const itemMalta = (insumoId: string, kg: number, id: string): ItemFermentableReceta => {
  const i = CATALOGO_FERMENTABLES.find((f) => f.id === insumoId) ?? CATALOGO_FERMENTABLES[0];
  return { id, insumoId: i.id, nombre: i.nombre, categoria: i.categoria, kg, ppg: i.ppg, lovibond: i.lovibond, costoKgCop: i.costoKgCop };
};
export const itemLupulo = (insumoId: string, gramos: number, minutos: number, id: string): ItemLupuloReceta => {
  const i = CATALOGO_LUPULOS.find((l) => l.id === insumoId) ?? CATALOGO_LUPULOS[0];
  return { id, insumoId: i.id, nombre: i.nombre, gramos, alfaAcidos: i.alfaAcidos, minutos, uso: "hervor", costoKgCop: i.costoKgCop };
};

/**
 * Receta en blanco: American Pale Ale sencilla de 20 L (pale + caramelo 60, Cascade a 60 y 10 min (~35 IBU en Medellín),
 * 1 sobre de US-05) en la zona de la receta base. Los insumos se escalan al volumen si se conserva el equipo.
 */
export function crearRecetaNueva(base?: RecetaCervecera, opciones: OpcionesRecetaNueva = {}): RecetaCervecera {
  const sello = opciones.id ?? `lote-${Date.now()}`;
  const fecha = opciones.fecha ?? new Date().toISOString().slice(0, 10);
  const idEstilo = opciones.vacia ? ID_SIN_ESTILO : ESTILO_PLANTILLA;
  const estilo = ESTILOS_BJCP.find((e) => e.id === idEstilo) ?? ESTILOS_BJCP[0];
  const levadura = CATALOGO_LEVADURAS.find((l) => l.id === "us-05") ?? CATALOGO_LEVADURAS[0];

  const equipo: Partial<RecetaCervecera> = { ...EQUIPO_CASERO_DEFECTO, tempGranoPersonalizadaC: null };
  let planta: Partial<AjustesPlanta> | undefined;
  if (opciones.conservarEquipo && base) {
    for (const campo of CAMPOS_EQUIPO) {
      if (base[campo] !== undefined) (equipo as Record<string, unknown>)[campo] = base[campo];
    }
    if (!(Number(equipo.volumenFinalLitros) > 0)) equipo.volumenFinalLitros = EQUIPO_CASERO_DEFECTO.volumenFinalLitros;
    if (base.planta) {
      planta = { ...base.planta };
      for (const k of PLANTA_DEL_LOTE) delete planta[k];
    }
  }
  const litros = equipo.volumenFinalLitros as number;
  // Insumos pensados para 20 L; con el equipo de la planta se llevan a su volumen
  const f = litros / 20;
  const kg = (x: number) => Number((x * f).toFixed(3));
  const g = (x: number) => Number((x * f).toFixed(1));

  return {
    id: sello,
    nombre: "Receta nueva",
    // Sin subtítulo fijo: zona, litros y equipo se ven en vivo en la cabecera de la receta
    subtitulo: "",
    estiloId: estilo.id,
    estiloNombre: estilo.nombre,
    zonaId: base?.zonaId ?? "medellin",
    altitudManualM: base?.altitudManualM ?? 1495,
    tempAmbienteManualC: base?.tempAmbienteManualC ?? 22,
    tiempoHervorMin: 60,
    tempMaceracionObjetivoC: 66,
    ...(equipo as Pick<RecetaCervecera, (typeof CAMPOS_EQUIPO)[number]>),
    volumenFinalLitros: litros,
    fermentables: opciones.vacia
      ? []
      : // Pensadas para 72 % (antes 4.8 y 0.3 kg con 65 %): la misma OG
        [itemMalta("pale-ale-2row", kg(4.35), `ferm-${sello}-1`), itemMalta("caramelo-60", kg(0.27), `ferm-${sello}-2`)],
    lupulos: opciones.vacia
      ? []
      : [itemLupulo("cascade", g(53), 60, `lup-${sello}-1`), itemLupulo("cascade", g(35), 10, `lup-${sello}-2`)],
    levaduraId: levadura.id,
    sobresLevadura: Math.max(1, Math.round(f)),
    formaVasoOverride: "auto",
    notasCervecero: "",
    actualizadaEn: fecha,
    compensacionAltitud: null,
    ...(planta ? { planta } : {}),
  };
}

/** «Receta nueva», «Receta nueva 2»…: un nombre que no esté ya en la lista. */
export function nombreSinRepetir(base: string, existentes: readonly string[]): string {
  const usados = new Set(existentes.map((n) => n.trim().toLowerCase()));
  if (!usados.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!usados.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

/** Id fijo de la receta en blanco con la que arranca un dispositivo sin recetas (igual en servidor y cliente). */
export const ID_RECETA_INICIAL = "receta-en-blanco";

/** La receta en blanco del primer arranque, tal cual: nadie la tocó (cualquier cambio fecha la receta). */
export function esRecetaInicialSinTocar(r: RecetaCervecera): boolean {
  return r.id === ID_RECETA_INICIAL && r.actualizadaEn === "2026-01-01" && r.fermentables.length === 0 && r.lupulos.length === 0;
}

/** Lo que ve quien abre la app por primera vez: una receta vacía. Los ejemplos se cargan si se piden. */
export function recetasIniciales(): RecetaCervecera[] {
  return [crearRecetaNueva(undefined, { vacia: true, id: ID_RECETA_INICIAL, fecha: "2026-01-01" })];
}

/** Gramos de un sobre de levadura seca. */
export const GRAMOS_SOBRE_LEVADURA = 11.5;

/**
 * Sobres de levadura seca para un lote (N7). Dos cuentas:
 * - dosis mínima del fabricante (Fermentis y Lallemand): ale 50, lager 80, kveik 25 g/hL;
 * - células: 0.75 (ale), 1.0 (ale > 1.065), 1.5 (lager) o 0.4 (kveik) millones por ml y °P, ~15 mil millones por g.
 * Se pide otro sobre solo si no se llega a la dosis del fabricante o falta más del 25 % de las células:
 * así 1 sobre de US-05 en 20 L a 1.055 (57 g/hL) no se vuelve «2 sobres».
 */
export function recomendarSobresLevadura(entrada: {
  litros: number;
  og: number;
  plato: number;
  esLager: boolean;
  esKveik: boolean;
}): { sobres: number; dosisMinimaGhl: number; gramosCelulas: number; tasaInoculacion: number } {
  const { litros, og, plato, esLager, esKveik } = entrada;
  const tasaInoculacion = esKveik ? 0.4 : esLager ? 1.5 : og > 1.065 ? 1.0 : 0.75;
  const gramosCelulas = (tasaInoculacion * 1e6 * Math.max(0, litros) * 1000 * Math.max(1, plato)) / 15e9;
  const dosisMinimaGhl = esKveik ? 25 : esLager ? 80 : 50;
  const gramosMinimos = (dosisMinimaGhl * Math.max(0, litros)) / 100;
  const sobres = Math.max(1, Math.ceil(Math.max(gramosMinimos, 0.75 * gramosCelulas) / GRAMOS_SOBRE_LEVADURA - 1e-9));
  return { sobres, dosisMinimaGhl, gramosCelulas, tasaInoculacion };
}
