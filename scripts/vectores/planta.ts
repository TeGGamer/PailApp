/**
 * Vectores del área planta (lib/brewing/planta.ts): carbonatación, priming, chopera, botella,
 * refractómetro, densímetro, impuestos y costeo. Correr: npx tsx scripts/vectores/planta.ts
 */
import { calcularFisicaAltitud, calcularTodo } from "../../lib/brewing/calculos";
import {
  FACTOR_AZUCAR_PRIMING,
  FECHA_PRECIOS_REFERENCIA,
  GRAMOS_POR_LADRILLO_LEVADURA,
  GRAMOS_POR_SOBRE_LEVADURA,
  GRAMOS_SACAROSA_POR_L_VOL,
  IMPUESTO_CONSUMO_BARES_CO,
  IMPUESTOS_CERVEZA_CO,
  MERMA_CO2_PCT,
  NOMBRE_AZUCAR_PRIMING,
  PRECIO_REFERENCIA_AZUCAR_KG_COP,
  PSI_LIMITE_BOTELLA_ESTANDAR,
  PSI_LIMITE_BOTELLA_GRUESA,
  TUBOS_CHOPERA,
  calcularCarbonatacionAltura,
  calcularCosteoLote,
  corregirDensimetroPorTemperatura,
  corregirRefractometro,
  densidadDesdeBrix,
  desglosarPrecioPublico,
  litrosEnvasadosDe,
  litrosParaEmbotellar,
  precioPublicoSugerido,
  psiAbsParaVolumenes,
  volumenesCo2EnEquilibrio,
  type OpcionesCarbonatacion,
  type ParametrosCosteo,
} from "../../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import type { AzucarPriming, FisicaAltitud, IdTuboChopera, RecetaCervecera } from "../../lib/brewing/types";
import { escribirVectores, type Vector } from "./comun";

const vectores: Vector[] = [];
const v = (caso: string, funcion: string, entrada: Record<string, unknown>, salida: unknown) =>
  vectores.push({ caso, funcion, entrada, salida });

// ── Constantes ──
v("constantes", "constantes", {}, {
  PSI_LIMITE_BOTELLA_ESTANDAR,
  PSI_LIMITE_BOTELLA_GRUESA,
  MERMA_CO2_PCT,
  GRAMOS_SACAROSA_POR_L_VOL,
  GRAMOS_POR_SOBRE_LEVADURA,
  GRAMOS_POR_LADRILLO_LEVADURA,
  FECHA_PRECIOS_REFERENCIA,
  FACTOR_AZUCAR_PRIMING,
  NOMBRE_AZUCAR_PRIMING,
  PRECIO_REFERENCIA_AZUCAR_KG_COP,
  TUBOS_CHOPERA,
  IMPUESTOS_CERVEZA_CO,
  IMPUESTO_CONSUMO_BARES_CO,
});

// ── Zonas ──
const base = RECETAS_EJEMPLO[0];
const fisicaDe = (zonaId: string, alt = 0, temp = 20): FisicaAltitud =>
  calcularFisicaAltitud({ zonaId: zonaId as never, altitudManualM: alt, tempAmbienteManualC: temp });
const zonas: [string, FisicaAltitud][] = [
  ["medellín", fisicaDe("medellin")],
  ["bogotá", fisicaDe("bogota")],
  ["pasto manual 2527 m", fisicaDe("manual", 2527, 13)],
  ["nivel del mar", fisicaDe("nivel-mar")],
  ["santa elena", fisicaDe("santa-elena")],
];

// ── Modelo de deLange ──
for (const [nz, f] of zonas.slice(0, 4)) {
  for (const t of [-2, 0, 4, 12, 20, 30]) {
    v(`${nz} ${t} °C`, "volumenesCo2EnEquilibrio", { psiAbs: f.presionPsiAbs, tempC: t }, volumenesCo2EnEquilibrio(f.presionPsiAbs, t));
  }
}
for (const vol of [0, 1.2, 2.5, 4]) {
  for (const t of [-5, 3, 25, 40]) {
    v(`${vol} vol ${t} °C`, "psiAbsParaVolumenes", { volumenes: vol, tempC: t }, psiAbsParaVolumenes(vol, t));
  }
}

