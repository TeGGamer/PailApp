/**
 * La tabla de §5 y la regla del ABV (contrato §7, 9 y 17). Todo puro.
 * Correr con: npx tsx --test pruebas/conflicto.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { registrarBache, type BacheLocal } from "../lib/almacen-baches";
import { alcoholBallingHall } from "../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { opcionesDe, resultado, seCierraSolo, type Eleccion } from "../lib/conflicto";
import { LIMITES_TEXTO } from "../lib/db/tipos-bd";
import { baseConSinCuenta } from "./base-en-memoria";

const registrado = registrarBache(
  { base: baseConSinCuenta("p"), cerveceria: { id: "", localId: "p", moneda: "COP" } },
  { receta: { ...RECETAS_EJEMPLO[0], id: "mia" }, fechaCoccion: "2026-12-10",
    metricas: { og: 1.052, fg: 1.012, ibuRealAltura: 35, srm: 8 } });

/** El de este equipo y el de la nube, partiendo del mismo. */
async function par(equipo: Partial<BacheLocal>, nube: Partial<BacheLocal> = {}) {
  const b = await registrado;
  return [{ ...b, ...equipo }, { ...b, ...nube }] as const;
}

const todos: Partial<BacheLocal> = {
  estado: "fermentando", ogReal: 1.05, fgReal: 1.01, abvReal: 5.2, litrosFermentadorRealesMl: 90_000,
  notasProceso: "proceso", notasCata: "cata", trazasNota: "maní",
};

const elegibles = async (estado: BacheLocal["estado"]) => {
  const [local, nube] = await par(todos, { estado });
  return opcionesDe(local, nube).datos.filter((d) => !d.motivo).map((d) => d.campo);
};

const TODOS = ["ogReal", "fgReal", "litrosFermentadorRealesMl", "notasProceso", "notasCata", "trazasNota"];

test("tabla: con la nube en cocinando se eligen los 8 datos", async () => {
  assert.deepEqual(await elegibles("cocinando"), ["estado", ...TODOS]);
});

test("tabla: con la nube en fermentando, igual", async () => {
  const [local, nube] = await par({ ...todos, estado: "cocinando" }, { estado: "fermentando" });
  assert.deepEqual(opcionesDe(local, nube).datos.filter((d) => !d.motivo).map((d) => d.campo), ["estado", ...TODOS]);
});

test("tabla: empacado no se reabre; lo demás sí", async () => {
  assert.deepEqual(await elegibles("empacado"), TODOS);
});

test("tabla: de cerrado solo las notas de cata", async () => {
  assert.deepEqual(await elegibles("cerrado"), ["notasCata"]);
});

test("a empacado y cerrado no se llega por aquí", async () => {
  for (const estado of ["empacado", "cerrado"] as const) {
    const [local, nube] = await par({ estado });
    assert.match(opcionesDe(local, nube).datos[0].motivo!, /envasado/);
  }
});

test("«Todo lo de este equipo» respeta los mismos límites", async () => {
  const [local, nube] = await par(todos, { estado: "cerrado", notasCata: "suya", trazasNota: "soya" });
  const r = resultado(local, nube, "equipo");
  assert.ok("datos" in r);
  assert.deepEqual(r.datos, {
    estado: "cerrado", ogReal: nube.ogReal, fgReal: nube.fgReal, abvReal: nube.abvReal,
    litrosFermentadorRealesMl: nube.litrosFermentadorRealesMl, notasProceso: "", notasCata: "cata",
    trazasNota: "soya",
  });
  const enNube = Object.fromEntries(opcionesDe(local, nube).datos.map((d) => [d.campo, "nube" as const]));
  assert.deepEqual(resultado(local, nube, { ...enNube, trazasNota: "equipo" }),
    { motivo: "El bache está cerrado en la nube: solo cambian las notas de cata." });
});

