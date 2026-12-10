/**
 * Pruebas del área planta: carbonatación, envasado, refractómetro, costeo e impuestos.
 * Correr con: npx tsx --test pruebas/planta.test.ts
 * Los valores esperados salen de referencias independientes (auditoría del 2026-11-20):
 * ISA para la presión, ajuste de deLange (BYO) para el CO₂, tabla de la Homebrewers Association
 * para la línea, fórmula de Hall para el ABV y Ley 223 de 1995 / ET art. 475 para los impuestos.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularFisicaAltitud } from "../lib/brewing/calculos";
import {
  calcularCarbonatacionAltura,
  calcularCosteoLote,
  corregirRefractometro,
  desglosarPrecioPublico,
  FACTOR_AZUCAR_PRIMING,
  litrosParaEmbotellar,
  precioPublicoSugerido,
  type ParametrosCosteo,
} from "../lib/brewing/planta";
import { ajustesPlantaDe } from "../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { CATALOGO_LEVADURAS } from "../lib/brewing/catalogo-insumos";
import type { IdZonaColombia, RecetaCervecera } from "../lib/brewing/types";

const cerca = (real: number, esperado: number, tolerancia: number, nombre: string) =>
  assert.ok(Math.abs(real - esperado) <= tolerancia, `${nombre}: ${real} (esperado ${esperado} ± ${tolerancia})`);

const zona = (zonaId: IdZonaColombia) =>
  calcularFisicaAltitud({ zonaId, altitudManualM: 0, tempAmbienteManualC: 20 });
const bogota = zona("bogota");
const medellin = zona("medellin");
const nivelMar = zona("nivel-mar");

/** Referencia escrita aparte: deLange, V = P_abs·(0.01821 + 0.090115·e^(−(T°F−32)/43.11)) − 0.003342 */
const volDeLange = (psiAbs: number, tC: number) =>
  psiAbs * (0.01821 + 0.090115 * Math.exp(-(tC * 1.8) / 43.11)) - 0.003342;

const machete = RECETAS_EJEMPLO[0];
const parametrosDe = (receta: RecetaCervecera): ParametrosCosteo => ajustesPlantaDe(receta);
/** Sobre de US-05 en el catálogo (Distrines, 10-dic-2026: $17.500; antes $19.500). */
const SOBRE_US05 = CATALOGO_LEVADURAS.find((l) => l.id === "us-05")!.costoSobreCop;

test("P2: el priming se calcula sobre los litros embotellados (con la merma)", () => {
  // 20 L al fermentador con 8 % de merma → 18.4 L en el balde
  const litros = litrosParaEmbotellar(20, 8, null);
  cerca(litros, 18.4, 1e-9, "litros auto");
  assert.equal(litrosParaEmbotellar(20, 8, 15), 15, "litros escritos a mano");
  const r = calcularCarbonatacionAltura(2.8, 3, 20, litros, medellin);
  cerca(r.litrosEmbotellados, 18.4, 1e-9, "litros usados");
  // Volumen real en botella = residual + CO₂ del azúcar repartido en los litros REALES
  const volReal = r.co2ResidualVol + r.azucarCanaGramos / (4.0 * 18.4);
  cerca(volReal, 2.8, 0.05, "volumen real con 18.4 L (antes 2.98)");
  // Caso de planta: 1000 L con 12 % de merma → 880 L; no debe pasar de 3 vol
  const planta = calcularCarbonatacionAltura(2.8, 3, 20, litrosParaEmbotellar(1000, 12, null), medellin);
  cerca(planta.co2ResidualVol + planta.azucarCanaGramos / (4.0 * 880), 2.8, 0.05, "1000 L");
});

test("P2/P11: el aviso de botella sale de la presión en el vidrio, no de los volúmenes", () => {
  // 3.0 vol a 25 °C: 45.4 psi a nivel del mar y 49.4 psi en Bogotá (deLange)
  const mar = calcularCarbonatacionAltura(3.0, 3, 20, 20, nivelMar, { tempBotellaC: 25 });
  const bog = calcularCarbonatacionAltura(3.0, 3, 20, 20, bogota, { tempBotellaC: 25 });
  cerca(mar.psiBotella, 45.4, 0.1, "botella a nivel del mar");
  cerca(bog.psiBotella, 49.4, 0.1, "botella en Bogotá");
  assert.equal(mar.nivelPresionBotella, "normal", "3 vol a nivel del mar es el límite clásico");
  assert.equal(bog.nivelPresionBotella, "alta", "la misma cerveza en Bogotá pide botella gruesa");
  const ale = calcularCarbonatacionAltura(2.4, 3, 20, 20, bogota, { tempBotellaC: 25 });
  assert.equal(ale.nivelPresionBotella, "normal");
  const exceso = calcularCarbonatacionAltura(4.0, 3, 20, 20, bogota, { tempBotellaC: 30 });
  assert.equal(exceso.nivelPresionBotella, "extrema");
});

