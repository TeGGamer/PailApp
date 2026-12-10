/**
 * Alarmas nativas del cronómetro de hervor dentro de la app (Tauri, Android/iOS/escritorio).
 * Se carga con import() dinámico solo cuando la página corre dentro de Tauri,
 * así el sitio web no descarga este código.
 */
import {
  Importance,
  Schedule,
  Visibility,
  cancel,
  createChannel,
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

import type { AlarmaNativa } from "./plataforma";

const CANAL = "hervor";
let canalListo: Promise<void> | null = null;

async function prepararCanal(): Promise<boolean> {
  let permitido = await isPermissionGranted();
  if (!permitido) permitido = (await requestPermission()) === "granted";
  if (!permitido) return false;
  canalListo ??= createChannel({
    id: CANAL,
    name: "Cronómetro de hervor",
    description: "Avisos de adiciones de lúpulo y fin del hervor",
    importance: Importance.High,
    visibility: Visibility.Public,
    vibration: true,
    lights: true,
  }).catch(() => {
    // En escritorio e iOS no hay canales: se ignora
  });
  await canalListo;
  return true;
}

/** Programa cada alarma en el sistema: suena aunque la pantalla esté apagada o la app en segundo plano. */
export async function programar(alarmas: readonly AlarmaNativa[]): Promise<void> {
  if (!(await prepararCanal())) return;
  const ahora = Date.now();
  for (const a of alarmas) {
    if (a.en.getTime() <= ahora) continue;
    sendNotification({
      id: a.id,
      channelId: CANAL,
      title: a.titulo,
      body: a.cuerpo,
      schedule: Schedule.at(a.en, false, true),
    });
  }
}

export async function cancelar(ids: readonly number[]): Promise<void> {
  if (ids.length === 0) return;
  await cancel([...ids]).catch(() => {});
}