// ── Carbonatación: barril y botella por zona, volumen y temperatura ──
const carb = (
  caso: string,
  volumenesCo2Objetivo: number,
  tempCamaraFriaC: number,
  tempFermentacionMaxC: number,
  litrosEmbotellados: number,
  fisica: FisicaAltitud,
  opciones?: OpcionesCarbonatacion
) =>
  v(
    caso,
    "calcularCarbonatacionAltura",
    { volumenesCo2Objetivo, tempCamaraFriaC, tempFermentacionMaxC, litrosEmbotellados, fisica, opciones },
    calcularCarbonatacionAltura(volumenesCo2Objetivo, tempCamaraFriaC, tempFermentacionMaxC, litrosEmbotellados, fisica, opciones)
  );

for (const [nz, f] of zonas) {
  for (const vol of [1.0, 2.4, 2.7, 3.2, 4.5]) {
    for (const t of [-5, 2, 4, 10, 16, 22, 35]) {
      carb(`${nz} ${vol} vol cámara ${t} °C`, vol, t, 20, 19, f, { tempBotellaC: Math.max(25, f.tempAmbienteGrados) });
    }
  }
}
// Botella a varias temperaturas de guarda (normal, alta, extrema)
for (const [nz, f] of zonas.slice(0, 4)) {
  for (const tb of [undefined, -10, 10, 18, 25, 30, 38, 50]) {
    for (const vol of [2.4, 3.3, 4.0]) {
      carb(`${nz} botella ${tb ?? "defecto"} °C ${vol} vol`, vol, 4, 22, 20, f, tb === undefined ? {} : { tempBotellaC: tb });
    }
  }
}
// Tubos y alturas de grifo
const tubos: (IdTuboChopera | undefined)[] = [undefined, "vinilo-3-16", "vinilo-1-4", "vinilo-5-16", "vinilo-3-8"];
for (const [nz, f] of [zonas[0], zonas[1], zonas[3]]) {
  for (const tubo of tubos) {
    for (const alturaGrifoM of [undefined, -4, -1, 0, 0.6, 1.5, 6]) {
      carb(`${nz} tubo ${tubo ?? "defecto"} grifo ${alturaGrifoM ?? "defecto"} m`, 2.6, 3, 20, 19, f, { tubo, alturaGrifoM });
    }
  }
}
// CO₂ residual por fermentación y litros embotellados
for (const [nz, f] of [zonas[0], zonas[2]]) {
  for (const tf of [-5, 10, 18, 25, 35, 45]) {
    carb(`${nz} fermentó a ${tf} °C`, 2.5, 3, tf, 21.5, f);
  }
  for (const litros of [0, -5, 0.33, 1000, 1e6]) {
    carb(`${nz} ${litros} L`, 2.5, 3, 20, litros, f);
  }
}
// Opciones guardadas mal (ronda 2, R-04/R-05): texto, NaN y tubo desconocido caen al defecto
carb("grifo como texto 1,5", 2.6, 3, 20, 19, zonas[1][1], { alturaGrifoM: "1,5" as never });
carb("grifo como texto 1.5", 2.6, 3, 20, 19, zonas[1][1], { alturaGrifoM: "1.5" as never });
carb("grifo NaN", 2.6, 3, 20, 19, zonas[1][1], { alturaGrifoM: NaN });
carb("botella como texto", 2.6, 3, 20, 19, zonas[0][1], { tempBotellaC: "30" as never });
carb("botella NaN", 2.6, 3, 20, 19, zonas[0][1], { tempBotellaC: NaN });
carb("tubo desconocido", 2.6, 3, 20, 19, zonas[0][1], { tubo: "cobre" as never, alturaGrifoM: 1 });
carb("tubo número", 2.6, 3, 20, 19, zonas[0][1], { tubo: 7 as never });
// Bordes
carb("sin opciones", 2.5, 4, 20, 19, zonas[0][1]);
carb("volumen negativo", -3, 4, 20, 19, zonas[1][1]);
carb("volumen enorme", 50, 4, 20, 19, zonas[1][1]);
carb("cámara enorme", 2.5, 1000, 20, 19, zonas[1][1]);
carb("cámara muy fría", 2.5, -100, -100, 19, zonas[3][1]);
carb(">30 psi a 30 °C 4 vol", 4, 30, 20, 19, zonas[0][1], { tubo: "vinilo-3-8", alturaGrifoM: 2 });
carb(">30 psi nivel del mar", 3.8, 25, 20, 19, zonas[3][1], { tubo: "vinilo-5-16" });

