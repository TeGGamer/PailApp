/**
 * IMPORTAR BEERXML (v1.0): el formato que exportan Brewfather, Brewer's Friend, BeerSmith y casi
 * toda app cervecera. Lógica pura (sin DOM): un lector XML mínimo y el paso a receta de la app.
 *
 * Qué se trae: nombre, litros, hervor, eficiencia, maltas (con su color y rendimiento), lúpulos
 * (hervor, FWH, whirlpool, dry hop), levadura (por nombre o código, si está en el catálogo),
 * estilo BJCP, temperatura y minutos de macerado, y las «otras adiciones» del hervor.
 * Qué NO se trae: el agua y el equipo del archivo (son de quien la escribió: se usan los tuyos).
 * Todo pasa después por normalizar (rangos, ids, catálogo), igual que un JSON de la app.
 */
import { CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS, CATALOGO_LUPULOS } from "./catalogo-insumos";
import { ESTILOS_BJCP } from "./estilos-bjcp";
import { crearRecetaNueva, ID_SIN_ESTILO } from "./receta-nueva";
import type {
  AdicionHervor,
  CategoriaFermentable,
  ItemFermentableReceta,
  ItemLupuloReceta,
  RecetaCervecera,
  UsoLupulo,
} from "./types";

/* ─────────────────────────── Lector XML mínimo ─────────────────────────── */

export interface NodoXml {
  nombre: string;
  hijos: NodoXml[];
  texto: string;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificar(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTIDADES[e.toLowerCase()] ?? m;
  });
}

/**
 * Lee un XML sencillo (sin espacios de nombres ni DTD) a un árbol. Los nombres de etiqueta quedan
 * en MAYÚSCULAS. Ignora atributos, comentarios y declaraciones. Tolera etiquetas sin cerrar.
 */
export function leerXml(xml: string): NodoXml {
  const raiz: NodoXml = { nombre: "#raiz", hijos: [], texto: "" };
  const pila: NodoXml[] = [raiz];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const actual = pila[pila.length - 1];
    if (lt === -1) {
      actual.texto += decodificar(xml.slice(i));
      break;
    }
    if (lt > i) actual.texto += decodificar(xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const fin = xml.indexOf("-->", lt + 4);
      i = fin === -1 ? xml.length : fin + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const fin = xml.indexOf("]]>", lt + 9);
      actual.texto += xml.slice(lt + 9, fin === -1 ? xml.length : fin);
      i = fin === -1 ? xml.length : fin + 3;
    } else if (xml[lt + 1] === "?" || xml[lt + 1] === "!") {
      const fin = xml.indexOf(">", lt);
      i = fin === -1 ? xml.length : fin + 1;
    } else {
      const fin = xml.indexOf(">", lt);
      if (fin === -1) break;
      const dentro = xml.slice(lt + 1, fin).trim();
      i = fin + 1;
      if (dentro.startsWith("/")) {
        const nombre = dentro.slice(1).trim().toUpperCase();
        // Cierra hasta la etiqueta con ese nombre (tolera etiquetas sin cerrar en medio)
        const idx = pila.map((n) => n.nombre).lastIndexOf(nombre);
        if (idx > 0) pila.length = idx;
      } else {
        const autocierre = dentro.endsWith("/");
        const nombre = (dentro.match(/^[^\s/>]+/)?.[0] ?? "").toUpperCase();
        if (!nombre) continue;
        const nodo: NodoXml = { nombre, hijos: [], texto: "" };
        actual.hijos.push(nodo);
        if (!autocierre) pila.push(nodo);
      }
    }
  }
  return raiz;
}

const hijo = (n: NodoXml | undefined, nombre: string) => n?.hijos.find((h) => h.nombre === nombre);
const hijos = (n: NodoXml | undefined, lista: string, item: string) => hijo(n, lista)?.hijos.filter((h) => h.nombre === item) ?? [];
const txt = (n: NodoXml | undefined, nombre: string) => hijo(n, nombre)?.texto.trim() ?? "";
function num(n: NodoXml | undefined, nombre: string): number | null {
  const t = txt(n, nombre).replace(",", ".");
  if (!t) return null;
  const v = Number.parseFloat(t);
  return Number.isFinite(v) ? v : null;
}

