/**
 * Las cervecerías guardadas en este equipo (contrato ola2-contrato-cuenta-sync §1). Se ve una sola a la
 * vez: la activa; sin activa, la «sin cuenta». Entrar y salir de una cuenta no está aquí.
 */
import { transaccion, type BaseLocal, type Filas } from "./db/base-local";
import { CLAVE_SIN_CUENTA, type AjustesLocales, type Cerveceria, type CerveceriaLocal } from "./db/tipos-bd";
import type { CodigoMoneda } from "./regiones/monedas";

/** Otra pestaña entró o salió: no se guarda nada y la pantalla se vuelve a cargar. */
export class CambioDeCuenta extends Error {
  constructor() {
    super("La cuenta cambió en otra pestaña. Vuelve a cargar.");
    this.name = "CambioDeCuenta";
  }
}

/**
 * Contrato §1.9: toda escritura lo comprueba dentro de su transacción. Sin cuenta abierta solo escribe
 * la «sin cuenta», y su fila tiene que estar: sin ella (recién borrado todo) no se vería lo guardado.
 */
export function exigirVisible(filas: Filas, { id, localId }: Pick<Cerveceria, "id" | "localId">) {
  const activa = (filas.ajustes as AjustesLocales[])[0]?.activa ?? null;
  const es = (clave: string) => clave === id || clave === localId;
  if (activa !== null) {
    if (!es(activa)) throw new CambioDeCuenta();
    return;
  }
  const sin = (filas.cervecerias as CerveceriaLocal[]).find((c) => c.id === "");
  if (id !== "" || !sin || (!es(sin.clave) && !es(sin.localId))) throw new CambioDeCuenta();
}

/** La que se ve, con las filas ya leídas: así la restauración la decide dentro de su transacción. */
export function cerveceriaVisible(filas: Filas): CerveceriaLocal | null {
  const activa = (filas.ajustes as AjustesLocales[])[0]?.activa ?? null;
  const lista = filas.cervecerias as CerveceriaLocal[];
  // Con una activa que falta no se enseña la «sin cuenta»: serían los datos de otro.
  return lista.find((c) => (activa === null ? c.id === "" : c.clave === activa)) ?? null;
}

export function nuevaSinCuenta(moneda: CodigoMoneda): CerveceriaLocal {
  return {
    clave: CLAVE_SIN_CUENTA, id: "", localId: CLAVE_SIN_CUENTA, nombre: "", pais: "CO",
    zonaHoraria: "America/Bogota", moneda, usuarioId: null, correo: null, archivadaEn: null,
    marca: 0, epoca: null, completa: false,
  };
}

export function leerCerveceriaVisible(base: BaseLocal): Promise<CerveceriaLocal | null> {
  return transaccion(base, ["cervecerias", "ajustes"], "readonly", cerveceriaVisible);
}

/** La «sin cuenta» de este equipo; la crea si falta. Dos pestañas dan la misma. */
export function asegurarSinCuenta(base: BaseLocal, moneda: CodigoMoneda): Promise<CerveceriaLocal> {
  return transaccion(base, ["cervecerias"], "readwrite", (filas) => {
    const lista = filas.cervecerias as CerveceriaLocal[];
    let sin = lista.find((c) => c.id === "");
    if (!sin) lista.push(sin = nuevaSinCuenta(moneda));
    return sin;
  });
}
