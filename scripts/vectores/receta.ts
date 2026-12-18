/**
 * Vectores del área «receta» (lib/brewing/calculos.ts).
 * Correr con: npx tsx scripts/vectores/receta.ts
 */
import {
  ABSORCION_DRY_HOP_DEFECTO_LKG,
  CALOR_ESPECIFICO_MACERADOR,
  CAPACIDAD_TERMICA_EQUIPO,
  DRY_HOP_ALTO_G_L,
  EXPONENTE_ESCALA_SUPERFICIE,
  LIMITES_EQUIPO_ESCALADO,
  MASA_MACERADOR_DEFECTO_KG,
  RELACION_EMPASTE_AVISO_LKG,
  RELACION_EMPASTE_MAX_LAVADO_LKG,
  RELACION_EMPASTE_MIN_LKG,
  TEMP_WHIRLPOOL_DEFECTO_C,
  alcoholBallingHall,
  aplicarCompensacionAltitud,
  calcularFisicaAltitud,
  calcularMetricasReceta,
  calcularTermodinamicaYAgua,
  calcularTodo,
  capacidadTermicaMacerador,
  escalarReceta,
  maceradorRobaCalor,
  minutosWhirlpoolEfectivos,
  quitarCompensacionAltitud,
  razonTasaIsomerizacion,
} from "../../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import type {
  ItemFermentableReceta,
  ItemLupuloReceta,
  RecetaCervecera,
  TipoEquipoMacerador,
} from "../../lib/brewing/types";
import { escribirVectores, type Vector } from "./comun";

const copia = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const [machete, stout, hazy, rubia] = RECETAS_EJEMPLO.map((r) => copia(r) as RecetaCervecera);
const conR = (base: RecetaCervecera, cambios: Partial<RecetaCervecera>): RecetaCervecera => ({
  ...copia(base),
  ...cambios,
});

const lup = (id: string, uso: ItemLupuloReceta["uso"], gramos: number, minutos: number, alfa = 12): ItemLupuloReceta => ({
  id,
  insumoId: "citra",
  nombre: id,
  gramos,
  alfaAcidos: alfa,
  minutos,
  uso,
  costoKgCop: 200000,
});
const ferm = (id: string, categoria: ItemFermentableReceta["categoria"], kg: number, ppg = 37, lovibond = 3): ItemFermentableReceta => ({
  id,
  insumoId: "x",
  nombre: id,
  categoria,
  kg,
  ppg,
  lovibond,
  costoKgCop: 10000,
});

const zonas = ["medellin", "oriente", "santa-elena", "bogota", "nivel-mar", "manual"] as const;
const equipos: TipoEquipoMacerador[] = ["olla-acero", "keggle", "nevera-aislada", "all-in-one"];

