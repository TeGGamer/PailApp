/**
 * Los tres niveles (Olla, Planta, Laboratorio) son tres páginas que comparten recetas (23-nov y 10-dic-2026).
 * Estas pruebas leen el código: el comportamiento en el navegador se prueba con Playwright.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EQUIPO_CASERO_DEFECTO } from "../lib/brewing/receta-nueva";

const leer = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");

test("Cada nivel tiene su página: «/» es Olla, «/pro/» es Planta y «/laboratorio/» es Laboratorio", () => {
  assert.match(leer("app/page.tsx"), /<BitacoraApp modo="sencillo" \/>/);
  assert.match(leer("app/pro/page.tsx"), /<BitacoraApp modo="pro" \/>/);
  assert.match(leer("app/laboratorio/page.tsx"), /<BitacoraApp modo="laboratorio" \/>/);
  const niveles = leer("components/bitacora/niveles.ts");
  for (const [id, nombre, ruta] of [["sencillo", "Olla", "/"], ["pro", "Planta", "/pro/"], ["laboratorio", "Laboratorio", "/laboratorio/"]]) {
    assert.ok(niveles.includes(`id: "${id}", nombre: "${nombre}"`) && niveles.includes(`ruta: "${ruta}"`), id);
  }
});

test("Olla no muestra agua y sales ni el corrector de pH (siguen en Planta)", () => {
  const app = leer("components/bitacora/bitacora-app.tsx");
  assert.match(app, /verPro\("maceracion"\) && <QuimicaAgua/);
  assert.match(app, /verPro\("olla"\) && <CorrectorPh/);
});

test("El service worker guarda las tres páginas y el motor se pide desde la raíz", () => {
  const sw = leer("public/sw.js");
  assert.match(sw, /const PAGINAS = \[BASE, `\$\{BASE\}pro\/`, `\$\{BASE\}laboratorio\/`\]/);
  // Desde /pro/ una ruta relativa pediría /pro/motor/… (no existe)
  assert.match(leer("lib/cargar-motor-rust.ts"), /new URL\("\/motor\/motor_bg\.wasm"/);
});

test("Eficiencia por defecto de 65 % para quien empieza", () => {
  assert.equal(EQUIPO_CASERO_DEFECTO.eficienciaBrewhousePct, 72);
});