function buscarTodos(n: NodoXml, nombre: string, salida: NodoXml[] = []): NodoXml[] {
  for (const h of n.hijos) {
    if (h.nombre === nombre) salida.push(h);
    else buscarTodos(h, nombre, salida);
  }
  return salida;
}

/** ¿Este texto es BeerXML? (un XML con al menos una receta). */
export const esBeerXml = (texto: string) => /^\s*(﻿)?\s*</.test(texto) && /<\s*RECIPE[\s>]/i.test(texto);

/** Codificación declarada en el prólogo (<?xml … encoding="…"?>), en minúsculas. */
export function codificacionDeclarada(inicio: string): string | null {
  return /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(inicio)?.[1]?.toLowerCase() ?? null;
}

/* ─────────────────────────── Del árbol a la receta ─────────────────────────── */

/** Sin tildes, minúsculas y sin signos: para comparar nombres. */
const plano = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Palabras que identifican cada malta del catálogo (para tomar su precio). Las primeras ganan. */
const CLAVES_MALTAS: readonly [RegExp, string][] = [
  // Lo que no fermenta va primero: «maltodextrin» no es una malta
  [/\blactos|\bmilk sugar/, "lactosa"],
  [/\bmaltodextrin/, "maltodextrina"],
  [/\bacidulat|\bsauer|\bacid malt/, "acidulada"],
  [/\bcarafa/, "carafa-special-iii"],
  [/\bchocolate/, "chocolate-malt"],
  [/\broast(ed)? barley|\bcebada tostada/, "cebada-tostada"],
  [/\bcaraaroma|\b(crystal|caramel|cara)\b[^0-9]*\b1[12]0\s*l?\b/, "caraaroma-c120"],
  [/\bcaramunich|\b(crystal|caramel)\b[^0-9]*\b4[05]\s*l?\b/, "caramunich-ii"],
  [/\b(crystal|caramel|caramelo)\b[^0-9]*\b60\s*l?\b/, "caramelo-60"],
  [/\bcarahell|\b(crystal|caramel)\b[^0-9]*\b1[05]\s*l?\b/, "carahell-c15"],
  [/\bcarapils|\bcarafoam|\bdextrin/, "carapils"],
  [/\bmelanoid/, "melanoidin"],
  [/\bbiscuit|\bamber malt/, "biscuit"],
  [/\bflaked oat|\boats?\b|\bavena/, "avena-hojuelas"],
  [/\bwheat|\btrigo/, "trigo-malteado"],
  [/\bmunich/, "munich-i"],
  [/\bvienna/, "vienna"],
  [/\bpils/, "pilsner-alemana"],
  [/\bdry (malt )?extract|\bdme\b|\bextracto seco/, "extracto-seco"],
  [/\bpanela/, "panela-antioquena"],
  [/\bpale|\b2 row|\b2row|\bmaris otter|\bgolden promise/, "pale-ale-2row"],
];

function categoriaMalta(tipo: string, nombre: string, lovibond: number): CategoriaFermentable {
  const t = plano(tipo);
  if (t.includes("sugar")) return "azucar";
  if (t.includes("extract")) return "azucar";
  if (t.includes("adjunct")) return "adjunto";
  if (/\bcara|\bcrystal|\bcaramel/.test(nombre)) return "caramelo";
  if (lovibond >= 200 || /\broast|\bchocolate|\bblack|\bcarafa/.test(nombre)) return "tostada";
  if (/\bflaked|\btorrefied|\boat|\brice|\bcorn|\bmaize/.test(nombre)) return "adjunto";
  return "base";
}

const CLAVES_LUPULOS: readonly [RegExp, string][] = [
  [/\bcitra/, "citra"],
  [/\bmosaic/, "mosaic"],
  [/\bcascade/, "cascade"],
  [/\bcentennial/, "centennial"],
  [/\bel dorado/, "el-dorado"],
  [/\bmagnum/, "magnum"],
  [/\bsaaz|\bzatec/, "saaz"],
  [/\beast kent|\bekg\b|\bgoldings/, "east-kent-goldings"],
];