// ── Variantes de receta ──
const variantes: [string, RecetaCervecera][] = [];
for (const r of RECETAS_EJEMPLO) {
  for (const z of zonas) variantes.push([`${r.id} @ ${z}`, conR(r as RecetaCervecera, { zonaId: z })]);
}
for (const [alt, temp] of [[0, 30], [500, 25], [2600, 14], [3000, 10], [4500, 5], [6000, 50], [-100, -5], [1e6, 1e6]]) {
  variantes.push([`machete manual ${alt} m ${temp} °C`, conR(machete, { zonaId: "manual", altitudManualM: alt, tempAmbienteManualC: temp })]);
  variantes.push([`stout manual ${alt} m ${temp} °C`, conR(stout, { zonaId: "manual", altitudManualM: alt, tempAmbienteManualC: temp })]);
}
variantes.push(["zona inexistente", conR(machete, { zonaId: "no-existe" as never })]);
for (const v of [0, -5, 0.5, 5, 19, 1000, 1e7]) variantes.push([`machete volumen ${v}`, conR(machete, { volumenFinalLitros: v })]);
for (const e of [0, 20, 50, 72, 95, 100, 150]) variantes.push([`rubia eficiencia ${e}`, conR(rubia, { eficienciaBrewhousePct: e })]);
for (const t of [0, -10, 15, 30, 90, 120]) {
  variantes.push([`machete hervor ${t} min`, conR(machete, { tiempoHervorMin: t })]);
  variantes.push([`hazy hervor ${t} min`, conR(hazy, { tiempoHervorMin: t })]);
}
for (const rel of [0, 1, 1.8, 2.5, 6, 10]) variantes.push([`stout relación ${rel}`, conR(stout, { relacionEmpasteLkg: rel })]);
for (const tm of [40, 62, 66, 69, 72, 80, 99]) variantes.push([`rubia maceración ${tm}`, conR(rubia, { tempMaceracionObjetivoC: tm })]);
for (const tg of [-5, 0, 10, 30]) variantes.push([`machete grano ${tg} °C`, conR(machete, { tempGranoPersonalizadaC: tg })]);
for (const eq of equipos) {
  variantes.push([`machete equipo ${eq}`, conR(machete, { equipoMacerador: eq })]);
  variantes.push([`machete equipo ${eq} masa 40`, conR(machete, { equipoMacerador: eq, masaMaceradorKg: 40 })]);
  variantes.push([`machete equipo ${eq} masa -3`, conR(machete, { equipoMacerador: eq, masaMaceradorKg: -3 })]);
  variantes.push([`machete equipo ${eq} precalentado`, conR(machete, { equipoMacerador: eq, maceradorPrecalentado: true })]);
  variantes.push([`stout equipo ${eq} no precalentado masa 0`, conR(stout, { equipoMacerador: eq, maceradorPrecalentado: false, masaMaceradorKg: 0 })]);
}
for (const r of [machete, stout, hazy, rubia]) {
  variantes.push([`${r.id} sin lavado`, conR(r, { modoMacerado: "sin-lavado" })]);
  variantes.push([`${r.id} lavado explícito`, conR(r, { modoMacerado: "lavado" })]);
  variantes.push([`${r.id} whirlpool 20 min`, conR(r, { minutosWhirlpool: 20 })]);
  variantes.push([`${r.id} bogotá whirlpool 30 min a 95`, conR(r, { zonaId: "bogota", minutosWhirlpool: 30, tempWhirlpoolC: 95 })]);
}
for (const tw of [20, 60, 79, 99, 120]) variantes.push([`hazy whirlpool ${tw} °C`, conR(hazy, { tempWhirlpoolC: tw })]);
for (const mw of [-5, 0, 1, 45]) variantes.push([`machete minutosWhirlpool ${mw}`, conR(machete, { minutosWhirlpool: mw })]);
// El reposo sale del lúpulo de whirlpool más largo aunque los minutos digan menos
variantes.push(["machete whirlpool 0 con lúpulo de 20 min", conR(machete, { minutosWhirlpool: 0 })]);
variantes.push(["hazy whirlpool sin campo", conR(hazy, { minutosWhirlpool: undefined })]);
variantes.push(["whirlpool de 0 g no cuenta", conR(machete, { minutosWhirlpool: 0, lupulos: machete.lupulos.map((l) => (l.uso === "whirlpool" ? { ...l, gramos: 0 } : l)) })]);
for (const a of [-1, 0, 0.3, 6, 14]) variantes.push([`hazy absorción dry hop ${a}`, conR(hazy, { absorcionDryHopLkg: a })]);
for (const a of [0, 0.4, 0.6, 1.2, -1]) variantes.push([`stout absorción grano ${a}`, conR(stout, { absorcionGranoLkg: a })]);
for (const [ev, trub, fondo] of [[0, 0, 0], [-2, -1, -1], [10, 5, 6], [1e4, 0, 0]]) {
  variantes.push([`machete evap ${ev} trub ${trub} fondo ${fondo}`, conR(machete, { tasaEvaporacionBaseLh: ev, perdidaTrubLitros: trub, espacioMuertoLitros: fondo })]);
  variantes.push([`machete sin lavado evap ${ev} trub ${trub} fondo ${fondo}`, conR(machete, { modoMacerado: "sin-lavado", tasaEvaporacionBaseLh: ev, perdidaTrubLitros: trub, espacioMuertoLitros: fondo })]);
}
variantes.push(["listas vacías", conR(machete, { fermentables: [], lupulos: [] })]);
variantes.push(["listas vacías sin lavado", conR(machete, { fermentables: [], lupulos: [], modoMacerado: "sin-lavado" })]);
variantes.push(["solo azúcar", conR(machete, { fermentables: [ferm("a", "azucar", 2, 46, 1)] })]);
variantes.push(["solo azúcar sin lavado", conR(machete, { modoMacerado: "sin-lavado", fermentables: [ferm("a", "azucar", 2, 46, 1)] })]);
variantes.push(["grano + panela", conR(machete, { fermentables: [ferm("p", "base", 5), ferm("pan", "azucar", 1, 40, 10)] })]);
// Lo que no fermenta (lactosa, maltodextrina) queda entero en la FG: lo decide el insumo del catálogo
const noFermenta = (id: string, insumoId: string, categoria: ItemFermentableReceta["categoria"], kg: number, ppg: number) => ({
  ...ferm(id, categoria, kg, ppg, 0),
  insumoId,
});
variantes.push(["stout con lactosa", conR(stout, { fermentables: [...stout.fermentables, noFermenta("lac", "lactosa", "azucar", 0.5, 35)] })]);
variantes.push(["machete con maltodextrina", conR(machete, { fermentables: [...machete.fermentables, noFermenta("md", "maltodextrina", "azucar", 0.3, 39)] })]);
variantes.push(["solo lactosa", conR(machete, { fermentables: [noFermenta("lac", "lactosa", "azucar", 2, 35)] })]);
variantes.push(["lactosa marcada como grano", conR(machete, { fermentables: [ferm("p", "base", 5), noFermenta("lac", "lactosa", "base", 1, 35)] })]);
variantes.push(["kg negativos y lovibond 0", conR(machete, { fermentables: [ferm("p", "base", -3), ferm("q", "base", 4, 37, 0), ferm("r", "tostada", 0, 25, 500)] })]);
variantes.push(["color enorme", conR(stout, { fermentables: [ferm("negra", "tostada", 30, 25, 550)] })]);
variantes.push(["lovibond negativo", conR(stout, { fermentables: [ferm("x", "base", 4, 37, -20)] })]);
variantes.push(["grano enorme", conR(machete, { fermentables: [ferm("g", "base", 1e5)] })]);
variantes.push(["ids repetidos", conR(machete, {
  fermentables: [ferm("f", "base", 4), ferm("f", "caramelo", 1, 34, 40)],
  lupulos: [lup("l", "hervor", 30, 60), lup("l", "fwh", 20, 0), lup("l", "dryhop", 50, 0)],
})]);
variantes.push(["levadura inexistente", conR(machete, { levaduraId: "no-existe" })]);
for (const lev of ["s-04", "verdant-ipa", "w-34-70"]) variantes.push([`machete levadura ${lev}`, conR(machete, { levaduraId: lev })]);
variantes.push(["todos los usos", conR(machete, {
  lupulos: [
    lup("h60", "hervor", 40, 60, 13),
    lup("h30", "hervor", 20, 30, 10),
    lup("h29", "hervor", 20, 29.9, 10),
    lup("h0", "hervor", 30, 0, 8),
    lup("hneg", "hervor", 30, -10, 8),
    lup("h120", "hervor", 25, 120, 8),
    lup("fwh", "fwh", 25, 5, 9),
    lup("wp0", "whirlpool", 60, 0, 11),
    lup("wp30", "whirlpool", 60, 30, 11),
    lup("dh", "dryhop", 100, 0, 12),
    lup("cero", "hervor", 0, 60, 12),
    lup("neg", "hervor", -10, 60, 12),
  ],
})]);
variantes.push(["todos los usos con whirlpool", conR(rubia, {
  minutosWhirlpool: 15,
  tempWhirlpoolC: 80,
  lupulos: [lup("h60", "hervor", 40, 60, 13), lup("h0", "hervor", 30, 0, 8), lup("fwh", "fwh", 25, 5, 9), lup("wp", "whirlpool", 60, 10, 11)],
})]);
variantes.push(["solo aroma (sin cargas de amargor)", conR(machete, {
  zonaId: "bogota",
  lupulos: [lup("h10", "hervor", 80, 10), lup("wp", "whirlpool", 120, 20)],
})]);
variantes.push(["amargor grande (≥ 10 g de extra)", conR(machete, {
  zonaId: "bogota",
  lupulos: [lup("big", "hervor", 400, 60, 15), lup("fwh", "fwh", 200, 0, 15), lup("h5", "hervor", 50, 5)],
})]);
variantes.push(["alfa 0", conR(machete, { lupulos: [lup("a0", "hervor", 50, 60, 0)] })]);
variantes.push(["lúpulo enorme", conR(machete, { lupulos: [lup("e", "hervor", 1e6, 60, 15)] })]);
variantes.push(["solo dry hop", conR(hazy, { lupulos: [lup("dh1", "dryhop", 300, 0), lup("dh2", "dryhop", -50, 0)] })]);
variantes.push(["con compensación guardada", conR(machete, { zonaId: "bogota", compensacionAltitud: { "l-1": 40 } })]);
variantes.push(["compensación null", conR(machete, { compensacionAltitud: null })]);
variantes.push(["compensación vacía", conR(machete, { compensacionAltitud: {} })]);
variantes.push(["compensación de id ausente", conR(machete, { compensacionAltitud: { fantasma: 12 } })]);
variantes.push(["planta y esquema conservados", conR(machete, { planta: { mermaEnvasadoPct: 5 }, esquema: 3, correccionesLote: [{ id: "c1", fecha: "2026-11-01", texto: "x" }] })]);
variantes.push(["levadura propia con atenuación 82 y lúpulo propio", conR(machete, {
  levaduraId: "propia",
  levaduraPropia: { nombre: "Lallemand Nottingham", familia: "ale", atenuacionPct: 82, tempMinC: 14, tempMaxC: 22 },
  lupulos: [
    ...machete.lupulos,
    { id: "lup-propio-1", insumoId: "", nombre: "Nectaron", gramos: 40, alfaAcidos: 10.5, minutos: 10, uso: "hervor", costoKgCop: 0 },
  ],
})]);
variantes.push(["levadura propia sin ficha (usa defecto 75)", conR(machete, { levaduraId: "propia" })]);

