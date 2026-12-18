/**
 * Consejos para que la receta quede dentro del estilo elegido.
 *
 * Para cada número fuera de rango (OG, IBU, color, FG) busca cuánto mover UNA perilla concreta de
 * la receta para llegar al mínimo o al máximo del estilo, y lo deja listo para aplicar con un toque:
 * - OG: kilos de la malta base (la de más kilos).
 * - IBU: gramos del lúpulo de amargor (el de hervor más largo); si no hay, propone uno a 60 min.
 * - Color: kilos de la malta más oscura; si no hay ninguna especial, propone una.
 * - FG: temperatura de macerado (≈1 punto de atenuación por °C, igual que el motor) o una levadura
 *   que atenúe más o menos.
 * - Macerado: rango sugerido por la sequedad del estilo (atenuación aparente de sus rangos).
 *
 * Todo se calcula con el motor de referencia en TypeScript (`calcularTodoEnTs`), así lo que dice el
 * consejo es exactamente lo que se verá al aplicarlo. Los rangos del macerado son una guía práctica,
 * no un dato del BJCP.
 */
import { calcularTodoEnTs } from "./calculos";
import { CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS, CATALOGO_LUPULOS, levaduraEfectivaDe } from "./catalogo-insumos";
import { itemLupulo, itemMalta } from "./receta-nueva";
import {
  ID_LEVADURA_PROPIA,
  type EstiloBjcpReferencia,
  type ItemFermentableReceta,
  type ItemLupuloReceta,
  type RecetaCervecera,
} from "./types";

export interface AccionConsejo {
  etiqueta: string;
  cambios: Partial<RecetaCervecera>;
}

export interface ConsejoEstilo {
  id: "inicio" | "og" | "ibu" | "srm" | "fg" | "abv" | "macerado" | "levadura";
  titulo: string;
  texto: string;
  acciones: AccionConsejo[];
}

type Metricas = ReturnType<typeof calcularTodoEnTs>["metricas"];

/** Límites del modelo de atenuación por macerado (calculos.ts: ±4 puntos alrededor de 66 °C). */
const MACERADO_MIN_C = 62;
const MACERADO_MAX_C = 70;

const f3 = (x: number) => x.toFixed(3);
const f1 = (x: number) => x.toFixed(1);
const entre = (x: number, a: number, b: number) => x >= a - 1e-9 && x <= b + 1e-9;

/**
 * Rango de macerado sugerido por la sequedad del estilo: atenuación aparente con el centro de
 * sus rangos de OG y FG. Muy seco (Brut, Saison, Tripel) → 63–65 °C; con cuerpo (Sweet Stout,
 * Wee Heavy) → 67–69 °C. null si el estilo no fija números.
 */
export function maceradoDelEstilo(e: EstiloBjcpReferencia): [number, number] | null {
  if (e.sinRangos) return null;
  const og = (e.ogMin + e.ogMax) / 2;
  const fg = (e.fgMin + e.fgMax) / 2;
  if (og <= 1) return null;
  const aa = (og - fg) / (og - 1);
  let rango: [number, number] =
    aa >= 0.84 ? [63, 65] : aa >= 0.8 ? [64, 66] : aa >= 0.75 ? [65, 67] : aa >= 0.7 ? [66, 68] : [67, 69];
  // Hazys, avena y stouts dulces se maceran más altos por la sensación en boca, no por la FG
  if (/hazy|juicy|oatmeal|sweet stout|milk/i.test(e.nombre)) rango = [Math.min(67, rango[0] + 1), Math.min(69, rango[1] + 1)];
  return rango;
}

/** Valor de `v` en [0, vMax] donde f(v) = objetivo (f monótona). Secante y, si no, bisección. */
function resolver(f: (v: number) => number, objetivo: number, vMax: number): number | null {
  let lo = 0;
  let hi = vMax;
  let flo = f(lo);
  let fhi = f(hi);
  const crece = fhi >= flo;
  const fuera = crece ? objetivo < flo || objetivo > fhi : objetivo > flo || objetivo < fhi;
  if (fuera) return null;
  for (let i = 0; i < 40; i++) {
    // Secante entre los extremos (los números son casi lineales en la perilla)
    let v = fhi !== flo ? lo + ((objetivo - flo) * (hi - lo)) / (fhi - flo) : (lo + hi) / 2;
    if (!(v > lo && v < hi)) v = (lo + hi) / 2;
    const fv = f(v);
    if (Math.abs(fv - objetivo) < 1e-6 || hi - lo < 1e-6) return v;
    if ((fv < objetivo) === crece) {
      lo = v;
      flo = fv;
    } else {
      hi = v;
      fhi = fv;
    }
  }
  return (lo + hi) / 2;
}