// ── Litros envasados ──
for (const vol of [0, -10, 20, 23.4, 1000]) {
  for (const merma of [-5, 0, 8, 12, 40, 60]) {
    v(`${vol} L merma ${merma} %`, "litrosEnvasadosDe", { volumenFinalLitros: vol, mermaEnvasadoPct: merma }, litrosEnvasadosDe(vol, merma));
  }
}
for (const manual of [undefined, null, 0, -3, 18, 1000]) {
  for (const vol of [20, 0]) {
    v(`manual ${manual} vol ${vol}`, "litrosParaEmbotellar", { volumenFinalLitros: vol, mermaEnvasadoPct: 8, litrosEmbotellarManual: manual }, litrosParaEmbotellar(vol, 8, manual));
  }
}

// ── Refractómetro ──
const refr = (caso: string, brixOriginal: number, brixActual: number, factorCorreccionMosto?: number) =>
  v(caso, "corregirRefractometro", { brixOriginal, brixActual, factorCorreccionMosto }, corregirRefractometro(brixOriginal, brixActual, factorCorreccionMosto));
refr("14.8 → 6.8", 14.8, 6.8);
refr("18 → 7", 18, 7);
for (const [o, a] of [[10, 5], [12, 6], [13.5, 6.5], [16, 8], [20, 9], [22, 10], [25, 11], [8, 4.5], [14.8, 14.8]]) {
  for (const wcf of [undefined, 0.9, 1.0, 1.02, 1.04, 1.1, 1.3]) {
    refr(`${o} → ${a} wcf ${wcf ?? "defecto"}`, o, a, wcf);
  }
}
refr("imposible: actual mayor", 12, 15);
refr("imposible: atenuación total", 14, 0.5);
refr("cero y cero", 0, 0);
refr("negativos", -5, -10);
refr("enormes", 40, 30);
refr("actual cero", 14.8, 0);
refr("enorme absurdo", 1e6, 5);

// ── Densidad desde °Brix sin alcohol (rescate con refractómetro) ──
for (const brix of [0, 2, 8.5, 10, 11.6, 12.5, 13.5, 15, 18, 22, 30, 45, -3, 1e6]) {
  for (const wcf of [undefined, 0.9, 1.0, 1.02, 1.04, 1.06, 1.1, 1.5]) {
    v(`brix ${brix} wcf ${wcf ?? "defecto"}`, "densidadDesdeBrix", { brix, factorCorreccionMosto: wcf }, densidadDesdeBrix(brix, wcf));
  }
}
v("brix NaN", "densidadDesdeBrix", { brix: 12, factorCorreccionMosto: NaN }, densidadDesdeBrix(12, NaN));

// ── Densímetro ──
for (const d of [0.998, 1.012, 1.048, 1.065, 1.1]) {
  for (const t of [4, 10, 15.56, 20, 25, 30, 40, 60, 80, 100]) {
    v(`${d} a ${t} °C`, "corregirDensimetroPorTemperatura", { densidadLeida: d, tempMuestraC: t }, corregirDensimetroPorTemperatura(d, t));
  }
}
for (const cal of [15.56, 20, 25]) {
  for (const t of [10, 35, 70]) {
    v(`1.050 a ${t} °C cal ${cal}`, "corregirDensimetroPorTemperatura", { densidadLeida: 1.05, tempMuestraC: t, tempCalibracionC: cal }, corregirDensimetroPorTemperatura(1.05, t, cal));
  }
}
v("densidad cero", "corregirDensimetroPorTemperatura", { densidadLeida: 0, tempMuestraC: 50 }, corregirDensimetroPorTemperatura(0, 50));

