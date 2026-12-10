/**
 * Puente entre la interfaz y el motor de cálculo.
 *
 * El motor de referencia está en TypeScript (este directorio) y genera los vectores con que se
 * prueba el motor Rust (motor/). En el navegador y en la app, `lib/cargar-motor-rust.ts` carga el
 * motor Rust compilado a WebAssembly y lo registra aquí: desde ese momento las funciones enrutadas
 * calculan en Rust. Si Rust falla o aún no cargó, se usa la versión TypeScript, que da lo mismo.
 * Este módulo no toca window ni el DOM: sigue siendo puro.
 */

export type CalculadorExterno = (funcion: string, entrada: Record<string, unknown>) => unknown;

/** Fallos seguidos del motor (no de los datos) tras los que se apaga en la sesión. */
export const MAX_FALLOS_MOTOR = 5;

export type EstadoMotor =
  | { motor: "ts"; motivo: "sin-cargar" | "forzado-ts" | "no-cargo" | "desactualizado" | "fallos"; version: string | null }
  | { motor: "rust"; version: string };

let externo: CalculadorExterno | null = null;
let fallosExterno = 0;
let estado: EstadoMotor = { motor: "ts", motivo: "sin-cargar", version: null };
const oyentes = new Set<() => void>();
const avisados = new Set<string>();

function fijarEstado(nuevo: EstadoMotor) {
  estado = nuevo;
  oyentes.forEach((f) => f());
}

/**
 * Registra (o quita, con null) el motor externo. `version` es la del motor; `motivo` explica por
 * qué se queda en TypeScript cuando se registra null.
 */
export function registrarMotorExterno(
  calculador: CalculadorExterno | null,
  version: string | null = null,
  motivo: "no-cargo" | "forzado-ts" | "desactualizado" = "no-cargo"
): void {
  externo = calculador;
  fallosExterno = 0;
  fijarEstado(calculador ? { motor: "rust", version: version ?? "?" } : { motor: "ts", motivo, version });
}

/** Estado del motor para mostrarlo (el objeto cambia solo cuando cambia el estado). */
export function estadoMotor(): EstadoMotor {
  return estado;
}

/** Avisa cuando el motor cambia (cargó, se apagó por fallos…). Devuelve la función para dejar de oír. */
export function suscribirMotor(oyente: () => void): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/**
 * Error del dato y no del motor: el motor Rust rechaza una entrada que no puede leer («entrada
 * inválida», «argumento «x»: invalid type…»). Esos casos usan TS sin contar como fallo del motor,
 * para que una receta rara no apague Rust para todas las demás (R-09).
 */
export function esErrorDeDatos(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /^(entrada inválida|argumento «)/.test(msg);
}

/**
 * Envuelve una función del motor TS: con motor externo activo calcula allí (mismos argumentos
 * por nombre) y si algo falla usa la versión TS. Tras varios fallos seguidos del motor (no de
 * los datos) deja de intentarlo y avisa a los suscriptores.
 */
export function enrutar<A extends unknown[], R>(
  funcion: string,
  nombres: readonly string[],
  enTs: (...args: A) => R
): (...args: A) => R {
  return (...args: A): R => {
    if (externo) {
      try {
        const entrada: Record<string, unknown> = {};
        nombres.forEach((nombre, i) => {
          if (args[i] !== undefined) entrada[nombre] = args[i];
        });
        const r = externo(funcion, entrada) as R;
        fallosExterno = 0;
        return r;
      } catch (error) {
        const deDatos = esErrorDeDatos(error);
        if (!deDatos) fallosExterno++;
        // Un aviso por función y mensaje: no llenar la consola en cada render
        const clave = `${funcion}|${error instanceof Error ? error.message : String(error)}`;
        if (typeof console !== "undefined" && !avisados.has(clave) && avisados.size < 100) {
          avisados.add(clave);
          console.warn(`[motor] ${funcion}: se usa TypeScript`, error);
        }
        if (!deDatos && fallosExterno >= MAX_FALLOS_MOTOR) {
          externo = null;
          fijarEstado({ motor: "ts", motivo: "fallos", version: estado.version });
        }
      }
    }
    return enTs(...args);
  };
}

const decimales = (x: number) => {
  const s = String(x);
  return s.includes("e") ? 99 : (s.split(".")[1]?.length ?? 0);
};

/**
 * Compara dos resultados del motor (TS contra Rust ya pasado por JSON): números con tolerancia
 * relativa, NaN/Infinity de TS contra null de Rust, y claves ausentes contra null.
 */
export function mismosResultados(a: unknown, b: unknown, tolerancia = 1e-6): boolean {
  if (typeof a === "number" || typeof b === "number") {
    const na = typeof a === "number" && Number.isFinite(a) ? a : null;
    const nb = typeof b === "number" && Number.isFinite(b) ? b : null;
    if (na === null || nb === null) return na === nb && (a === null || typeof a === "number") && (b === null || typeof b === "number");
    const dif = Math.abs(na - nb);
    if (dif <= tolerancia * Math.max(1, Math.abs(na), Math.abs(nb))) return true;
    // Valores redondeados con toFixed: se acepta un paso del último decimal (como motor/tests/comun)
    const d = Math.max(decimales(na), decimales(nb));
    return d <= 6 && dif <= 10 ** -d * 1.0001;
  }
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => mismosResultados(x, b[i], tolerancia));
  }
  if (typeof a === "object" && typeof b === "object") {
    const oa = a as Record<string, unknown>;
    const ob = b as Record<string, unknown>;
    const claves = new Set([...Object.keys(oa), ...Object.keys(ob)]);
    for (const k of claves) if (!mismosResultados(oa[k], ob[k], tolerancia)) return false;
    return true;
  }
  return a === b;
}
