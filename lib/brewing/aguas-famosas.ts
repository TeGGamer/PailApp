/**
 * Aguas famosas (lote 4 del paso global): referencias históricas aproximadas de las ciudades
 * cerveceras clásicas, en mg/L (= ppm). Núcleo neutro: no son del paquete Colombia.
 *
 * Fuente: tabla de John Palmer (How to Brew) que reproduce el BJCP («Water», revisado en 2017):
 * https://www.bjcp.org/?p=3216. Son orientativas: los reportes de cada ciudad cambian según la
 * fuente y la época (Burton sobre todo: el sulfato va de ~640 a ~820), las cervecerías de hoy
 * tratan su agua y las cifras no cuadran en cargas (así las publica la fuente).
 *
 * `phBase` es el pH del macerado de su cerveza clásica. En una receta manda el del estilo
 * (ver `aguaObjetivoDe`): el pH depende de la cerveza, no de la ciudad.
 */
import type { PerfilIonicoAgua } from "./types";

export const PREFIJO_AGUA_FAMOSA = "famosa-";

export function esAguaFamosa(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(PREFIJO_AGUA_FAMOSA);
}

const NOTA = "Referencia histórica aproximada.";

export const AGUAS_FAMOSAS: readonly PerfilIonicoAgua[] = [
  {
    id: "famosa-pilsen",
    nombre: "Pilsen (Plzeň)",
    descripcion: `Blandísima: la de la Pilsner checa. ${NOTA}`,
    ca: 10,
    mg: 3,
    na: 3,
    so4: 4,
    cl: 4,
    hco3: 3,
    phBase: 5.3,
  },
  {
    id: "famosa-munich",
    nombre: "Múnich",
    descripcion: `Alcalina y moderada: Dunkel, Märzen y Bock. ${NOTA}`,
    ca: 109,
    mg: 21,
    na: 2,
    so4: 79,
    cl: 36,
    hco3: 171,
    phBase: 5.4,
  },
  {
    id: "famosa-dortmund",
    nombre: "Dortmund",
    descripcion: `Dura y mineral: la Dortmunder Export. ${NOTA}`,
    ca: 225,
    mg: 40,
    na: 60,
    so4: 120,
    cl: 60,
    hco3: 220,
    phBase: 5.35,
  },
  {
    id: "famosa-viena",
    nombre: "Viena",
    descripcion: `Dura y alcalina: la Vienna Lager ámbar. ${NOTA}`,
    ca: 163,
    mg: 68,
    na: 8,
    so4: 216,
    cl: 39,
    hco3: 243,
    phBase: 5.4,
  },
  {
    id: "famosa-burton",
    nombre: "Burton-on-Trent",
    descripcion: `Mucho yeso: las Pale Ale e IPA inglesas. Varía mucho según la fuente (sulfato de ~640 a ~820). ${NOTA}`,
    ca: 352,
    mg: 24,
    na: 44,
    so4: 820,
    cl: 16,
    hco3: 320,
    phBase: 5.3,
  },
  {
    id: "famosa-dublin",
    nombre: "Dublín",
    descripcion: `Muy alcalina: la Stout seca irlandesa. ${NOTA}`,
    ca: 118,
    mg: 4,
    na: 12,
    so4: 54,
    cl: 19,
    hco3: 319,
    phBase: 5.45,
  },
  {
    id: "famosa-londres",
    nombre: "Londres",
    descripcion: `Alcalina y con sodio: Porter y Bitter. ${NOTA}`,
    ca: 52,
    mg: 32,
    na: 86,
    so4: 32,
    cl: 34,
    hco3: 104,
    phBase: 5.4,
  },
  {
    id: "famosa-edimburgo",
    nombre: "Edimburgo",
    descripcion: `Moderada y alcalina: las Scottish Ale maltosas. ${NOTA}`,
    ca: 100,
    mg: 18,
    na: 20,
    so4: 105,
    cl: 45,
    hco3: 160,
    phBase: 5.4,
  },
] as const;
