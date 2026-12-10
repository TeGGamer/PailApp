/**
 * Carga el motor de cálculo Rust (WebAssembly) y lo registra en el puente.
 * Solo en el navegador o en la app Tauri. Con `?motor=ts` en la URL se fuerza TypeScript.
 *
 * Antes de registrarlo, el motor Rust calcula las recetas de ejemplo y se compara con TypeScript:
 * si no da lo mismo (por ejemplo, un .wasm viejo en la caché junto a una interfaz nueva tras un
 * despliegue, R-07), se queda TypeScript y se le pide al service worker que baje el .wasm nuevo.
 */
import { calcularTodo } from "./brewing/calculos";
import { mismosResultados, registrarMotorExterno } from "./brewing/puente-motor";
import { RECETAS_EJEMPLO } from "./brewing/recetas-ejemplo";

let promesa: Promise<string | null> | null = null;

/** Pide al service worker que vuelva a bajar el motor y lo guarde (sin bloquear). */
function pedirMotorNuevo() {
  try {
    void navigator.serviceWorker?.ready
      .then((reg) => reg.active?.postMessage({ tipo: "refrescar-motor" }))
      .catch(() => {});
  } catch {
    // Sin service worker
  }
}

/** Devuelve la versión del motor Rust si cargó, o null si se quedó en TypeScript. */
export function iniciarMotorRust(): Promise<string | null> {
  promesa ??= (async () => {
    if (typeof window === "undefined") return null;
    if (new URLSearchParams(window.location.search).get("motor") === "ts") {
      registrarMotorExterno(null, null, "forzado-ts");
      return null;
    }
    try {
      const motor = await import("./motor-rust/motor");
      await motor.default({ module_or_path: new URL("/motor/motor_bg.wasm", document.baseURI) });
      const version = motor.version();
      const enRust = (funcion: string, entrada: Record<string, unknown>) =>
        JSON.parse(motor.calcular(funcion, JSON.stringify(entrada))) as unknown;
      // Prueba de coherencia con el motor TS (aún no hay motor externo: calcularTodo corre en TS)
      const coincide = RECETAS_EJEMPLO.every((receta) =>
        mismosResultados(JSON.parse(JSON.stringify(calcularTodo(receta))), enRust("calcularTodo", { receta }))
      );
      if (!coincide) {
        console.warn(`[motor] El motor Rust ${version} no coincide con esta versión de la app; se calcula en TypeScript.`);
        registrarMotorExterno(null, version, "desactualizado");
        pedirMotorNuevo();
        return null;
      }
      registrarMotorExterno(enRust, version);
      return version;
    } catch (error) {
      console.warn("[motor] No cargó el motor Rust; se calcula en TypeScript.", error);
      registrarMotorExterno(null, null, "no-cargo");
      return null;
    }
  })();
  return promesa;
}