test("presión de barril: caso Bogotá 2.5 vol a 3 °C y rejilla contra deLange", () => {
  const r = calcularCarbonatacionAltura(2.5, 3, 20, 50, bogota);
  cerca(r.psiManometroLocal, 14.92, 0.05, "manómetro Bogotá");
  cerca(r.psiNivelMar, 10.9, 0.05, "a nivel del mar");
  cerca(r.co2ResidualVol, 0.61, 0.03, "CO₂ residual a 20 °C en Bogotá");
  for (const fisica of [nivelMar, medellin, zona("oriente"), bogota]) {
    for (let vol = 2.2; vol <= 3.0001; vol += 0.2) {
      for (const t of [-2, 0, 3, 6, 10]) {
        const c = calcularCarbonatacionAltura(vol, t, 20, 20, fisica);
        const real = volDeLange(c.psiManometroLocal + fisica.presionPsiAbs, t);
        cerca(real, vol, 0.02, `${fisica.altitudMetros} m, ${vol.toFixed(1)} vol, ${t} °C`);
      }
    }
  }
});

test("P8: a volúmenes bajos el mínimo de 0 psi se aplica después de sumar la altitud", () => {
  const bog = calcularCarbonatacionAltura(1.2, 3, 20, 50, bogota);
  cerca(bog.psiManometroLocal, 1.6, 0.1, "Bogotá 1.2 vol (antes 4.0)");
  assert.equal(bog.psiNivelMar, 0);
  const med = calcularCarbonatacionAltura(1.2, 3, 20, 50, medellin);
  cerca(med.psiManometroLocal, 0, 0.1, "Medellín 1.2 vol (antes 2.4)");
  // A nivel del mar 1.2 vol a 3 °C pide menos de 1 atm: se avisa
  const mar = calcularCarbonatacionAltura(1.2, 3, 20, 50, nivelMar);
  assert.equal(mar.psiManometroLocal, 0);
  assert.equal(mar.objetivoBajoParaTemperatura, true);
});

test("P9: línea de chopera con la tabla HBA, diámetro y altura del grifo", () => {
  const base = calcularCarbonatacionAltura(2.5, 3, 20, 50, bogota);
  cerca(base.largoLineaMinimoTeoricoMetros, 1.41, 0.02, "3/16 a nivel del grifo (antes 1.93)");
  cerca(base.largoLineaChoperaMetros, 2.83, 0.02, "sugerencia práctica: 2× el balance, máx. 3 m");
  // 3.0 vol en Bogotá: 20 psi → balance 1.94 m; el doble pasaría de 3 m y se topa
  const alta = calcularCarbonatacionAltura(3.0, 3, 20, 50, bogota);
  assert.equal(alta.largoLineaChoperaMetros, 3, "tope de 3 m en 3/16");
  const baja = calcularCarbonatacionAltura(1.2, 3, 20, 50, bogota);
  assert.ok(baja.largoLineaChoperaMetros < 0.5, "a 1.6 psi no se sugieren 3 m de 3/16");
  assert.equal(baja.lineaCasiSinFreno, true);
  const alto = calcularCarbonatacionAltura(2.5, 3, 20, 50, bogota, { alturaGrifoM: 1 });
  cerca(alto.largoLineaMinimoTeoricoMetros, 1.25, 0.02, "grifo 1 m arriba");
  const cuarto = calcularCarbonatacionAltura(2.5, 3, 20, 50, bogota, { tubo: "vinilo-1-4" });
  cerca(cuarto.largoLineaMinimoTeoricoMetros, 4.98, 0.03, "vinilo 1/4");
  cerca(cuarto.largoLineaChoperaMetros, 4.98, 0.03, "en 1/4 la sugerida es la de balance");
});

