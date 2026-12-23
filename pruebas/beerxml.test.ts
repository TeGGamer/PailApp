/**
 * Pruebas de importar BeerXML (Brewfather, Brewer's Friend, BeerSmith…).
 * Correr con: npx tsx --test pruebas/beerxml.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { codificacionDeclarada, esBeerXml, leerXml, recetasDeBeerXml } from "../lib/brewing/beerxml";
import { calcularTodo } from "../lib/brewing/calculos";
import { CATALOGO_FERMENTABLES } from "../lib/brewing/catalogo-insumos";
import { interpretarArchivoImportado } from "../lib/brewing/normalizar";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { sinPreciosCatalogo } from "../lib/regiones/region";

const xml = readFileSync(join(__dirname, "datos", "ipa-brewfather.xml"), "utf8");
const base = RECETAS_EJEMPLO[0];

test("lector XML: entidades, CDATA, comentarios y etiquetas en mayúsculas", () => {
  const r = leerXml('<?xml version="1.0"?><!-- x --><a><Name>A &amp; B &#233;</Name><n><![CDATA[<b>]]></n><v/></a>');
  const a = r.hijos[0];
  assert.equal(a.nombre, "A");
  assert.equal(a.hijos[0].texto, "A & B é");
  assert.equal(a.hijos[1].texto, "<b>");
  assert.equal(a.hijos[2].nombre, "V");
});

test("detecta BeerXML y la codificación declarada", () => {
  assert.equal(esBeerXml(xml), true);
  assert.equal(esBeerXml('{"recetas": []}'), false);
  assert.equal(esBeerXml("<html><body/></html>"), false);
  assert.equal(codificacionDeclarada('<?xml version="1.0" encoding="ISO-8859-1"?>'), "iso-8859-1");
});

test("IPA de Brewfather: litros, hervor, estilo, maltas, lúpulos, levadura, macerado y adiciones", () => {
  const { recetas, avisos } = recetasDeBeerXml(xml, base, 1);
  assert.equal(recetas.length, 2);
  const ipa = recetas[0];
  assert.equal(ipa.nombre, "Hoppy & Bright IPA");
  assert.equal(ipa.volumenFinalLitros, 23);
  assert.equal(ipa.tiempoHervorMin, 60);
  assert.equal(ipa.eficienciaBrewhousePct, 72);
  assert.equal(ipa.estiloId, "american-ipa");
  // Maltas: color y rendimiento del archivo; precio del catálogo si se reconoce
  assert.deepEqual(
    ipa.fermentables.map((f) => [f.nombre, f.kg, f.ppg, f.lovibond, f.categoria, f.insumoId]),
    [
      ["Pale Ale Malt 2-Row", 5.2, 37, 3.5, "base", "pale-ale-2row"],
      ["Caramel/Crystal Malt - 60L", 0.3, 34.2, 60, "caramelo", "caramelo-60"],
      ["Corn Sugar (Dextrose)", 0.2, 42.1, 0, "azucar", ""],
    ]
  );
  assert.deepEqual(
    ipa.lupulos.map((l) => [l.nombre, l.gramos, l.alfaAcidos, l.uso, l.minutos]),
    [
      ["Magnum", 15, 12.5, "hervor", 60],
      ["Citra", 30, 12, "whirlpool", 20],
      ["Mosaic", 50, 11.5, "dryhop", 0],
      ["Simcoe", 20, 13, "fwh", 0],
    ]
  );
  assert.equal(ipa.minutosWhirlpool, 20);
  assert.equal(ipa.levaduraId, "us-05");
  assert.equal(ipa.tempMaceracionObjetivoC, 66);
  assert.equal(ipa.minutosMacerado, 60, "sin contar el mashout");
  assert.deepEqual(
    ipa.adicionesHervor?.map((a) => [a.nombre, a.cantidad, a.unidad, a.minutos]),
    [
      ["Whirlfloc Tablet", 1, "unidad", 15],
      ["Yeast Nutrient", 2, "g", 10],
    ]
  );
  assert.match(ipa.notasCervecero, /Gypsum \(5 g\) · Mash/);
  assert.match(ipa.notasCervecero, /Seca y <muy> lupulada\./);
  assert.ok(avisos.some((a) => /perfil de agua: no se usó/.test(a)));
  // Tu equipo y tu zona, no los del archivo
  assert.equal(ipa.zonaId, base.zonaId);
});

test("estilo con numeración BJCP 2008; la French Saison entra como la Saison del catálogo (BE-134)", () => {
  const { recetas, avisos } = recetasDeBeerXml(xml, base, 1);
  const vieja = recetas[1];
  assert.equal(vieja.estiloId, "american-ipa", "14B en 2008 es American IPA: manda el nombre");
  assert.equal(vieja.tiempoHervorMin, 90);
  assert.equal(vieja.lupulos[0].minutos, 90);
  // Hasta el 10-dic no había levadura de Saison y caía en la US-05 con aviso; ver la prueba de una que no está
  assert.equal(vieja.levaduraId, "be-134");
  assert.ok(!avisos.some((a) => /French Saison.*no está en el catálogo/.test(a)));
});

test("pasa por normalizar como un JSON de la app y calcula números con sentido", () => {
  const { recetas } = recetasDeBeerXml(xml, base, 1);
  const r = interpretarArchivoImportado({ recetas });
  assert.equal(r.error, null);
  assert.equal(r.recetas.length, 2);
  assert.equal(r.recetas[1].eficienciaBrewhousePct, 92, "eficiencia de 99 % queda en el máximo");
  const { metricas: m } = calcularTodo(r.recetas[0]);
  assert.ok(m.og > 1.05 && m.og < 1.075, `OG ${m.og}`);
  assert.ok(m.ibuRealAltura > 30, `IBU ${m.ibuRealAltura}`);
});

test("BeerXML en ISO-8859-1: las tildes se leen bien con la codificación declarada", () => {
  const texto = '<?xml version="1.0" encoding="ISO-8859-1"?><RECIPES><RECIPE><NAME>Cerveza de Año Nuevo</NAME></RECIPE></RECIPES>';
  const bytes = Uint8Array.from([...texto].map((c) => c.charCodeAt(0)));
  const utf8 = new TextDecoder("utf-8").decode(bytes);
  const declarada = codificacionDeclarada(utf8);
  const bien = new TextDecoder(declarada!).decode(bytes);
  assert.equal(recetasDeBeerXml(bien, base, 1).recetas[0].nombre, "Cerveza de Año Nuevo");
});

test("una malta que no está en el catálogo avisa «sin precio», salvo donde no hay precios de catálogo", () => {
  const texto = `<RECIPES><RECIPE><NAME>Finca</NAME><FERMENTABLES>
    <FERMENTABLE><NAME>Cebada de la finca</NAME><AMOUNT>5</AMOUNT></FERMENTABLE>
    <FERMENTABLE><NAME>Pale Ale Malt 2-Row</NAME><AMOUNT>1</AMOUNT></FERMENTABLE>
  </FERMENTABLES></RECIPE></RECIPES>`;
  const sinPrecio = (avisos: string[]) => avisos.filter((a) => /sin precio/.test(a));
  const { recetas, avisos } = recetasDeBeerXml(texto, base, 1);
  assert.deepEqual(sinPrecio(avisos), [], "lo dice normalizar, una sola vez");
  const r = interpretarArchivoImportado({ recetas });
  assert.deepEqual(sinPrecio(r.avisos), ["«Finca» · Cebada de la finca: sin precio, quedó en 0"]);
  assert.equal(r.recetas[0].fermentables[0].costoKgCop, 0);
  assert.ok(r.recetas[0].fermentables[1].costoKgCop > 0);
  // Como importa la pantalla fuera de Colombia: ahí el 0 es a propósito.
  const fuera = interpretarArchivoImportado({ recetas: recetas.map(sinPreciosCatalogo) });
  assert.deepEqual(sinPrecio(fuera.avisos), []);
  assert.deepEqual(fuera.recetas[0].fermentables.map((f) => f.costoKgCop), [0, 0]);
});

test("el precio del catálogo solo se toma por id o por nombre entero: «Azúcar» no es la Candi", () => {
  const nombres = ["Azúcar", "Cebada", "Caramel", "Extracto"];
  const malta = (n: string) => `<FERMENTABLE><NAME>${n}</NAME><AMOUNT>1</AMOUNT></FERMENTABLE>`;
  const xml = recetasDeBeerXml(
    `<RECIPES><RECIPE><NAME>F</NAME><FERMENTABLES>${nombres.map(malta).join("")}</FERMENTABLES></RECIPE></RECIPES>`, base, 1);
  const deJson = [{ ...RECETAS_EJEMPLO[0], fermentables: nombres.map((nombre, i) => ({ id: `f${i}`, nombre, kg: 1, ppg: 37, lovibond: 2 })) }];
  for (const recetas of [xml.recetas, deJson]) {
    const r = interpretarArchivoImportado({ recetas });
    assert.deepEqual(r.recetas[0].fermentables.map((f) => f.costoKgCop), [0, 0, 0, 0]);
    assert.deepEqual(r.avisos.filter((a) => /sin precio/.test(a)).map((a) => a.split(" · ")[1]),
      nombres.map((n) => `${n}: sin precio, quedó en 0`));
    // El color y la categoría se siguen buscando como antes.
    assert.ok(r.recetas[0].fermentables[0].categoria);
  }
  const ficha = CATALOGO_FERMENTABLES.find((c) => c.nombre.startsWith("Azúcar") && c.costoKgCop > 0)!;
  const con = (fermentable: object) => interpretarArchivoImportado({
    recetas: [{ ...RECETAS_EJEMPLO[0], fermentables: [{ id: "f", kg: 1, ppg: 37, lovibond: 2, ...fermentable }] }],
  });
  for (const igual of [{ nombre: `  ${ficha.nombre.toUpperCase()} ` }, { nombre: "la mía", insumoId: ficha.id }]) {
    const r = con(igual);
    assert.equal(r.recetas[0].fermentables[0].costoKgCop, ficha.costoKgCop, JSON.stringify(igual));
    assert.deepEqual(r.avisos.filter((a) => /sin precio/.test(a)), []);
  }
  assert.equal(con({ nombre: "Azúcar", costoKgCop: 5000 }).recetas[0].fermentables[0].costoKgCop, 5000);
});