const CLAVES_LEVADURAS: readonly [RegExp, string][] = [
  // Las más específicas primero: «Weihenstephan Weizen» es W-68, no W-34/70
  [/\bw ?68\b|\bweihenstephan weizen|\b3068\b|\bwlp300\b/, "w-68"],
  [/\bwb ?06\b|\bhefe|\bweizen|\bweiss/, "wb-06"],
  [/\bbw ?20\b|\bwit\b|\bwitbier|\b3944\b|\bwlp400\b/, "bw-20"],
  [/\bbe ?134\b|\bsaison|\b3724\b|\bwlp565\b/, "be-134"],
  [/\bk ?97\b|\bk[oö]lsch|\bwlp029\b|\b2565\b|\baltbier|\bwlp036\b|\b1007\b/, "k-97"],
  [/\bs ?33\b/, "s-33"],
  [/\bt ?58\b/, "t-58"],
  [/\bs ?189\b/, "s-189"],
  [/\bs ?23\b/, "s-23"],
  [/\bsh ?45\b/, "sh-45"],
  [/\bus ?05\b|\bus 05|\bamerican ale\b|\b1056\b|\bwlp001\b|\bbry ?97\b/, "us-05"],
  [/\bs ?04\b|\benglish ale\b|\bwlp002\b|\b1968\b/, "s-04"],
  [/\bverdant/, "verdant-ipa"],
  [/\b34 ?70\b|\bw ?34\b|\bweihenstephan/, "w-34-70"],
  [/\bvoss|\bkveik/, "voss-kveik"],
  [/\bbe ?256\b|\babbey/, "be-256"],
];

const buscarClave = (claves: readonly [RegExp, string][], texto: string) =>
  claves.find(([re]) => re.test(texto))?.[1] ?? null;

function mapearUsoLupulo(uso: string): { uso: UsoLupulo; nota?: string } {
  const u = plano(uso);
  if (u.includes("dry")) return { uso: "dryhop" };
  if (u.includes("first")) return { uso: "fwh" };
  if (u.includes("aroma") || u.includes("whirlpool")) return { uso: "whirlpool" };
  if (u.includes("mash")) return { uso: "fwh", nota: "lúpulo de macerado: quedó como FWH (primer mosto)" };
  return { uso: "hervor" };
}

function estiloDe(estilo: NodoXml | undefined): { id: string; nombre: string } | null {
  if (!estilo) return null;
  const categoria = txt(estilo, "CATEGORY_NUMBER").replace(/^0+/, "");
  const letra = txt(estilo, "STYLE_LETTER").toUpperCase();
  const codigo = `${categoria}${letra}`;
  const nombre = plano(txt(estilo, "NAME"));
  const porCodigo = categoria && letra ? ESTILOS_BJCP.find((e) => e.codigoBjcp.toUpperCase() === codigo) : undefined;
  // El código solo vale si el nombre no lo contradice: la guía BJCP 2008 numera distinto que la 2021
  const palabras = (s: string) => new Set(plano(s).split(" ").filter((w) => w.length > 3));
  const comparten = porCodigo ? [...palabras(porCodigo.nombre)].some((w) => palabras(nombre).has(w)) : false;
  if (porCodigo && (!nombre || comparten)) return { id: porCodigo.id, nombre: porCodigo.nombre };
  const porNombre = nombre ? ESTILOS_BJCP.find((e) => plano(e.nombre) === nombre) : undefined;
  if (porNombre) return { id: porNombre.id, nombre: porNombre.nombre };
  if (porCodigo) return { id: porCodigo.id, nombre: porCodigo.nombre };
  return null;
}

const redondear = (n: number, d = 1) => Number(n.toFixed(d));

export interface ResultadoBeerXml {
  /** Recetas en bruto: hay que pasarlas por normalizar antes de guardarlas. */
  recetas: RecetaCervecera[];
  avisos: string[];
}

/**
 * Convierte un BeerXML en recetas de la app. `base` aporta tu equipo, zona, agua y planta: del
 * archivo solo se toman los ingredientes y el proceso.
 */