test("P10: modelo válido con calor y avisos de temperatura y presión", () => {
  // deLange en Medellín: 2.8 vol a 25 °C = 43.9 psi (el polinomio viejo daba 40.5)
  const caliente = calcularCarbonatacionAltura(2.8, 25, 20, 50, medellin);
  cerca(caliente.psiManometroLocal, 43.9, 0.15, "2.8 vol a 25 °C");
  assert.equal(caliente.avisoTemperaturaAlta, true);
  assert.equal(caliente.avisoPresionAlta, true);
  const tibio = calcularCarbonatacionAltura(2.4, 20, 20, 50, medellin);
  cerca(tibio.psiManometroLocal, 29.7, 0.15, "2.4 vol a 20 °C");
  const frio = calcularCarbonatacionAltura(2.6, 3, 20, 50, medellin);
  assert.equal(frio.avisoTemperaturaAlta, false);
  assert.equal(frio.avisoPresionAlta, false);
});

test("P14: miel en el priming (×1.35 de la sacarosa) y demás azúcares", () => {
  const r = calcularCarbonatacionAltura(2.6, 3, 20, 20, medellin);
  cerca(r.mielGramos / r.azucarCanaGramos, 1.35, 1e-9, "miel");
  cerca(r.dextrosaGramos / r.azucarCanaGramos, 1.09, 1e-9, "dextrosa");
  cerca(r.panelaGramos / r.azucarCanaGramos, 1.12, 1e-9, "panela");
  assert.equal(FACTOR_AZUCAR_PRIMING.miel, 1.35);
  // Estequiometría: 0.69 hexosas·(88/180) + 0.085 disacáridos·(176/342) frente a 176/342
  const co2Miel = 0.69 * (88 / 180) + 0.085 * (176 / 342);
  cerca(176 / 342 / co2Miel, 1.35, 0.01, "factor teórico de la miel");
});

test("CO₂ de barril: 50 L en Bogotá a 2.5 vol ≈ 0.35 kg sin purgas", () => {
  const r = calcularCarbonatacionAltura(2.5, 3, 20, 50, bogota);
  cerca((r.gramosCo2PorLitroBarril * 50) / 1000, 0.354, 0.01, "kg de CO₂");
});

test("P12: refractómetro con ABV de Hall y aviso de modelo incierto", () => {
  const r = corregirRefractometro(18, 7, 1.04);
  cerca(r.ogCorregida, 1.071, 0.0005, "OG");
  cerca(r.fgCorregida, 1.008, 0.0005, "FG");
  cerca(r.abvReal, 8.67, 0.05, "ABV Hall (antes 8.3)");
  cerca(r.atenuacionAparentePct, 88.8, 0.2, "AA");
  assert.equal(r.fueraDeRango, false);
  const denso = corregirRefractometro(24, 10, 1.04);
  assert.equal(denso.fueraDeRango, true, "cúbica 1.0055 contra lineal 1.0138");
  cerca(corregirRefractometro(14.8, 6.8, 1.04).fgCorregida, 1.011, 0.002, "FG Terrill");
  assert.equal(corregirRefractometro(18, 0, 1.04).lecturaDudosa, true);
});

test("costeo: reproduce los casos verificados con los valores por defecto", () => {
  const r = calcularCosteoLote(machete, parametrosDe(machete));
  assert.equal(r.costoTotalLoteCop, 325145);
  cerca(r.litrosEnvasados, 46, 1e-9, "litros");
  assert.equal(r.costoPorLitroCop, 7068);
  assert.equal(r.costoBotella330Cop, 3783);
  const grande: RecetaCervecera = {
    ...machete,
    volumenFinalLitros: 1000,
    fermentables: machete.fermentables.map((f) => ({ ...f, kg: f.kg * 20 })),
    lupulos: machete.lupulos.map((l) => ({ ...l, gramos: l.gramos * 20 })),
    sobresLevadura: 60,
  };
  const g = calcularCosteoLote(grande, { ...parametrosDe(grande), mermaEnvasadoPct: 12 });
  assert.equal(g.costoTotalLoteCop, 5552900);
  cerca(g.litrosEnvasados, 880, 1e-9, "litros 1000 L");
  assert.equal(g.operativoNoEscala, true, "avisa que el gas de 50 L no escala a 1000 L");
});

