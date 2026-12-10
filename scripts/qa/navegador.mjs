/**
 * QA en el navegador sin instalar nada: Edge (o Chrome) sin ventana, manejado por el protocolo
 * de depuración (CDP) con el WebSocket de Node 22+. Sirve `out/` como en producción.
 *
 *   npm run build && node scripts/qa/navegador.mjs
 *
 * Revisa en 360, 390, 768 y 1280 px: scroll lateral, errores de consola y los recorridos de los
 * lotes 1 a 4. Capturas y resultado en docs/qa-2026-12-10/.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const RAIZ = path.resolve("out");
const SALIDA = path.resolve("docs/qa-2026-12-10");
const CAPTURAS = path.join(SALIDA, "capturas");
const PUERTO = 3077;
const PUERTO_CDP = 9333;
const ANCHOS = [360, 390, 768, 1280];
const NAVEGADORES = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
];

fs.mkdirSync(CAPTURAS, { recursive: true });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────── Servidor estático de out/ ─────────
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".txt": "text/plain", ".woff2": "font/woff2" };
const servidor = http.createServer((req, res) => {
  let ruta = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (ruta.endsWith("/")) ruta += "index.html";
  let archivo = path.join(RAIZ, ruta);
  if (!archivo.startsWith(RAIZ)) return res.writeHead(403).end();
  if (!fs.existsSync(archivo) && fs.existsSync(archivo + ".html")) archivo += ".html";
  if (!fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) return res.writeHead(404).end("404");
  res.writeHead(200, { "Content-Type": TIPOS[path.extname(archivo)] ?? "application/octet-stream" });
  fs.createReadStream(archivo).pipe(res);
});
await new Promise((r) => servidor.listen(PUERTO, "127.0.0.1", r));
const BASE = `http://localhost:${PUERTO}`;

// ───────── Navegador ─────────
const exe = NAVEGADORES.find((p) => fs.existsSync(p));
if (!exe) throw new Error("No encontré Edge ni Chrome");
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "qa-bitacora-"));
const nav = spawn(exe, [`--remote-debugging-port=${PUERTO_CDP}`, "--headless=new", `--user-data-dir=${perfil}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "about:blank"], { stdio: "ignore" });
let version;
for (let i = 0; i < 50 && !version; i++) {
  try {
    version = await (await fetch(`http://127.0.0.1:${PUERTO_CDP}/json/version`)).json();
  } catch {
    await esperar(200);
  }
}
if (!version) throw new Error("El navegador no abrió el puerto de depuración");

const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let siguienteId = 1;
const pendientes = new Map();
const oyentes = new Set();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pendientes.has(m.id)) {
    const { ok, mal } = pendientes.get(m.id);
    pendientes.delete(m.id);
    if (m.error) mal(new Error(JSON.stringify(m.error)));
    else ok(m.result);
  } else if (m.method) oyentes.forEach((f) => f(m));
});
const cdp = (method, params = {}, sessionId) =>
  new Promise((ok, mal) => {
    const id = siguienteId++;
    pendientes.set(id, { ok, mal });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

/** Pestaña nueva con su registro de errores. */
async function abrirPestana(ancho, alto = ancho < 800 ? 844 : 900) {
  const { targetId } = await cdp("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  const errores = [];
  oyentes.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errores.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") errores.push(`${m.params.entry.text} ${m.params.entry.url ?? ""}`);
  });
  const s = (method, params) => cdp(method, params, sessionId);
  await s("Runtime.enable");
  await s("Log.enable");
  await s("Page.enable");
  await s("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: ancho < 800 });
  if (ancho < 800) await s("Emulation.setTouchEmulationEnabled", { enabled: true });
  const evaluar = async (expr) => {
    const r = await s("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const ir = async (url) => {
    await s("Page.navigate", { url: BASE + url });
    for (let i = 0; i < 60; i++) {
      await esperar(150);
      if ((await evaluar("return document.readyState")) === "complete") break;
    }
    await esperar(900);
  };
  const desborde = () => evaluar("return { scroll: document.documentElement.scrollWidth, cliente: document.documentElement.clientWidth }");
  const captura = async (nombre, entera = true) => {
    const medidas = await evaluar("return { w: document.documentElement.clientWidth, h: document.documentElement.scrollHeight }");
    const { data } = await s("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: entera,
      clip: entera ? { x: 0, y: 0, width: medidas.w, height: Math.min(medidas.h, 12000), scale: 1 } : undefined,
    });
    fs.writeFileSync(path.join(CAPTURAS, `${nombre}.png`), Buffer.from(data, "base64"));
  };
  /** Toca el primer botón (o enlace) visible cuyo texto contenga `texto`. */
  const tocar = (texto, selector = "button, a, [role=tab]") =>
    evaluar(`
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((b) => b.offsetParent !== null && b.textContent.replace(/\\s+/g, " ").includes(${JSON.stringify(texto)}));
      if (!el) return false;
      el.scrollIntoView({ block: "center" }); el.click(); await new Promise((r) => setTimeout(r, 400)); return true;`);
  const texto = () => evaluar("return document.body.innerText");
  const cerrar = () => cdp("Target.closeTarget", { targetId });
  return { s, evaluar, ir, desborde, captura, tocar, texto, cerrar, errores };
}

