/**
 * Buscador de maltas y lúpulos del catálogo, sin internet ni IA: entiende español e inglés
 * («trigo» = «wheat»), perdona tildes y errores de tecleo («muních», «simcoe» → «simco»), filtra
 * por marca o tienda («bestmalz», «distrines») y usa un número como color o alfa:
 * «cara 40» ordena las caramelo por cercanía a 40 °L; «c120», «80 ebc» y «lúpulo 14» también sirven.
 * En lúpulos busca además por país y por aroma («maracuyá», «alemán», «amargor»).
 */
import { CATALOGO_FERMENTABLES, CATALOGO_LUPULOS } from "./catalogo-insumos";
import type { CategoriaFermentable, InsumoFermentableCatalogo, InsumoLupuloCatalogo } from "./types";

/** Minúsculas, sin tildes ni marcas registradas, solo letras, números y espacios. */
export function plano(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[®™]/g, "")
    .replace(/[^a-z0-9.,]+/g, " ")
    // El punto y la coma solo valen dentro de un número («3,5»): «EE. UU.» queda «ee uu»
    .replace(/[.,](?!\d)|(?<!\d)[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Cada grupo son palabras que significan lo mismo al buscar. */
const SINONIMOS: readonly (readonly string[])[] = [
  ["caramelo", "caramel", "cara", "crystal", "cristal", "caramalt", "caramunich"],
  ["pilsen", "pilsner", "pils"],
  ["trigo", "wheat", "weizen", "weiss"],
  ["tostada", "tostado", "tostadas", "roasted", "roast", "torrefacta"],
  ["cebada", "barley"],
  ["avena", "oat", "oats", "oatmeal"],
  ["centeno", "rye", "roggen"],
  ["ahumada", "ahumado", "smoked", "rauch", "rauchmalz", "humo"],
  ["acida", "acido", "acidulada", "acidulated", "sauer", "sauermalz", "acid"],
  ["negra", "negro", "black"],
  ["oscura", "oscuro", "dark", "dunkel"],
  ["clara", "claro", "light", "hell"],
  ["vienna", "viena", "wiener"],
  ["munich", "munchen", "muenchen"],
  ["biscuit", "galleta"],
  ["chocolate", "choco"],
  ["melano", "melanoidina", "melanoidin", "melanoidinas"],
  ["azucar", "sugar"],
  ["candi", "candy"],
  ["dextrosa", "dextrose", "glucosa", "cerelose"],
  ["extracto", "extract", "dme"],
  ["special", "especial"],
  ["base", "basica"],
  ["adjunto", "adjuntos", "adjunct"],
  // Lúpulos
  ["eeuu", "usa", "americano", "americana", "estadounidense", "gringo"],
  ["alemania", "aleman", "alemana", "german", "alemanes"],
  ["inglaterra", "ingles", "inglesa", "uk", "english", "britanico"],
  ["zelanda", "neozelandes", "nz"],
  ["checa", "checo", "czech", "bohemia"],
  ["australia", "australiano", "aussie"],
  ["amargor", "amargo", "bittering", "bitter"],
  ["aroma", "aromatico", "aromatica"],
  ["doble", "dual"],
  ["noble", "nobles"],
];

const GRUPO_DE = new Map<string, readonly string[]>();
for (const g of SINONIMOS) for (const p of g) GRUPO_DE.set(p, g);

const ETIQUETA_CATEGORIA: Record<CategoriaFermentable, string> = {
  base: "base",
  caramelo: "caramelo",
  tostada: "tostada",
  adjunto: "adjunto",
  azucar: "azucar",
};

/** Distancia de edición (Levenshtein) con corte: si pasa de `max`, devuelve max + 1. */
function distancia(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previa = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    let minFila = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      fila.push(v);
      if (v < minFila) minFila = v;
    }
    if (minFila > max) return max + 1;
    previa = fila;
  }
  return previa[b.length];
}

/**
 * Qué tan bien una palabra buscada calza con una palabra del insumo (0 = nada). Una letra sola solo
 * calza exacta («special b»); `difuso` permite errores de tecleo (no en las notas: daría ruido).
 */
function calce(q: string, w: string, difuso: boolean): number {
  if (w === q) return 1;
  if (q.length < 2) return 0;
  if (w.startsWith(q)) return 0.9;
  if (!difuso) return 0;
  if (q.length >= 4 && w.includes(q)) return 0.6;
  // Error de tecleo: misma primera letra («noble» no es «doble»)
  if (q.length >= 4 && q[0] === w[0]) {
    const tope = q.length >= 7 ? 2 : 1;
    // Mientras se escribe se compara con el comienzo de la palabra: «muni» → «munich»
    if (w.length > q.length && distancia(q, w.slice(0, q.length), tope) <= tope) return 0.5;
    if (distancia(q, w, tope) <= tope) return 0.55;
  }
  return 0;
}

/** Mejor calce de la palabra buscada (o un sinónimo suyo) entre las palabras del insumo. */
function mejorCalce(q: string, palabras: readonly string[], difuso = true): number {
  const grupo = GRUPO_DE.get(q) ?? [...GRUPO_DE.entries()].find(([p]) => q.length >= 3 && p.startsWith(q))?.[1];
  let mejor = 0;
  for (const w of palabras) {
    // Una palabra de la lista de sinónimos calza entera, o por comienzo si es larga: «cara» no es «carafa»
    mejor = Math.max(mejor, GRUPO_DE.has(q) ? calceSinonimo(q, w) : calce(q, w, difuso));
    if (grupo) for (const s of grupo) if (s !== q) mejor = Math.max(mejor, calceSinonimo(s, w) * 0.85);
    if (mejor === 1) break;
  }
  return mejor;
}