const imposibles: [string, Partial<BacheLocal>][] = [
  ["OG en cero", { ogReal: 0 }], ["FG de cien", { fgReal: 100 }], ["ABV sobre 100", { abvReal: 101 }],
  ["litros negativos", { litrosFermentadorRealesMl: -1 }], ["litros de más", { litrosFermentadorRealesMl: 3e9 }],
  ["traza larga", { trazasNota: "x".repeat(LIMITES_TEXTO.trazasNota + 1) }],
  ["nota larga", { notasCata: "x".repeat(LIMITES_TEXTO.notasBache + 1) }],
];
for (const [nombre, dato] of imposibles) {
  test(`lo que la base rechaza se ve, pero no se elige: ${nombre}`, async () => {
    const [local, nube] = await par(dato);
    const [d] = opcionesDe(local, nube).datos;
    assert.ok(d.motivo);
    assert.equal(d.equipo, Object.values(dato)[0]);
    assert.ok("motivo" in resultado(local, nube, { [d.campo]: "equipo" }));
  });
}

test("solo salen los datos que difieren, con los decimales de la base", async () => {
  const [local, nube] = await par({ ogReal: 1.01115, abvReal: 5.004, notasCata: "a" }, { ogReal: 1.0112, abvReal: 5 });
  assert.deepEqual(opcionesDe(local, nube).datos.map((d) => d.campo), ["notasCata"]);
});

test("nada viene marcado: falta un dato y no se puede", async () => {
  const [local, nube] = await par({ notasCata: "a", trazasNota: "b" });
  assert.deepEqual(resultado(local, nube, {}), { motivo: "Falta elegir un dato." });
  assert.deepEqual(resultado(local, nube, { notasCata: "equipo" }), { motivo: "Falta elegir un dato." });
});

test("juntar las notas: primero las de aquí, sin recortar y solo las escritas en los dos lados", async () => {
  const [local, nube] = await par({ notasCata: "mía", notasProceso: "sola" }, { notasCata: "suya" });
  const datos = opcionesDe(local, nube).datos;
  assert.deepEqual(datos.map((d) => [d.campo, d.juntar]), [["notasProceso", undefined], ["notasCata", null]]);
  const r = resultado(local, nube, { notasCata: "juntar", notasProceso: "nube" });
  assert.ok("datos" in r);
  assert.equal(r.datos.notasCata, "mía\n\nsuya");
  assert.ok("motivo" in resultado(local, nube, { notasCata: "nube", notasProceso: "juntar" }));

  const justo = "x".repeat(LIMITES_TEXTO.notasBache - 3);
  const [a, b] = await par({ notasCata: justo }, { notasCata: "y" });
  assert.equal(opcionesDe(a, b).datos[0].juntar, null);
  const [c, d] = await par({ notasCata: `${justo}x` }, { notasCata: "y" });
  assert.match(opcionesDe(c, d).datos[0].juntar!, /20000/);
  assert.ok("motivo" in resultado(c, d, { notasCata: "juntar" }));

  const [e, f] = await par({ notasProceso: "a", estado: "cerrado" }, { notasProceso: "b", estado: "cerrado" });
  assert.match(opcionesDe(e, f).datos[0].juntar!, /cerrado/);
});

const aqui = { ogReal: 1.05, fgReal: 1.01, abvReal: 5.3 };
const alla = { ogReal: 1.07, fgReal: 1.02, abvReal: 6.4 };
const abv = (local: BacheLocal, nube: BacheLocal, eleccion: Eleccion) => {
  const r = resultado(local, nube, eleccion);
  return "datos" in r ? r.datos.abvReal : r.motivo;
};
const hall = (og: number, fg: number) => Math.round(alcoholBallingHall(og, fg).abv * 100) / 100;

test("OG y FG de un mismo lado conservan el ABV de ese lado, aunque sea medido", async () => {
  const [local, nube] = await par(aqui, alla);
  // El ABV no se elige: sale de las densidades.
  assert.deepEqual(opcionesDe(local, nube).datos.map((d) => d.campo), ["ogReal", "fgReal"]);
  assert.equal(abv(local, nube, { ogReal: "equipo", fgReal: "equipo" }), 5.3);
  assert.equal(abv(local, nube, { ogReal: "nube", fgReal: "nube" }), 6.4);
});

