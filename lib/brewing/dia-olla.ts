/**
 * DÍA DE OLLA: el macerado y el lavado con sus avisos (lógica pura, sin React ni DOM).
 *
 * Cuándo medir y corregir, según la práctica de los cerveceros:
 * - Lo principal es prevenir: el agua se calcula antes (pestaña Agua) y el pH ya cae en rango.
 * - El pH del empaste se mide a los 10–15 min, con la muestra fría (unos 25 °C): en caliente lee
 *   ~0.3 más bajo y los rangos de referencia son a temperatura ambiente.
 * - Se corrige en seguida y en dos tandas (2/3 primero), y se vuelve a medir. Pasados ~30 min las
 *   maltas modernas ya convirtieron casi todo: corregir no sirve, se anota para el próximo lote.
 * - En el lavado se para de recoger si la escurridura pasa de pH 5.8 o baja de 1.010.
 * - En la olla casi nunca se corrige; se mide solo en estilos agriados en olla (Gose, Berliner…).
 */
import type { RecetaCervecera } from "./types";

export const MINUTOS_MACERADO_DEFECTO = 60;
/** Minuto del macerado en que se mide el pH (ya estable, y aún hay tiempo de corregir). */
export const MINUTO_MEDIR_PH = 15;
/** Tras una corrección se vuelve a medir a los 10 min. */
export const MINUTOS_VOLVER_A_MEDIR = 10;
/** Pasado este minuto ya no se corrige: se anota para ajustar el agua del próximo lote. */
export const MINUTO_LIMITE_CORREGIR = 30;

/** Estilos agriados en olla: ahí sí conviene medir el pH del mosto al apagar. */
export const ESTILOS_PH_EN_OLLA: ReadonlySet<string> = new Set([
  "berliner-weisse",
  "gose",
  "lichtenhainer",
  "straight-sour-beer",
  "catharina-sour",
]);

export function minutosMaceradoDe(receta: Pick<RecetaCervecera, "minutosMacerado">): number {
  const m = receta.minutosMacerado;
  return typeof m === "number" && Number.isFinite(m) && m >= 10 ? Math.min(180, Math.round(m)) : MINUTOS_MACERADO_DEFECTO;
}

export const midePhDe = (receta: Pick<RecetaCervecera, "midePh">) => receta.midePh !== false;

export const pideMedirPhEnOlla = (receta: Pick<RecetaCervecera, "midePh" | "estiloId">) =>
  midePhDe(receta) && ESTILOS_PH_EN_OLLA.has(receta.estiloId);

export interface EstadoMacerado {
  version: 1;
  recetaId: string | null;
  recetaNombre: string;
  /** Momento (ms) del empaste. null = sin macerado en curso. */
  inicioMs: number | null;
  /** Avisos confirmados (pH medido, fin del macerado) y pasos del lavado hechos. */
  hechos: string[];
  /** Avisos que ya sonaron (para no repetirlos). No significa que se hicieron. */
  anunciados: string[];
  /** Segundo (desde el empaste) en que toca volver a medir el pH; null = no hace falta. */
  remedirEnSeg: number | null;
  /** Mediciones de pH hechas (numeran la siguiente). */
  medidas: number;
  idsNativos: number[];
  silencio: boolean;
}

export const MACERADO_DETENIDO: EstadoMacerado = {
  version: 1,
  recetaId: null,
  recetaNombre: "",
  inicioMs: null,
  hechos: [],
  anunciados: [],
  remedirEnSeg: null,
  medidas: 0,
  idsNativos: [],
  silencio: false,
};

export interface EventoMacerado {
  id: string;
  /** Segundos desde el empaste. */
  segundo: number;
  tipo: "medir" | "paso";
  titulo: string;
  cuando: string;
  detalle: string;
}

