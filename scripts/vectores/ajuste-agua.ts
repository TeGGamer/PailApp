/**
 * Vectores de agua objetivo y ajuste (lote 4): mezclarConOsmosis, metaPuntoDulce, sugerirDilucion
 * y aguaDeLoteDe. Correr con: npx tsx scripts/vectores/ajuste-agua.ts (o todos.ts).
 */
import { aguaDeLoteDe, mezclarConOsmosis, metaPuntoDulce, sugerirDilucion } from "../../lib/brewing/ajuste-agua";
import { AGUAS_FAMOSAS } from "../../lib/brewing/aguas-famosas";
import type { PresentacionCaCl2 } from "../../lib/brewing/agua";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import type { PerfilIonicoAgua, RecetaCervecera } from "../../lib/brewing/types";
import { PERFILES_AGUA_OBJETIVO, PERFILES_AGUA_ORIGEN } from "../../lib/brewing/zonas-colombia";
import { escribirVectores, type Vector } from "./comun";

const vectores: Vector[] = [];
const v = (caso: string, funcion: string, entrada: unknown, salida: unknown) => vectores.push({ caso, funcion, entrada, salida });

const agua = (id: string, ca: number, mg: number, na: number, so4: number, cl: number, hco3: number, phBase = 7.4): PerfilIonicoAgua => ({
  id,
  nombre: id,
  descripcion: "",
  ca,
  mg,
  na,
  so4,
  cl,
  hco3,
  phBase,
});
const AGUAS: PerfilIonicoAgua[] = [
  ...PERFILES_AGUA_ORIGEN,
  agua("dura", 120, 30, 40, 250, 60, 300),
  agua("muy-calcica", 210, 25, 20, 180, 40, 280),
  agua("salina", 60, 20, 140, 90, 260, 180),
  agua("clorurada", 40, 8, 30, 40, 120, 120),
  agua("magnesica", 50, 55, 15, 120, 30, 200),
];
const OBJETIVOS: PerfilIonicoAgua[] = [
  ...PERFILES_AGUA_OBJETIVO,
  ...AGUAS_FAMOSAS,
  agua("ph-fuera", 90, 10, 10, 120, 80, 40, 5.9),
  agua("sin-so4-cl", 60, 5, 5, 0, 0, 30, 5.3),
  agua("solo-cloruro", 70, 5, 5, 0, 120, 30, 5.35),
  agua("extremo", 400, 90, 300, 1200, 900, 500, 5.1),
];

// mezclarConOsmosis
for (const a of AGUAS.slice(-6)) {
  for (const pct of [0, 5, 25, 33.4, 50, 99.6, 100, -10, 150, Number.NaN]) {
    v(`mezcla ${a.id} ${pct}`, "mezclarConOsmosis", { origen: a, pct }, mezclarConOsmosis(a, pct));
  }
}

// metaPuntoDulce y sugerirDilucion: cada agua con cada objetivo
const PRESENTACIONES: (PresentacionCaCl2 | undefined)[] = [undefined, "anhidro"];
for (const a of AGUAS) {
  for (const objetivo of OBJETIVOS) {
    for (const presentacionCaCl2 of PRESENTACIONES) {
      const sufijo = presentacionCaCl2 ? " anhidro" : "";
      const e = { objetivo, agua: a, ...(presentacionCaCl2 ? { presentacionCaCl2 } : {}) };
      v(`punto dulce ${a.id} → ${objetivo.id}${sufijo}`, "metaPuntoDulce", { e }, metaPuntoDulce(e));
      const d = { agua: a, objetivo, ...(presentacionCaCl2 ? { presentacionCaCl2 } : {}) };
      v(`dilución ${a.id} → ${objetivo.id}${sufijo}`, "sugerirDilucion", { e: d }, sugerirDilucion(d));
    }
  }
}
// Con el agua ya diluida
for (const pct of [30, 70]) {
  const a = mezclarConOsmosis(AGUAS.find((x) => x.id === "dura")!, pct);
  for (const objetivo of [PERFILES_AGUA_OBJETIVO[1], AGUAS_FAMOSAS[4]]) {
    const e = { objetivo, agua: a };
    v(`punto dulce dura ${pct} % → ${objetivo.id}`, "metaPuntoDulce", { e }, metaPuntoDulce(e));
  }
}

// aguaDeLoteDe
const base = RECETAS_EJEMPLO[0];
const recetas: [string, RecetaCervecera][] = [
  ...RECETAS_EJEMPLO.map((r) => [`ejemplo ${r.id}`, r] as [string, RecetaCervecera]),
  ["sin ósmosis", { ...base, planta: {} }],
  ["40 % de ósmosis", { ...base, planta: { osmosisPct: 40 } }],
  ["100 % de ósmosis", { ...base, planta: { osmosisPct: 100 } }],
  ["ósmosis con agua de Mis aguas", { ...base, zonaId: "manual", planta: { osmosisPct: 55, perfilOrigenId: "propia", aguaPropia: agua("mia-1", 140, 30, 25, 210, 50, 260, 7.8) } }],
  ["ósmosis con «No sé»", { ...base, zonaId: "manual", planta: { osmosisPct: 25 } }],
  ["ósmosis fuera de rango", { ...base, planta: { osmosisPct: 180 } }],
  ["ósmosis negativa", { ...base, planta: { osmosisPct: -5 } }],
  ["ósmosis null", { ...base, planta: { osmosisPct: null as never } }],
];
for (const [caso, receta] of recetas) v(caso, "aguaDeLoteDe", { receta }, aguaDeLoteDe(receta));

escribirVectores("ajuste-agua", vectores);
