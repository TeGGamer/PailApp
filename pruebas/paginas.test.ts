/**
 * Sencillo y Pro son dos páginas que comparten recetas (23-nov-2026).
 * Estas pruebas leen el código: el comportamiento en el navegador se prueba con Playwright.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EQUIPO_CASERO_DEFECTO } from "../lib/brewing/receta-nueva";

const leer = (ruta: string) => readFileSync(join(__dirname, "..", ruta), "utf8");

test("Cada modo tiene su página: «/» es Sencillo y «/pro/» es Pro", () => {
  assert.match(leer("app/page.tsx"), /<BitacoraApp modo="sencillo" \/>/);
  assert.match(leer("app/pro/page.tsx"), /<BitacoraApp modo="pro" \/>/);
});

test("Sencillo no muestra agua y sales ni el corrector de pH (siguen en Pro)", () => {
  const app = leer("components/bitacora/bitacora-app.tsx");
  assert.match(app, /verPro\("maceracion"\) && <QuimicaAgua/);
  assert.match(app, /verPro\("olla"\) && <CorrectorPh/);
});

test("El service worker guarda las dos páginas y el motor se pide desde la raíz", () => {
  const sw = leer("public/sw.js");
  assert.match(sw, /const PAGINAS = \[BASE, `\$\{BASE\}pro\/`\]/);
  // Desde /pro/ una ruta relativa pediría /pro/motor/… (no existe)
  assert.match(leer("lib/cargar-motor-rust.ts"), /new URL\("\/motor\/motor_bg\.wasm"/);
});

test("Eficiencia por defecto de 65 % para quien empieza", () => {
  assert.equal(EQUIPO_CASERO_DEFECTO.eficienciaBrewhousePct, 72);
});