/** Los avisos con hora del macerado: medir el pH (y volver a medir) y el fin. */
export function eventosDeMacerado(
  receta: Pick<RecetaCervecera, "minutosMacerado" | "midePh" | "modoMacerado">,
  estado: Pick<EstadoMacerado, "remedirEnSeg" | "medidas">
): EventoMacerado[] {
  const total = minutosMaceradoDe(receta);
  const eventos: EventoMacerado[] = [];
  if (midePhDe(receta)) {
    const m = Math.min(MINUTO_MEDIR_PH, Math.max(1, total - 5));
    eventos.push({
      id: "ph-1",
      segundo: m * 60,
      tipo: "medir",
      titulo: "Mide el pH del empaste",
      cuando: `minuto ${m} del macerado`,
      detalle: "Saca un poco de mosto, enfríalo a unos 25 °C y mide.",
    });
    if (estado.remedirEnSeg !== null && estado.medidas > 0) {
      eventos.push({
        id: `ph-${estado.medidas + 1}`,
        segundo: estado.remedirEnSeg,
        tipo: "medir",
        titulo: "Vuelve a medir el pH",
        cuando: `minuto ${Math.round(estado.remedirEnSeg / 60)} del macerado`,
        detalle: "Tras la corrección: mezcla bien, saca otra muestra y enfríala.",
      });
    }
  }
  eventos.push({
    id: "fin-macerado",
    segundo: total * 60,
    tipo: "paso",
    titulo: "Fin del macerado",
    cuando: `minuto ${total} del macerado`,
    detalle:
      receta.modoMacerado === "sin-lavado"
        ? "Saca el grano y deja que escurra: el mosto va a la olla."
        : "Recircula hasta que el mosto salga claro y empieza a recoger.",
  });
  return eventos.sort((a, b) => a.segundo - b.segundo);
}

export function transcurridoMacerado(estado: Pick<EstadoMacerado, "inicioMs">, ahoraMs: number): number {
  return estado.inicioMs === null ? 0 : Math.max(0, (ahoraMs - estado.inicioMs) / 1000);
}

export interface PendienteMacerado {
  evento: EventoMacerado;
  atrasoSeg: number;
}

/** Avisos que ya tocaban y no se han confirmado. */
export function pendientesMacerado(eventos: EventoMacerado[], estado: EstadoMacerado, seg: number): PendienteMacerado[] {
  if (estado.inicioMs === null) return [];
  return eventos
    .filter((e) => e.segundo <= seg && !estado.hechos.includes(e.id))
    .map((e) => ({ evento: e, atrasoSeg: seg - e.segundo }));
}

/** Pendientes que todavía no han sonado. */
export function porAnunciarMacerado(eventos: EventoMacerado[], estado: EstadoMacerado, seg: number): PendienteMacerado[] {
  return pendientesMacerado(eventos, estado, seg).filter((p) => !estado.anunciados.includes(p.evento.id));
}

export function empastar(receta: Pick<RecetaCervecera, "id" | "nombre">, previo: EstadoMacerado, ahoraMs: number): EstadoMacerado {
  return { ...MACERADO_DETENIDO, silencio: previo.silencio, recetaId: receta.id, recetaNombre: receta.nombre, inicioMs: ahoraMs };
}

export function marcarHechoMacerado(estado: EstadoMacerado, id: string): EstadoMacerado {
  if (estado.hechos.includes(id)) return estado;
  return { ...estado, hechos: [...estado.hechos, id], anunciados: [...new Set([...estado.anunciados, id])] };
}

/** La medición de pH que toca ahora (la primera sin hacer), aunque todavía no haya sonado. */
export function medicionEnCurso(eventos: EventoMacerado[], estado: EstadoMacerado): EventoMacerado | null {
  return eventos.find((e) => e.tipo === "medir" && !estado.hechos.includes(e.id)) ?? null;
}

