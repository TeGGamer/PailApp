/**
 * Configuración de la nube (spec `ola2-cliente-nube`, 5a). Entra al compilar: sin ella, o con
 * algo que no sea un proyecto de Supabase y su llave pública, la nube queda apagada.
 *
 * `next.config.ts` importa este archivo: no puede usar rutas `@/` ni tocar el navegador.
 */

export interface ConfigNube {
  url: string;
  llave: string;
}

export interface EntornoNube {
  url?: string;
  llave?: string;
}

/** Los nombres van escritos enteros: Next solo reemplaza `process.env.NEXT_PUBLIC_…` literal. */
function entornoCompilado(): EntornoNube {
  return {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    llave: process.env.NEXT_PUBLIC_SUPABASE_LLAVE,
  };
}

const URL_DE_PROYECTO = /^https:\/\/[a-z0-9]+\.supabase\.co$/;
const LLAVE_PUBLICABLE = /^sb_publishable_[A-Za-z0-9_-]+$/;
const TRES_PARTES = /[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

/** El `role` de una llave antigua (JWT), o null si el texto no es una. No comprueba la firma. */
function rolDeJwt(llave: string): unknown {
  const partes = llave.split(".");
  if (partes.length !== 3) return null;
  try {
    const base64 = partes[1].replace(/-/g, "+").replace(/_/g, "/");
    const datos: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    return typeof datos === "object" && datos !== null ? (datos as { role?: unknown }).role : null;
  } catch {
    return null;
  }
}

function esLlavePublica(llave: string): boolean {
  return LLAVE_PUBLICABLE.test(llave)
    || (llave.match(TRES_PARTES)?.[0] === llave && rolDeJwt(llave) === "anon");
}

export function leerConfigNube(entorno: EntornoNube = entornoCompilado()): ConfigNube | null {
  const { url, llave } = entorno;
  if (!url || !llave || !URL_DE_PROYECTO.test(url) || !esLlavePublica(llave)) return null;
  return { url, llave };
}

export function nubeDisponible(entorno: EntornoNube = entornoCompilado()): boolean {
  return leerConfigNube(entorno) !== null;
}

function esSecreta(valor: string): boolean {
  if (valor.includes("sb_secret_")) return true;
  return (valor.match(TRES_PARTES) ?? []).some((parte) => rolDeJwt(parte) === "service_role");
}

/**
 * Detiene la compilación ante cualquier valor que no sea el aceptado: apagar la nube no basta,
 * porque ya iría dentro del JavaScript publicado. Sin valor no detiene nada. El error dice qué
 * variable es y nunca el valor.
 */
export function exigirValoresAceptados(entorno: EntornoNube = entornoCompilado()): void {
  const variables = [
    ["NEXT_PUBLIC_SUPABASE_URL", entorno.url, (v: string) => URL_DE_PROYECTO.test(v),
      "https://<ref>.supabase.co, sin barra final"],
    ["NEXT_PUBLIC_SUPABASE_LLAVE", entorno.llave, esLlavePublica,
      "la llave publicable (sb_publishable_…)"],
  ] as const;
  // La secreta se mira primero en las dos, por si se cruzaron: además hay que cambiarla.
  for (const [nombre, valor] of variables) {
    if (valor && esSecreta(valor)) {
      throw new Error(
        `${nombre} lleva una llave secreta de Supabase. Quedaría publicada dentro de la app: `
          + "usa la llave publicable (sb_publishable_…) y cambia la secreta en el panel."
      );
    }
  }
  for (const [nombre, valor, aceptado, esperado] of variables) {
    if (valor && !aceptado(valor)) {
      throw new Error(
        `${nombre} no es ${esperado}. Quedaría publicada dentro de la app: corrígela o quítala.`
      );
    }
  }
}
