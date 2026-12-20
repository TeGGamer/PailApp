/**
 * Módulos pequeños que no tenían pruebas: paquete Colombia, vasos, utilidades y plataforma.
 * Correr con: npx tsx --test pruebas/modulos-sueltos.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { CAMPOS_PRECIO_PLANTA, PAQUETE_COLOMBIA } from "../lib/regiones/colombia";
import { FORMAS_VASO, NOMBRES_VASO, formaVasoPorEstilo } from "../lib/carta/vasos";
import { cn } from "../lib/utils";
import { cancelarAlarmasNativas, esAppMovil, esTauri, programarAlarmasNativas } from "../lib/plataforma";

test("paquete Colombia: país, moneda y tarifas vigentes (48 % consumo, 19 % IVA, 8 % bares)", () => {
  assert.equal(PAQUETE_COLOMBIA.pais, "CO");
  assert.equal(PAQUETE_COLOMBIA.monedaPrecios, "COP");
  assert.deepEqual(PAQUETE_COLOMBIA.impuestos, { impuestoConsumoPct: 48, ivaPct: 19, impuestoBarPct: 8 });
});

test("paquete Colombia: zonas con Medellín a 1.495 m y aguas de acueducto sin la ósmosis", () => {
  const medellin = PAQUETE_COLOMBIA.zonas.find((z) => z.id === "medellin");
  assert.equal(medellin?.altitudMetros, 1495);
  assert.ok(PAQUETE_COLOMBIA.aguasOrigen.length > 0);
  assert.ok(!PAQUETE_COLOMBIA.aguasOrigen.some((a) => a.id === "osmosis-inversa"));
  assert.ok(PAQUETE_COLOMBIA.aguasOrigen.some((a) => a.id === "epm-medellin"));
});

test("paquete Colombia: los campos de precio de planta son números positivos", () => {
  assert.deepEqual([...CAMPOS_PRECIO_PLANTA].sort(), Object.keys(PAQUETE_COLOMBIA.preciosPlanta).sort());
  for (const k of CAMPOS_PRECIO_PLANTA) {
    const v = PAQUETE_COLOMBIA.preciosPlanta[k];
    assert.ok(typeof v === "number" && Number.isFinite(v) && v > 0, `${k}: ${v}`);
  }
});

test("vasos: cada forma tiene nombre y cada familia de estilo su vaso", () => {
  for (const f of FORMAS_VASO) assert.ok(NOMBRES_VASO[f]);
  const casos: [string, string][] = [
    ["German Pils (Pilsner alemana)", "pilsner"],
    ["Munich Helles", "pilsner"],
    ["Märzen", "pilsner"],
    ["Schwarzbier", "pilsner"],
    ["Weissbier", "weizen"],
    ["Dunkles Weissbier", "weizen"],
    ["Witbier", "weizen"],
    ["American Wheat Beer", "weizen"],
    ["Irish Stout", "nonic"],
    ["Baltic Porter", "nonic"],
    ["Belgian Tripel", "tulipa"],
    ["Saison", "tulipa"],
    ["Double IPA", "tulipa"],
    ["American IPA", "pinta"],
    ["American Pale Ale", "pinta"],
  ];
  for (const [estilo, vaso] of casos) assert.equal(formaVasoPorEstilo(estilo), vaso, estilo);
});

test("vasos: sin estilo o con texto vacío, pinta", () => {
  assert.equal(formaVasoPorEstilo(undefined), "pinta");
  assert.equal(formaVasoPorEstilo(""), "pinta");
});

test("cn: une solo las clases que existen", () => {
  assert.equal(cn("a", false, null, undefined, "b", ""), "a b");
  assert.equal(cn(), "");
});

test("plataforma fuera de Tauri: no es app y las alarmas nativas no hacen nada ni fallan", async () => {
  assert.equal(esTauri(), false);
  assert.equal(esAppMovil(), false);
  const alarma = { id: 1, titulo: "Lúpulo", cuerpo: "Echa el Cascade", en: new Date(Date.now() + 60_000) };
  await assert.doesNotReject(programarAlarmasNativas([alarma]));
  await assert.doesNotReject(cancelarAlarmasNativas([1]));
  await assert.doesNotReject(programarAlarmasNativas([]));
});