// R-03: ids que en un objeto JS chocan con el prototipo. Se arman con JSON.parse para que «__proto__» sea clave propia.
const IDS_PELIGROSOS = ["__proto__", "constructor", "toString", "valueOf", "hasOwnProperty", "prototype"];
const conIdsPeligrosos = (base: RecetaCervecera, zona: RecetaCervecera["zonaId"]): RecetaCervecera =>
  JSON.parse(
    JSON.stringify({
      ...copia(base),
      zonaId: zona,
      fermentables: base.fermentables.map((f, i) => ({ ...f, id: IDS_PELIGROSOS[i % IDS_PELIGROSOS.length] })),
      lupulos: base.lupulos.map((l, i) => ({ ...l, id: IDS_PELIGROSOS[(i + 1) % IDS_PELIGROSOS.length] })),
    })
  );
for (const z of ["bogota", "medellin", "nivel-mar"] as const) {
  variantes.push([`ids peligrosos machete @ ${z}`, conIdsPeligrosos(machete, z)]);
  variantes.push([`ids peligrosos stout @ ${z}`, conIdsPeligrosos(stout, z)]);
}
{
  const r = conIdsPeligrosos(machete, "bogota");
  // Compensación guardada con claves peligrosas (como objeto JSON con claves propias)
  r.compensacionAltitud = JSON.parse('{"__proto__": 40, "toString": 12, "fantasma": 3}');
  variantes.push(["ids peligrosos con compensación guardada", r]);
  const s2 = conIdsPeligrosos(rubia, "bogota");
  s2.compensacionAltitud = JSON.parse('{"constructor": 20}');
  variantes.push(["ids peligrosos rubia con compensación constructor", s2]);
}

