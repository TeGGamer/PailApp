/**
 * Receta con esquema 3 (D21): ingredientes libres, cultivos adicionales y estilo propio.
 * Correr con: npx tsx --test pruebas/receta-esquema-3.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { registrarBache } from "../lib/almacen-baches";
import { guardarInsumoPropio, leerCola, type ContextoLocal } from "../lib/almacen-insumos-propios";
import {
  calcularFisicaAltitud, calcularMetricasReceta, calcularTermodinamicaYAgua, escalarReceta,
} from "../lib/brewing/calculos";
import {
  FORMATO_EXPORTACION, interpretarArchivoImportado, normalizarReceta, VERSION_ESQUEMA_RECETA,
} from "../lib/brewing/normalizar";
import { registrarMotorExterno } from "../lib/brewing/puente-motor";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { baseConSinCuenta } from "./base-en-memoria";
import type { RecetaCervecera } from "../lib/brewing/types";
import {
  DIA_RELATIVO_MAX, LIMITES_TEXTO, VERSION_ESQUEMA_RECETA_D21, type ParamsRegistrarBache,
} from "../lib/db/tipos-bd";

const libre = {
  id: "l1", insumoPropioLocalId: "propio-1", nombre: "Cacao", cantidad: 40, unidad: "g",
  etapa: "maduracion", diaRelativo: 12, nota: "Tostado",
};
const brett = {
  id: "c1", nombre: "Brett de la casa", insumoCatalogoId: null, insumoPropioLocalId: null, tipo: "brett",
  papel: "secundaria", cantidad: 2, unidad: "ml", atenuacionPct: 98, etapa: "maduracion", diaRelativo: null,
};
const v2 = { ...RECETAS_EJEMPLO[0], id: "receta-propia", esquema: 2 };

function metricas(r: RecetaCervecera) {
  const fisica = calcularFisicaAltitud(r);
  return calcularMetricasReceta(r, fisica, calcularTermodinamicaYAgua(r, fisica));
}

function normalizada(extra: Record<string, unknown>) {
  const { receta, avisos } = normalizarReceta({ ...v2, ...extra });
  assert.ok(receta);
  return { receta, avisos };
}

test("el esquema es el 3 del contrato, también en los archivos exportados", () => {
  assert.equal(VERSION_ESQUEMA_RECETA, VERSION_ESQUEMA_RECETA_D21);
  assert.equal(FORMATO_EXPORTACION, "TapHaus-Bitacora-de-Olla-v3");
});

test("una receta v2 pasa a v3 con las mismas métricas y sin nada nuevo", () => {
  const antes = normalizada({ campoDeOtraVersion: { a: [1, 2] } });
  const r = antes.receta as RecetaCervecera & { campoDeOtraVersion?: unknown };
  assert.equal(r.esquema, 3);
  assert.equal(r.id, v2.id);
  assert.deepEqual(r.campoDeOtraVersion, { a: [1, 2] });
  assert.deepEqual(metricas(r), metricas(v2));
  for (const campo of ["ingredientesLibres", "cultivosAdicionales", "cultivoPrimarioTipo", "estiloPropioNombre"]) {
    assert.ok(!(campo in r), campo);
  }
  assert.deepEqual(r.levaduraPropia, v2.levaduraPropia);
  assert.deepEqual(r.adicionesHervor, v2.adicionesHervor);
});

test("v3 conserva un cultivo Brett al 98 % y normalizar dos veces no cambia nada", () => {
  const { receta, avisos } = normalizada({
    ingredientesLibres: [libre], cultivosAdicionales: [brett], cultivoPrimarioTipo: "kveik",
    estiloPropioNombre: "De la casa",
  });
  assert.deepEqual(avisos, []);
  assert.equal(receta.cultivosAdicionales![0].atenuacionPct, 98);
  assert.deepEqual(receta.cultivosAdicionales, [brett]);
  assert.deepEqual(receta.ingredientesLibres, [libre]);
  assert.equal(receta.cultivoPrimarioTipo, "kveik");
  assert.equal(receta.estiloPropioNombre, "De la casa");
  assert.deepEqual(normalizarReceta(receta).receta, receta);
});

test("etapa, unidad o cantidad inválida: la línea se descarta con un aviso que la nombra", () => {
  const malas = [{ etapa: "hervido" }, { unidad: "lb" }, { unidad: undefined }, { etapa: undefined },
    { cantidad: 0 }, { cantidad: -1 }, { cantidad: "mucho" }, { cantidad: undefined }];
  for (const [campo, linea] of [["ingredientesLibres", libre], ["cultivosAdicionales", brett]] as const) {
    for (const mala of malas) {
      const { receta, avisos } = normalizada({ [campo]: [{ ...linea, ...mala, nombre: "Rara" }, linea] });
      assert.deepEqual(receta[campo], [linea], JSON.stringify(mala));
      assert.equal(avisos.length, 1, JSON.stringify(mala));
      assert.match(avisos[0], /Rara/);
    }
  }
});

test("un cultivo sin tipo o papel del contrato se descarta; no se le pone otro", () => {
  for (const mala of [{ tipo: "lactobacilo" }, { tipo: undefined }, { papel: "tercera" }, { papel: undefined }]) {
    const { receta, avisos } = normalizada({ cultivosAdicionales: [{ ...brett, ...mala }] });
    assert.deepEqual(receta.cultivosAdicionales, [], JSON.stringify(mala));
    assert.match(avisos[0], /Brett de la casa/);
  }
  const { receta, avisos } = normalizada({ cultivoPrimarioTipo: "lactobacilo" });
  assert.ok(!("cultivoPrimarioTipo" in receta));
  assert.equal(avisos.length, 1);
});

test("día o atenuación fuera de rango quedan sin dato (null), con aviso; los límites valen", () => {
  for (const diaRelativo of [-1, 1.5, DIA_RELATIVO_MAX + 1, "ayer"]) {
    const { receta, avisos } = normalizada({ ingredientesLibres: [{ ...libre, diaRelativo }] });
    assert.equal(receta.ingredientesLibres![0].diaRelativo, null, String(diaRelativo));
    assert.equal(avisos.length, 1);
  }
  for (const atenuacionPct of [-1, 101, "alta"]) {
    const { receta, avisos } = normalizada({ cultivosAdicionales: [{ ...brett, atenuacionPct }] });
    assert.equal(receta.cultivosAdicionales![0].atenuacionPct, null, String(atenuacionPct));
    assert.equal(avisos.length, 1);
  }
  for (const [diaRelativo, atenuacionPct] of [[0, 0], [DIA_RELATIVO_MAX, 100]]) {
    const { receta, avisos } = normalizada({ cultivosAdicionales: [{ ...brett, diaRelativo, atenuacionPct }] });
    assert.deepEqual(
      [receta.cultivosAdicionales![0].diaRelativo, receta.cultivosAdicionales![0].atenuacionPct],
      [diaRelativo, atenuacionPct]
    );
    assert.deepEqual(avisos, []);
  }
});

test("solo quedan los campos del contrato, con los topes de texto e ids únicos y seguros", () => {
  const largo = "🍺".repeat(600);
  const { receta } = normalizada({
    estiloPropioNombre: `  ${largo}  `,
    ingredientesLibres: [
      { ...libre, id: "__proto__", nombre: largo, nota: largo, costoUnitario: "7", constructor: 1 },
      { ...libre, id: "x" }, { ...libre, id: "x" },
    ],
    cultivosAdicionales: [{ ...brett, costoUnitario: "7" }],
  });
  const [a, b, c] = receta.ingredientesLibres!;
  assert.deepEqual(Object.keys(a).sort(), Object.keys(libre).sort());
  assert.deepEqual(Object.keys(receta.cultivosAdicionales![0]).sort(), Object.keys(brett).sort());
  assert.equal(Array.from(a.nombre).length, LIMITES_TEXTO.nombreInsumo);
  assert.equal(Array.from(a.nota!).length, LIMITES_TEXTO.nota);
  assert.equal(Array.from(receta.estiloPropioNombre!).length, LIMITES_TEXTO.estiloPropioNombre);
  assert.notEqual(a.id, "__proto__");
  assert.equal(new Set([a.id, b.id, c.id]).size, 3);
});

test("lo que no es lista, texto o nombre no se inventa", () => {
  const { receta, avisos } = normalizada({
    ingredientesLibres: "cacao", cultivosAdicionales: [null, { ...brett, nombre: "  " }], estiloPropioNombre: 7,
  });
  assert.deepEqual(receta.ingredientesLibres, []);
  assert.deepEqual(receta.cultivosAdicionales, []);
  assert.ok(!("estiloPropioNombre" in receta));
  assert.equal(avisos.length, 4);
});

test("escalar no borra los campos nuevos, aunque el motor no los devuelva", () => {
  const { receta } = normalizada({
    ingredientesLibres: [libre], cultivosAdicionales: [brett], cultivoPrimarioTipo: "kveik",
    estiloPropioNombre: "De la casa",
  });
  const nuevos = ["ingredientesLibres", "cultivosAdicionales", "cultivoPrimarioTipo", "estiloPropioNombre"] as const;
  // Como el motor Rust: devuelve la receta sin los campos que no conoce.
  registrarMotorExterno((_, entrada) => {
    const devuelta = { ...(entrada.receta as Record<string, unknown>) };
    for (const campo of nuevos) delete devuelta[campo];
    return devuelta;
  }, "prueba");
  try {
    const escalada = escalarReceta(receta, receta.volumenFinalLitros * 2, { escalarEquipo: false });
    for (const campo of nuevos) assert.deepEqual(escalada[campo], receta[campo], campo);
  } finally {
    registrarMotorExterno(null);
  }
});

test("punta a punta: 40 g de un insumo a 30000 el kg llegan al bache como 40, g, 30000 y kg", async () => {
  const ctx: ContextoLocal = {
    cerveceria: { id: "", localId: "planta-a", moneda: "COP" },
    base: baseConSinCuenta("planta-a"),
  };
  const propio = await guardarInsumoPropio(ctx, {
    nombre: "Cacao", tipo: "libre", fabricante: null, notas: "", parametros: {},
    costoUnitario: "30000", unidadCosto: "kg", moneda: "COP",
    alergenos: { estado: "sin_alergenos", codigos: [], detalleOtros: null },
  });
  const archivo = JSON.parse(JSON.stringify({
    formato: "TapHaus-Bitacora-de-Olla-v3",
    receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia", esquema: 3, ingredientesLibres: [{ ...libre, insumoPropioLocalId: propio.localId }] },
  }));
  const importado = interpretarArchivoImportado(archivo);
  assert.equal(importado.error, null);
  assert.deepEqual(importado.avisos, []);
  const receta = importado.recetas[0];
  const bache = await registrarBache(ctx, { receta, fechaCoccion: "2026-12-31", metricas: metricas(receta) }, "alta");
  const enCola = ((await leerCola(ctx)).find((o) => o.operacionId === "alta")!.payload as ParamsRegistrarBache).insumos;
  for (const lineas of [bache.insumos, enCola]) {
    const l = lineas.find((i) => i.tipo === "libre")!;
    assert.deepEqual([l.cantidad, l.unidad, l.costoUnitario, l.unidadCosto], [40, "g", "30000", "kg"]);
    assert.deepEqual(lineas.find((i) => i.tipo === "fermentable")!.alergenos.codigos, ["gluten"]);
  }
});

const conMalta = (nombre: string, insumoId?: string) => ({
  ...v2,
  fermentables: [{ id: "f1", nombre, kg: 1, ppg: 36, lovibond: 3, ...(insumoId === undefined ? {} : { insumoId }) }],
});

test("el nombre coincide por palabras completas, no a medias", () => {
  const ficha = (nombre: string, insumoId?: string) =>
    normalizarReceta(conMalta(nombre, insumoId)).receta!.fermentables[0].insumoId;
  for (const nombre of ["Malt", "Malto", "Pan", "Dex", "Panó"]) assert.equal(ficha(nombre), "", nombre);
  assert.equal(ficha("Lactosa"), "lactosa");
  assert.equal(ficha("Trigo"), "trigo-malteado");
  assert.equal(ficha("Avena"), "avena-hojuelas");
  assert.equal(ficha("Panela"), "panela-antioquena");
  assert.equal(ficha("Maltodextrina"), "maltodextrina");
  assert.equal(ficha("maltodextrina de maíz"), "maltodextrina");
  assert.equal(ficha("Malt", "maltodextrina"), "maltodextrina");
});

test("punta a punta: una malta llamada «Malt» llega al bache sin ficha y sin revisar", async () => {
  const ctx: ContextoLocal = {
    cerveceria: { id: "", localId: "planta-a", moneda: "COP" },
    base: baseConSinCuenta("planta-a"),
  };
  const importado = interpretarArchivoImportado({ formato: FORMATO_EXPORTACION, receta: conMalta("Malt") });
  assert.equal(importado.error, null);
  const receta = importado.recetas[0];
  const bache = await registrarBache(ctx, { receta, fechaCoccion: "2026-12-31", metricas: metricas(receta) }, "alta");
  const l = bache.insumos.find((i) => i.tipo === "fermentable")!;
  assert.deepEqual([l.nombre, l.insumoCatalogoId, l.alergenos.estado], ["Malt", null, "sin_revisar"]);
});

test("«sin alérgenos» no se hereda si cambió el nombre; los alérgenos declarados sí", async () => {
  const ctx: ContextoLocal = {
    cerveceria: { id: "", localId: "planta-a", moneda: "COP" },
    base: baseConSinCuenta("planta-a"),
  };
  const casos: [string, string, string, string[]][] = [
    ["dextrosa", "Trigo crudo", "sin_revisar", []],
    ["maltodextrina", "Maltodextrina de trigo", "sin_revisar", []],
    ["maltodextrina", "Malt", "sin_revisar", []],
    ["dextrosa", "Dextrosa", "sin_alergenos", []],
    ["dextrosa", " dextrosa (CERELOSE) ", "sin_alergenos", []],
    ["maltodextrina", "Maltodextrina", "sin_alergenos", []],
    ["pale-ale-2row", "Base de la casa", "con_alergenos", ["gluten"]],
    ["lactosa", "Dulce", "con_alergenos", ["leche"]],
  ];
  const { receta } = normalizarReceta({
    ...v2,
    fermentables: casos.map(([insumoId, nombre], i) => ({ id: `f${i}`, insumoId, nombre, kg: 1, ppg: 36, lovibond: 3 })),
  });
  const bache = await registrarBache(ctx, { receta: receta!, fechaCoccion: "2026-12-31", metricas: metricas(receta!) }, "alta");
  const lineas = bache.insumos.filter((i) => i.tipo === "fermentable");
  assert.deepEqual(
    lineas.map((l) => [l.insumoCatalogoId, l.nombre, l.alergenos.estado, [...l.alergenos.codigos]]),
    casos.map(([insumoId, nombre, estado, codigos]) => [insumoId, nombre.trim(), estado, codigos]),
  );
});

test("una malta sin precio y sin ficha avisa que quedó en 0, y solo al importarla", () => {
  const con = (fermentable: object) => normalizarReceta({ ...RECETAS_EJEMPLO[0], fermentables: [fermentable] });
  const suelta = { id: "f1", nombre: "Pils", kg: 5, ppg: 37, lovibond: 2 };
  const sinPrecio = (avisos: string[]) => avisos.filter((a) => /sin precio/.test(a));
  for (const costoKgCop of [undefined, null]) {
    const { receta, avisos } = con({ ...suelta, costoKgCop });
    assert.equal(receta!.fermentables[0].costoKgCop, 0);
    assert.equal(sinPrecio(avisos).length, 1);
    assert.match(sinPrecio(avisos)[0], /Pils: sin precio, quedó en 0$/);
    assert.deepEqual(sinPrecio(normalizarReceta(receta).avisos), []);
  }
  const conFicha = RECETAS_EJEMPLO[0].fermentables[0];
  const r = con({ id: "f1", nombre: "x", insumoId: conFicha.insumoId, kg: 5, ppg: 37, lovibond: 2 });
  assert.ok(r.receta!.fermentables[0].costoKgCop > 0);
  assert.deepEqual(sinPrecio(r.avisos), []);
  assert.deepEqual(sinPrecio(con({ ...suelta, costoKgCop: 0 }).avisos), []);
  const lupulo = { id: "l1", nombre: "Uno de la finca", gramos: 20, uso: "hervor", minutos: 60, alfaAcidos: 5 };
  assert.deepEqual(sinPrecio(normalizarReceta({ ...RECETAS_EJEMPLO[0], lupulos: [lupulo] }).avisos), []);
});
