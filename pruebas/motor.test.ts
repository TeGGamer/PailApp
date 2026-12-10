/**
 * Pruebas del motor de cálculo. Correr con: npm test
 * Cada valor esperado sale de una referencia independiente (anotada al lado).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACIDOS,
  acidezDelGrano,
  corregirPhMedido,
  equivalentesPorMol,
  meqParaAcidificarAgua,
  obtenerAcido,
} from "../lib/brewing/ph";
import {
  autocalcularSalesParaObjetivo,
  calcularFisicaAltitud,
  calcularMetricasReceta,
  calcularQuimicaAgua,
  calcularTermodinamicaYAgua,
  corregirRefractometro,
} from "../lib/brewing/calculos";
import { aguaObjetivoDe, aguaOrigenDe, ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { ESTILOS_BJCP } from "../lib/brewing/catalogo-insumos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";

const cerca = (real: number, esperado: number, tolerancia: number, nombre: string) =>
  assert.ok(Math.abs(real - esperado) <= tolerancia, `${nombre}: ${real} (esperado ${esperado} ± ${tolerancia})`);

test("concentración de los ácidos (mmol por ml)", () => {
  // 85 % H3PO4 ≈ 14.7 M; 88 % láctico ≈ 11.8 M
  cerca(obtenerAcido("fosforico-85").mmolPorUnidad, 14.7, 0.15, "fosfórico 85");
  cerca(obtenerAcido("lactico-88").mmolPorUnidad, 11.8, 0.1, "láctico 88");
  cerca(obtenerAcido("citrico").mmolPorUnidad, 5.2, 0.05, "cítrico");
});

test("protones entregados al pH de macerado", () => {
  // Fosfórico a pH 5.2: casi exactamente 1 protón (pKa2 = 7.2)
  cerca(equivalentesPorMol(obtenerAcido("fosforico-85").pKa, 5.2), 1.01, 0.01, "fosfórico");
  // Láctico a pH 5.2: 1 / (1 + 10^(3.86-5.2)) = 0.956
  cerca(equivalentesPorMol(obtenerAcido("lactico-88").pKa, 5.2), 0.956, 0.002, "láctico");
});

test("ejemplo del cervecero: 200 L de mosto de 12 °P de pH 5.5 a 5.2 con fosfórico 85 %", () => {
  const entrada = {
    contexto: "mosto" as const,
    phMedido: 5.5,
    phObjetivo: 5.2,
    tempMuestraC: 22,
    kgGrano: 0,
    tamponKgPh: 38,
    litros: 200,
    platoMosto: 12,
    alcalinidadPpmCaCO3: 0,
  };
  const r = corregirPhMedido({ ...entrada, acidoId: "fosforico-85" });
  assert.equal(r.direccion, "bajar");
  // 200 L × 0.4 × 12 × 0.3 = 288 mEq → 288 / (14.62 × 1.009) ≈ 19.5 ml
  cerca(r.cantidad, 19.5, 0.3, "ml de fosfórico");
  // Regla de campo: ~1 ml de láctico 88 % baja 0.1 a 19 L de mosto → 200 L y 0.3 ≈ 31 ml
  const lactico = corregirPhMedido({ ...entrada, acidoId: "lactico-88" });
  assert.ok(lactico.cantidad > 20 && lactico.cantidad < 35, `láctico ${lactico.cantidad}`);
});

test("agua de lavado: alcalinidad neutralizada según el sistema carbonato", () => {
  // 150 ppm CaCO3 = 3.0 mEq/L. De pH 7.8 a 5.5 queda ~12 % como bicarbonato → ~2.6 mEq/L
  cerca(meqParaAcidificarAgua(1, 150, 7.8, 5.5), 2.62, 0.05, "mEq/L");
  // Agua de ósmosis: casi nada
  assert.ok(meqParaAcidificarAgua(100, 2, 7, 5.6) < 5);
});

test("pH del grano en agua destilada por estilo", () => {
  const porNombre = Object.fromEntries(
    RECETAS_EJEMPLO.map((r) => [r.estiloId, acidezDelGrano(r.fermentables).phDI])
  );
  // Clara > ámbar > stout (Troester: base ~5.7, stout con tostadas ~5.3–5.45)
  assert.ok(porNombre["hoppy-pils"] > porNombre["oatmeal-stout"] + 0.15);
  for (const ph of Object.values(porNombre)) assert.ok(ph > 5.2 && ph < 5.9, `pH DI ${ph}`);
});

test("las dosis sugeridas llevan cada receta de ejemplo a su pH objetivo", () => {
  for (const receta of RECETAS_EJEMPLO) {
    const fisica = calcularFisicaAltitud(receta);
    const agua = calcularTermodinamicaYAgua(receta, fisica);
    const objetivo = aguaObjetivoDe(receta);
    const entrada = {
      origen: aguaOrigenDe(receta),
      acidoId: ajustesPlantaDe(receta).acidoId,
      aguaTotalLitros: agua.aguaTotalLitros,
      aguaEmpasteLitros: agua.aguaEmpasteLitros,
      fermentables: receta.fermentables,
    };
    const sales = autocalcularSalesParaObjetivo(objetivo, entrada);
    const q = calcularQuimicaAgua({ ...entrada, sales });
    cerca(q.phMaceracionEstimado, objetivo.phBase, 0.04, `${receta.nombre} pH`);
    // El ácido sí mueve el pH (fallaba en la versión anterior)
    const conMas = calcularQuimicaAgua({ ...entrada, sales: { ...sales, acidoMl: sales.acidoMl + 10 } });
    assert.ok(conMas.phMaceracionEstimado < q.phMaceracionEstimado - 0.02, `${receta.nombre}: el ácido no baja el pH`);
  }
});

test("cambiar de ácido conserva el efecto", () => {
  const receta = RECETAS_EJEMPLO[0];
  const fisica = calcularFisicaAltitud(receta);
  const agua = calcularTermodinamicaYAgua(receta, fisica);
  const base = {
    origen: aguaOrigenDe(receta),
    aguaTotalLitros: agua.aguaTotalLitros,
    aguaEmpasteLitros: agua.aguaEmpasteLitros,
    fermentables: receta.fermentables,
  };
  const lactico = autocalcularSalesParaObjetivo(aguaObjetivoDe(receta), { ...base, acidoId: "lactico-88" });
  const fosforico = autocalcularSalesParaObjetivo(aguaObjetivoDe(receta), { ...base, acidoId: "fosforico-85" });
  if (lactico.acidoMl > 0) assert.ok(fosforico.acidoMl < lactico.acidoMl, "el fosfórico 85 % es más concentrado");
});

test("recetas de ejemplo dentro de estilo y refractómetro de Terrill", () => {
  for (const receta of RECETAS_EJEMPLO) {
    const fisica = calcularFisicaAltitud(receta);
    const agua = calcularTermodinamicaYAgua(receta, fisica);
    const m = calcularMetricasReceta(receta, fisica, agua);
    const estilo = ESTILOS_BJCP.find((e) => e.id === receta.estiloId)!;
    assert.ok(m.og >= estilo.ogMin && m.og <= estilo.ogMax, `${receta.nombre} OG ${m.og}`);
    assert.ok(m.ibuRealAltura >= estilo.ibuMin && m.ibuRealAltura <= estilo.ibuMax, `${receta.nombre} IBU ${m.ibuRealAltura}`);
  }
  // Terrill: 14.8 → 6.8 °Bx con WCF 1.04 ≈ 1.011
  cerca(corregirRefractometro(14.8, 6.8, 1.04).fgCorregida, 1.011, 0.002, "FG Terrill");
});

test("catálogo de ácidos sin duplicados", () => {
  assert.equal(new Set(ACIDOS.map((a) => a.id)).size, ACIDOS.length);
});