// ── Impuestos ──
const imps = [
  { impuestoConsumoPct: 48, ivaPct: 19 },
  { impuestoConsumoPct: 0, ivaPct: 0 },
  { impuestoConsumoPct: -10, ivaPct: 19 },
  { impuestoConsumoPct: 25, ivaPct: 5 },
  // Bar propio: sin IVA, 8 % de impuesto al consumo de bares sobre neto + consumo
  { impuestoConsumoPct: 48, ivaPct: 0, impuestoBarPct: 8 },
  { impuestoConsumoPct: 0, ivaPct: 0, impuestoBarPct: 8 },
  { impuestoConsumoPct: 48, ivaPct: 19, impuestoBarPct: -8 },
  // Absurdos guardados: se acotan a 100 %
  { impuestoConsumoPct: 48, ivaPct: 1e9 },
  { impuestoConsumoPct: 1e9, ivaPct: 19, impuestoBarPct: 1e9 },
];
for (const imp of imps) {
  for (const [precio, costo] of [[12000, 1800], [0, 900], [-500, 500], [8500, 2600.4], [16000, 0], [1e9, 123.456]]) {
    v(`desglose ${precio}/${costo} ${imp.impuestoConsumoPct}+${imp.ivaPct}`, "desglosarPrecioPublico", { precioPublicoCop: precio, costoCop: costo, imp }, desglosarPrecioPublico(precio, costo, imp));
  }
  for (const [costo, pct, multiplo] of [[1800, 24, undefined], [1800, 2, undefined], [1800, 99, undefined], [2345.6, 30, 100], [0, 24, undefined], [-50, 24, undefined], [1234, 24, 1], [999, 33.3, 50]] as [number, number, number | undefined][]) {
    v(`sugerido ${costo} ${pct} % ×${multiplo ?? "defecto"}`, "precioPublicoSugerido", { costoCop: costo, pctCostoObjetivo: pct, imp, multiplo }, precioPublicoSugerido(costo, pct, imp, multiplo));
  }
}

// ── Costeo ──
const costeo = (caso: string, receta: RecetaCervecera, parametros: ParametrosCosteo) =>
  v(caso, "calcularCosteoLote", { receta, parametros }, calcularCosteoLote(receta, parametros));