const vectores: Vector[] = [];
const push = (caso: string, funcion: string, entrada: Record<string, unknown>, salida: unknown) =>
  vectores.push({ caso, funcion, entrada: copia(entrada), salida });

// Constantes exportadas
push("constantes", "constantes", {}, {
  TEMP_WHIRLPOOL_DEFECTO_C,
  CALOR_ESPECIFICO_MACERADOR,
  MASA_MACERADOR_DEFECTO_KG,
  CAPACIDAD_TERMICA_EQUIPO,
  RELACION_EMPASTE_MIN_LKG,
  RELACION_EMPASTE_MAX_LAVADO_LKG,
  RELACION_EMPASTE_AVISO_LKG,
  ABSORCION_DRY_HOP_DEFECTO_LKG,
  DRY_HOP_ALTO_G_L,
  EXPONENTE_ESCALA_SUPERFICIE,
  LIMITES_EQUIPO_ESCALADO,
});

for (const t of [-273, -50, 0, 20, 60, 79, 85, 90.5, 95.0, 100, 110, 150, 1000]) {
  push(`razón a ${t} °C`, "razonTasaIsomerizacion", { tempC: t }, razonTasaIsomerizacion(t));
}
for (const [og, fg] of [[1, 1], [1.04, 1.008], [1.055, 1.012], [1.07, 1.015], [1.1, 1.025], [1.13, 1.035], [1.05, 1.06], [0.99, 0.99], [1.2, 1.0]]) {
  push(`Hall ${og}/${fg}`, "alcoholBallingHall", { og, fg }, alcoholBallingHall(og, fg));
}
for (const eq of equipos) push(`roba calor ${eq}`, "maceradorRobaCalor", { equipo: eq }, maceradorRobaCalor(eq));

