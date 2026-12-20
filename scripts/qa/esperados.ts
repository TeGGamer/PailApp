/**
 * Las 50 recetas del banco en Medellín, con lo que la cabecera de la app debe mostrar según el
 * motor TS. navegador.mjs las carga en la app (que calcula con el WASM de Rust) y compara.
 * Correr: npx tsx scripts/qa/esperados.ts
 */
import fs from "node:fs";
import path from "node:path";
import { calcularTodoEnTs } from "../../lib/brewing/calculos";
import { DISENOS, construir } from "./banco-recetas";

const salida = DISENOS.map((d) => {
  const receta = construir(d, "medellin");
  const { metricas: m, agua, fisica } = calcularTodoEnTs(receta);
  return {
    receta,
    cabecera: {
      OG: m.og.toFixed(3),
      IBU: m.ibuRealAltura.toFixed(0),
      SRM: m.srm.toFixed(1),
      ABV: `${m.abv.toFixed(1)} %`,
      Empaste: agua.tempStrikeWaterC >= fisica.puntoEbullicionC ? "imposible" : `${agua.tempStrikeWaterC.toFixed(1)} °C`,
    },
  };
});
const archivo = path.join("docs", "qa-2026-12-10", "esperados.json");
fs.writeFileSync(archivo, JSON.stringify(salida));
console.log(`${salida.length} recetas en ${archivo}`);
