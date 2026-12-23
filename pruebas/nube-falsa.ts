/**
 * Un Supabase de mentira para probar la sesión y entrar/salir: responde lo que creemos que responde
 * el de verdad (se confirma en 5d). Guarda cada petición y deja cortar la red o forzar una respuesta.
 */
import type { AlmacenSesion } from "../lib/nube/sesion";
import { tablasFalsas } from "./nube-falsa-tablas";

export const CONFIG = { url: "https://abc123.supabase.co", llave: "sb_publishable_prueba" };
export const CODIGO = "123456";
const CLAVE = "taphaus_sesion";

export interface Peticion {
  ruta: string;
  consulta: URLSearchParams;
  metodo: string;
  cabeceras: Headers;
  cuerpo: Record<string, unknown> | null;
  opciones: RequestInit;
}

export interface AlmacenFalso extends AlmacenSesion {
  datos: Map<string, string>;
}

export function almacenFalso(): AlmacenFalso {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => { datos.set(clave, valor); },
    removeItem: (clave) => { datos.delete(clave); },
  };
}

/** Deja la llave guardada como si hubieran pasado días. */
export function vencer(almacen: AlmacenFalso) {
  const sesion = JSON.parse(almacen.datos.get(CLAVE)!) as { expires_at: number };
  sesion.expires_at = Math.floor(Date.now() / 1000) - 86_400;
  almacen.datos.set(CLAVE, JSON.stringify(sesion));
}

export const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });

export const usuarioDe = (correo: string) => `u-${correo.split("@")[0]}`;

export function nubeFalsa() {
  const peticiones: Peticion[] = [];
  const cervecerias: Record<string, unknown>[] = [];
  const epocas = new Map<string, string>();
  const llaves = new Map<string, string>();       // llave de acceso → correo
  const renovaciones = new Map<string, string>(); // llave de renovación → correo
  let n = 0;
  const tablas = tablasFalsas(cervecerias);

  function sesionPara(correo: string) {
    const acceso = `acceso-${++n}`, renovar = `renovar-${n}`;
    llaves.set(acceso, correo);
    renovaciones.set(renovar, correo);
    return {
      access_token: acceso, refresh_token: renovar, token_type: "bearer", expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: usuarioDe(correo), email: correo },
    };
  }

  function cerveceria(correo: string, datos: Record<string, unknown> = {}) {
    const fila = {
      id: `c-${++n}`, local_id: "principal", nombre: "La Prueba", pais: "CO", zona_horaria: "America/Bogota",
      moneda: "COP", altitud_metros: 0, umbral_merma_pct: 10, creado_por: usuarioDe(correo), fundada_en: "2026-01-01",
      archivada_en: null, creado_en: "", updated_at: "", ...datos,
    };
    cervecerias.push(fila);
    return fila;
  }

  function responder(p: Peticion): Response {
    const correo = llaves.get(p.cabeceras.get("Authorization")?.replace("Bearer ", "") ?? "");
    if (p.ruta === "/auth/v1/otp") return json({});
    if (p.ruta === "/auth/v1/verify") {
      return p.cuerpo?.token === CODIGO
        ? json(sesionPara(String(p.cuerpo.email)))
        : json({ code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" }, 403);
    }
    if (p.ruta === "/auth/v1/token") {
      const de = renovaciones.get(String(p.cuerpo?.refresh_token));
      return de
        ? json(sesionPara(de))
        : json({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }, 400);
    }
    if (p.ruta === "/auth/v1/logout") return new Response(null, { status: 204 });

    if (!correo) return json({ code: "PGRST301", message: "JWT expired" }, 401);
    const mias = cervecerias.filter((c) => c.creado_por === usuarioDe(correo));
    const deTablas = tablas.responder(p, usuarioDe(correo));
    if (deTablas) return deTablas;
    if (p.ruta === "/rest/v1/cerveceria_cambios") {
      const clave = p.consulta.get("brewery_id")?.replace("eq.", "") ?? "";
      const epoca = epocas.get(clave);
      return json(epoca && mias.some((c) => c.id === clave) ? [{ brewery_id: clave, ultimo: 1, epoca }] : []);
    }
    if (p.ruta === "/rest/v1/rpc/crear_cerveceria") {
      const previa = mias.find((c) => c.local_id === p.cuerpo?.p_local_id);
      return previa
        ? json({ estado: "existente", cerveceria: previa })
        : json({ estado: "creada", cerveceria: cerveceria(correo, {
          local_id: p.cuerpo?.p_local_id, nombre: p.cuerpo?.p_nombre, moneda: p.cuerpo?.p_moneda ?? "COP",
        }) });
    }
    return json({ code: "no_existe" }, 404);
  }

  const nube = {
    ...tablas,
    /** Responde como el servidor, para interceptar y dejar que aun así lo haga. */
    normal: responder,
    peticiones,
    cervecerias,
    epocas,
    cerveceria,
    sesionPara,
    /** Sin red: toda petición falla como falla `fetch`. */
    caida: false,
    /** Antes de la respuesta normal; devolver algo la reemplaza. */
    interceptar: null as ((p: Peticion) => Response | Promise<Response> | undefined) | null,
    /** Una llave de acceso deja de servir, como tras cerrar en el servidor. */
    revocar: (acceso: string) => { llaves.delete(acceso); },
    a: (ruta: string) => peticiones.filter((p) => p.ruta.endsWith(ruta)),
    fetch: (async (url: string | URL | Request, opciones: RequestInit = {}) => {
      const direccion = new URL(String(url));
      const p: Peticion = {
        ruta: direccion.pathname, consulta: direccion.searchParams, metodo: opciones.method ?? "GET",
        cabeceras: new Headers(opciones.headers), opciones,
        cuerpo: typeof opciones.body === "string" ? JSON.parse(opciones.body) : null,
      };
      peticiones.push(p);
      if (nube.caida) throw new TypeError("fetch failed");
      return (await nube.interceptar?.(p)) ?? responder(p);
    }) as typeof fetch,
  };
  return nube;
}

export type NubeFalsa = ReturnType<typeof nubeFalsa>;