export function recetasDeBeerXml(xml: string, base?: RecetaCervecera, sello = Date.now()): ResultadoBeerXml {
  const raiz = leerXml(xml);
  const nodos = buscarTodos(raiz, "RECIPE");
  const avisos: string[] = [];
  const recetas = nodos.map((r, idx) => {
    const nombre = txt(r, "NAME") || `Receta importada ${idx + 1}`;
    const nota = (t: string) => avisos.push(`«${nombre}»: ${t}`);
    // Tu equipo y tu planta (del archivo solo se toman ingredientes y proceso)
    const receta = crearRecetaNueva(base, { id: `xml-${sello}-${idx}`, vacia: true, conservarEquipo: true });
    receta.nombre = nombre;
    receta.subtitulo = txt(r, "BREWER") ? `De ${txt(r, "BREWER")} (BeerXML)` : "Importada de BeerXML";
    const tipo = plano(txt(r, "TYPE"));
    if (tipo.includes("extract") && !tipo.includes("partial")) nota("es una receta de extracto: revisa la eficiencia");

    const litros = num(r, "BATCH_SIZE");
    if (litros !== null && litros > 0) receta.volumenFinalLitros = redondear(litros);
    const hervor = num(r, "BOIL_TIME");
    if (hervor !== null && hervor > 0) receta.tiempoHervorMin = Math.round(hervor);
    const eficiencia = num(r, "EFFICIENCY");
    if (eficiencia !== null && eficiencia > 0) receta.eficienciaBrewhousePct = Math.round(eficiencia);

    const estilo = estiloDe(hijo(r, "STYLE"));
    if (estilo) {
      receta.estiloId = estilo.id;
      receta.estiloNombre = estilo.nombre;
    } else {
      receta.estiloId = ID_SIN_ESTILO;
      if (txt(hijo(r, "STYLE"), "NAME")) nota(`el estilo «${txt(hijo(r, "STYLE"), "NAME")}» no está en la lista: elígelo a mano`);
    }

    // Maltas: se conserva el color y el rendimiento del archivo; del catálogo solo el precio
    receta.fermentables = hijos(r, "FERMENTABLES", "FERMENTABLE").flatMap((f, i): ItemFermentableReceta[] => {
      const nombreF = txt(f, "NAME") || `Malta ${i + 1}`;
      const kg = num(f, "AMOUNT");
      if (kg === null || kg <= 0) return [];
      const n = plano(nombreF);
      const lovibond = num(f, "COLOR") ?? 3;
      const rendimiento = num(f, "YIELD");
      const idCat = buscarClave(CLAVES_MALTAS, n);
      const cat = CATALOGO_FERMENTABLES.find((c) => c.id === idCat);
      return [
        {
          id: `ferm-${i + 1}`,
          insumoId: cat?.id ?? "",
          nombre: nombreF,
          categoria: categoriaMalta(txt(f, "TYPE"), n, lovibond),
          kg: redondear(kg, 3),
          // PPG = rendimiento × 46.2 (puntos de la sacarosa pura)
          ppg: rendimiento !== null && rendimiento > 0 ? redondear((rendimiento / 100) * 46.214, 1) : (cat?.ppg ?? 36),
          lovibond: redondear(lovibond, 1),
          // Sin ficha se deja sin precio: normalizar lo pone en 0 y lo avisa.
          costoKgCop: cat?.costoKgCop as number,
        },
      ];
    });

    // Lúpulos
    const reposos: number[] = [];
    receta.lupulos = hijos(r, "HOPS", "HOP").flatMap((h, i): ItemLupuloReceta[] => {
      const nombreH = txt(h, "NAME") || `Lúpulo ${i + 1}`;
      const kg = num(h, "AMOUNT");
      if (kg === null || kg <= 0) return [];
      const { uso, nota: notaUso } = mapearUsoLupulo(txt(h, "USE"));
      if (notaUso) nota(`${nombreH}: ${notaUso}`);
      const tiempo = num(h, "TIME") ?? 0;
      if (uso === "whirlpool" && tiempo > 0) reposos.push(tiempo);
      const idCat = buscarClave(CLAVES_LUPULOS, plano(nombreH));
      const cat = CATALOGO_LUPULOS.find((c) => c.id === idCat);
      return [
        {
          id: `lup-${i + 1}`,
          insumoId: cat?.id ?? "",
          nombre: nombreH,
          gramos: redondear(kg * 1000),
          alfaAcidos: redondear(num(h, "ALPHA") ?? cat?.alfaAcidos ?? 5),
          minutos: uso === "hervor" ? Math.round(tiempo) : uso === "whirlpool" ? Math.round(tiempo) : 0,
          uso,
          costoKgCop: cat?.costoKgCop ?? 0,
        },
      ];
    });
    if (reposos.length > 0) receta.minutosWhirlpool = Math.round(Math.max(...reposos));

    // Levadura: solo si está en el catálogo; si no, se anota cuál era
    const levaduras = hijos(r, "YEASTS", "YEAST");
    if (levaduras.length > 0) {
      const y = levaduras[0];
      const descripcion = [txt(y, "LABORATORY"), txt(y, "NAME"), txt(y, "PRODUCT_ID")].filter(Boolean).join(" ");
      const id = buscarClave(CLAVES_LEVADURAS, plano(descripcion));
      if (id && CATALOGO_LEVADURAS.some((l) => l.id === id)) {
        receta.levaduraId = id;
      } else {
        const lager = plano(txt(y, "TYPE")).includes("lager");
        receta.levaduraId = lager ? "w-34-70" : "us-05";
        const at = num(y, "ATTENUATION");
        nota(
          `la levadura «${descripcion}»${at ? ` (${Math.round(at)} % de atenuación)` : ""} no está en el catálogo: quedó la ${lager ? "W-34/70" : "US-05"}`
        );
        receta.notasCervecero = `Levadura original: ${descripcion}${at ? ` · ${Math.round(at)} %` : ""}.\n${receta.notasCervecero}`.trim();
      }
    }

    // Macerado: la temperatura del escalón de sacarificación y los minutos (sin el mashout)
    const pasos = hijos(hijo(r, "MASH"), "MASH_STEPS", "MASH_STEP");
    const sacarificacion = pasos.filter((p) => {
      const t = num(p, "STEP_TEMP");
      return t !== null && t >= 60 && t <= 72;
    });
    if (sacarificacion.length > 0) {
      receta.tempMaceracionObjetivoC = redondear(num(sacarificacion[0], "STEP_TEMP") ?? 66);
      const minutos = pasos
        .filter((p) => (num(p, "STEP_TEMP") ?? 0) < 75)
        .reduce((s, p) => s + (num(p, "STEP_TIME") ?? 0), 0);
      if (minutos > 0) receta.minutosMacerado = Math.round(minutos);
      if (sacarificacion.length > 1) nota("el macerado tiene varios escalones: la app usa el primero de sacarificación");
    }

    // Otras adiciones: las del hervor van al cronómetro; las demás, a las notas
    const adiciones: AdicionHervor[] = [];
    const otras: string[] = [];
    hijos(r, "MISCS", "MISC").forEach((m, i) => {
      const nombreM = txt(m, "NAME");
      if (!nombreM) return;
      const cantidad = num(m, "AMOUNT") ?? 0;
      const esPeso = plano(txt(m, "AMOUNT_IS_WEIGHT")) === "true";
      const mostrado = plano(txt(m, "DISPLAY_AMOUNT"));
      const porUnidades = /\b(items?|tablets?|tabletas?|unidad(es)?|pcs?|each)\b/.exec(mostrado);
      const enUnidades = porUnidades ? Number.parseFloat(mostrado) : NaN;
      const usoM = plano(txt(m, "USE"));
      const tiempo = num(m, "TIME") ?? 0;
      if (usoM === "boil") {
        adiciones.push({
          id: `adic-${i + 1}`,
          nombre: nombreM,
          cantidad: Number.isFinite(enUnidades) ? enUnidades : redondear(cantidad * 1000),
          unidad: Number.isFinite(enUnidades) ? "unidad" : esPeso ? "g" : "ml",
          minutos: Math.max(0, Math.min(receta.tiempoHervorMin, Math.round(tiempo))),
        });
      } else {
        const cuanto = Number.isFinite(enUnidades)
          ? `${enUnidades} u.`
          : cantidad > 0
            ? `${redondear(cantidad * 1000)} ${esPeso ? "g" : "ml"}`
            : "";
        otras.push(`${nombreM}${cuanto ? ` (${cuanto})` : ""}${usoM ? ` · ${txt(m, "USE")}` : ""}`);
      }
    });
    if (adiciones.length > 0) receta.adicionesHervor = adiciones;
    if (otras.length > 0) {
      receta.notasCervecero = `${receta.notasCervecero}\nOtras adiciones del archivo: ${otras.join("; ")}.`.trim();
    }

    const notas = [txt(r, "NOTES"), txt(r, "TASTE_NOTES")].filter(Boolean).join("\n");
    if (notas) receta.notasCervecero = `${receta.notasCervecero}\n${notas}`.trim();
    if (hijo(r, "WATERS")?.hijos.length) nota("traía un perfil de agua: no se usó, quedó el tuyo (elígelo en Pro → Agua)");
    if (receta.fermentables.length === 0) nota("no trae maltas legibles");
    return receta;
  });
  return { recetas, avisos };
}