/** ¿Todavía sirve corregir? Pasados 30 min de macerado, no: se anota para el próximo lote. */
export const aTiempoDeCorregir = (segMacerado: number) => segMacerado < MINUTO_LIMITE_CORREGIR * 60;

/**
 * Anota una medición de pH: la que tocaba queda hecha. Si se echó una corrección (y aún hay
 * tiempo), se programa volver a medir en 10 min; si no, no hay más mediciones.
 */
export function registrarMedicion(
  estado: EstadoMacerado,
  eventos: EventoMacerado[],
  segMacerado: number,
  corrigio: boolean
): EstadoMacerado {
  const actual = medicionEnCurso(eventos, estado);
  const conHecho = actual ? marcarHechoMacerado(estado, actual.id) : estado;
  const total = eventos.find((e) => e.id === "fin-macerado")?.segundo ?? Infinity;
  const remedir = segMacerado + MINUTOS_VOLVER_A_MEDIR * 60;
  return {
    ...conHecho,
    medidas: estado.medidas + 1,
    remedirEnSeg: corrigio && aTiempoDeCorregir(segMacerado) && remedir < total ? Math.round(remedir) : null,
  };
}

export interface PasoLavado {
  id: string;
  titulo: string;
  detalle: string;
}

/**
 * Pasos sin hora que siguen al macerado: acidificar el agua de lavado (si hace falta), recoger y,
 * antes de hervir, medir litros y densidad.
 */
export function pasosDeLavado(params: {
  receta: Pick<RecetaCervecera, "modoMacerado" | "midePh">;
  acidoLavado: { cantidad: number; unidad: string; nombre: string; litros: number; phObjetivo: number } | null;
  litrosPreHervor: number;
  densidadPreHervor: number;
}): PasoLavado[] {
  const { receta, acidoLavado } = params;
  const sinLavado = receta.modoMacerado === "sin-lavado";
  const pasos: PasoLavado[] = [];
  if (!sinLavado && acidoLavado && acidoLavado.cantidad >= 0.05) {
    pasos.push({
      id: "lavado-acido",
      titulo: "Acidifica el agua de lavado",
      detalle: `${fmtDosis(acidoLavado.cantidad)} ${acidoLavado.unidad} de ${acidoLavado.nombre.toLowerCase()} en ${fmtCantidad(acidoLavado.litros, 1)} L, hasta pH ${acidoLavado.phObjetivo.toFixed(1)}. Antes de echarla al grano.`,
    });
  }
  if (!sinLavado) {
    pasos.push({
      id: "lavado-recoger",
      titulo: "Recoge el mosto",
      detalle: midePhDe(receta)
        ? "Para de recoger si la escurridura pasa de pH 5.8 o baja de 1.010 de densidad: de ahí en adelante suelta taninos (astringencia)."
        : "Para de recoger si la escurridura baja de 1.010 de densidad: de ahí en adelante suelta taninos (astringencia).",
    });
  }
  pasos.push({
    id: "pre-hervor",
    titulo: "Antes de hervir: mide litros y densidad",
    detalle: `Esperado: ${fmtCantidad(params.litrosPreHervor, 1)} L a ${params.densidadPreHervor.toFixed(3)}. Anótalo en «Densidad y eficiencia» (abajo); si no da, el Rescate te dice qué hacer.`,
  });
  return pasos;
}

/**
 * Dosis de sales y ácidos, con la misma regla en toda la app: menos de 1 → 2 decimales (0.85 ml);
 * hasta 100 → 1 decimal (6.0 ml, 12.8 g); más → entero.
 */
export function fmtDosis(n: number): string {
  return n < 1 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0);
}

/** Hasta 2 decimales, sin ceros de sobra: 1.6, 2, 0.25. */
export function fmtCantidad(n: number, decimales = 2): string {
  return String(Number(n.toFixed(decimales)));
}

/** Hora corta para la bitácora del lote: «9:42». */
export function horaCorta(ms: number): string {
  const d = new Date(ms);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}
