/**
 * Vectores del área alquimista (lib/brewing/alquimista-datos.ts): rescate de densidad pre-hervor
 * y de temperatura de maceración. Correr: npx tsx scripts/vectores/alquimista.ts
 */
import {
  SUSTITUCIONES_LUPULOS_IA,
  SUSTITUCIONES_MALTAS_IA,
  calcularRescateDensidadPreHervor,
  calcularRescateTemperaturaMaceracion,
} from "../../lib/brewing/alquimista-datos";
import { calcularFisicaAltitud, calcularTodo, capacidadTermicaMacerador } from "../../lib/brewing/calculos";
import { corregirDensimetroPorTemperatura } from "../../lib/brewing/planta";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import { escribirVectores, type Vector } from "./comun";

const vectores: Vector[] = [];

vectores.push({
  caso: "tablas de sustituciones",
  funcion: "sustituciones",
  entrada: {},
  salida: { maltas: SUSTITUCIONES_MALTAS_IA, lupulos: SUSTITUCIONES_LUPULOS_IA },
});

const dens = (
  caso: string,
  densidadCorregida: number,
  densidadObjetivo: number,
  volumenActualLitros: number,
  tasaEvaporacionLh: number,
  ogObjetivoReceta: number,
  volumenPlanLitros?: number,
  volumenPostHervorPlanLitros?: number
) =>
  vectores.push({
    caso,
    funcion: "calcularRescateDensidadPreHervor",
    entrada: { densidadCorregida, densidadObjetivo, volumenActualLitros, tasaEvaporacionLh, ogObjetivoReceta, volumenPlanLitros, volumenPostHervorPlanLitros },
    salida: calcularRescateDensidadPreHervor(densidadCorregida, densidadObjetivo, volumenActualLitros, tasaEvaporacionLh, ogObjetivoReceta, volumenPlanLitros, volumenPostHervorPlanLitros),
  });

// Casos de las pruebas TS y variantes
dens("agua de más (P4)", 1.05, 1.055, 65.7, 4.5, 1.06, 59.7);
dens("falta extracto y sobra agua (P4)", 1.045, 1.055, 65.7, 4.5, 1.06, 59.7);
dens("falta extracto mismo volumen", 1.045, 1.055, 30, 4, 1.062, 30);
dens("sobra extracto", 1.062, 1.055, 30, 4, 1.062, 30);
dens("falta agua", 1.062, 1.055, 27, 4, 1.062, 30);
dens("falta agua con más extracto", 1.07, 1.055, 27, 4, 1.062, 30);
dens("exacta", 1.0555, 1.055, 30, 4, 1.062, 30);
dens("exacta con litros de más", 1.055, 1.055, 34, 4, 1.062, 30);
dens("exacta con litros de menos", 1.0545, 1.055, 26, 4, 1.062, 30);
dens("exacta dentro de 3 %", 1.055, 1.055, 30.5, 4, 1.062, 30);
dens("sin volumen de plan", 1.048, 1.055, 30, 4, 1.062);
dens("sin volumen de plan alta", 1.06, 1.055, 30, 4, 1.062);
dens("evaporación 0", 1.045, 1.055, 30, 0, 1.062, 28);
dens("evaporación negativa", 1.04, 1.05, 70, -3, 1.06, 60);
dens("objetivo 1.000", 1.01, 1.0, 30, 4, 1.05, 30);
dens("objetivo bajo 1", 1.01, 0.99, 30, 4, 1.05, 30);
dens("lectura bajo 1", 0.995, 1.05, 30, 4, 1.06, 30);
dens("volúmenes 0", 1.04, 1.05, 0, 4, 1.06, 0);
dens("volúmenes negativos", 1.04, 1.05, -10, 4, 1.06, -5);
dens("volumen enorme", 1.04, 1.05, 1e6, 50, 1.06, 9e5);
dens("diferencia 1.0 punto justo", 1.054, 1.055, 30, 4, 1.062, 30);
dens("diferencia 1.1 puntos", 1.0539, 1.055, 30, 4, 1.062, 30);
dens("extracto 99 % justo", 1.05, 1.055, 32.67, 4, 1.06, 30);
dens("extracto 98.5 %", 1.05, 1.055, 32.5, 4, 1.06, 30);
dens("sobra extracto 101 %", 1.06, 1.055, 27.75, 4, 1.06, 30);
dens("sobra agua 0.4 L", 1.04, 1.05, 30.4, 4, 1.06, 30);