// Entradas parciales (Pick)
for (const [z, a, t] of [["manual", 1234, 18], ["manual", -1, 100], ["bogota", 0, 0], ["oriente", 5000, -40]] as const) {
  const receta = { zonaId: z, altitudManualM: a, tempAmbienteManualC: t };
  push(`física parcial ${z} ${a} ${t}`, "calcularFisicaAltitud", { receta }, calcularFisicaAltitud(receta));
}
for (const eq of equipos) {
  for (const extra of [{}, { masaMaceradorKg: 7 }, { masaMaceradorKg: -2 }, { maceradorPrecalentado: true }, { maceradorPrecalentado: false, masaMaceradorKg: 100 }]) {
    const receta = { equipoMacerador: eq, ...extra };
    push(`capacidad parcial ${eq} ${JSON.stringify(extra)}`, "capacidadTermicaMacerador", { receta }, capacidadTermicaMacerador(receta));
  }
}

// Funciones de receta completa
for (const [caso, receta] of variantes) {
  const fisica = calcularFisicaAltitud(receta);
  const agua = calcularTermodinamicaYAgua(receta, fisica);
  const metricas = calcularMetricasReceta(receta, fisica, agua);
  push(caso, "calcularFisicaAltitud", { receta }, fisica);
  push(caso, "capacidadTermicaMacerador", { receta }, capacidadTermicaMacerador(receta));
  push(caso, "calcularTermodinamicaYAgua", { receta, fisica }, agua);
  push(caso, "calcularMetricasReceta", { receta, fisica, agua }, metricas);
  push(caso, "calcularTodo", { receta }, calcularTodo(receta));

  const comp = { gramosCompensacionAltitud: metricas.gramosCompensacionAltitud };
  const aplicada = aplicarCompensacionAltitud(receta, comp);
  push(caso, "aplicarCompensacionAltitud", { receta, metricas: comp }, aplicada);
  push(caso, "quitarCompensacionAltitud", { receta: aplicada }, quitarCompensacionAltitud(aplicada));
}