function calceSinonimo(s: string, w: string): number {
  if (w === s) return 1;
  return s.length >= 5 && w.startsWith(s) ? 0.9 : 0;
}

interface Consulta {
  palabras: string[];
  /** Color en °L (maltas) o % de alfa (lúpulos) pedido con un número. */
  numero: number | null;
}

/** «cara 40», «c40», «40l», «80 ebc», «14 %»: separa las palabras del número. */
function leerConsulta(texto: string): Consulta {
  const partes = plano(texto).split(" ").filter(Boolean);
  const palabras: string[] = [];
  let numero: number | null = null;
  let enEbc = false;
  for (const p of partes) {
    const m = /^(c)?(\d+(?:[.,]\d+)?)(l|ebc|srm)?$/.exec(p);
    if (m) {
      numero = Number(m[2].replace(",", "."));
      if (m[1]) palabras.push("caramelo");
      if (m[3] === "ebc") enEbc = true;
    } else if (p === "ebc") {
      enEbc = true;
    } else if (!["l", "srm", "de", "la", "el", "malta", "maltas", "lupulo", "lupulos", "y", "con"].includes(p)) {
      palabras.push(p);
    }
  }
  // EBC → SRM (× 0.508) → °L (Morey inverso: (SRM + 0.76) / 1.3546)
  if (numero !== null && enEbc) numero = (numero * 0.508 + 0.76) / 1.3546;
  return { palabras, numero };
}

export interface Resultado<T> {
  insumo: T;
  puntaje: number;
  /** false cuando ninguno calzó con todas las palabras y se muestran los más parecidos. */
  exacto: boolean;
}

interface Campos {
  /** Nombre y otros nombres: pesan más. */
  fuertes: string[];
  /** Tienda, tipo, país, rol. */
  medios: string[];
  /** Nota de sabor o perfil de aroma: solo calce exacto o por comienzo. */
  notas: string[];
  valor: number;
}

function buscar<T>(texto: string, items: readonly T[], campos: (t: T) => Campos, escalaNumero: number): Resultado<T>[] {
  const { palabras, numero } = leerConsulta(texto);
  if (palabras.length === 0 && numero === null) {
    return items.map((insumo) => ({ insumo, puntaje: 0, exacto: true }));
  }
  const filas = items.map((insumo, orden) => {
    const c = campos(insumo);
    const fuera = palabras.map((q) => Math.max(mejorCalce(q, c.fuertes) * 3, mejorCalce(q, c.medios) * 2));
    const calces = palabras.map((q, i) => Math.max(fuera[i], mejorCalce(q, c.notas, false)));
    const todas = calces.every((x) => x > 0);
    // Calzó por el nombre, la tienda o el tipo, no solo por lo que dice la nota
    const firme = palabras.length === 0 || fuera.some((x) => x > 0);
    let puntaje = calces.reduce((s, x) => s + x, 0);
    // El número ordena por cercanía (color en °L o alfa); solo, ordena todo el catálogo
    if (numero !== null) puntaje += 2 / (1 + Math.abs(c.valor - numero) / Math.max(escalaNumero, numero * 0.25));
    return { insumo, puntaje, todas, firme, cuantas: calces.filter((x) => x > 0).length, orden };
  });
  const ordenar = (a: (typeof filas)[number], b: (typeof filas)[number]) => b.puntaje - a.puntaje || a.orden - b.orden;
  const exactos = filas.filter((f) => f.todas && (palabras.length > 0 || numero !== null));
  if (exactos.length > 0) {
    // Sin el ruido de las notas: «cara» no trae la Biscuit por decir «sin dulzor acaramelado»;
    // si todos calzan solo por la nota («maracuyá», «pino»), esos son los resultados
    const conFirmes = exactos.some((f) => f.firme) ? exactos.filter((f) => f.firme) : exactos;
    return conFirmes.sort(ordenar).map((f) => ({ insumo: f.insumo, puntaje: f.puntaje, exacto: true }));
  }
  // Nada calza con todas las palabras: los que calzan con más de ellas, como parecidos
  const maximo = Math.max(...filas.map((f) => f.cuantas));
  if (maximo === 0) return [];
  return filas
    .filter((f) => f.cuantas === maximo)
    .sort(ordenar)
    .map((f) => ({ insumo: f.insumo, puntaje: f.puntaje, exacto: false }));
}

const palabrasDe = (...textos: (string | undefined)[]) => textos.flatMap((t) => (t ? plano(t).split(" ") : [])).filter(Boolean);

export function buscarFermentables(
  texto: string,
  catalogo: readonly InsumoFermentableCatalogo[] = CATALOGO_FERMENTABLES
): Resultado<InsumoFermentableCatalogo>[] {
  return buscar(
    texto,
    catalogo,
    (f) => ({
      fuertes: palabrasDe(f.nombre, f.alias),
      medios: palabrasDe(f.proveedor, ETIQUETA_CATEGORIA[f.categoria]),
      notas: palabrasDe(f.notaSensorial),
      valor: f.lovibond,
    }),
    5
  );
}

export function buscarLupulos(
  texto: string,
  catalogo: readonly InsumoLupuloCatalogo[] = CATALOGO_LUPULOS
): Resultado<InsumoLupuloCatalogo>[] {
  return buscar(
    texto,
    catalogo,
    (l) => ({
      fuertes: palabrasDe(l.nombre, l.alias),
      // «EE. UU.» queda como «ee uu»: se suma «eeuu» para que calce con «usa» o «americano»
      medios: [...palabrasDe(l.origen, l.rol), ...(l.origen.includes("EE. UU.") ? ["eeuu"] : [])],
      notas: palabrasDe(l.perfil),
      valor: l.alfaAcidos,
    }),
    2
  );
}
