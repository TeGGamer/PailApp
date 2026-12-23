/**
 * La receta inicial y las de ejemplo tienen el mismo id en todos los equipos: antes de su primer bache se
 * le da uno propio, y todo lo guardado que la nombra pasa al nuevo (spec `ola2-7a-baches` §3). El
 * `loteId` y las operaciones de Hola no se tocan: son las que evitan un envío doble. Sin React.
 */
import { CLAVE_STORAGE_ACTIVA, CLAVE_STORAGE_RECETAS, escribir, leer, type AlmacenTexto } from "./almacen-recetas";
import { CLAVE_LOTES_HOLA } from "./hola/puente-hola";

export const CLAVE_COCCIONES = "taphaus_bitacora_cocciones_v1";
export const CLAVE_HERVOR = "taphaus_bitacora_hervor_v2";
export const CLAVE_MACERADO = "taphaus_bitacora_macerado_v1";
export const CLAVE_CORRECTOR_PH = "taphaus_bitacora_corrector_ph_v1";

/** Lo que un módulo tiene en memoria de una de esas claves. */
export interface Memoria {
  /** Escribe lo que no había podido guardar. false: sigue sin caber. */
  asentar(): boolean;
  /** Vuelve a leer lo guardado y avisa a quien lo esté pintando. */
  recargar(): void;
}

/**
 * Un reloj cuya receta ya no está en la lista: ¿manda lo guardado, porque otra pestaña le dio un id
 * propio? No, si lo de aquí quedó sin guardar (es lo último) ni si allá ya se cerró.
 */
export const mandaLoGuardado = (enMemoria: string | null, guardado: string | null, sinEscribir: boolean) =>
  !sinEscribir && guardado !== null && guardado !== enMemoria;

type Objeto = Record<string, unknown>;
type Cambio = (texto: string, viejo: string, nuevo: string) => string;

const esObjeto = (x: unknown): x is Objeto => !!x && typeof x === "object" && !Array.isArray(x);

/** El texto con `cambiar` aplicado; el mismo texto si no cambia nada o no se puede leer. */
const enJson = (cambiar: (dato: unknown, viejo: string, nuevo: string) => unknown): Cambio => (texto, viejo, nuevo) => {
  let dato: unknown;
  try {
    dato = JSON.parse(texto);
  } catch {
    return texto;
  }
  const otro = cambiar(dato, viejo, nuevo);
  return otro === dato ? texto : JSON.stringify(otro);
};

/** Cada elemento de una lista; devuelve la misma si ninguno cambia. */
const cadaUno = (cambiar: (x: unknown, viejo: string, nuevo: string) => unknown) =>
  enJson((lista, viejo, nuevo) => {
    if (!Array.isArray(lista)) return lista;
    const otra = lista.map((x) => cambiar(x, viejo, nuevo));
    return otra.some((x, i) => x !== lista[i]) ? otra : lista;
  });

const deReceta = (x: unknown, viejo: string, nuevo: string) =>
  esObjeto(x) && x.recetaId === viejo ? { ...x, recetaId: nuevo } : x;

/** Las cocciones guardadas antes tienen por id «receta|fecha»: cambia con la receta. */
export const idDeCoccion = (id: string, viejo: string, nuevo: string) =>
  id.startsWith(`${viejo}|`) ? nuevo + id.slice(viejo.length) : id;

function deCoccion(x: unknown, viejo: string, nuevo: string) {
  if (!esObjeto(x) || x.recetaId !== viejo) return x;
  return { ...x, recetaId: nuevo, id: typeof x.id === "string" ? idDeCoccion(x.id, viejo, nuevo) : x.id };
}

function deCierre(x: unknown, viejo: string, nuevo: string) {
  if (!esObjeto(x) || !esObjeto(x.paquete)) return x;
  const { cerveza } = x.paquete;
  if (!esObjeto(cerveza) || cerveza.recetaId !== viejo) return x;
  return { ...x, paquete: { ...x.paquete, cerveza: { ...cerveza, recetaId: nuevo } } };
}

/** La lista de recetas va la última: otra pestaña la recibe cuando lo demás ya tiene el id nuevo. */
const CAMBIOS: readonly (readonly [string, Cambio])[] = [
  [CLAVE_COCCIONES, cadaUno(deCoccion)],
  [CLAVE_HERVOR, enJson(deReceta)],
  [CLAVE_MACERADO, enJson(deReceta)],
  [CLAVE_CORRECTOR_PH, enJson(deReceta)],
  [CLAVE_LOTES_HOLA, cadaUno(deCierre)],
  [CLAVE_STORAGE_ACTIVA, (texto, viejo, nuevo) => (texto === viejo ? nuevo : texto)],
  [CLAVE_STORAGE_RECETAS, cadaUno((r, viejo, nuevo) => (esObjeto(r) && r.id === viejo ? { ...r, id: nuevo } : r))],
];

/**
 * Pasa la receta `viejo` al id `nuevo` en todo lo guardado. Todo o nada: si algo no cabe, quedan los
 * textos de antes. false: no se cambió nada (tampoco si la receta no está en la lista guardada).
 */
export function darIdPropio(
  almacen: AlmacenTexto, viejo: string, nuevo: string, memorias: readonly Memoria[] = []
): boolean {
  if (!memorias.every((m) => m.asentar())) return false;
  const cambios: { clave: string; antes: string; despues: string }[] = [];
  for (const [clave, cambiar] of CAMBIOS) {
    const antes = leer(almacen, clave);
    if (antes === null) continue;
    const despues = cambiar(antes, viejo, nuevo);
    if (despues !== antes) cambios.push({ clave, antes, despues });
  }
  if (!cambios.some((c) => c.clave === CLAVE_STORAGE_RECETAS)) return false;
  for (let i = 0; i < cambios.length; i++) {
    if (escribir(almacen, cambios[i].clave, cambios[i].despues)) continue;
    // En orden inverso se pasa por estados que ya cupieron.
    for (let j = i - 1; j >= 0; j--) escribir(almacen, cambios[j].clave, cambios[j].antes);
    return false;
  }
  memorias.forEach((m) => m.recargar());
  return true;
}