// Compensación con mapas a mano
const mapas: [string, Record<string, number>][] = [
  ["vacío", {}],
  ["cero y negativo", { "l-1": 0, "l-2": -5 }],
  ["decimales", { "l-1": 12.345, "l-3": 0.05 }],
  ["id ausente", { nada: 3 }],
];
for (const [n, m] of mapas) {
  for (const [rn, r] of [["machete", machete], ["machete con originales", conR(machete, { compensacionAltitud: { "l-1": 50, otro: 9 } })]] as const) {
    const aplicada = aplicarCompensacionAltitud(r, { gramosCompensacionAltitud: m });
    push(`aplicar ${n} sobre ${rn}`, "aplicarCompensacionAltitud", { receta: r, metricas: { gramosCompensacionAltitud: m } }, aplicada);
  }
}
for (const [n, entrada] of [
  ["sin compensación", { lupulos: machete.lupulos }],
  ["null", { lupulos: machete.lupulos, compensacionAltitud: null }],
  ["vacía", { lupulos: machete.lupulos, compensacionAltitud: {} }],
  ["parcial", { lupulos: machete.lupulos, compensacionAltitud: { "l-2": 1, fantasma: 4 } }],
  ["con cero", { lupulos: machete.lupulos, compensacionAltitud: { "l-1": 0 } }],
] as const) {
  push(`quitar ${n}`, "quitarCompensacionAltitud", { receta: entrada }, quitarCompensacionAltitud(entrada as never));
}

// R-03: aplicar y quitar con ids peligrosos (mapas armados con JSON.parse)
{
  const r = conIdsPeligrosos(machete, "bogota");
  const mapasPeligrosos = ['{}', '{"__proto__": 5}', '{"toString": 2.5, "constructor": 11}', '{"valueOf": 0, "fantasma": 3}'];
  for (const m of mapasPeligrosos) {
    const mapa = JSON.parse(m) as Record<string, number>;
    const aplicada = aplicarCompensacionAltitud(r, { gramosCompensacionAltitud: mapa });
    push(`aplicar peligroso ${m}`, "aplicarCompensacionAltitud", { receta: r, metricas: { gramosCompensacionAltitud: mapa } }, aplicada);
    push(`quitar peligroso ${m}`, "quitarCompensacionAltitud", { receta: aplicada }, quitarCompensacionAltitud(aplicada));
  }
  const entrada = { lupulos: r.lupulos, compensacionAltitud: JSON.parse('{"toString": 7}') };
  push("quitar con comp toString", "quitarCompensacionAltitud", { receta: entrada }, quitarCompensacionAltitud(entrada));
  const entrada2 = { lupulos: r.lupulos, compensacionAltitud: JSON.parse('{"fantasma": 7}') };
  push("quitar sin id peligroso en comp", "quitarCompensacionAltitud", { receta: entrada2 }, quitarCompensacionAltitud(entrada2));
}

// Planta de 10 hL (auditoría planta-pro): macerador de 650 kg, balde y sales escritas a mano
const planta10hL = conR(rubia, {
  volumenFinalLitros: 1000, perdidaTrubLitros: 40, espacioMuertoLitros: 25, tasaEvaporacionBaseLh: 55,
  masaMaceradorKg: 650, sobresLevadura: 180, zonaId: "bogota",
  fermentables: [ferm("pils", "base", 187.8, 37.8, 1.8), ferm("munich", "base", 10.2, 36, 8.5), ferm("carapils", "caramelo", 6.1, 33, 2), ferm("panela", "azucar", 12.345, 41, 14)],
  lupulos: [lup("magnum", "hervor", 800, 60, 13.5), lup("saaz", "hervor", 1800, 15, 3.6), lup("dh", "dryhop", 4321, 0)],
  compensacionAltitud: { magnum: 650 },
  planta: { litrosEmbotellar: 900, mermaEnvasadoPct: 8, sales: { yesoCaSO4: 37.3, cloruroCaCl2: 51.7, epsomMgSO4: 0, bicarbonatoNaHCO3: 0, acidoMl: 123.45 } },
});

