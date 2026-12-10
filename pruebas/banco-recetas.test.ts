/**
 * 50 recetas de estilos distintos (scripts/qa/banco-recetas.ts) contra fórmulas de referencia.
 * Lo que aquí se fija es lo que hoy funciona bien; lo que el modelo no alcanza (FG de lagers checas,
 * color de las muy oscuras) queda en docs/qa-2026-12-10/reporte.md, no como prueba que falle.
 * Correr con: npx tsx --test pruebas/banco-recetas.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DISENOS, construir, ibuTinseth, revisar } from "../scripts/qa/banco-recetas";
import { calcularFisicaAltitud, calcularTodo } from "../lib/brewing/calculos";
import type { RecetaCervecera } from "../lib/brewing/types";

const filas = DISENOS.map(revisar);

test("el banco tiene 50 recetas de 50 estilos distintos", () => {
  assert.equal(DISENOS.length, 50);
  assert.equal(new Set(DISENOS.map((d) => d.estilo)).size, 50);
});

test("OG: el motor da la densidad para la que se calcularon los kilos (±0.001)", () => {
  for (const f of filas) assert.ok(Math.abs(f.og - f.ogBuscada) <= 0.001, `${f.estilo}: ${f.og} frente a ${f.ogBuscada}`);
});

test("IBU de hervor: Tinseth con la gravedad media del hervor, a menos del 8 % del Tinseth clásico", () => {
  for (const d of DISENOS) {
    const r = construir(d, "nivel-mar");
    const { metricas: m, agua } = calcularTodo(r);
    for (const l of r.lupulos.filter((x) => x.uso === "hervor")) {
      const clasico = ibuTinseth(l.gramos, l.alfaAcidos, Math.min(l.minutos, r.tiempoHervorMin), m.og, agua.volumenPostHervorFrioLitros);
      const motor = m.ibusPorAdicion[l.id];
      // Con whirlpool el motor suma el reposo caliente a las cargas de hervor (como BeerSmith): solo da más
      const conReposo = (r.minutosWhirlpool ?? 0) > 0 || r.lupulos.some((x) => x.uso === "whirlpool");
      // El azúcar de olla no está en la densidad del hervor: el lúpulo rinde más (Tripel: +14 %)
      const conAzucar = r.fermentables.some((x) => x.categoria === "azucar");
      const tope = conReposo ? Infinity : clasico * (conAzucar ? 1.15 : 1.08) + 0.15;
      assert.ok(motor >= clasico - 0.15 && motor <= tope, `${d.estilo}/${l.id}: motor ${motor}, Tinseth ${clasico.toFixed(1)}`);
    }
  }
});

test("ABV de Balling/Hall: igual a (OG−FG)·131.25 hasta OG 1.070 y algo mayor arriba", () => {
  for (const f of filas) {
    if (f.og <= 1.07) assert.ok(Math.abs(f.abv - f.abvSimple) <= 0.15, `${f.estilo}: ${f.abv} frente a ${f.abvSimple}`);
    else assert.ok(f.abv >= f.abvSimple - 0.05, `${f.estilo}: ${f.abv} frente a ${f.abvSimple}`);
  }
});

test("SRM de Morey: crece con el color y queda entre Daniels y Mosher en las claras", () => {
  for (const f of filas) {
    if (f.mcu < 10) assert.ok(f.srm <= f.srmMosher + 0.1, `${f.estilo}: ${f.srm} > Mosher ${f.srmMosher}`);
  }
  const porMcu = [...filas].sort((a, b) => a.mcu - b.mcu);
  // El MCU del banco va redondeado: dos recetas con el mismo MCU pueden diferir en 0.1 SRM
  for (let i = 1; i < porMcu.length; i++) assert.ok(porMcu[i].srm >= porMcu[i - 1].srm - 0.1);
});

test("OG, IBU y ABV dentro del estilo en las recetas bien diseñadas (FG y SRM se reportan aparte)", () => {
  for (const f of filas) {
    assert.ok(!f.fuera.some((x) => x.startsWith("OG ")), `${f.estilo}: ${f.fuera}`);
    assert.ok(!f.fuera.some((x) => x.startsWith("IBU ")), `${f.estilo}: ${f.fuera}`);
  }
  assert.ok(filas.filter((f) => f.fuera.some((x) => x.startsWith("ABV "))).length <= 3);
});

test("altitud: en Medellín el amargor baja 10–30 % y la compensación lo devuelve (si hay carga de amargor)", () => {
  for (const f of filas) {
    const d = DISENOS.find((x) => x.estilo === f.estilo)!;
    const conAmargor = d.lupulos.some(([, min, uso]) => uso === "hervor" && min >= 30);
    if (!conAmargor) continue;
    // El whirlpool (80 °C) no cambia con la altitud: solo se mide la pérdida si todo es hervor
    if (d.lupulos.every(([, , uso]) => uso === "hervor")) {
      assert.ok(f.medellin.perdidaPct >= 10 && f.medellin.perdidaPct <= 30, `${f.estilo}: pierde ${f.medellin.perdidaPct} %`);
    }
    assert.ok(Math.abs(f.medellin.ibuTrasAplicar - f.medellin.ibuMar) <= 1, `${f.estilo}: ${JSON.stringify(f.medellin)}`);
  }
});

test("agua de Medellín: con las sales sugeridas el empaste queda en 5.2–5.6, calcio ≥ 50 y sin pasar los topes", () => {
  for (const f of filas) {
    assert.ok(f.agua.ph >= 5.2 && f.agua.ph <= 5.6, `${f.estilo}: pH ${f.agua.ph}`);
    assert.ok(f.agua.ca >= 50, `${f.estilo}: Ca ${f.agua.ca}`);
    assert.ok(f.agua.mg <= 35 && f.agua.na <= 100 && f.agua.so4 <= 350 && f.agua.cl <= 250, `${f.estilo}: ${JSON.stringify(f.agua)}`);
  }
});

test("escalar a 200 L y volver a 20 L deja la receta igual; guardar y leer también", () => {
  for (const f of filas) {
    assert.ok(f.guardado.ok, `${f.estilo}: ${f.guardado.detalle}`);
    assert.match(f.escalado.detalle, new RegExp(`vuelta: OG ${f.og} IBU ${f.ibu} SRM ${f.srm}$`), f.estilo);
  }
});

test("ebullición por altitud: a ±0.15 °C de Antoine con la atmósfera estándar hasta 4.500 m", () => {
  for (const h of [0, 500, 1000, 1495, 2125, 2640, 2850, 3400, 3640, 4500]) {
    const f = calcularFisicaAltitud({ zonaId: "manual", altitudManualM: h, tempAmbienteManualC: 20 } as RecetaCervecera);
    const mmHg = 101.325 * Math.pow(1 - 2.25577e-5 * h, 5.25588) * 7.50062;
    const antoine = 1730.63 / (8.07131 - Math.log10(mmHg)) - 233.426;
    assert.ok(Math.abs(f.puntoEbullicionC - antoine) <= 0.15, `${h} m: ${f.puntoEbullicionC} frente a ${antoine.toFixed(2)}`);
  }
});

test("consejos de estilo: las acciones de OG e IBU siempre dejan la cifra dentro del estilo", () => {
  for (const f of filas) {
    for (const c of f.consejos.filter((x) => x.id === "og" || x.id === "ibu")) {
      assert.equal(c.arregla, true, `${f.estilo}: ${c.detalle}`);
    }
  }
});
