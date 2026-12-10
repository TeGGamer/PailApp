/**
 * Buscador de maltas y lúpulos, y la lista de Distrines frente al catálogo.
 * Correr con: npx tsx --test pruebas/buscar-insumos.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buscarFermentables, buscarLupulos, plano } from "../lib/brewing/buscar-insumos";
import { CATALOGO_FERMENTABLES, CATALOGO_LUPULOS } from "../lib/brewing/catalogo-insumos";
import { PRECIOS_DISTRINES, precioDetalKg } from "../lib/brewing/precios-distrines";

const ids = (r: { insumo: { id: string } }[], n = 99) => r.slice(0, n).map((x) => x.insumo.id);

test("plano: sin tildes, marcas ni puntos sueltos; los decimales se quedan", () => {
  assert.equal(plano("Caramel® Munich II · Bestmalz"), "caramel munich ii bestmalz");
  assert.equal(plano("EE. UU. · Yakima"), "ee uu yakima");
  assert.equal(plano("Muních 3,5"), "munich 3,5");
});

test("maltas: por nombre, sin tildes y con errores de tecleo", () => {
  assert.equal(ids(buscarFermentables("munich"), 1)[0], "munich-i");
  assert.deepEqual(ids(buscarFermentables("muních"), 2), ["munich-i", "munich-oscura"]);
  assert.equal(ids(buscarFermentables("mun"), 1)[0], "munich-i");
  assert.equal(ids(buscarFermentables("centeon"), 1)[0], "centeno");
  assert.deepEqual(ids(buscarFermentables("fuglsang")), ["fuglsang-pilsen", "fuglsang-pale"]);
});

test("maltas: español e inglés significan lo mismo", () => {
  assert.deepEqual(ids(buscarFermentables("wheat")), ids(buscarFermentables("trigo")));
  assert.deepEqual(ids(buscarFermentables("rye")), ["centeno"]);
  assert.deepEqual(ids(buscarFermentables("smoked")), ["ahumada"]);
  assert.equal(ids(buscarFermentables("roasted barley"), 1)[0], "cebada-tostada");
  assert.equal(ids(buscarFermentables("special b"), 1)[0], "caraaroma-c120");
});

test("maltas: el tipo trae todas las de ese tipo y nada más", () => {
  const tostadas = CATALOGO_FERMENTABLES.filter((f) => f.categoria === "tostada").map((f) => f.id);
  assert.deepEqual(ids(buscarFermentables("tostada")).sort(), tostadas.sort());
  for (const r of buscarFermentables("crystal")) assert.equal(r.insumo.categoria, "caramelo", r.insumo.id);
  // La nota de la Biscuit dice «acaramelado»: no por eso es una caramelo
  assert.ok(!ids(buscarFermentables("cara")).includes("biscuit"));
});

test("maltas: un número es el color; «c40», «cara 40» y «80 ebc» ordenan por cercanía", () => {
  const cara40 = buscarFermentables("cara 40");
  for (const r of cara40) assert.equal(r.insumo.categoria, "caramelo");
  const primero = cara40[0].insumo.lovibond;
  for (const r of cara40) assert.ok(Math.abs(r.insumo.lovibond - 40) >= Math.abs(primero - 40));
  assert.deepEqual(ids(buscarFermentables("c40"), 3), ids(cara40, 3));
  assert.equal(ids(buscarFermentables("c120"), 1)[0], "caraaroma-c120");
  // 80 EBC ≈ 30 °L
  const ebc = buscarFermentables("80 ebc")[0].insumo.lovibond;
  assert.ok(ebc >= 25 && ebc <= 36, String(ebc));
});

test("maltas: lo que no está no inventa resultados", () => {
  assert.deepEqual(buscarFermentables("arroz integral"), []);
  assert.deepEqual(buscarFermentables("xyzw"), []);
});

test("sin texto se ve todo el catálogo en su orden", () => {
  assert.deepEqual(ids(buscarFermentables("")), CATALOGO_FERMENTABLES.map((f) => f.id));
  assert.deepEqual(ids(buscarLupulos("   ")), CATALOGO_LUPULOS.map((l) => l.id));
});

test("lúpulos: por nombre, otro nombre y error de tecleo", () => {
  assert.deepEqual(ids(buscarLupulos("citra"), 1), ["citra"]);
  assert.deepEqual(ids(buscarLupulos("citrra"), 1), ["citra"]);
  assert.deepEqual(ids(buscarLupulos("simco"), 1), ["simcoe"]);
  assert.deepEqual(ids(buscarLupulos("centenial"), 1), ["centennial"]);
  assert.deepEqual(ids(buscarLupulos("columbus")), ["ctz"]);
  assert.deepEqual(ids(buscarLupulos("ekg")), ["east-kent-goldings"]);
});

test("lúpulos: por país, rol y aroma", () => {
  for (const r of buscarLupulos("alemán")) assert.match(r.insumo.origen, /Alemania/);
  for (const r of buscarLupulos("usa")) assert.match(r.insumo.origen, /EE\. UU\./);
  assert.deepEqual(ids(buscarLupulos("nueva zelanda")).sort(), ["motueka", "nelson-sauvin", "rakau"]);
  assert.deepEqual(ids(buscarLupulos("noble")).sort(), ["hallertau-tradition", "saaz"]);
  for (const r of buscarLupulos("alemania amargor")) {
    assert.match(r.insumo.origen, /Alemania/);
    assert.equal(r.insumo.rol, "amargor");
  }
  assert.ok(ids(buscarLupulos("maracuyá")).includes("citra"));
});

test("lúpulos: un número es el % de alfa", () => {
  const r = buscarLupulos("14");
  assert.ok(Math.abs(r[0].insumo.alfaAcidos - 14) <= 0.5);
});

test("Distrines: cada precio de la lista es de un insumo del catálogo y el catálogo cobra lo mismo", () => {
  const catalogo = new Map<string, number>([
    ...CATALOGO_FERMENTABLES.map((f): [string, number] => [f.id, f.costoKgCop]),
    ...CATALOGO_LUPULOS.map((l): [string, number] => [l.id, l.costoKgCop]),
  ]);
  for (const [id, p] of Object.entries(PRECIOS_DISTRINES)) {
    assert.ok(catalogo.has(id), `${id} no está en el catálogo`);
    assert.equal(catalogo.get(id), precioDetalKg(p), `${id}: catálogo ${catalogo.get(id)}, lista ${precioDetalKg(p)}`);
    // Comprar más nunca sale más caro por kilo
    const porKg = p.tramos.map((t) => (p.unidad === "kg" ? t.cop : t.cop / gramosDe(t.cantidad)));
    for (let i = 1; i < porKg.length; i++) assert.ok(porKg[i] <= porKg[i - 1], `${id}: ${p.tramos[i].cantidad}`);
  }
});

test("Distrines: la lista trae 27 maltas, 4 azúcares y 30 lúpulos", () => {
  const lupulos = Object.values(PRECIOS_DISTRINES).filter((p) => p.unidad === "bolsa");
  assert.equal(lupulos.length, 30);
  assert.equal(Object.keys(PRECIOS_DISTRINES).length - lupulos.length, 31);
});

test("catálogo: ids únicos y valores con sentido", () => {
  for (const cat of [CATALOGO_FERMENTABLES, CATALOGO_LUPULOS]) {
    assert.equal(new Set(cat.map((x) => x.id)).size, cat.length);
  }
  for (const f of CATALOGO_FERMENTABLES) {
    assert.ok(f.ppg >= 20 && f.ppg <= 46, `${f.id}: ppg ${f.ppg}`);
    assert.ok(f.lovibond >= 0 && f.lovibond <= 600, `${f.id}: ${f.lovibond} °L`);
  }
  for (const l of CATALOGO_LUPULOS) assert.ok(l.alfaAcidos >= 2 && l.alfaAcidos <= 20, `${l.id}: ${l.alfaAcidos}`);
});

/** «100 g» → 100, «1 kg» → 1000, «5 kg o más (el kilo)» → 1000 (precio por kilo). */
function gramosDe(cantidad: string): number {
  const m = /^(\d+)\s*(g|kg)/.exec(cantidad);
  if (!m) return 1000;
  if (cantidad.includes("el kilo")) return 1000;
  return Number(m[1]) * (m[2] === "kg" ? 1000 : 1);
}