// Escalado
const volumenes = [0, -10, 0.5, 5, 20, 50, 100, 1000, 1e6];
const bases: [string, RecetaCervecera][] = [
  ...[machete, stout, hazy, rubia].map((r) => [r.id, r] as [string, RecetaCervecera]),
  ["machete compensada", conR(machete, { zonaId: "bogota", compensacionAltitud: { "l-1": 55, "l-4": 150, fantasma: 7 }, masaMaceradorKg: 12 })],
  ["machete compensación null", conR(machete, { compensacionAltitud: null })],
  ["keggle con masa negativa", conR(rubia, { masaMaceradorKg: -1 })],
  ["nevera sin masa", conR(stout, { masaMaceradorKg: undefined })],
  ["insumos en cero y negativos", conR(machete, {
    fermentables: [ferm("a", "base", 0), ferm("b", "azucar", -1), ferm("c", "tostada", 0.0004)],
    lupulos: [lup("x", "hervor", 0, 60), lup("y", "dryhop", -3, 0), lup("z", "fwh", 0.01, 0)],
    sobresLevadura: 0,
  })],
  ["volumen anterior 0", conR(machete, { volumenFinalLitros: 0 })],
  ["volumen anterior negativo", conR(machete, { volumenFinalLitros: -4 })],
  ["trub negativo", conR(machete, { perdidaTrubLitros: -2 })],
  ["ids peligrosos", conIdsPeligrosos(machete, "bogota")],
  ["ids peligrosos compensada", (() => {
    const r = conIdsPeligrosos(machete, "bogota");
    r.compensacionAltitud = JSON.parse('{"__proto__": 40, "toString": 12}');
    return r;
  })()],
  ["planta 10 hL con balde y sales", planta10hL],
  ["planta 10 hL nevera", conR(planta10hL, { equipoMacerador: "nevera-aislada", masaMaceradorKg: 90 })],
  ["planta 10 hL olla sin masa", conR(planta10hL, { equipoMacerador: "olla-acero", masaMaceradorKg: undefined })],
  ["sales viejas y raras", conR(machete, { planta: { sales: { acidoLactico88Ml: 4.4, yesoCaSO4: 7, cloruroCaCl2: "x", epsomMgSO4: -1 } as never, litrosEmbotellar: 0 } })],
  ["sales null y balde null", conR(machete, { planta: { sales: null, litrosEmbotellar: null } })],
  ["escalado basura", conR(machete, { escalado: { base: 5, resultado: "x" } as never })],
  ["escalado incompleto", conR(machete, { escalado: { base: { volumenFinalLitros: 50 }, resultado: {} } as never })],
  ["escalado con base de volumen 0", conR(machete, { escalado: { base: { ...JSON.parse(JSON.stringify(escalarReceta(machete, 5, { escalarEquipo: true }).escalado!.base)), volumenFinalLitros: 0 }, resultado: escalarReceta(machete, 5, { escalarEquipo: true }).escalado!.resultado } })],
];
for (const [n, r] of bases) {
  for (const v of volumenes) {
    for (const escalarEquipo of [true, false]) {
      push(`escalar ${n} a ${v} L equipo=${escalarEquipo}`, "escalarReceta", { receta: r, volumenNuevoLitros: v, opciones: { escalarEquipo } }, escalarReceta(r, v, { escalarEquipo }));
    }
  }
}
// Ida y vuelta
{
  const a = escalarReceta(machete, 5, { escalarEquipo: true });
  push("ida y vuelta 50 → 5 → 50", "escalarReceta", { receta: a, volumenNuevoLitros: 50, opciones: { escalarEquipo: true } }, escalarReceta(a, 50, { escalarEquipo: true }));
  push("mismo volumen", "escalarReceta", { receta: machete, volumenNuevoLitros: 50, opciones: { escalarEquipo: true } }, escalarReceta(machete, 50, { escalarEquipo: true }));
}

