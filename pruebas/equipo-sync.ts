/** Un equipo con la cervecería de Ana abierta y la nube de mentira, para las pruebas de sincronizar. */
import { after } from "node:test";
import { leerBaches, type EntradaBache } from "../lib/almacen-baches";
import { leerCola, type ContextoLocal } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { CLAVE_AJUSTES, type AjustesLocales, type CerveceriaLocal } from "../lib/db/tipos-bd";
import { crearBajada } from "../lib/nube/bajar";
import { crearSesion } from "../lib/nube/sesion";
import { crearSubida } from "../lib/nube/subir";
import { baseEnMemoria } from "./base-en-memoria";
import { almacenFalso, CONFIG, nubeFalsa, type Peticion } from "./nube-falsa";

export const ANA = "ana@ejemplo.co";
export const BETO = "beto@ejemplo.co";
export const CLAVE = "taphaus_sesion";

// Cada sesión deja el reloj de la librería andando: sin cerrarlas, el proceso tarda en salir.
const sesiones: ReturnType<typeof crearSesion>[] = [];
after(async () => { await Promise.all(sesiones.map((s) => s.cerrarSesion())); });

/** Ana con su cervecería abierta en este equipo, y la nube de mentira. */
export function equipo(nube = nubeFalsa(), cerveceria = nube.cerveceria(ANA).id) {
  const almacen = almacenFalso();
  almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(ANA)));
  const base = baseEnMemoria();
  base.retocar<CerveceriaLocal>("cervecerias", (f) => {
    f.push({
      clave: cerveceria, id: cerveceria, localId: cerveceria, nombre: "La Prueba", pais: "CO",
      zonaHoraria: "America/Bogota", moneda: "COP", usuarioId: "u-ana", correo: ANA, archivadaEn: null, marca: 0,
      epoca: null, completa: false,
    });
  });
  base.retocar<AjustesLocales>("ajustes", (f) => {
    f.push({ clave: CLAVE_AJUSTES, activa: cerveceria, saliendo: false, noSonDe: {} });
  });
  const sesion = crearSesion({ config: CONFIG, almacen, fetch: nube.fetch, limiteMs: 2_000 });
  sesiones.push(sesion);
  const dependencias = { base, sesion, config: CONFIG, fetch: nube.fetch };
  const subida = crearSubida(dependencias);
  const bajada = crearBajada(dependencias);
  const ctx: ContextoLocal = { base, cerveceria: { id: cerveceria, localId: cerveceria, moneda: "COP" } };
  const bache = async () => (await leerBaches(ctx, true))[0];
  const cuenta = () => base.filas<CerveceriaLocal>("cervecerias")[0];
  const estados = async () => (await leerCola(ctx)).map((o) => [o.operacionId, o.sincronizacion.estado]);
  const sinc = async (operacionId: string) =>
    (await leerCola(ctx)).find((o) => o.operacionId === operacionId)!.sincronizacion as Record<string, unknown>;
  return { nube, cerveceria, almacen, base, sesion, subida, bajada, ctx, bache, cuenta, estados, sinc };
}

export type Equipo = ReturnType<typeof equipo>;

export const entrada: EntradaBache = {
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-mia", volumenFinalLitros: 110 }, fechaCoccion: "2026-12-10",
  metricas: { og: 1.052, fg: 1.012, ibuRealAltura: 35.4, srm: 8.1 },
};

export const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
export const [ALTA, C1, BAJA, OTRA] = [1, 2, 3, 4].map(uuid);

export const datos = (nube: ReturnType<typeof nubeFalsa>) => nube.peticiones.filter((p) => p.ruta.startsWith("/rest/"));
export const rutas = (nube: ReturnType<typeof nubeFalsa>) =>
  datos(nube).map((p) => `${p.metodo} ${p.ruta.replace("/rest/v1/", "")}`);
export const es = (metodo: string, fin: string) => (p: Peticion) => p.metodo === metodo && p.ruta.endsWith(fin);