// ───────── Revisión ─────────
const resultados = [];
const anotar = (ancho, prueba, ok, detalle = "") => {
  resultados.push({ ancho, prueba, ok, detalle });
  console.log(`${ok ? "OK  " : "FALLA"} ${String(ancho).padStart(4)} · ${prueba}${detalle ? ` — ${detalle}` : ""}`);
};
const sinDesborde = async (p, ancho, donde) => {
  const d = await p.desborde();
  anotar(ancho, `sin scroll lateral: ${donde}`, d.scroll <= d.cliente, `${d.scroll} / ${d.cliente}`);
};
const PESTANAS = ["receta", "maceracion", "olla", "zona", "planta", "alquimista"];

for (const ancho of ANCHOS) {
  const p = await abrirPestana(ancho);
  await p.ir("/");
  await p.evaluar("localStorage.clear(); sessionStorage.clear(); return true");
  await p.ir("/");

  // Lote 1: primera vez sale «¿Dónde cocinas?»
  const t0 = await p.texto();
  anotar(ancho, "primera vez: sale «¿Dónde cocinas?»", t0.includes("¿Dónde cocinas?"));
  await sinDesborde(p, ancho, "diálogo de región");
  await p.captura(`${ancho}-01-region`, false);
  if (ancho === 390) {
    // México con pesos mexicanos
    await p.tocar("México");
    const nota = await p.texto();
    anotar(ancho, "México: nota sin precios y ejemplo en MXN", nota.includes("no trae precios") && /MX\$|\$\s?1[.,]234/.test(nota), nota.match(/Así se ve: [^\n.]*/)?.[0] ?? "");
    await p.tocar("Listo");
    const pie = await p.texto();
    anotar(ancho, "pie dice México · MXN", /México · MXN/.test(pie));
  } else {
    await p.tocar("Colombia");
    await p.tocar("Listo");
  }
  await esperar(500);
  const t1 = await p.texto();
  anotar(ancho, "Olla carga con receta y cifras", /OG|Densidad/.test(t1) && /IBU/.test(t1));
  await sinDesborde(p, ancho, "Olla");
  await p.captura(`${ancho}-02-sencillo`);

  // Niveles: la cabecera tiene Olla · Planta · Laboratorio («Lab» en el celular) y lleva a cada página
  const botones = await p.evaluar(
    "return [...document.querySelectorAll('[aria-label=Nivel] button')].map((b) => b.innerText.trim())"
  );
  const corto = ancho <= 400 ? "Lab" : "Laboratorio";
  anotar(ancho, "niveles: Olla, Planta y Laboratorio en la cabecera", botones.join("|") === `Olla|Planta|${corto}`, botones.join(" · "));
  await p.evaluar("[...document.querySelectorAll('[aria-label=Nivel] button')][1].click(); return true");
  await esperar(1500);
  anotar(ancho, "niveles: el botón Planta abre /pro/", (await p.evaluar("return location.pathname")) === "/pro/");

  // Planta: cada pestaña
  for (const pestana of PESTANAS) {
    await p.ir(`/pro/?pestana=${pestana}`);
    await sinDesborde(p, ancho, `Planta · ${pestana}`);
    if (ancho === 390 || ancho === 1280) await p.captura(`${ancho}-pro-${pestana}`);
  }
  const tPlanta = await p.texto();
  anotar(ancho, "Planta no tiene la pestaña Curiosidades", !tPlanta.includes("Curiosidades"));

  // Laboratorio: bloque «Afinar» del grano y la pestaña Curiosidades
  if (ancho === 360 || ancho === 1280) {
    await p.ir("/laboratorio/?pestana=maceracion");
    const tLab = await p.texto();
    anotar(
      ancho,
      "Laboratorio: «Afinar · Temperatura del grano» dice que no se nota",
      tLab.includes("Afinar · Temperatura del grano") && /el macerado se corre ±0[.,]\d °C: no se nota/.test(tLab),
      (tLab.match(/Sin tu dato[^\n]*/)?.[0] ?? "").slice(0, 160)
    );
    await sinDesborde(p, ancho, "Laboratorio · macerado");
    await p.evaluar("document.querySelector('[data-afinar=grano]')?.scrollIntoView({ block: 'center' }); return true");
    await p.captura(`${ancho}-09-lab-afinar`, false);
    await p.ir("/laboratorio/?pestana=curiosidades");
    // Con la receta en blanco pide maltas: se mira con un ejemplo
    anotar(ancho, "Laboratorio: Curiosidades sin maltas pide agregarlas", (await p.texto()).includes("Agrega maltas a la receta"));
    await p.tocar("Ver recetas de ejemplo");
    await esperar(800);
    const tCur = await p.texto();
    anotar(ancho, "Laboratorio: Curiosidades con °Plato y atenuación real", tCur.includes("Curiosidades de esta receta") && tCur.includes("°P") && tCur.includes("Real (sin el engaño del alcohol)"));
    await sinDesborde(p, ancho, "Laboratorio · curiosidades");
    await p.captura(`${ancho}-10-lab-curiosidades`);
  }

  // Lote 2: «Usar mi ubicación» con GPS simulado en Ciudad de México (sin altitud del teléfono)
  if (ancho === 390) {
    await p.s("Browser.grantPermissions", { permissions: ["geolocation"], origin: BASE }).catch(() => {});
    await cdp("Browser.grantPermissions", { permissions: ["geolocation"], origin: BASE });
    await p.s("Emulation.setGeolocationOverride", { latitude: 19.4326, longitude: -99.1332, accuracy: 30 });
    await p.ir("/pro/?pestana=zona");
    const toco = await p.tocar("Usar mi ubicación");
    await esperar(1500);
    const tz = await p.texto();
    anotar(ancho, "GPS en CDMX: ≈ 2.240 m cerca de Ciudad de México", toco && /Ciudad de México/.test(tz) && /2[.,]240/.test(tz), tz.match(/[^\n]*Ciudad de México[^\n]*/)?.[0] ?? "");
    await p.captura(`${ancho}-03-gps-cdmx`);
    // Sin ciudad cerca (mitad del Atlántico): pide los metros
    await p.s("Emulation.setGeolocationOverride", { latitude: 20, longitude: -40, accuracy: 30 });
    await p.tocar("Usar mi ubicación");
    await esperar(1500);
    const tz2 = await p.texto();
    anotar(ancho, "GPS sin ciudad cerca: pide escribir los metros", /metros/i.test(tz2) && /(no hay|ninguna|cerca)/i.test(tz2));
    await p.s("Emulation.clearGeolocationOverride");
  }

  // Lote 4: agua objetivo con aguas famosas (Burton) y tabla sin desborde
  if (ancho === 360 || ancho === 390) {
    await p.ir("/pro/?pestana=maceracion");
    const hay = await p.evaluar("return [...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.textContent.includes('Burton')))");
    anotar(ancho, "Agua objetivo ofrece Burton", hay);
    await p.evaluar(`
      const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent.includes('Burton')));
      const o = [...s.options].find((x) => x.textContent.includes('Burton'));
      s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); return true`);
    await esperar(600);
    const ta = await p.texto();
    anotar(ancho, "Burton: avisa que varía según la fuente y muestra punto dulce", /Burton/.test(ta) && /punto dulce/i.test(ta));
    await sinDesborde(p, ancho, "Agua objetivo con Burton");
    await p.captura(`${ancho}-04-agua-burton`);
  }

  // Buscador de maltas y lúpulos con precios de Distrines (Colombia)
  if (ancho === 360 || ancho === 1280) {
    await p.evaluar(`localStorage.setItem("taphaus_bitacora_region_v1", JSON.stringify({ pais: "CO", moneda: "COP", vendo: false })); return true`);
    await p.ir("/pro/?pestana=receta");
    const escribir = async (placeholder, texto) => {
      await p.evaluar(`const c = [...document.querySelectorAll('input[role=combobox]')].find((x) => x.placeholder.startsWith(${JSON.stringify(placeholder)}));
        c.scrollIntoView({ block: "center" }); c.focus(); c.select(); return true`);
      await p.s("Input.insertText", { text: texto });
      await esperar(400);
      return p.evaluar(`return [...document.querySelectorAll('[role=option]')].map((o) => o.innerText.replace(/\\s+/g, " "))`);
    };
    const guardada = () => p.evaluar(`const id = localStorage.getItem("taphaus_bitacora_activa_v1");
      const r = JSON.parse(localStorage.getItem("taphaus_bitacora_recetas_v1") ?? "[]").find((x) => x.id === id) ?? {};
      return { maltas: (r.fermentables ?? []).map((f) => f.insumoId + ":" + f.costoKgCop), lupulos: (r.lupulos ?? []).map((l) => l.insumoId) }`);

    const cara = await escribir("munich", "cara 40");
    anotar(ancho, "buscador: «cara 40» da caramelo cercanas a 40 °L con precio Distrines", /Caramel Munich I /.test(cara[0] ?? "") && cara.every((o) => /Caramelo/.test(o)) && /Distrines: \$/.test(cara[0]), cara.slice(0, 2).join(" | ").slice(0, 160));
    await sinDesborde(p, ancho, "buscador de maltas abierto");
    await p.captura(`${ancho}-08-buscador-maltas`, false);
    await p.s("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await p.s("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await esperar(900);
    const trasEnter = await guardada();
    anotar(ancho, "buscador: Enter agrega la Caramel Munich I a $9.300/kg", trasEnter.maltas.includes("caramel-munich-i:9300"), trasEnter.maltas.join(", "));

    const lup = await escribir("citra", "maracuyá");
    anotar(ancho, "buscador: «maracuyá» encuentra lúpulos por aroma", lup.length > 0 && lup.every((o) => /maracuyá/i.test(o)), lup.map((o) => o.split(" ")[0]).join(", "));
    await p.evaluar(`[...document.querySelectorAll('[role=option]')].find((o) => o.innerText.startsWith("Galaxy")).click(); return true`);
    await esperar(900);
    const trasToque = await guardada();
    anotar(ancho, "buscador: un toque agrega el Galaxy", trasToque.lupulos.includes("galaxy"), trasToque.lupulos.join(", "));

    // La lactosa ya está (no fermenta: 10-dic); el jengibre no
    const leche = await escribir("munich", "lactosa");
    anotar(ancho, "buscador: «lactosa» la encuentra y dice que no fermenta", leche.some((o) => /^Lactosa/.test(o) && /no fermenta/.test(o)), leche[0] ?? "");
    await escribir("munich", "jengibre");
    const sinNada = await p.texto();
    anotar(ancho, "buscador: lo que no hay ofrece buscar sustituto", /«jengibre» no está en el catálogo/.test(sinNada) && /Buscar un sustituto/.test(sinNada));
    await p.evaluar("document.activeElement?.blur(); return true");
  }

  // Día de olla en Sencillo: arrancar macerado y hervor
  if (ancho === 390) {
    // Con una receta de ejemplo (la receta en blanco no tiene grano)
    await p.ir("/");
    await p.tocar("Ver recetas de ejemplo"); // carga los ejemplos y abre Pro
    await p.ir("/pro/?pestana=olla");
    const estadoBoton = await p.evaluar(`
      const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Empasté'));
      return b ? { visible: b.offsetParent !== null, deshabilitado: b.disabled } : { url: location.href, receta: document.querySelector('select')?.selectedOptions[0]?.textContent, dialogo: !!document.querySelector('[role=dialog]'), botones: [...document.querySelectorAll('button')].map((x) => x.textContent.trim()).filter((t) => /mpast|hervor|macer/i.test(t)) }`);
    await p.captura(`${ancho}-05a-ejemplos`, false);
    const empaste = await p.tocar("Empasté");
    await esperar(500);
    const macerado = await p.evaluar("return localStorage.getItem('taphaus_bitacora_macerado_v1')");
    anotar(ancho, "Día de olla: «Empasté» arranca el macerado y lo guarda", empaste && !!macerado, JSON.stringify(estadoBoton));
    // Simular 16 minutos: debe pedir medir el pH
    await p.evaluar(`
      const k = 'taphaus_bitacora_macerado_v1'; const m = JSON.parse(localStorage.getItem(k) ?? 'null');
      if (!m) return false;
      const mover = (o) => { for (const c in o) { if (c === 'inicioMs') o[c] -= 16 * 60000; else if (o[c] && typeof o[c] === 'object') mover(o[c]); } };
      mover(m); localStorage.setItem(k, JSON.stringify(m)); return true`);
    await p.ir("/pro/?pestana=olla");
    const franja = await p.evaluar("return document.querySelector('[aria-label=\"Avisos del día de olla\"]')?.innerText ?? ''");
    anotar(ancho, "Día de olla: a los 16 min la franja pide medir el pH", /pH/.test(franja), franja.replace(/\s+/g, " ").slice(0, 120));
    await p.captura(`${ancho}-05-macerado-16min`, false);
    const hervor = await p.tocar("Arrancó el hervor");
    await esperar(500);
    const estadoHervor = await p.evaluar("return Object.keys(localStorage).filter((k) => k.includes('hervor'))");
    anotar(ancho, "Día de olla: «Arrancó el hervor» arranca el cronómetro y lo guarda", hervor && estadoHervor.length > 0, estadoHervor.join(", "));
    await sinDesborde(p, ancho, "día de olla en marcha");
    await p.captura(`${ancho}-06-dia-de-olla`);
  }

  // Exportar, importar BeerXML y respaldo de todas
  if (ancho === 390) {
    const descargas = fs.mkdtempSync(path.join(os.tmpdir(), "qa-descargas-"));
    await cdp("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: descargas });
    await p.ir("/pro/?pestana=receta");
    const nombreActiva = await p.evaluar("return document.querySelector('select')?.selectedOptions[0]?.textContent ?? ''");
    await p.tocar("Exportar");
    await esperar(1200);
    const exportados = fs.readdirSync(descargas).filter((f) => f.endsWith(".json"));
    let exportOk = false;
    if (exportados.length) {
      const j = JSON.parse(fs.readFileSync(path.join(descargas, exportados[0]), "utf8"));
      exportOk = !!j.receta?.fermentables && !!j.metricasCalculadas?.og;
    }
    anotar(ancho, "Exportar baja un JSON con la receta y sus cifras", exportOk, `${exportados[0] ?? "nada"} (${nombreActiva})`);

    // Importar BeerXML con el input de archivo
    await p.s("DOM.enable");
    const { root } = await p.s("DOM.getDocument", { depth: -1 });
    const { nodeId } = await p.s("DOM.querySelector", { nodeId: root.nodeId, selector: "input[type=file]" });
    await p.s("DOM.setFileInputFiles", { nodeId, files: [path.resolve("pruebas/datos/ipa-brewfather.xml")] });
    await esperar(1500);
    const tras = await p.texto();
    const opciones = await p.evaluar("return [...(document.querySelector('select')?.options ?? [])].map((o) => o.textContent)");
    anotar(ancho, "Importar BeerXML agrega «Hoppy & Bright IPA»", opciones.some((o) => o.includes("Hoppy & Bright")), (tras.match(/[^\n]*(import|Import)[^\n]*/)?.[0] ?? "").slice(0, 140));
    await p.captura(`${ancho}-07-importado`, false);

    // Respaldo de todas
    await p.tocar("Más acciones", "summary, button");
    await p.tocar("Respaldo de todas");
    await esperar(1200);
    const respaldo = fs.readdirSync(descargas).find((f) => f.includes("respaldo"));
    let respaldoOk = false;
    if (respaldo) {
      const j = JSON.parse(fs.readFileSync(path.join(descargas, respaldo), "utf8"));
      respaldoOk = JSON.stringify(j).includes("Hoppy & Bright");
    }
    anotar(ancho, "Respaldo de todas: baja un JSON que incluye la importada", respaldoOk, respaldo ?? "nada");
  }

  anotar(ancho, "consola sin errores", p.errores.length === 0, p.errores.slice(0, 3).join(" | "));
  await p.cerrar();
}

// ───────── Las 50 recetas del banco: la cabecera de la app (WASM de Rust) contra el motor TS ─────────
const ESPERADOS = path.join(SALIDA, "esperados.json");
if (fs.existsSync(ESPERADOS)) {
  const banco = JSON.parse(fs.readFileSync(ESPERADOS, "utf8"));
  const p = await abrirPestana(1280);
  await p.ir("/");
  await p.evaluar(`localStorage.clear();
    localStorage.setItem("taphaus_bitacora_region_v1", JSON.stringify({ pais: "CO", moneda: "COP", vendo: false }));
    localStorage.setItem("taphaus_bitacora_recetas_v1", ${JSON.stringify(JSON.stringify(banco.map((b) => b.receta)))});
    return true`);
  let iguales = 0;
  const distintas = [];
  let motor = "";
  for (const { receta, cabecera } of banco) {
    await p.evaluar(`localStorage.setItem("taphaus_bitacora_activa_v1", ${JSON.stringify(receta.id)}); return true`);
    await p.ir("/");
    const leida = await p.evaluar(`
      const dl = document.querySelector("header dl");
      const par = {}; dl?.querySelectorAll("div").forEach((d) => { par[d.querySelector("dt").textContent] = d.querySelector("dd").textContent; });
      return { par, nombre: document.querySelector("#nombre-receta, input[aria-label*=ombre], input")?.value ?? "", motor: document.querySelector("[data-motor]")?.getAttribute("data-motor") ?? "" }`);
    motor = leida.motor || motor;
    const dif = Object.keys(cabecera).filter((k) => leida.par[k] !== cabecera[k]);
    if (dif.length === 0) iguales++;
    else distintas.push(`${receta.estiloId}: ${dif.map((k) => `${k} app ${leida.par[k]} / motor ${cabecera[k]}`).join(", ")}`);
  }
  anotar(1280, `cabecera de la app = motor TS en las ${banco.length} recetas (motor activo: ${motor || "?"})`, distintas.length === 0, `${iguales} iguales${distintas.length ? ` · ${distintas.slice(0, 6).join(" | ")}` : ""}`);
  anotar(1280, "consola sin errores con las 50 recetas", p.errores.length === 0, p.errores.slice(0, 3).join(" | "));
  await p.cerrar();
}

fs.writeFileSync(path.join(SALIDA, "navegador.json"), JSON.stringify(resultados, null, 2));
const fallas = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallas.length}/${resultados.length} bien. Capturas en ${path.relative(process.cwd(), CAPTURAS)}`);
ws.close();
nav.kill();
servidor.close();
process.exit(0);
