/** Compara física del motor con referencias: ebullición (Antoine + atmósfera ISA), CO₂ residual y priming. */
import { calcularFisicaAltitud, calcularCarbonatacionAltura, corregirRefractometro, alcoholBallingHall } from "../../lib/brewing/calculos";
import type { RecetaCervecera } from "../../lib/brewing/types";

console.log("Altitud  Motor °C  Antoine °C  dif");
for (const h of [0, 500, 1000, 1495, 2125, 2640, 2850, 3400, 3640, 4500]) {
  const f = calcularFisicaAltitud({ zonaId: "manual", altitudManualM: h, tempAmbienteManualC: 20 } as RecetaCervecera);
  const kpa = 101.325 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
  const mmHg = kpa * 7.50062;
  const antoine = 1730.63 / (8.07131 - Math.log10(mmHg)) - 233.426;
  console.log(String(h).padStart(6), f.puntoEbullicionC.toFixed(1).padStart(9), antoine.toFixed(2).padStart(10), (f.puntoEbullicionC - antoine).toFixed(2).padStart(6));
}

console.log("\nCO₂ residual a nivel del mar: motor (deLange) vs fórmula clásica (3.0378 − 0.050062·°F + 0.00026555·°F²)");
const mar = calcularFisicaAltitud({ zonaId: "nivel-mar", altitudManualM: 0, tempAmbienteManualC: 20 } as RecetaCervecera);
for (const t of [12, 16, 18, 20, 22, 25]) {
  const c = calcularCarbonatacionAltura(2.5, 3, t, 19, mar);
  const F = t * 1.8 + 32;
  const clasica = 3.0378 - 0.050062 * F + 0.00026555 * F * F;
  console.log(`${t} °C  motor ${c.co2ResidualVol.toFixed(2)}  clásica ${clasica.toFixed(2)}  · azúcar para 2.5 vol en 19 L: ${c.azucarCanaGramos.toFixed(0)} g (clásica ${(4.014 * 19 * (2.5 - clasica)).toFixed(0)} g)`);
}

console.log("\nPresión de barril (manómetro) a 4 °C: nivel del mar vs Medellín");
const med = calcularFisicaAltitud({ zonaId: "medellin", altitudManualM: 0, tempAmbienteManualC: 20 } as RecetaCervecera);
for (const v of [2.2, 2.5, 2.7]) {
  const a = calcularCarbonatacionAltura(v, 4, 20, 19, mar);
  const b = calcularCarbonatacionAltura(v, 4, 20, 19, med);
  console.log(`${v} vol: mar ${a.psiManometroLocal.toFixed(1)} psi · Medellín ${b.psiManometroLocal.toFixed(1)} psi (+${(b.psiManometroLocal - a.psiManometroLocal).toFixed(1)})`);
}

console.log("\nRefractómetro (Terrill cúbica): 12.0 °Bx → 6.0 °Bx, WCF 1.04");
const r = corregirRefractometro(12, 6, 1.04);
console.log(`OG ${r.ogCorregida.toFixed(3)} FG ${r.fgCorregida.toFixed(4)} ABV ${r.abvReal.toFixed(2)} % AA ${r.atenuacionAparentePct.toFixed(0)} %`);

console.log("\nABV Balling/Hall vs (OG−FG)·131.25");
for (const [og, fg] of [[1.040, 1.008], [1.050, 1.010], [1.070, 1.014], [1.090, 1.020], [1.110, 1.025]]) {
  const h = alcoholBallingHall(og, fg);
  console.log(`${og}/${fg}: Hall ${h.abv.toFixed(2)} · simple ${((og - fg) * 131.25).toFixed(2)}`);
}
