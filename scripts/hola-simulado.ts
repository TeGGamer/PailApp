/**
 * Hola de mentira para probar el envío con `npm.cmd run dev`. Solo escucha en este equipo.
 * Correr con: npx.cmd tsx scripts/hola-simulado.ts [modo]
 * Con el servidor andando, escribe otro modo y pulsa Enter para cambiarlo.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createInterface } from "node:readline";

export const HOST = "127.0.0.1";
export const PUERTO = 4010;
export const MODOS = ["exito", "sin-id", "401", "429", "sin-respuesta"] as const;
export type Modo = (typeof MODOS)[number];

/** Solo la app abierta en este equipo puede leer las respuestas. */
const ORIGEN_LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const RUTA = /\/business\/[^/]+\/sections\/[^/]+\/inventory\/adjust$/;

interface Pedido {
  method?: string;
  url?: string;
  headers: { origin?: string };
  socket: { destroy(): void };
}
interface Respuesta {
  setHeader(nombre: string, valor: string): void;
  writeHead(estado: number, cabeceras?: Record<string, string>): { end(cuerpo?: string): void };
}

export function atender(modo: Modo, req: Pedido, res: Respuesta) {
  const origen = req.headers.origin ?? "";
  if (ORIGEN_LOCAL.test(origen)) {
    res.setHeader("Access-Control-Allow-Origin", origen);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "Retry-After");
    res.setHeader("Vary", "Origin");
  }
  const contestar = (estado: number, cuerpo?: object, cabeceras: Record<string, string> = {}) => {
    res.writeHead(estado, { "Content-Type": "application/json", ...cabeceras }).end(cuerpo && JSON.stringify(cuerpo));
  };
  const ruta = (req.url ?? "").split("?")[0];
  if (!RUTA.test(ruta)) return contestar(404);
  if (req.method === "OPTIONS") return contestar(204);
  if (req.method !== "POST") return contestar(404);

  if (modo === "sin-respuesta") return req.socket.destroy();
  if (modo === "401") return contestar(401, { error: "UNAUTHORIZED" });
  if (modo === "429") return contestar(429, { error: "TOO_MANY_REQUESTS" }, { "Retry-After": "30" });
  contestar(201, {
    ...(modo === "exito" ? { movement: { id: randomUUID() } } : {}),
    currentStock: "12.000",
  });
}

export function arrancar(servidor: { listen(puerto: number, host: string, listo: () => void): unknown }, puerto = PUERTO) {
  servidor.listen(puerto, HOST, () => console.log(`Hola simulado en http://${HOST}:${puerto}`));
}

const esModo = (texto: string): texto is Modo => (MODOS as readonly string[]).includes(texto);

if (/hola-simulado\.ts$/.test(process.argv[1] ?? "")) {
  const pedido = process.argv[2] ?? "exito";
  let modo: Modo = esModo(pedido) ? pedido : "exito";
  const anunciar = () => console.log(`Modo: ${modo} · disponibles: ${MODOS.join(", ")}`);
  arrancar(createServer((req, res) => {
    console.log(`${req.method} → ${modo}`);
    atender(modo, req, res);
  }));
  anunciar();
  createInterface({ input: process.stdin }).on("line", (linea) => {
    const nuevo = linea.trim();
    if (esModo(nuevo)) modo = nuevo;
    anunciar();
  });
}
