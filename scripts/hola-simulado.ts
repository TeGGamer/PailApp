/**
 * Hola de mentira para probar el envío con `npm.cmd run dev`. Solo escucha en este equipo.
 * Correr con: npx.cmd tsx scripts/hola-simulado.ts
 * En la app, la URL de la API es http://127.0.0.1:4010. Esa misma dirección, abierta en el
 * navegador, deja cambiar el modo y muestra los movimientos recibidos.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";

export const HOST = "127.0.0.1";
export const PUERTO = 4010;
export const MODOS = ["exito", "sin-id", "401", "429", "sin-respuesta"] as const;
export type Modo = (typeof MODOS)[number];

const NOMBRES: Record<Modo, string> = {
  exito: "Éxito", "sin-id": "2xx sin movement.id", "401": "401", "429": "429", "sin-respuesta": "Sin respuesta",
};
/** Solo la app de `npm run dev` puede leer las respuestas. */
const ORIGENES = ["http://localhost:3002", "http://127.0.0.1:3002"];
const RUTA = /\/business\/[^/]+\/sections\/[^/]+\/inventory\/adjust$/;

export interface Simulador {
  modo: Modo;
  movimientos: { hora: string; itemId: string; cantidad: string; notas: string }[];
}

export const crearSimulador = (modo: Modo = "exito"): Simulador => ({ modo, movimientos: [] });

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

const escapar = (texto: string) =>
  texto.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function pagina(sim: Simulador) {
  const modos = MODOS.map((m) =>
    `<li><a href="/modo/${m}">${sim.modo === m ? `<strong>▶ ${NOMBRES[m]}</strong>` : NOMBRES[m]}</a></li>`).join("");
  const filas = sim.movimientos.map((m) =>
    `<tr><td>${escapar(m.hora)}</td><td>${escapar(m.cantidad)}</td><td>${escapar(m.itemId)}</td><td>${escapar(m.notas)}</td></tr>`
  ).join("");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>Hola simulado</title>
<h1>Hola simulado</h1><p>Modo actual: <strong>${NOMBRES[sim.modo]}</strong></p><ul>${modos}</ul>
<h2>Movimientos recibidos (${sim.movimientos.length})</h2>
<table border="1" cellpadding="4"><tr><th>Hora</th><th>Cantidad</th><th>Artículo</th><th>Nota</th></tr>${filas}</table>`;
}

/** Anota lo que Hola habría guardado. Nunca las cabeceras: ahí va el token. */
function anotar(sim: Simulador, cuerpo: string) {
  let datos: { itemId?: unknown; quantityDelta?: unknown; notes?: unknown } = {};
  try {
    datos = JSON.parse(cuerpo) ?? {};
  } catch {
    // Un cuerpo ilegible se anota vacío.
  }
  sim.movimientos.push({
    hora: new Date().toLocaleTimeString(), itemId: String(datos.itemId ?? ""),
    cantidad: String(datos.quantityDelta ?? ""), notas: String(datos.notes ?? ""),
  });
}

export function atender(sim: Simulador, req: Pedido, res: Respuesta, cuerpo = "") {
  // Chrome reenvía solo un pedido si se corta una conexión ya usada: con el POST de «sin respuesta»
  // en la del OPTIONS llegarían dos movimientos por un envío.
  res.setHeader("Connection", "close");
  const origen = req.headers.origin ?? "";
  if (ORIGENES.includes(origen)) {
    res.setHeader("Access-Control-Allow-Origin", origen);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "Retry-After");
    res.setHeader("Vary", "Origin");
  }
  const contestar = (estado: number, json?: object, cabeceras: Record<string, string> = {}) => {
    res.writeHead(estado, { "Content-Type": "application/json", ...cabeceras }).end(json && JSON.stringify(json));
  };
  const ruta = (req.url ?? "").split("?")[0];

  if (req.method === "GET") {
    const nuevo = MODOS.find((m) => ruta === `/modo/${m}`);
    if (nuevo) {
      sim.modo = nuevo;
      return contestar(303, undefined, { Location: "/" });
    }
    if (ruta !== "/") return contestar(404);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(pagina(sim));
    return;
  }
  if (!RUTA.test(ruta)) return contestar(404);
  if (req.method === "OPTIONS") return contestar(204);
  if (req.method !== "POST") return contestar(404);

  if (sim.modo === "401") return contestar(401, { error: "UNAUTHORIZED" });
  if (sim.modo === "429") return contestar(429, { error: "TOO_MANY_REQUESTS" }, { "Retry-After": "30" });
  // En «sin respuesta» el movimiento sí llega: lo que se pierde es la contestación.
  anotar(sim, cuerpo);
  if (sim.modo === "sin-respuesta") return req.socket.destroy();
  contestar(201, {
    ...(sim.modo === "exito" ? { movement: { id: randomUUID() } } : {}),
    currentStock: "12.000",
  });
}

export function arrancar(servidor: { listen(puerto: number, host: string, listo: () => void): unknown }, puerto = PUERTO) {
  servidor.listen(puerto, HOST, () => console.log(`Hola simulado en http://${HOST}:${puerto}`));
}

if (/hola-simulado\.ts$/.test(process.argv[1] ?? "")) {
  const sim = crearSimulador();
  arrancar(createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (parte) => { cuerpo += parte; });
    req.on("end", () => atender(sim, req, res, cuerpo));
  }));
}