const carbMed = calcularCarbonatacionAltura(2.5, 3, 20, 19, zonas[0][1]);
const paramsBase = (receta: RecetaCervecera): ParametrosCosteo => {
  const { agua } = calcularTodo(receta);
  return {
    litrosParaEnvasar: Math.min(receta.volumenFinalLitros, agua.volumenEnvasableLitros),
    costoGasEnergiaCop: 18000,
    costoInsumosVariosCop: 6000,
    costoManoObraCop: 40000,
    costoEmpaqueUnidad330Cop: 900,
    mermaEnvasadoPct: 8,
    costosFijosMesCop: 600000,
    litrosEnvasadosMes: 200,
    precioLadrillo500gCop: 380000,
    precioCo2KgCop: 9000,
    gramosCo2PorLitroBarril: carbMed.gramosCo2PorLitroBarril,
    precioAzucarPrimingKgCop: 4500,
    gramosAzucarPrimingPorLitro: carbMed.azucarCanaGramos / 19,
    impuestoConsumoPct: 48,
    ivaPct: 19,
    pctCostoObjetivo: 24,
  };
};
for (const receta of RECETAS_EJEMPLO) {
  const p = paramsBase(receta);
  for (const [nl, lev] of [
    ["sobre", { formatoLevadura: "sobre", usosLevadura: 1 }],
    ["ladrillo", { formatoLevadura: "ladrillo", usosLevadura: 1 }],
    ["reinoculación ×4", { formatoLevadura: "ladrillo", usosLevadura: 4 }],
    ["sobre reinoculado ×3", { formatoLevadura: "sobre", usosLevadura: 3 }],
  ] as [string, Partial<ParametrosCosteo>][]) {
    for (const modo of ["lote", "litro"] as const) {
      const operativo = modo === "litro" ? { costoGasEnergiaCop: 900, costoInsumosVariosCop: 300, costoManoObraCop: 2000 } : {};
      costeo(`${receta.id} ${nl} por ${modo} sugerido`, receta, { ...p, ...lev, ...operativo, modoCostosOperativos: modo });
      costeo(`${receta.id} ${nl} por ${modo} con precio`, receta, {
        ...p, ...lev, ...operativo, modoCostosOperativos: modo, precioPintaPublicoCop: 16000, precioBotellaPublicoCop: 9500,
      });
    }
  }
  costeo(`${receta.id} precios null`, receta, { ...p, precioPintaPublicoCop: null, precioBotellaPublicoCop: null });
  costeo(`${receta.id} mínimos`, receta, {
    costoGasEnergiaCop: 0, costoInsumosVariosCop: 0, costoManoObraCop: 0, costoEmpaqueUnidad330Cop: 0, mermaEnvasadoPct: 0,
  });
}
const grande: RecetaCervecera = {
  ...base,
  volumenFinalLitros: 1000,
  fermentables: base.fermentables.map((f) => ({ ...f, kg: f.kg * 50 })),
  lupulos: base.lupulos.map((l) => ({ ...l, gramos: l.gramos * 50 })),
  sobresLevadura: 40,
};
for (const modo of ["lote", "litro"] as const) {
  costeo(`1000 L merma 12 % por ${modo}`, grande, { ...paramsBase(base), litrosParaEnvasar: undefined, mermaEnvasadoPct: 12, modoCostosOperativos: modo, formatoLevadura: "ladrillo", usosLevadura: 5 });
}
costeo("1000 L merma 12 % sin modo", grande, { ...paramsBase(base), litrosParaEnvasar: 960, mermaEnvasadoPct: 12 });
costeo("250 L justo", { ...base, volumenFinalLitros: 250 }, { ...paramsBase(base), litrosParaEnvasar: undefined });
costeo("249 L", { ...base, volumenFinalLitros: 249 }, { ...paramsBase(base), litrosParaEnvasar: undefined });
// Bordes
const pb = paramsBase(base);
costeo("usos 0.3", base, { ...pb, usosLevadura: 0.3 });
costeo("usos 2.5", base, { ...pb, usosLevadura: 2.5 });
costeo("usos 50", base, { ...pb, usosLevadura: 50 });
costeo("usos negativos", base, { ...pb, usosLevadura: -4 });
costeo("pct 0", base, { ...pb, pctCostoObjetivo: 0 });
costeo("pct 100", base, { ...pb, pctCostoObjetivo: 100 });
costeo("pct 3", base, { ...pb, pctCostoObjetivo: 3 });
costeo("precio negativo", base, { ...pb, precioPintaPublicoCop: -100, precioBotellaPublicoCop: 0 });
costeo("impuestos negativos", base, { ...pb, impuestoConsumoPct: -48, ivaPct: -19 });
costeo("impuestos ausentes", base, { ...pb, impuestoConsumoPct: undefined, ivaPct: undefined });
costeo("merma 60 %", base, { ...pb, mermaEnvasadoPct: 60 });
costeo("merma negativa", base, { ...pb, mermaEnvasadoPct: -10 });
costeo("envasar 0 L", base, { ...pb, litrosParaEnvasar: 0 });
costeo("envasar más que el lote", base, { ...pb, litrosParaEnvasar: 500 });
costeo("costos negativos", base, { ...pb, costoGasEnergiaCop: -1, costoInsumosVariosCop: -2, costoManoObraCop: -3, costoEmpaqueUnidad330Cop: -4, precioCo2KgCop: -5 });
costeo("fijos sin litros mes", base, { ...pb, litrosEnvasadosMes: 0 });
costeo("ladrillo sin precio", base, { ...pb, formatoLevadura: "ladrillo", precioLadrillo500gCop: undefined });
costeo("lote vacío", { ...base, volumenFinalLitros: 0, fermentables: [], lupulos: [], sobresLevadura: 0 }, pb);
costeo("lote negativo", { ...base, volumenFinalLitros: -20, fermentables: base.fermentables.map((f) => ({ ...f, kg: -1 })) }, pb);
costeo("levadura inexistente", { ...base, levaduraId: "no-existe" }, pb);
costeo("enorme", { ...base, volumenFinalLitros: 1e7 }, { ...pb, litrosParaEnvasar: undefined, costoGasEnergiaCop: 1e9 });
// Ronda 2: bar propio, litros medidos (PP3), absurdos y datos mal guardados (R-04/R-05)
costeo("bar propio defecto 8 %", base, { ...pb, canalVenta: "bar" });
costeo("bar propio 8 % con precio", base, { ...pb, canalVenta: "bar", precioPintaPublicoCop: 16000, precioBotellaPublicoCop: 9500 });
costeo("bar propio 10 %", base, { ...pb, canalVenta: "bar", impuestoBarPct: 10 });
costeo("bar propio impuesto negativo", base, { ...pb, canalVenta: "bar", impuestoBarPct: -5 });
costeo("taproom ignora impuesto bar", base, { ...pb, canalVenta: "taproom", impuestoBarPct: 8 });
costeo("canal desconocido", base, { ...pb, canalVenta: "discoteca" as never, impuestoBarPct: 8 });
costeo("IVA 1e9 %", base, { ...pb, ivaPct: 1e9 });
costeo("consumo 1e9 % bar 1e9 %", base, { ...pb, impuestoConsumoPct: 1e9, canalVenta: "bar", impuestoBarPct: 1e9 });
costeo("medidos 18 L", base, { ...pb, litrosEnvasadosMedidos: 18 });
costeo("medidos 900 L (tope)", base, { ...pb, litrosEnvasadosMedidos: 900 });
costeo("medidos null", base, { ...pb, litrosEnvasadosMedidos: null });
costeo("medidos 0", base, { ...pb, litrosEnvasadosMedidos: 0 });
costeo("medidos negativos", base, { ...pb, litrosEnvasadosMedidos: -4 });
costeo("modo y formato desconocidos", base, { ...pb, modoCostosOperativos: "mes" as never, formatoLevadura: "barril" as never });
costeo("números como texto", base, {
  ...pb, ivaPct: "19" as never, precioCo2KgCop: "abc" as never, usosLevadura: "3" as never, mermaEnvasadoPct: "8" as never,
  costoGasEnergiaCop: "18000" as never, precioPintaPublicoCop: "16000" as never, litrosEnvasadosMedidos: "18" as never,
});
costeo("merma NaN", base, { ...pb, mermaEnvasadoPct: NaN });
for (const az of ["sacarosa", "dextrosa", "panela", "miel"] as AzucarPriming[]) {
  costeo(`priming ${az}`, base, {
    ...pb,
    precioAzucarPrimingKgCop: PRECIO_REFERENCIA_AZUCAR_KG_COP[az],
    gramosAzucarPrimingPorLitro: (carbMed.azucarCanaGramos * FACTOR_AZUCAR_PRIMING[az]) / 19,
  });
}
costeo("botella 750 ml y barril 60 L sugerido", grande, {
  ...pb,
  costoEmpaqueUnidad750Cop: 2900,
});
costeo("botella 750 ml con precio fijo", base, {
  ...pb,
  costoEmpaqueUnidad750Cop: 2900,
  precioBotella750PublicoCop: 24000,
});
costeo("botella 750 ml empaque texto y negativo", base, {
  ...pb,
  costoEmpaqueUnidad750Cop: "3200" as never,
  precioBotella750PublicoCop: -500,
});
costeo("levadura propia sin precio en sobre", { ...base, levaduraId: "propia" }, { ...pb, formatoLevadura: "sobre" });
costeo("levadura propia en ladrillo", {
  ...base,
  levaduraId: "propia",
  levaduraPropia: { nombre: "Cepa casa", familia: "ale", atenuacionPct: 78, tempMinC: 18, tempMaxC: 22 },
}, { ...pb, formatoLevadura: "ladrillo", precioLadrillo500gCop: 420000 });

escribirVectores("planta", vectores);