// Ida y vuelta con la foto de escalado (PP2, PP6, PP7), con y sin equipo, y ediciones a mano en el medio
{
  const caminos: [string, RecetaCervecera, number[], boolean][] = [
    ["planta 1000 → 20 → 1000 equipo", planta10hL, [20, 1000], true],
    ["planta 1000 → 20 → 1000 sin equipo", planta10hL, [20, 1000], false],
    ["planta 1000 → 900 → 1000 sin equipo", planta10hL, [900, 1000], false],
    ["planta 1000 → 20 → 50 → 1000 equipo", planta10hL, [20, 50, 1000], true],
    ["machete 50 → 5 → 50 equipo", machete, [5, 50], true],
    ["stout 50 → 33 → 77 → 50 sin equipo", stout, [33, 77, 50], false],
    ["ids peligrosos 50 → 20 → 50", conIdsPeligrosos(machete, "bogota"), [20, 50], true],
    ["nevera 1000 → 20 → 1000", conR(planta10hL, { equipoMacerador: "nevera-aislada", masaMaceradorKg: 90 }), [20, 1000], true],
    ["keggle sin masa 50 → 1000 → 50", conR(rubia, { masaMaceradorKg: undefined }), [1000, 50], true],
  ];
  for (const [n, r0, pasos, eq] of caminos) {
    let r = r0;
    for (const v of pasos) {
      const sig = escalarReceta(r, v, { escalarEquipo: eq });
      push(`${n} (paso a ${v})`, "escalarReceta", { receta: r, volumenNuevoLitros: v, opciones: { escalarEquipo: eq } }, sig);
      r = copia(sig);
    }
  }
  // Mezcla: ida con equipo y vuelta sin equipo, y al revés
  for (const [ida, vuelta] of [[true, false], [false, true]]) {
    const a = copia(escalarReceta(planta10hL, 20, { escalarEquipo: ida }));
    push(`mezcla ida=${ida} vuelta=${vuelta}`, "escalarReceta", { receta: a, volumenNuevoLitros: 1000, opciones: { escalarEquipo: vuelta } }, escalarReceta(a, 1000, { escalarEquipo: vuelta }));
  }
  // Ediciones a mano entre la ida y la vuelta
  const a = copia(escalarReceta(planta10hL, 20, { escalarEquipo: true }));
  const ediciones: [string, Partial<RecetaCervecera>][] = [
    ["kg de la primera malta", { fermentables: a.fermentables.map((f, i) => (i === 0 ? { ...f, kg: 4 } : f)) }],
    ["gramos del magnum", { lupulos: a.lupulos.map((l, i) => (i === 0 ? { ...l, gramos: 20 } : l)) }],
    ["uso del saaz a dry hop", { lupulos: a.lupulos.map((l, i) => (i === 1 ? { ...l, uso: "dryhop" as const } : l)) }],
    ["malta nueva al final", { fermentables: [...a.fermentables, ferm("nueva", "caramelo", 0.3, 34, 60)] }],
    ["malta del medio borrada", { fermentables: a.fermentables.filter((_, i) => i !== 1) }],
    ["sobres a mano", { sobresLevadura: 2 }],
    ["trub a mano", { perdidaTrubLitros: 1 }],
    ["evaporación a mano", { tasaEvaporacionBaseLh: 3.5 }],
    ["masa a mano", { masaMaceradorKg: 8 }],
    ["masa borrada", { masaMaceradorKg: undefined }],
    ["fondo a mano", { espacioMuertoLitros: 0.5 }],
    ["volumen a mano", { volumenFinalLitros: 22 }],
    ["balde a mano", { planta: { ...a.planta, litrosEmbotellar: 17 } }],
    ["balde borrado", { planta: { ...a.planta, litrosEmbotellar: null } }],
    ["sales a mano", { planta: { ...a.planta, sales: { ...(a.planta!.sales as object), yesoCaSO4: 2 } as never } }],
    ["compensación quitada", { compensacionAltitud: null }],
    ["compensación editada", { compensacionAltitud: { magnum: 15 } }],
  ];
  for (const [n, cambio] of ediciones) {
    const editada = copia({ ...a, ...cambio });
    for (const eq of [true, false]) {
      push(`vuelta tras editar ${n} equipo=${eq}`, "escalarReceta", { receta: editada, volumenNuevoLitros: 1000, opciones: { escalarEquipo: eq } }, escalarReceta(editada, 1000, { escalarEquipo: eq }));
    }
  }
}

for (const [n, r] of [["machete", machete], ["hazy", hazy], ["machete 0", conR(machete, { minutosWhirlpool: 0 })], ["hazy 40", conR(hazy, { minutosWhirlpool: 40 })], ["rubia", rubia]] as const) {
  push(`minutos whirlpool efectivos ${n}`, "minutosWhirlpoolEfectivos", { receta: r }, minutosWhirlpoolEfectivos(r));
}

escribirVectores("receta", vectores);