test("P3: impuesto al consumo (48 %) e IVA (19 % sin el consumo) separan público y neto", () => {
  const imp = { impuestoConsumoPct: 48, ivaPct: 19 };
  const d = desglosarPrecioPublico(14000, 3405, imp);
  cerca(d.ingresoNetoCop, 14000 / 1.67, 1, "neto");
  cerca(d.impuestoConsumoCop, (14000 / 1.67) * 0.48, 1, "consumo");
  cerca(d.ivaCop, (14000 / 1.67) * 0.19, 1, "IVA");
  cerca(d.ingresoNetoCop + d.impuestoConsumoCop + d.ivaCop, 14000, 2, "suma");
  // La pinta de Machete a $14.000 al público: el líquido pesa 40.6 % del neto, no 24 %
  cerca(d.pctCostoSobreNeto, 40.6, 0.1, "% de costo sobre el neto");
  const sugerido = precioPublicoSugerido(3405, 24, imp);
  assert.ok(sugerido >= 23500 && sugerido <= 24000, `pinta sugerida ${sugerido}`);
  assert.equal(sugerido % 500, 0);
  // Tarifas editables: sin impuestos el precio es todo neto
  assert.equal(desglosarPrecioPublico(10000, 2000, { impuestoConsumoPct: 0, ivaPct: 0 }).ingresoNetoCop, 10000);
  const r = calcularCosteoLote(machete, parametrosDe(machete));
  cerca(r.pinta.pctCostoSobreNeto, 24, 0.5, "el sugerido deja el costo en ~24 % del neto");
  const fijado = calcularCosteoLote(machete, { ...parametrosDe(machete), precioPintaPublicoCop: 14000 });
  assert.equal(fijado.pinta.precioPublicoCop, 14000);
  cerca(fijado.pinta.pctCostoSobreNeto, 39.9, 0.2, "precio fijado a mano");
});

test("P6: levadura en sobre, ladrillo o reinoculada", () => {
  const grande: RecetaCervecera = { ...machete, volumenFinalLitros: 1000, sobresLevadura: 60 };
  const base = parametrosDe(grande);
  assert.equal(calcularCosteoLote(grande, base).costoLevaduraCop, 60 * SOBRE_US05, "60 sobres");
  const ladrillo = calcularCosteoLote(grande, {
    ...base,
    formatoLevadura: "ladrillo",
    precioLadrillo500gCop: 380000,
  });
  // 60 × 11.5 g = 690 g a $380.000 / 500 g
  assert.equal(ladrillo.costoLevaduraCop, Math.round((690 * 380000) / 500));
  const reinoculada = calcularCosteoLote(grande, { ...base, usosLevadura: 4 });
  assert.equal(reinoculada.costoLevaduraCop, Math.round((60 * SOBRE_US05) / 4));
});

test("P5: costos operativos por litro, mano de obra y fijos del mes", () => {
  const base = parametrosDe(machete);
  // 32.000 y 18.000 por lote de 50 L = 640 y 360 $/L: mismo total en 50 L
  const porLitro = { ...base, modoCostosOperativos: "litro" as const, costoGasEnergiaCop: 640, costoInsumosVariosCop: 360 };
  assert.equal(calcularCosteoLote(machete, porLitro).costoTotalLoteCop, 325145);
  const grande: RecetaCervecera = { ...machete, volumenFinalLitros: 1000 };
  const g = calcularCosteoLote(grande, porLitro);
  assert.equal(g.costoOperativoCop, 1000 * 1000, "escala con el volumen");
  assert.equal(g.operativoNoEscala, false);
  const conFijos = calcularCosteoLote(machete, {
    ...base,
    costoManoObraCop: 120000,
    costosFijosMesCop: 2000000,
    litrosEnvasadosMes: 2000,
  });
  // 2.000.000 / 2000 L = $1000 por litro × 46 L
  assert.equal(conFijos.costosFijosProrrateadosCop, 46000);
  assert.equal(conFijos.costoTotalLoteCop, 325145 + 120000 + 46000);
  assert.equal(conFijos.costoPorLitroSinManoObraCop, 7068, "el costo sin mano de obra se conserva");
});

test("CO₂ y priming entran al barril y a la botella", () => {
  const carb = calcularCarbonatacionAltura(2.5, 3, 20, 46, bogota);
  const r = calcularCosteoLote(machete, {
    ...parametrosDe(machete),
    precioCo2KgCop: 10000,
    gramosCo2PorLitroBarril: carb.gramosCo2PorLitroBarril,
    precioAzucarPrimingKgCop: 4500,
    gramosAzucarPrimingPorLitro: carb.azucarCanaGramos / 46,
  });
  // 7.12 g/L × 1.2 (purgas) × $10/g ≈ $85 por litro
  cerca(r.costoCo2PorLitroCop, 85.5, 1, "CO₂ por litro");
  cerca(r.costoBarril20LCop, (325145 / 46 + 85.5) * 20, 25, "barril de 20 L con CO₂");
  cerca(r.costoPrimingBotellaCop, (carb.azucarCanaGramos / 46) * 0.33 * 4.5, 1, "priming por botella");
});
