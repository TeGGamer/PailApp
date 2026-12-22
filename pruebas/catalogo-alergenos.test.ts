/**
 * Alérgenos de los insumos del catálogo (D21).
 * Correr con: npx tsx --test pruebas/catalogo-alergenos.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS, CATALOGO_LUPULOS, levaduraEfectivaDe,
} from "../lib/brewing/catalogo-insumos";
import { ID_LEVADURA_PROPIA } from "../lib/brewing/types";
import { ALERGENOS_INICIALES, erroresAlergenos } from "../lib/db/tipos-bd";

/** Con gluten: toda la cebada, el trigo, el centeno, la avena y el extracto de malta. */
const CON_GLUTEN = [
  "pale-ale-2row", "pilsner-alemana", "fuglsang-pilsen", "fuglsang-pale", "vienna", "munich-i", "munich-oscura",
  "red-x", "trigo-malteado", "trigo-oscuro", "centeno", "ahumada", "acidulada", "avena-hojuelas", "avena-malteada",
  "carapils", "carahell-c15", "caramel-aromatic", "melanoidin", "caramel-amber", "caramel-munich-i", "caramunich-ii",
  "caramelo-60", "caraaroma-c120", "biscuit", "chocolate-malt", "cebada-tostada", "negra-extra",
  "carafa-special-iii", "extracto-seco",
];
const SIN_ALERGENOS = ["panela-antioquena", "dextrosa", "candi-clara", "candi-oscura", "maltodextrina"];

test("cada insumo del catálogo dice sus alérgenos, con códigos que existen", () => {
  const codigos = new Set(ALERGENOS_INICIALES.map((a) => a.codigo));
  for (const insumo of [...CATALOGO_FERMENTABLES, ...CATALOGO_LUPULOS, ...CATALOGO_LEVADURAS]) {
    assert.deepEqual(erroresAlergenos(insumo.alergenos), [], insumo.id);
    assert.notEqual(insumo.alergenos.estado, "sin_revisar", insumo.id);
    for (const c of insumo.alergenos.codigos) assert.ok(codigos.has(c), insumo.id);
  }
});

test("maltas con gluten, lactosa con leche y el resto sin alérgenos", () => {
  // La lista está completa: un fermentable nuevo obliga a decidir en qué grupo va.
  assert.deepEqual(CATALOGO_FERMENTABLES.map((f) => f.id).sort(), [...CON_GLUTEN, ...SIN_ALERGENOS, "lactosa"].sort());
  const de = (id: string) => CATALOGO_FERMENTABLES.find((f) => f.id === id)!.alergenos;
  for (const id of CON_GLUTEN) assert.deepEqual(de(id).codigos, ["gluten"], id);
  for (const id of SIN_ALERGENOS) assert.equal(de(id).estado, "sin_alergenos", id);
  assert.deepEqual(de("lactosa").codigos, ["leche"]);
  for (const i of [...CATALOGO_LUPULOS, ...CATALOGO_LEVADURAS]) assert.equal(i.alergenos.estado, "sin_alergenos", i.id);
});

test("la levadura propia queda sin revisar, nunca sin alérgenos", () => {
  const propia = levaduraEfectivaDe({
    levaduraId: ID_LEVADURA_PROPIA,
    levaduraPropia: { nombre: "Casa", familia: "ale", atenuacionPct: 80, tempMinC: 18, tempMaxC: 21 },
  });
  assert.equal(propia.alergenos.estado, "sin_revisar");
  assert.equal(levaduraEfectivaDe({ levaduraId: ID_LEVADURA_PROPIA }).alergenos.estado, "sin_revisar");
});