/** Redondea al paso práctico y, si el redondeo deja el número fuera, da pasos hasta entrar. */
function redondearDentro(
  v: number,
  paso: number,
  medir: (v: number) => number,
  min: number,
  max: number,
  vMax: number
): number | null {
  let r = Math.max(0, Math.round(v / paso) * paso);
  for (let i = 0; i < 30; i++) {
    const m = medir(r);
    if (entre(m, min, max)) return Number(r.toFixed(3));
    // Hacia dónde mover: si quedó corto, subir la perilla si eso sube el número
    const arriba = medir(Math.min(vMax, r + paso)) > m;
    const subir = m < min ? arriba : !arriba;
    r = Math.max(0, r + (subir ? paso : -paso));
  }
  return null;
}

const pasoKg = (kg: number) => (kg < 5 ? 0.05 : kg < 50 ? 0.1 : 0.5);
const pasoG = (g: number) => (g < 100 ? 1 : g < 1000 ? 5 : 10);

function textoKg(kg: number): string {
  return kg < 1 ? `${Math.round(kg * 1000)} g` : `${Number(kg.toFixed(2))} kg`;
}

/** Malta base de la receta: la de más kilos entre las base (o la de más kilos si no hay base). */
function maltaBase(r: RecetaCervecera): ItemFermentableReceta | null {
  const base = r.fermentables.filter((f) => f.categoria === "base" && f.kg > 0);
  const lista = base.length > 0 ? base : r.fermentables.filter((f) => f.kg > 0);
  return lista.reduce<ItemFermentableReceta | null>((m, f) => (m === null || f.kg > m.kg ? f : m), null);
}

/** Lúpulo de amargor: el de hervor (o FWH) con más minutos; a igual tiempo, el de más gramos. */
function lupuloAmargor(r: RecetaCervecera): ItemLupuloReceta | null {
  return r.lupulos
    .filter((l) => (l.uso === "hervor" || l.uso === "fwh") && l.gramos > 0)
    .reduce<ItemLupuloReceta | null>(
      (m, l) => (m === null || l.minutos > m.minutos || (l.minutos === m.minutos && l.gramos > m.gramos) ? l : m),
      null
    );
}

const conFermentable = (r: RecetaCervecera, id: string, kg: number): RecetaCervecera => ({
  ...r,
  fermentables: r.fermentables.map((f) => (f.id === id ? { ...f, kg } : f)),
});
const conLupulo = (r: RecetaCervecera, id: string, gramos: number): RecetaCervecera => ({
  ...r,
  lupulos: r.lupulos.map((l) => (l.id === id ? { ...l, gramos } : l)),
});

/** Malta base que pega con el estilo: Pilsner para lagers claras, Pale Ale para el resto. */
function maltaBaseSugerida(e: EstiloBjcpReferencia): string {
  // Pilsner en lagers claras y en todo estilo muy claro (Brut, Witbier, Gose…): con Pale Ale se oscurecen
  return e.perfilAguaObjetivoId === "lager-pils" || e.srmMax <= 5 ? "pilsner-alemana" : "pale-ale-2row";
}

/** ¿Estilo de lager? (para proponer levadura lager). */
function esEstiloLager(e: EstiloBjcpReferencia): boolean {
  return /lager|pils|bock|helles|märzen|festbier|dunkel|schwarzbier|rauchbier|leichtbier|exportbier|kellerbier/i.test(e.nombre) &&
    !/\bipa\b|india pale ale/i.test(e.nombre);
}

/** Cambia la malta base por otra del catálogo con los mismos kilos. */
function cambiarMalta(r: RecetaCervecera, id: string, insumoId: string): RecetaCervecera {
  const i = CATALOGO_FERMENTABLES.find((f) => f.id === insumoId);
  if (!i) return r;
  return {
    ...r,
    fermentables: r.fermentables.map((f) =>
      f.id === id ? { ...f, insumoId: i.id, nombre: i.nombre, categoria: i.categoria, ppg: i.ppg, lovibond: i.lovibond, costoKgCop: i.costoKgCop } : f
    ),
  };
}

/** Malta para dar color según cuán oscuro es el estilo. */
function maltaDeColor(e: EstiloBjcpReferencia): string {
  const srm = (e.srmMin + e.srmMax) / 2;
  const n = e.nombre.toLowerCase();
  if (srm < 15) return "caramelo-60";
  if (/black ipa|schwarzbier|dunkel/.test(n)) return "carafa-special-iii";
  if (srm < 30) return "chocolate-malt";
  return "cebada-tostada";
}

let contadorIds = 0;
const nuevoId = (prefijo: string) => `${prefijo}-consejo-${Date.now()}-${++contadorIds}`;