// Barridos: densidad × volumen medido frente al plan
for (const d of [1.03, 1.04, 1.046, 1.05, 1.052, 1.058, 1.065, 1.08]) {
  for (const va of [20, 27, 30, 33, 40]) {
    dens(`barrido ${d} con ${va} L (plan 30 L a 1.050)`, d, 1.05, va, 3.8, 1.058, 30);
  }
}

// Agua de más: mismo extracto del plan repartido en más litros
for (const [obj, plan] of [[1.05, 30], [1.062, 45], [1.044, 120]]) {
  for (const med of [obj - 0.003, obj - 0.006, obj - 0.012]) {
    const va = Number(((plan * (obj - 1)) / (med - 1)).toFixed(1)) + 0.1;
    dens(`agua de más ${med.toFixed(3)} en ${va} L (plan ${plan} L a ${obj})`, med, obj, va, 4.2, obj + 0.01, plan);
  }
}

// Desde las recetas de ejemplo (objetivo del plan, lectura con densímetro caliente)
for (const receta of RECETAS_EJEMPLO) {
  const { agua, metricas } = calcularTodo(receta);
  const obj = metricas.densidadPreHervor;
  const vol = agua.volumenPreHervorLitros;
  for (const delta of [-0.008, -0.004, -0.0005, 0.003, 0.007]) {
    for (const dv of [-3, 0, 4]) {
      const leida = Number((obj + delta).toFixed(3));
      const corregida = corregirDensimetroPorTemperatura(leida, 60);
      dens(`${receta.id} lectura ${leida} a 60 °C, ${dv >= 0 ? "+" : ""}${dv} L`, corregida, obj, vol + dv, receta.tasaEvaporacionBaseLh, metricas.og, vol);
      dens(`${receta.id} lectura ${leida} a 60 °C, ${dv >= 0 ? "+" : ""}${dv} L, con post-hervor`, corregida, obj, vol + dv, receta.tasaEvaporacionBaseLh, metricas.og, vol, agua.volumenEnOllaPostHervorLitros);
    }
  }
}

// OG sin corregir con el post-hervor del plan: bordes
dens("post-hervor 0", 1.045, 1.055, 30, 4, 1.062, 30, 0);
dens("post-hervor mayor que el plan", 1.045, 1.055, 30, 4, 1.062, 30, 35);
dens("post-hervor con panela (OG muy sobre el grano)", 1.045, 1.055, 26, 4, 1.075, 30, 25);
dens("post-hervor negativo", 1.04, 1.05, 30, 4, 1.06, 30, -4);
dens("post-hervor sin plan", 1.048, 1.055, 30, 4, 1.062, undefined, 26);

// ── Temperatura de maceración ──
const temp = (
  caso: string,
  tempActualC: number,
  tempObjetivoC: number,
  pesoGranoKg: number,
  aguaEnMaceradorLitros: number,
  puntoEbullicionLocalC: number,
  tempAguaAmbienteC: number,
  equipoConCalor?: boolean,
  capacidadEquipoKcalC?: number,
  sinLavado?: boolean
) =>
  vectores.push({
    caso,
    funcion: "calcularRescateTemperaturaMaceracion",
    entrada: { tempActualC, tempObjetivoC, pesoGranoKg, aguaEnMaceradorLitros, puntoEbullicionLocalC, tempAguaAmbienteC, equipoConCalor, capacidadEquipoKcalC, sinLavado },
    salida: calcularRescateTemperaturaMaceracion(tempActualC, tempObjetivoC, pesoGranoKg, aguaEnMaceradorLitros, puntoEbullicionLocalC, tempAguaAmbienteC, equipoConCalor, capacidadEquipoKcalC, sinLavado),
  });

