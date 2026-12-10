/**
 * Exporta los catálogos del motor TS a JSON para el motor Rust (motor/datos/).
 * Correr con: npx tsx scripts/exportar-datos.ts  (también lo corre scripts/vectores/todos.ts)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOGO_FERMENTABLES, CATALOGO_LEVADURAS, CATALOGO_LUPULOS, ESTILOS_BJCP } from "../lib/brewing/catalogo-insumos";
import { PERFILES_AGUA_OBJETIVO, PERFILES_AGUA_ORIGEN, ZONAS_COLOMBIA } from "../lib/brewing/zonas-colombia";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { AGUAS_FAMOSAS } from "../lib/brewing/aguas-famosas";
import { SUSTITUCIONES_LUPULOS_IA, SUSTITUCIONES_MALTAS_IA } from "../lib/brewing/alquimista-datos";

const destino = join(__dirname, "..", "motor", "datos");
mkdirSync(destino, { recursive: true });
const datos: Record<string, unknown> = {
  fermentables: CATALOGO_FERMENTABLES,
  lupulos: CATALOGO_LUPULOS,
  levaduras: CATALOGO_LEVADURAS,
  estilos: ESTILOS_BJCP,
  zonas: ZONAS_COLOMBIA,
  "perfiles-agua-origen": PERFILES_AGUA_ORIGEN,
  "perfiles-agua-objetivo": PERFILES_AGUA_OBJETIVO,
  "aguas-famosas": AGUAS_FAMOSAS,
  "recetas-ejemplo": RECETAS_EJEMPLO,
  "sustituciones-maltas": SUSTITUCIONES_MALTAS_IA,
  "sustituciones-lupulos": SUSTITUCIONES_LUPULOS_IA,
};
for (const [nombre, valor] of Object.entries(datos)) {
  writeFileSync(join(destino, `${nombre}.json`), JSON.stringify(valor, null, 1) + "\n");
}
console.log(`Datos exportados a ${destino}: ${Object.keys(datos).join(", ")}`);