/** Las dos metas de un número fuera de rango: el borde más cercano y el otro borde (el rango completo). */
/**
 * Las dos metas de un número fuera de rango: cerca del borde más próximo y cerca del otro borde.
 * Un 10 % hacia adentro del rango: apuntar justo al borde hacía que el cambio siguiente (p. ej. más
 * malta oscura, que baja el IBU) lo volviera a sacar.
 */
function metas(valor: number, min: number, max: number): { etiqueta: string; meta: number }[] {
  const margen = (max - min) * 0.1;
  const bajo = { etiqueta: "cerca del mínimo", meta: min + margen };
  const alto = { etiqueta: "cerca del máximo", meta: max - margen };
  return valor < min ? [bajo, alto] : [alto, bajo];
}

export function consejosDeEstilo(receta: RecetaCervecera, estilo: EstiloBjcpReferencia): ConsejoEstilo[] {
  if (estilo.sinRangos) return [];
  const consejos: ConsejoEstilo[] = [];
  const medirTodo = (r: RecetaCervecera): Metricas => calcularTodoEnTs(r).metricas;
  const m = medirTodo(receta);
  const litros = receta.volumenFinalLitros;

  // ── Receta vacía: cuánta malta base para el centro del estilo ──
  if (!receta.fermentables.some((f) => f.kg > 0)) {
    const insumo = maltaBaseSugerida(estilo);
    const catalogo = CATALOGO_FERMENTABLES.find((f) => f.id === insumo) ?? CATALOGO_FERMENTABLES[0];
    const ogCentro = (estilo.ogMin + estilo.ogMax) / 2;
    const id = nuevoId("ferm");
    const prueba = (kg: number) => medirTodo({ ...receta, fermentables: [itemMalta(catalogo.id, kg, id)] }).og;
    const kg = resolver(prueba, ogCentro, Math.max(5, litros));
    if (kg !== null) {
      const kgR = Math.max(pasoKg(kg), Math.round(kg / pasoKg(kg)) * pasoKg(kg));
      consejos.push({
        id: "inicio",
        titulo: "Empieza por la malta base",
        texto: `Para una ${estilo.nombre} de ${litros} L con densidad ${f3(ogCentro)} (el centro del estilo) necesitas unos ${textoKg(kgR)} de ${catalogo.nombre}. Luego suma maltas especiales, lúpulos y levadura.`,
        acciones: [
          {
            etiqueta: `Agregar ${textoKg(kgR)} de ${catalogo.nombre.split(" (")[0]}`,
            cambios: { fermentables: [itemMalta(catalogo.id, Number(kgR.toFixed(3)), id)] },
          },
        ],
      });
    }
    return consejos;
  }

  // ── OG: kilos de la malta base ──
  const ogFuera = !entre(m.og, estilo.ogMin, estilo.ogMax);
  if (ogFuera) {
    const base = maltaBase(receta);
    if (base) {
      const medir = (kg: number) => medirTodo(conFermentable(receta, base.id, kg)).og;
      const vMax = Math.max(base.kg * 4, litros * 0.5);
      const acciones: AccionConsejo[] = [];
      for (const { etiqueta, meta } of metas(m.og, estilo.ogMin, estilo.ogMax)) {
        const kg = resolver(medir, meta, vMax);
        if (kg === null) continue;
        const kgR = redondearDentro(kg, pasoKg(kg), medir, estilo.ogMin, estilo.ogMax, vMax);
        if (kgR === null || kgR <= 0) continue;
        acciones.push({
          etiqueta: `${base.nombre.split(" (")[0]}: ${textoKg(kgR)} (OG ${f3(medir(kgR))}, ${etiqueta})`,
          cambios: { fermentables: conFermentable(receta, base.id, kgR).fermentables },
        });
      }
      consejos.push({
        id: "og",
        titulo: m.og < estilo.ogMin ? "Densidad baja para el estilo" : "Densidad alta para el estilo",
        texto: `La OG da ${f3(m.og)} y una ${estilo.nombre} va de ${f3(estilo.ogMin)} a ${f3(estilo.ogMax)}. ${
          m.og < estilo.ogMin ? "Sube" : "Baja"
        } la malta base (hoy ${textoKg(base.kg)} de ${base.nombre.split(" (")[0]}). Cambia también el alcohol y un poco el IBU: revísalos después.`,
        acciones,
      });
    }
  }

  // Todos los lúpulos que dan amargor (menos el dry hop) en la misma proporción
  const accionesEscalarLupulos = (): AccionConsejo[] => {
    const escalados = (f: number): RecetaCervecera => ({
      ...receta,
      lupulos: receta.lupulos.map((l) => (l.uso === "dryhop" ? l : { ...l, gramos: Math.round(l.gramos * f) })),
    });
    const medir = (f: number) => medirTodo(escalados(f)).ibuRealAltura;
    const salida: AccionConsejo[] = [];
    for (const { etiqueta, meta } of metas(m.ibuRealAltura, estilo.ibuMin, estilo.ibuMax).slice(0, 1)) {
      const f = resolver(medir, meta, 4);
      if (f === null || f <= 0) continue;
      const fR = redondearDentro(f, 0.01, medir, estilo.ibuMin, estilo.ibuMax, 4);
      if (fR === null || fR <= 0) continue;
      salida.push({
        etiqueta: `Todos los lúpulos de hervor y whirlpool al ${Math.round(fR * 100)} % (${Math.round(medir(fR))} IBU, ${etiqueta})`,
        cambios: { lupulos: escalados(fR).lupulos },
      });
    }
    return salida;
  };

  // ── IBU: gramos del lúpulo de amargor ──
  if (!entre(m.ibuRealAltura, estilo.ibuMin, estilo.ibuMax)) {
    const amargor = lupuloAmargor(receta);
    const acciones: AccionConsejo[] = [];
    let texto: string;
    if (amargor) {
      const medir = (g: number) => medirTodo(conLupulo(receta, amargor.id, g)).ibuRealAltura;
      const vMax = Math.max(amargor.gramos * 6, litros * 10);
      for (const { etiqueta, meta } of metas(m.ibuRealAltura, estilo.ibuMin, estilo.ibuMax)) {
        const g = resolver(medir, meta, vMax);
        if (g === null) continue;
        const gR = redondearDentro(g, pasoG(g), medir, estilo.ibuMin, estilo.ibuMax, vMax);
        if (gR === null) continue;
        acciones.push({
          etiqueta: `${amargor.nombre.split(" (")[0]} a ${amargor.minutos} min: ${Math.round(gR)} g (${Math.round(medir(gR))} IBU, ${etiqueta})`,
          cambios: { lupulos: conLupulo(receta, amargor.id, Math.round(gR)).lupulos },
        });
      }
      const bajar = m.ibuRealAltura > estilo.ibuMax;
      texto = `Da ${Math.round(m.ibuRealAltura)} IBU y una ${estilo.nombre} va de ${estilo.ibuMin} a ${estilo.ibuMax}. ${
        bajar ? "Baja" : "Sube"
      } el lúpulo de amargor (${amargor.nombre.split(" (")[0]}, ${amargor.gramos} g a ${amargor.minutos} min): es el que más pesa en el IBU.`;
      if (bajar && acciones.length === 0) {
        texto += " Aun sin ese lúpulo sigue alto: hay que bajar también los de whirlpool y los del final del hervor.";
        acciones.push(...accionesEscalarLupulos());
      }
      if (!bajar && acciones.length === 0) acciones.push(...accionesEscalarLupulos());
    } else {
      // Sin lúpulo de amargor: uno a 60 min con alfa alto (Magnum)
      const insumo = CATALOGO_LUPULOS.find((l) => l.id === "magnum") ?? CATALOGO_LUPULOS[0];
      const id = nuevoId("lup");
      const conNuevo = (g: number): RecetaCervecera => ({
        ...receta,
        lupulos: [...receta.lupulos, itemLupulo(insumo.id, g, Math.min(60, receta.tiempoHervorMin), id)],
      });
      const medir = (g: number) => medirTodo(conNuevo(g)).ibuRealAltura;
      const vMax = litros * 10;
      if (m.ibuRealAltura < estilo.ibuMin) {
        for (const { etiqueta, meta } of metas(m.ibuRealAltura, estilo.ibuMin, estilo.ibuMax)) {
          const g = resolver(medir, meta, vMax);
          if (g === null) continue;
          const gR = redondearDentro(g, pasoG(g), medir, estilo.ibuMin, estilo.ibuMax, vMax);
          if (gR === null || gR <= 0) continue;
          acciones.push({
            etiqueta: `Agregar ${Math.round(gR)} g de ${insumo.nombre.split(" (")[0]} a ${Math.min(60, receta.tiempoHervorMin)} min (${Math.round(medir(gR))} IBU, ${etiqueta})`,
            cambios: { lupulos: conNuevo(Math.round(gR)).lupulos },
          });
        }
      }
      if (m.ibuRealAltura > estilo.ibuMax) acciones.push(...accionesEscalarLupulos());
      texto = `Da ${Math.round(m.ibuRealAltura)} IBU y una ${estilo.nombre} va de ${estilo.ibuMin} a ${estilo.ibuMax}. ${
        m.ibuRealAltura < estilo.ibuMin
          ? "No hay lúpulo de amargor (hervor largo): agrega uno al inicio del hervor."
          : "Baja los lúpulos de whirlpool y del final del hervor (todos en la misma proporción)."
      }`;
    }
    consejos.push({
      id: "ibu",
      titulo: m.ibuRealAltura < estilo.ibuMin ? "Le falta amargor" : "Se pasa de amargor",
      texto,
      acciones,
    });
  }

  // ── Color: kilos de la malta más oscura (o una nueva) ──
  if (!entre(m.srm, estilo.srmMin, estilo.srmMax)) {
    const especiales = receta.fermentables.filter((f) => f.categoria !== "base" && f.categoria !== "azucar" && f.kg > 0);
    const oscura = especiales.reduce<ItemFermentableReceta | null>((a, f) => (a === null || f.lovibond > a.lovibond ? f : a), null);
    const acciones: AccionConsejo[] = [];
    let texto = `El color da ${f1(m.srm)} SRM y una ${estilo.nombre} va de ${estilo.srmMin} a ${estilo.srmMax}.`;
    const subir = m.srm < estilo.srmMin;
    const totalKg = receta.fermentables.reduce((s, f) => s + f.kg, 0);
    const agregarMaltaDeColor = () => {
      const insumo = CATALOGO_FERMENTABLES.find((f) => f.id === maltaDeColor(estilo)) ?? CATALOGO_FERMENTABLES[0];
      const id = nuevoId("ferm");
      const conNueva = (kg: number): RecetaCervecera => ({
        ...receta,
        fermentables: [...receta.fermentables, itemMalta(insumo.id, kg, id)],
      });
      const medir = (kg: number) => medirTodo(conNueva(kg)).srm;
      const vMax = Math.max(1, totalKg * 0.3);
      for (const { etiqueta, meta } of metas(m.srm, estilo.srmMin, estilo.srmMax)) {
        const kg = resolver(medir, meta, vMax);
        if (kg === null) continue;
        const kgR = redondearDentro(kg, kg < 1 ? 0.01 : pasoKg(kg), medir, estilo.srmMin, estilo.srmMax, vMax);
        if (kgR === null || kgR <= 0) continue;
        acciones.push({
          etiqueta: `Agregar ${textoKg(kgR)} de ${insumo.nombre.split(" (")[0]} (${f1(medir(kgR))} SRM, ${etiqueta})`,
          cambios: { fermentables: conNueva(kgR).fermentables },
        });
      }
      return insumo.nombre.split(" (")[0];
    };
    // Muy oscura sin perilla que alcance: la base pasa a Pilsner (mismos kilos)
    const ofrecerPilsner = (desde: RecetaCervecera, detalle: string) => {
      const pils = CATALOGO_FERMENTABLES.find((f) => f.id === "pilsner-alemana");
      const bases = desde.fermentables.filter((f) => f.categoria === "base" && f.insumoId !== "pilsner-alemana" && pils && f.lovibond > pils.lovibond);
      if (bases.length === 0) return;
      const cambiada = bases.reduce((r, f) => cambiarMalta(r, f.id, "pilsner-alemana"), desde);
      const srm = medirTodo(cambiada).srm;
      if (srm >= m.srm - 0.05) return;
      acciones.push({
        etiqueta: `Malta base → Pilsner Alemana${detalle ? ` ${detalle}` : ""} (${f1(srm)} SRM)`,
        cambios: { fermentables: cambiada.fermentables },
      });
    };
    if (oscura && (subir ? oscura.lovibond >= 20 : true)) {
      const medir = (kg: number) => medirTodo(conFermentable(receta, oscura.id, kg)).srm;
      const vMax = Math.max(oscura.kg * 6, totalKg * 0.3);
      for (const { etiqueta, meta } of metas(m.srm, estilo.srmMin, estilo.srmMax)) {
        const kg = resolver(medir, meta, vMax);
        if (kg === null) continue;
        const paso = kg < 1 ? 0.01 : pasoKg(kg);
        const kgR = redondearDentro(kg, paso, medir, estilo.srmMin, estilo.srmMax, vMax);
        if (kgR === null) continue;
        acciones.push({
          etiqueta: `${oscura.nombre.split(" (")[0]}: ${textoKg(kgR)} (${f1(medir(kgR))} SRM, ${etiqueta})`,
          cambios: { fermentables: conFermentable(receta, oscura.id, kgR).fermentables },
        });
      }
      texto += ` ${subir ? "Sube" : "Baja"} la ${oscura.nombre.split(" (")[0]} (hoy ${textoKg(oscura.kg)}).`;
      if (subir && acciones.length === 0) {
        texto += ` Con esa malta no alcanza: agrega ${agregarMaltaDeColor()}.`;
      }
      if (!subir && acciones.length === 0) {
        texto += " Aun sin ella sigue oscura: cambia la malta base por una más clara (Pilsner).";
        ofrecerPilsner(conFermentable(receta, oscura.id, 0), `y sin ${oscura.nombre.split(" (")[0]}`);
      }
    } else if (subir) {
      texto += ` Agrega un poco de ${agregarMaltaDeColor()}.`;
    } else {
      texto += " Cambia la malta base por una más clara (Pilsner).";
      ofrecerPilsner(receta, "");
    }
    consejos.push({ id: "srm", titulo: subir ? "Le falta color" : "Muy oscura para el estilo", texto, acciones });
  }

  // ── FG: temperatura de macerado o levadura (solo con la OG ya en rango) ──
  const rangoMacerado = maceradoDelEstilo(estilo);
  const levadura = levaduraEfectivaDe(receta);
  // Familias: lager (fría), kveik (muy caliente) o ale
  const familia = (l: typeof levadura) =>
    l.id === ID_LEVADURA_PROPIA && receta.levaduraPropia
      ? receta.levaduraPropia.familia
      : l.tempMaxC <= 18
        ? "lager"
        : l.tempMinC >= 25
          ? "kveik"
          : "ale";
  const lagerSinLevaduraLager = esEstiloLager(estilo) && familia(levadura) !== "lager";
  const fgCon = (cambios: Partial<RecetaCervecera>) => medirTodo({ ...receta, ...cambios }).fg;
  let fgDioMacerado = false;
  const fgFuera = !ogFuera && !entre(m.fg, estilo.fgMin, estilo.fgMax);
  // En una lager con levadura de ale, primero cambiar la levadura: la FG cambia con ella
  if (fgFuera && !lagerSinLevaduraLager) {
    const acciones: AccionConsejo[] = [];
    const alta = m.fg > estilo.fgMax;
    const [rMin, rMax] = rangoMacerado ?? [MACERADO_MIN_C, MACERADO_MAX_C];
    const candidatas: number[] = [];
    for (let t = MACERADO_MIN_C; t <= MACERADO_MAX_C + 1e-9; t += 0.5) candidatas.push(t);
    const cerca = (t: number) => Math.abs(t - receta.tempMaceracionObjetivoC);
    const elegir = (lista: number[]) =>
      lista
        .filter((t) => entre(fgCon({ tempMaceracionObjetivoC: t }), estilo.fgMin, estilo.fgMax))
        .sort((a, b) => cerca(a) - cerca(b))[0];
    const accionMacerado = (t: number, nota = "") => ({
      etiqueta: `Macerar a ${t} °C (FG ${f3(fgCon({ tempMaceracionObjetivoC: t }))}${nota})`,
      cambios: { tempMaceracionObjetivoC: t },
    });
    // 1) Macerado dentro de la guía del estilo
    const tEstilo = elegir(candidatas.filter((t) => t >= rMin && t <= rMax));
    if (tEstilo !== undefined) {
      fgDioMacerado = true;
      acciones.push(accionMacerado(tEstilo));
    }
    // 2) Otra levadura (misma familia; en un estilo lager, también las lager)
    const nombreLev = (l: typeof levadura) => l.nombre.split(" ·")[0];
    const deEstilo = (l: typeof levadura) =>
      esEstiloLager(estilo) ? familia(l) === "lager" : familia(l) === familia(levadura);
    const opciones = CATALOGO_LEVADURAS.filter((l) => l.id !== levadura.id && deEstilo(l))
      .map((l) => ({ l, fg: fgCon({ levaduraId: l.id }) }))
      .filter((x) => entre(x.fg, estilo.fgMin, estilo.fgMax))
      .sort((a, b) => {
        // En una lager primero la lager; después la de atenuación más parecida
        const la = lagerSinLevaduraLager ? (familia(a.l) === "lager" ? 0 : 1) - (familia(b.l) === "lager" ? 0 : 1) : 0;
        return la || Math.abs(a.l.atenuacionPct - levadura.atenuacionPct) - Math.abs(b.l.atenuacionPct - levadura.atenuacionPct);
      });
    if (opciones[0]) {
      acciones.push({
        etiqueta: `Usar ${nombreLev(opciones[0].l)} (atenúa ${opciones[0].l.atenuacionPct} %: FG ${f3(opciones[0].fg)})`,
        cambios: { levaduraId: opciones[0].l.id },
      });
    }
    // 3) Solo si nada de lo anterior sirve: macerado fuera de la guía
    if (acciones.length === 0) {
      const tModelo = elegir(candidatas);
      if (tModelo !== undefined) {
        fgDioMacerado = true;
        acciones.push(accionMacerado(tModelo, ", fuera de la guía del estilo"));
      }
    }
    // 4) Nada lo logra: lo que más se acerca
    let extra = "";
    if (acciones.length === 0) {
      const centro = (estilo.fgMin + estilo.fgMax) / 2;
      const tExtremo = alta ? MACERADO_MIN_C : MACERADO_MAX_C;
      const pruebas = [
        { cambios: { tempMaceracionObjetivoC: tExtremo } as Partial<RecetaCervecera>, etiqueta: `Macerar a ${tExtremo} °C` },
        ...CATALOGO_LEVADURAS.filter((l) => l.id !== levadura.id && deEstilo(l)).map((l) => ({
          cambios: { levaduraId: l.id } as Partial<RecetaCervecera>,
          etiqueta: `Usar ${nombreLev(l)}`,
        })),
      ]
        .map((x) => ({ ...x, fg: fgCon(x.cambios) }))
        .filter((x) => Math.abs(x.fg - centro) < Math.abs(m.fg - centro) - 1e-9)
        .sort((a, b) => Math.abs(a.fg - centro) - Math.abs(b.fg - centro));
      if (pruebas[0]) {
        acciones.push({ etiqueta: `${pruebas[0].etiqueta} (FG ${f3(pruebas[0].fg)}, lo más cerca posible)`, cambios: pruebas[0].cambios });
      }
      if (!alta) {
        extra = " Con las levaduras del catálogo no alcanza: este estilo pide una levadura que atenúe poco (o decocción, en las lagers checas).";
      } else {
        const n = `${estilo.categoria} ${estilo.nombre}`;
        extra = /brut/i.test(estilo.nombre)
          ? " Para terminar tan seca hace falta enzima (glucoamilasa) en el fermentador: la calculadora no la modela."
          : /^(23|28) |sour|lambic|gueuze|brett/i.test(n)
            ? " En este estilo la sequedad la dan Brett y bacterias en meses de maduración: la calculadora no lo modela."
            : " Con las levaduras del catálogo no alcanza: suma un poco de azúcar de olla o usa una levadura más atenuante.";
      }
    }
    consejos.push({
      id: "fg",
      titulo: alta ? "Le queda mucho azúcar (FG alta)" : "Queda demasiado seca (FG baja)",
      texto: `La FG da ${f3(m.fg)} y una ${estilo.nombre} termina entre ${f3(estilo.fgMin)} y ${f3(estilo.fgMax)}. ${
        alta
          ? "Macera más frío (más azúcares fermentables) o usa una levadura que atenúe más."
          : "Macera más caliente (deja más cuerpo) o usa una levadura que atenúe menos."
      } Hoy: ${receta.tempMaceracionObjetivoC} °C y ${levadura.nombre.split(" ·")[0]} (${levadura.atenuacionPct} %).${extra}`,
      acciones,
    });
  }

  // ── Alcohol fuera con OG y FG dentro (las esquinas del rango no siempre cuadran): malta base ──
  if (!ogFuera && !fgFuera && !lagerSinLevaduraLager && !entre(m.abv, estilo.abvMin, estilo.abvMax)) {
    const acciones: AccionConsejo[] = [];
    const base = maltaBase(receta);
    if (base) {
      const medirAbv = (kg: number) => medirTodo(conFermentable(receta, base.id, kg)).abv;
      const vMax = Math.max(base.kg * 4, litros * 0.5);
      for (const { etiqueta, meta } of metas(m.abv, estilo.abvMin, estilo.abvMax)) {
        const kg = resolver(medirAbv, meta, vMax);
        if (kg === null) continue;
        const kgR = redondearDentro(kg, pasoKg(kg), medirAbv, estilo.abvMin, estilo.abvMax, vMax);
        if (kgR === null || kgR <= 0) continue;
        const r = medirTodo(conFermentable(receta, base.id, kgR));
        // Solo si la OG y la FG siguen dentro
        if (!entre(r.og, estilo.ogMin, estilo.ogMax) || !entre(r.fg, estilo.fgMin, estilo.fgMax)) continue;
        acciones.push({
          etiqueta: `${base.nombre.split(" (")[0]}: ${textoKg(kgR)} (${f1(r.abv)} %, OG ${f3(r.og)}, ${etiqueta})`,
          cambios: { fermentables: conFermentable(receta, base.id, kgR).fermentables },
        });
      }
    }
    // También con el macerado (más caliente = más FG = menos alcohol) sin sacar la OG ni la FG
    const enRangoTodo = (r: Metricas) =>
      entre(r.abv, estilo.abvMin, estilo.abvMax) && entre(r.fg, estilo.fgMin, estilo.fgMax) && entre(r.og, estilo.ogMin, estilo.ogMax);
    const temps: number[] = [];
    for (let t = MACERADO_MIN_C; t <= MACERADO_MAX_C + 1e-9; t += 0.5) temps.push(t);
    // Primero dentro de la guía de macerado del estilo, si se puede
    const [gMin, gMax] = rangoMacerado ?? [MACERADO_MIN_C, MACERADO_MAX_C];
    const fueraGuia = (t: number) => (t < gMin || t > gMax ? 1 : 0);
    const tAbv = temps
      .filter((t) => enRangoTodo(medirTodo({ ...receta, tempMaceracionObjetivoC: t })))
      .sort((a, b) => fueraGuia(a) - fueraGuia(b) || Math.abs(a - receta.tempMaceracionObjetivoC) - Math.abs(b - receta.tempMaceracionObjetivoC))[0];
    if (tAbv !== undefined) {
      const r = medirTodo({ ...receta, tempMaceracionObjetivoC: tAbv });
      acciones.push({ etiqueta: `Macerar a ${tAbv} °C (${f1(r.abv)} %, FG ${f3(r.fg)})`, cambios: { tempMaceracionObjetivoC: tAbv } });
    }
    // Malta base y macerado a la vez: baja la OG hacia el centro y sube el macerado
    if (acciones.length === 0 && base) {
      const ogCentro = (estilo.ogMin + estilo.ogMax) / 2;
      const medirOg = (kg: number) => medirTodo(conFermentable(receta, base.id, kg)).og;
      const kg = resolver(medirOg, ogCentro, Math.max(base.kg * 4, litros * 0.5));
      if (kg !== null) {
        const kgR = Math.round(kg / pasoKg(kg)) * pasoKg(kg);
        const conKg = conFermentable(receta, base.id, kgR);
        const t2 = temps
          .filter((t) => enRangoTodo(medirTodo({ ...conKg, tempMaceracionObjetivoC: t })))
          .sort((a, b) => Math.abs(a - receta.tempMaceracionObjetivoC) - Math.abs(b - receta.tempMaceracionObjetivoC))[0];
        if (t2 !== undefined) {
          const r = medirTodo({ ...conKg, tempMaceracionObjetivoC: t2 });
          acciones.push({
            etiqueta: `${base.nombre.split(" (")[0]}: ${textoKg(kgR)} y macerar a ${t2} °C (${f1(r.abv)} %)`,
            cambios: { fermentables: conKg.fermentables, tempMaceracionObjetivoC: t2 },
          });
        }
      }
    }
    consejos.push({
      id: "abv",
      titulo: m.abv < estilo.abvMin ? "Poco alcohol para el estilo" : "Mucho alcohol para el estilo",
      texto: `Da ${f1(m.abv)} % y una ${estilo.nombre} va de ${estilo.abvMin} a ${estilo.abvMax} %. ${
        m.abv < estilo.abvMin ? "Sube la malta base o macera más frío" : "Baja la malta base o macera más caliente"
      }: la OG y la FG siguen dentro del estilo.`,
      acciones,
    });
  }

  // ── Lager con levadura de ale ──
  if (lagerSinLevaduraLager && !consejos.some((c) => c.acciones.some((a) => a.cambios.levaduraId))) {
    const lager = CATALOGO_LEVADURAS.find((l) => familia(l) === "lager");
    if (lager) {
      const fg = fgCon({ levaduraId: lager.id });
      consejos.push({
        id: "levadura",
        titulo: "Es una lager",
        texto: `Una ${estilo.nombre} se fermenta con levadura lager en frío (${lager.tempMinC}–${lager.tempMaxC} °C). Hoy: ${levadura.nombre.split(" ·")[0]}.`,
        acciones: [{ etiqueta: `Usar ${lager.nombre.split(" ·")[0]} (FG ${f3(fg)})`, cambios: { levaduraId: lager.id } }],
      });
    }
  }

  // ── Macerado: el rango del estilo. No se muestra si la FG ya lo propuso o si moverlo la saca de rango ──
  if (rangoMacerado && !fgDioMacerado && !fgFuera && !lagerSinLevaduraLager) {
    const [a, b] = rangoMacerado;
    const t = receta.tempMaceracionObjetivoC;
    if (t < a || t > b) {
      const meta = t < a ? a : b;
      const enMeta = medirTodo({ ...receta, tempMaceracionObjetivoC: meta });
      const fgMeta = enMeta.fg;
      // Solo si al moverlo la FG y el alcohol siguen dentro (si no, los consejos se pelean)
      if (entre(fgMeta, estilo.fgMin, estilo.fgMax) && (entre(enMeta.abv, estilo.abvMin, estilo.abvMax) || !entre(m.abv, estilo.abvMin, estilo.abvMax))) {
        const cuerpo = b <= 65 ? "muy seca" : b <= 66 ? "seca" : b <= 67 ? "de cuerpo medio" : "de cuerpo alto";
        consejos.push({
          id: "macerado",
          titulo: "Temperatura de macerado",
          texto: `Una ${estilo.nombre} es ${cuerpo}: se macera entre ${a} y ${b} °C (guía práctica, no del BJCP). Hoy: ${t} °C.`,
          acciones: [{ etiqueta: `Macerar a ${meta} °C (FG ${f3(fgMeta)})`, cambios: { tempMaceracionObjetivoC: meta } }],
        });
      }
    }
  }

  return consejos;
}