const zonas = [
  ["medellín", calcularFisicaAltitud({ zonaId: "medellin", altitudManualM: 0, tempAmbienteManualC: 20 })],
  ["bogotá", calcularFisicaAltitud({ zonaId: "bogota", altitudManualM: 0, tempAmbienteManualC: 20 })],
  ["pasto", calcularFisicaAltitud({ zonaId: "manual", altitudManualM: 2527, tempAmbienteManualC: 13 })],
  ["nivel del mar", calcularFisicaAltitud({ zonaId: "nivel-mar", altitudManualM: 0, tempAmbienteManualC: 20 })],
] as const;
for (const [nz, f] of zonas) {
  for (const actual of [58, 63, 65, 66.3, 66.5, 66.8, 67, 70, 75]) {
    for (const [eq, cap] of [[undefined, undefined], [false, 0], [true, 0], [false, 2.4]] as [boolean | undefined, number | undefined][]) {
      temp(`${nz} ${actual} → 66.5 eq ${eq ?? "defecto"} cap ${cap ?? "defecto"}`, actual, 66.5, 5.5, 16.5, f.puntoEbullicionC, f.tempAmbienteGrados, eq, cap);
    }
  }
}
// Desde recetas de ejemplo
for (const receta of RECETAS_EJEMPLO) {
  const { agua } = calcularTodo(receta);
  const f = calcularFisicaAltitud(receta);
  const conCalor = receta.equipoMacerador === "olla-acero" || receta.equipoMacerador === "all-in-one";
  for (const d of [-4, -1, 0.2, 2.5]) {
    temp(`${receta.id} ${d >= 0 ? "+" : ""}${d} °C`, receta.tempMaceracionObjetivoC + d, receta.tempMaceracionObjetivoC, agua.pesoTotalGranoKg, agua.aguaEmpasteLitros, f.puntoEbullicionC, f.tempAmbienteGrados, conCalor, conCalor ? 0 : capacidadTermicaMacerador(receta));
    // Como lo llama la app: la masa del macerador siempre cuenta y BIAB no resta del lavado
    for (const biab of [false, true]) {
      temp(`${receta.id} ${d >= 0 ? "+" : ""}${d} °C app biab=${biab}`, receta.tempMaceracionObjetivoC + d, receta.tempMaceracionObjetivoC, agua.pesoTotalGranoKg, agua.aguaEmpasteLitros, f.puntoEbullicionC, f.tempAmbienteGrados, conCalor, capacidadTermicaMacerador({ ...receta, maceradorPrecalentado: false }), biab);
    }
  }
}
// Bordes
temp("agua 0", 60, 66, 5, 0, 93.8, 20);
temp("agua 0 caliente", 72, 66, 5, 0, 93.8, 20);
temp("aumento > 25 %", 50, 68, 8, 10, 93.8, 20, true, 0);
temp("aumento > 25 % sin calor", 50, 68, 8, 10, 93.8, 20, false, 3);
temp("ebullición cerca del objetivo", 60, 66, 5, 15, 68, 20);
temp("ambiente cerca del objetivo", 70, 66, 5, 15, 93.8, 64);
temp("ambiente sobre el objetivo", 70, 66, 5, 15, 93.8, 80);
temp("capacidad negativa", 60, 66, 5, 15, 93.8, 20, false, -5);
temp("diferencia 0.3 justo", 66.2, 66.5, 5, 15, 93.8, 20);
temp("diferencia -0.3 justo", 66.8, 66.5, 5, 15, 93.8, 20);
temp("diferencia mínima 0.2 L", 66, 66.5, 0.1, 0.1, 93.8, 20);
temp("objetivo decimal largo", 61.23456, 67.98765, 5.432, 14.321, 91.37, 17.25);
temp("negativos", -10, 66, -5, -15, 93.8, -3);
temp("enormes", 0, 100, 1000, 3000, 93.8, 20);

escribirVectores("alquimista", vectores);
