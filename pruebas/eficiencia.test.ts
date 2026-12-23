/**
 * Pruebas de eficiencia medida y aprendida.
 * Correr con: npx tsx --test pruebas/eficiencia.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cambioDeMetodo,
  diagnosticoCoccion,
  eficienciaAprendida,
  eficienciaDe,
  eficienciaMedida,
  potencialPuntosLitro,
  type CoccionRegistrada,
} from "../lib/brewing/eficiencia";
import { calcularTodo } from "../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";

const potencial = potencialPuntosLitro([{ kg: 5, ppg: 37 }]);

const coccion = (fecha: string, ferm: number | null, extra: Partial<CoccionRegistrada> = {}): CoccionRegistrada => ({
  id: `r|${fecha}`,
  fecha,
  recetaId: "r",
  recetaNombre: "Prueba",
  metodo: "lavado",
  potencial,
  eficienciaPlanPct: 72,
  ogPlan: 1.054,
  // Densidad que da esa eficiencia con 20 L en el fermentador
  ...(ferm !== null ? { fermentador: { litros: 20, caliente: false, densidad: 1 + (ferm / 100) * potencial / 20 / 1000 } } : {}),
  ...extra,
});

test("fórmula: puntos × litros ÷ potencial del grano (5 kg de pale = 1544 puntos-litro)", () => {
  assert.equal(Math.round(potencial), 1544);
  assert.equal(Math.round(eficienciaMedida(1.045, 27, potencial)!), 79);
  assert.equal(Math.round(eficienciaMedida(1.054, 20, potencial)!), 70);
  assert.equal(eficienciaMedida(1.0, 20, potencial), null);
  assert.equal(eficienciaMedida(1.05, 20, 0), null);
});

test("la fórmula cuadra con el motor: la OG prevista da la eficiencia de la receta", () => {
  const r = RECETAS_EJEMPLO[0];
  const { metricas } = calcularTodo(r);
  const e = eficienciaMedida(metricas.og, r.volumenFinalLitros, potencialPuntosLitro(r.fermentables))!;
  assert.ok(Math.abs(e - r.eficienciaBrewhousePct) < 1.5, `${e} vs ${r.eficienciaBrewhousePct}`);
});

test("litros en caliente: se descuenta el 4 %", () => {
  const c = coccion("2026-11-01", null, { prehervor: { litros: 28.125, caliente: true, densidad: 1.045 } });
  assert.equal(Math.round(eficienciaDe(c, "prehervor")!), 79);
});

test("aprendida: últimas 5, pesa más lo reciente, descarta lo absurdo y separa por método", () => {
  assert.equal(eficienciaAprendida([], "lavado"), null);
  const una = eficienciaAprendida([coccion("2026-11-01", 70)], "lavado")!;
  assert.deepEqual(una, { pct: 70, n: 1, confiable: false });
  const historial = [
    coccion("2026-11-01", 66),
    coccion("2026-11-02", 68),
    coccion("2026-11-03", 70),
    coccion("2026-11-04", 45, { id: "r|mala" }), // medida mal tomada: se descarta
    coccion("2026-11-05", 72),
    coccion("2026-10-01", 50, { id: "r|vieja" }), // la sexta más vieja no entra
    coccion("2026-11-06", 60, { metodo: "sin-lavado", id: "r|biab" }),
    coccion("2026-11-07", null, { id: "r|sinferm" }), // sin fermentador: no cuenta
  ];
  const a = eficienciaAprendida(historial, "lavado")!;
  assert.equal(a.n, 4);
  assert.equal(a.confiable, true);
  // pesos por recencia: 72×5, 70×3, 68×2, 66×1 (la de 45 tenía peso 4 y salió)
  assert.equal(a.pct, Math.round((72 * 5 + 70 * 3 + 68 * 2 + 66 * 1) / 11));
  assert.equal(eficienciaAprendida(historial, "sin-lavado")!.pct, 60);
});

test("diagnóstico: litros que se quedan entre la olla y el fermentador, y medidas que no cuadran", () => {
  const c = coccion("2026-11-01", 70, {
    prehervor: { litros: 27, caliente: false, densidad: 1.045 },
    apagar: { litros: 20, caliente: false, densidad: 1.05 },
  });
  const notas = diagnosticoCoccion(c);
  assert.ok(notas.some((n) => /no cuadran/.test(n)), "antes de hervir 79 % y al apagar 65 %: error de medida");
  const sinApagar = diagnosticoCoccion({ ...c, apagar: undefined });
  assert.ok(sinApagar.some((n) => /unos 2\.5 L de mosto/.test(n)), sinApagar.join(" | "));
});

test("cambiar de método mueve la eficiencia solo si seguía en la base", () => {
  assert.deepEqual(cambioDeMetodo({ eficienciaBrewhousePct: 72 }, "sin-lavado"), { modoMacerado: "sin-lavado", eficienciaBrewhousePct: 65 });
  assert.deepEqual(cambioDeMetodo({ eficienciaBrewhousePct: 70 }, "sin-lavado"), { modoMacerado: "sin-lavado" });
  assert.deepEqual(cambioDeMetodo({ modoMacerado: "sin-lavado", eficienciaBrewhousePct: 65 }, "lavado"), {
    modoMacerado: "lavado",
    eficienciaBrewhousePct: 72,
  });
});

test("aprendida: dos del mismo día pesan por cuándo se empezaron, no por su lugar en la lista", () => {
  const primera = coccion("2026-11-01", 60, { id: "a", empezada: 1 });
  const segunda = coccion("2026-11-01", 70, { id: "b", empezada: 2 });
  // Corregir la primera la pasa al principio de la lista.
  for (const historial of [[segunda, primera], [primera, segunda]]) {
    assert.equal(eficienciaAprendida(historial, "lavado")!.pct, 66);
  }
  // Una guardada antes no tiene hora de inicio: cuenta como la más vieja de su día.
  const vieja = coccion("2026-11-01", 60);
  assert.equal(eficienciaAprendida([vieja, segunda], "lavado")!.pct, 66);
});
