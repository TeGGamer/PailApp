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

export function leerConfigNube(entorno: EntornoNube = entornoCompilado()): ConfigNube | null {
  const { url, llave } = entorno;
  if (!url || !llave || !URL_DE_PROYECTO.test(url)) return null;
  const publica = LLAVE_PUBLICABLE.test(llave)
    || (llave.match(TRES_PARTES)?.[0] === llave && rolDeJwt(llave) === "anon");
  return publica ? { url, llave } : null;
}

export function nubeDisponible(entorno: EntornoNube = entornoCompilado()): boolean {
  return leerConfigNube(entorno) !== null;
}

function esSecreta(valor: string): boolean {
  if (valor.includes("sb_secret_")) return true;
  return (valor.match(TRES_PARTES) ?? []).some((parte) => rolDeJwt(parte) === "service_role");
}

/**
 * Detiene la compilación: apagar la nube no basta, porque la llave ya iría dentro del JavaScript
 * publicado. Mira las dos variables, por si se cruzaron. El error nunca muestra el valor.
 */
export function exigirLlaveNoSecreta(entorno: EntornoNube = entornoCompilado()): void {
  const variables = {
    NEXT_PUBLIC_SUPABASE_URL: entorno.url,
    NEXT_PUBLIC_SUPABASE_LLAVE: entorno.llave,
  };
  for (const [nombre, valor] of Object.entries(variables)) {
    if (valor && esSecreta(valor)) {
      throw new Error(
        `${nombre} lleva una llave secreta de Supabase. Quedaría publicada dentro de la app: `
          + "usa la llave publicable (sb_publishable_…) y cambia la secreta en el panel."
      );
    }
  }
}
