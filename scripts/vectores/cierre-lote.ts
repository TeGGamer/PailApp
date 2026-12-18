/**
 * Vectores de cierre de lote (lib/brewing/cierre-lote.ts): embarrilado 20/30/50/60 L,
 * fraccionamiento a botellas 330/750 ml y mermas. Correr: npx tsx scripts/vectores/cierre-lote.ts
 */
import { calcularCierreLote, type EntradaCierreLote } from "../../lib/brewing/cierre-lote";
import { escribirVectores, type Vector } from "./comun";

const vectores: Vector[] = [];
const caso = (nombre: string, entrada: EntradaCierreLote) =>
  vectores.push({ caso: nombre, funcion: "calcularCierreLote", entrada: { entrada }, salida: calcularCierreLote(entrada) });

// Caso real de Deivis: 450 L -> 10x20 L + 7x30 L = 410 L (40 L pérdida), abre 2x20 L para botella
caso("450 L base 330 estimado", {
  litrosLote: 450,
  barriles20: 10,
  barriles30: 7,
  usados20: 2,
  mermaLlenadoPct: 8,
  formatoEstimado: "330",
});
caso("450 L base 750 estimado", {
  litrosLote: 450,
  barriles20: 10,
  barriles30: 7,
  usados20: 2,
  mermaLlenadoPct: 8,
  formatoEstimado: "750",
});
caso("450 L base con conteo real 48 botellas 750", {
  litrosLote: 450,
  barriles20: 10,
  barriles30: 7,
  usados20: 2,
  botellas750Reales: 48,
});
caso("lote con barriles de 60 L y 50 L", {
  litrosLote: 600,
  barriles20: 3,
  barriles30: 4,
  barriles50: 2,
  barriles60: 5,
  usados60: 1,
  usados20: 1,
  mermaLlenadoPct: 10,
  formatoEstimado: "330",
});
caso("conteo real mixto 330 y 750 desde barril 60 L", {
  litrosLote: 200,
  barriles60: 3,
  usados60: 1,
  botellas330Reales: 90,
  botellas750Reales: 32,
});
caso("exceso embarrilado sobre lote", {
  litrosLote: 100,
  barriles60: 2,
});
caso("exceso barriles usados sobre llenados", {
  litrosLote: 200,
  barriles20: 2,
  usados20: 5,
  formatoEstimado: "330",
});
caso("exceso botellas reales sobre litros abiertos", {
  litrosLote: 200,
  barriles20: 5,
  usados20: 1,
  botellas330Reales: 100,
});
caso("lote en cero sin barriles", {
  litrosLote: 0,
});
caso("valores raros o NaN tolerados", {
  litrosLote: NaN,
  barriles20: "3" as never,
  barriles60: -2,
  usados60: 1.7,
  mermaLlenadoPct: 90,
  formatoEstimado: "999" as never,
  botellas330Reales: null,
  botellas750Reales: -4,
});

escribirVectores("cierre-lote", vectores);
