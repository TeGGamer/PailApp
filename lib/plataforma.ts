/**
 * Puntos de extensión de la plataforma (web / app Tauri en Android e iOS).
 *
 * En el navegador estas funciones no hacen nada: las alarmas del hervor suenan desde la página
 * (Web Audio + vibración + notificación) solo mientras está abierta. En la app nativa usan el
 * plugin de notificaciones de Tauri (lib/plataforma-tauri.ts, cargado bajo demanda) para que
 * suenen con la pantalla bloqueada o la app en segundo plano.
 */

export interface AlarmaNativa {
  /** Id estable (entero de 31 bits) para poder cancelar o reemplazar la alarma. */
  id: number;
  titulo: string;
  cuerpo: string;
  /** Hora exacta a la que debe sonar. */
  en: Date;
}

/** true dentro de la app Tauri (v2 expone `window.__TAURI_INTERNALS__`). */
export function esTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * App nativa en Android o iOS. Solo ahí el plugin de notificaciones respeta la hora programada:
 * en escritorio las entrega todas al instante, así que allí suenan las alarmas de la página.
 */
export function esAppMovil(): boolean {
  if (!esTauri()) return false;
  const ua = navigator.userAgent;
  // iPadOS se presenta como «Macintosh» pero tiene pantalla táctil
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/**
 * Programa de antemano las adiciones pendientes del hervor como notificaciones locales.
 * Se llama al arrancar, seguir tras una pausa, ajustar ±1 min y cuando cambia la receta en marcha;
 * siempre después de cancelar las anteriores.
 */
export async function programarAlarmasNativas(eventos: AlarmaNativa[]): Promise<void> {
  if (!esAppMovil() || eventos.length === 0) return;
  try {
    const nativo = await import("./plataforma-tauri");
    await nativo.programar(eventos);
  } catch {
    // Sin permiso o sin plugin: quedan las alarmas de la página
  }
}

/** Cancela alarmas programadas antes (al pausar, ajustar, reiniciar o confirmar una adición). */
export async function cancelarAlarmasNativas(ids: number[]): Promise<void> {
  if (!esAppMovil() || ids.length === 0) return;
  try {
    const nativo = await import("./plataforma-tauri");
    await nativo.cancelar(ids);
  } catch {
    // Nada que cancelar
  }
}
