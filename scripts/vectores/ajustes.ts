import { aguaObjetivoDe, aguaOrigenDe, ajustesPlantaDe } from "../../lib/brewing/ajustes-planta";
import { RECETAS_EJEMPLO } from "../../lib/brewing/recetas-ejemplo";
import type { RecetaCervecera } from "../../lib/brewing/types";
import { escribirVectores, type Vector } from "./comun";

const base = RECETAS_EJEMPLO[0];
const variantes: [string, RecetaCervecera][] = [
  ...RECETAS_EJEMPLO.map((r) => [`ejemplo ${r.id}`, r] as [string, RecetaCervecera]),
  ["planta vacía", { ...base, planta: {} }],
  ["zona bogotá", { ...base, zonaId: "bogota", planta: undefined }],
  ["agua propia", { ...base, planta: { perfilOrigenId: "propia", aguaPropia: { id: "propia", nombre: "x", descripcion: "", ca: 30, mg: 5, na: 9, so4: 20, cl: 15, hco3: 80, phBase: 7.6 } } }],
  ["agua propia sin datos", { ...base, planta: { perfilOrigenId: "propia" } }],
  ["sales viejas láctico", { ...base, planta: { sales: { yesoCaSO4: 3, cloruroCaCl2: 2, epsomMgSO4: 1, bicarbonatoNaHCO3: 0, acidoLactico88Ml: 4.5 } as never, acidoId: "fosforico-85" } }],
  ["ácido inválido y sales negativas", { ...base, planta: { acidoId: "vinagre" as never, sales: { yesoCaSO4: -3, cloruroCaCl2: 2, epsomMgSO4: 0, bicarbonatoNaHCO3: 0, acidoMl: 2 } } }],
  ["envasado editado", { ...base, planta: { azucarPriming: "panela", tuboChopera: "vinilo-1-4", litrosEmbotellar: 18, precioPintaPublicoCop: 16000, modoCostosOperativos: "litro", formatoLevadura: "ladrillo", presentacionCaCl2: "anhidro", esquemaAgua: 2 } }],
  ["venta en bar propio", { ...base, planta: { canalVenta: "bar", impuestoBarPct: 8 } }],
  ["venta en taproom", { ...base, planta: { canalVenta: "taproom" } }],
  ["perfil objetivo elegido", { ...base, planta: { perfilObjetivoId: "hazy-suave", perfilOrigenId: "bogota-tibitoc" } }],
  // Lote 3: la zona «a mano» usa el agua «No sé»; un agua de «Mis aguas» llega como copia en aguaPropia
  ["zona a mano sin agua", { ...base, zonaId: "manual", altitudManualM: 2240, planta: undefined }],
  ["agua no sé elegida", { ...base, planta: { perfilOrigenId: "no-se" } }],
  ["agua de mis aguas", { ...base, zonaId: "manual", planta: { perfilOrigenId: "propia", aguaPropia: { id: "mia-1795600000000", nombre: "Mi casa", descripcion: "Ojo: estimada", ca: 48.1, mg: 7.3, na: 10, so4: 30.2, cl: 22.3, hco3: 130.6, phBase: 7.5 } } }],
  ["perfiles inexistentes", { ...base, estiloId: "no-existe", planta: { perfilObjetivoId: "nada", perfilOrigenId: "nada" } }],
  // Lote 4: aguas famosas (con el pH del estilo) y ósmosis guardada
  ["agua famosa burton", { ...base, planta: { perfilObjetivoId: "famosa-burton" } }],
  ["agua famosa pilsen en una stout", { ...base, estiloId: "irish-stout", planta: { perfilObjetivoId: "famosa-pilsen" } }],
  ["agua famosa sin estilo conocido", { ...base, estiloId: "no-existe", planta: { perfilObjetivoId: "famosa-dublin" } }],
  ["objetivo de estilo elegido", { ...base, planta: { perfilObjetivoId: "stout-oscura" } }],
  ["ósmosis guardada", { ...base, planta: { osmosisPct: 45, perfilObjetivoId: "famosa-munich" } }],
];

const vectores: Vector[] = [];
for (const [caso, receta] of variantes) {
  vectores.push({ caso, funcion: "ajustesPlantaDe", entrada: { receta }, salida: ajustesPlantaDe(receta) });
  vectores.push({ caso, funcion: "aguaOrigenDe", entrada: { receta }, salida: aguaOrigenDe(receta) });
  vectores.push({ caso, funcion: "aguaObjetivoDe", entrada: { receta }, salida: aguaObjetivoDe(receta) });
}
escribirVectores("ajustes", vectores);