test("OG de un lado y FG del otro recalculan el ABV", async () => {
  const [local, nube] = await par(aqui, alla);
  assert.equal(abv(local, nube, { ogReal: "equipo", fgReal: "nube" }), hall(1.05, 1.02));
  assert.equal(abv(local, nube, { ogReal: "nube", fgReal: "equipo" }), hall(1.07, 1.01));
});

test("si la mezcla se queda sin OG o sin FG, el ABV queda vacío", async () => {
  const [local, nube] = await par({ ...aqui, fgReal: null }, alla);
  assert.equal(abv(local, nube, { ogReal: "nube", fgReal: "equipo" }), null);
});

test("una mezcla con el ABV fuera de 0 a 100 no se ofrece, sin recortar", async () => {
  const [local, nube] = await par({ ogReal: 2, fgReal: 1.9, abvReal: 5 }, { ogReal: 1.05, fgReal: 0.5, abvReal: 1 });
  assert.ok(hall(2, 0.5) > 100, "el caso debe salirse");
  assert.match(String(abv(local, nube, { ogReal: "equipo", fgReal: "nube" })), /fuera de 0 a 100/);
  assert.equal(abv(local, nube, "equipo"), 5);
});

test("con OG y FG iguales el ABV se elige, a la vez que una nota", async () => {
  const [local, nube] = await par({ ...aqui, notasCata: "mía" }, { ...aqui, abvReal: 6, notasCata: "suya" });
  assert.deepEqual(opcionesDe(local, nube).datos.map((d) => d.campo), ["abvReal", "notasCata"]);
  const r = resultado(local, nube, { abvReal: "equipo", notasCata: "nube" });
  assert.ok("datos" in r);
  assert.deepEqual([r.datos.abvReal, r.datos.notasCata], [5.3, "suya"]);
});

test("con un borrado se elige un lado entero", async () => {
  const [local, nube] = await par({ notasCata: "mía" }, { deletedAt: "2026-12-12" });
  assert.equal(opcionesDe(local, nube).borrado, "en_la_nube");
  assert.ok("motivo" in resultado(local, nube, { notasCata: "equipo" }));
  assert.deepEqual([resultado(local, nube, "equipo"), resultado(local, nube, "nube")]
    .map((r) => "datos" in r && [r.datos.notasCata, r.deletedAt]), [["mía", null], ["", "2026-12-12"]]);

  const [c, d] = await par({ deletedAt: "2026-12-11" }, { notasCata: "suya" });
  assert.equal(opcionesDe(c, d).borrado, "aqui");
  assert.deepEqual([resultado(c, d, "equipo"), resultado(c, d, "nube")]
    .map((r) => "datos" in r && [r.datos.notasCata, r.deletedAt]), [["", "2026-12-11"], ["suya", null]]);
});

test("se cierra solo borrado en los dos, o activo en los dos con los 8 iguales", async () => {
  const caso = async (local: Partial<BacheLocal>, nube: Partial<BacheLocal>) => seCierraSolo(...await par(local, nube));
  const ya = "2026-12-11";
  assert.equal(await caso({}, {}), true);
  assert.equal(await caso({ deletedAt: ya, notasCata: "a" }, { deletedAt: ya, notasCata: "b" }), true);
  assert.equal(await caso({ notasCata: "a" }, {}), false);
  assert.equal(await caso({ deletedAt: ya }, {}), false);
  assert.equal(await caso({}, { deletedAt: ya }), false);
});

test("borrado en los dos lados no deja nada que elegir, y sigue borrado", async () => {
  const b = await registrado;
  const local = { ...b, ...todos, deletedAt: "2026-12-11T00:00:00+00:00" } as BacheLocal;
  const nube = { ...b, deletedAt: "2026-12-12T00:00:00+00:00" };
  assert.deepEqual(opcionesDe(local, nube), { borrado: null, datos: [] });
  const queda = resultado(local, nube, "equipo");
  assert.ok("datos" in queda);
  assert.deepEqual([queda.deletedAt, queda.datos.notasCata], [nube.deletedAt, nube.notasCata]);
});
