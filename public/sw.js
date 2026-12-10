/*
 * Service worker de Bitácora de Olla: deja el sitio estático (next export) disponible sin conexión.
 *
 * - Al instalar baja la página, lee del HTML los archivos de /_next/static que usa (JS, CSS) y,
 *   de cada CSS, las fuentes; los guarda todos. Así la segunda visita abre sin señal.
 * - Página: primero la red (con 4 s de espera máxima, para planta con mala señal) y si no, la copia.
 * - De cada JS también se leen los chunks que carga con import() (el puente del motor Rust, R-06).
 * - /_next/static: los nombres llevan hash y no cambian, así que primero la copia.
 * - /motor/ (el .wasm): primero la red, como la página, para que tras un despliegue no se mezcle
 *   la interfaz nueva con el motor viejo (R-07). Sin red, la copia. Además la página compara Rust
 *   con TypeScript al cargar y, si no coinciden, pide aquí el .wasm nuevo («refrescar-motor»).
 * - Tras un despliegue se borran de la caché los /_next/static que el HTML nuevo ya no usa.
 * - Lo demás del mismo sitio (íconos, SVG, datos .txt de Next): copia al instante y se refresca detrás.
 * Solo se registra en producción y fuera de la app Tauri (ver bitacora-app.tsx).
 */
const VERSION = "bitacora-olla-v5";
const CACHE = `${VERSION}-sitio`;
const BASE = new URL("./", self.location.href).pathname;
const ESENCIALES = [
  "",
  "manifest.webmanifest",
  "icon.svg",
  "iconos/icono-192.png",
  "iconos/icono-512.png",
  "estampa/fondo-botanico.svg",
  "motor/motor_bg.wasm",
].map((p) => BASE + p);

const ESPERA_RED_MS = 4000;

/** Los tres niveles: Olla («/»), Planta («/pro/») y Laboratorio («/laboratorio/»). Se guardan para abrir sin señal. */
const PAGINAS = [BASE, `${BASE}pro/`, `${BASE}laboratorio/`];

/** Clave de caché de una página: «/pro/index.html» y «/pro» son «/pro/». */
function clavePagina(pathname) {
  const limpia = pathname.replace(/index\.html$/, "");
  const conBarra = limpia.endsWith("/") ? limpia : `${limpia}/`;
  return PAGINAS.includes(conBarra) ? conBarra : pathname;
}

/** Baja una página y lo que usa. Devuelve sus rutas /_next/static (vacío si no hay red). */
async function precachearPagina(cache, pagina) {
  try {
    const r = await fetch(pagina, { cache: "reload" });
    if (!r.ok) return new Set();
    await cache.put(pagina, r.clone());
    return await precachearDesdeHtml(cache, await r.text());
  } catch {
    return new Set();
  }
}

const RUTA_MOTOR = `${BASE}motor/motor_bg.wasm`;

/** Rutas de /_next/static que aparecen en un HTML, CSS, JS o payload de Next. */
function recursosDe(texto, urlBase) {
  const rutas = new Set();
  for (const m of texto.matchAll(/\/_next\/static\/[^"'\s)\\<>]+/g)) rutas.add(m[0]);
  // En los JS, los chunks de import() van sin /_next/ delante: "static/chunks/xxx.js"
  for (const m of texto.matchAll(/["'](static\/(?:chunks|media)\/[^"'\s\\<>]+)["']/g)) rutas.add(`${BASE}_next/${m[1]}`);
  for (const m of texto.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    if (m[1].startsWith("data:")) continue;
    rutas.add(new URL(m[1], urlBase).pathname);
  }
  return [...rutas];
}

async function guardarSinFallar(cache, rutas) {
  await Promise.all(
    rutas.map(async (ruta) => {
      try {
        const r = await fetch(ruta, { cache: "reload" });
        if (r.ok) await cache.put(ruta, r.clone());
        return r;
      } catch {
        return null;
      }
    })
  );
}

/** Guarda solo lo que aún no está en la caché (los /_next/static no cambian de contenido). */
async function guardarFaltantes(cache, rutas) {
  const faltan = [];
  for (const ruta of rutas) if (!(await cache.match(ruta))) faltan.push(ruta);
  await guardarSinFallar(cache, faltan);
}

/**
 * Guarda la página y todo lo que referencia: los CSS (y sus fuentes) y los JS (y los chunks que
 * esos JS cargan después, dos niveles). Devuelve el conjunto de rutas /_next/static usadas.
 */
async function precachearDesdeHtml(cache, html) {
  const usadas = new Set(recursosDe(html, self.location.href));
  await guardarFaltantes(cache, [...usadas]);
  let porLeer = [...usadas].filter((r) => r.endsWith(".css") || r.endsWith(".js"));
  const leidas = new Set();
  for (let nivel = 0; nivel < 2 && porLeer.length > 0; nivel++) {
    const nuevas = [];
    for (const ruta of porLeer) {
      if (leidas.has(ruta)) continue;
      leidas.add(ruta);
      const r = await cache.match(ruta);
      if (!r) continue;
      const texto = await r.text();
      for (const x of recursosDe(texto, new URL(ruta, self.location.href).href)) {
        if (usadas.has(x)) continue;
        usadas.add(x);
        nuevas.push(x);
      }
    }
    await guardarFaltantes(cache, nuevas);
    porLeer = nuevas.filter((r) => r.endsWith(".js") || r.endsWith(".css"));
  }
  return usadas;
}

/** Tras un despliegue: quita de la caché los archivos de /_next/static que ya nadie usa. */
async function limpiarViejos(cache, usadas) {
  const prefijo = `${BASE}_next/static/`;
  for (const peticion of await cache.keys()) {
    const ruta = new URL(peticion.url).pathname;
    if (ruta.startsWith(prefijo) && !usadas.has(ruta) && !ruta.includes("/media/")) await cache.delete(peticion);
  }
}

/** Baja el motor de nuevo (sin la caché HTTP) y lo guarda. */
async function refrescarMotor(cache) {
  try {
    const r = await fetch(RUTA_MOTOR, { cache: "reload" });
    if (r.ok) await cache.put(RUTA_MOTOR, r.clone());
  } catch {
    // Sin red: queda la copia
  }
}

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await guardarSinFallar(cache, ESENCIALES.slice(1));
      // Sin red al instalar no pasa nada: se llenará con el uso
      for (const pagina of PAGINAS) await precachearPagina(cache, pagina);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => n.startsWith("bitacora-olla-") && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

function conEspera(promesa, ms) {
  return new Promise((resolver, rechazar) => {
    const id = setTimeout(() => rechazar(new Error("espera")), ms);
    promesa.then(
      (v) => {
        clearTimeout(id);
        resolver(v);
      },
      (e) => {
        clearTimeout(id);
        rechazar(e);
      }
    );
  });
}

/** Página: red primero; si no hay o tarda, la copia guardada (con trailingSlash todas son "/…/"). */
async function responderPagina(evento) {
  const cache = await caches.open(CACHE);
  const url = new URL(evento.request.url);
  const clave = clavePagina(url.pathname);
  const red = fetch(evento.request).then(async (r) => {
    if (r.ok && r.type === "basic") {
      const previa = await cache.match(clave);
      const htmlPrevio = previa ? await previa.text().catch(() => "") : "";
      await cache.put(clave, r.clone());
      // Si hubo despliegue nuevo, guarda también sus archivos y el motor, y quita lo viejo
      const tarea = r
        .clone()
        .text()
        .then(async (html) => {
          const usadas = await precachearDesdeHtml(cache, html);
          if (htmlPrevio && htmlPrevio !== html && PAGINAS.includes(clave)) {
            // Despliegue nuevo: la otra página también cambió; se baja antes de limpiar para no
            // borrar archivos que solo usa ella
            for (const otra of PAGINAS) {
              if (otra === clave) continue;
              for (const x of await precachearPagina(cache, otra)) usadas.add(x);
            }
            await refrescarMotor(cache);
            await limpiarViejos(cache, usadas);
          }
        })
        .catch(() => {});
      try {
        evento.waitUntil(tarea);
      } catch {
        // El evento ya terminó: la tarea sigue mientras el service worker viva
      }
    }
    return r;
  });
  red.catch(() => {});
  const guardada = await cache.match(clave, { ignoreSearch: true });
  try {
    return await (guardada ? conEspera(red, ESPERA_RED_MS) : red);
  } catch {
    // Sin la página pedida, cualquiera sirve (todas abren las mismas recetas)
    return guardada || (await cache.match(BASE)) || (await cache.match(`${BASE}pro/`)) || Response.error();
  }
}

/** Motor (.wasm): red primero con espera máxima; si no hay o tarda, la copia. */
async function primeroRed(evento) {
  const cache = await caches.open(CACHE);
  const red = fetch(evento.request).then(async (r) => {
    if (r.ok && r.type === "basic") await cache.put(new URL(evento.request.url).pathname, r.clone());
    return r;
  });
  red.catch(() => {});
  const guardada = await cache.match(evento.request, { ignoreSearch: true });
  try {
    return await (guardada ? conEspera(red, ESPERA_RED_MS) : red);
  } catch {
    return guardada || Response.error();
  }
}

async function primeroCopia(peticion) {
  const cache = await caches.open(CACHE);
  const guardada = await cache.match(peticion, { ignoreSearch: true });
  if (guardada) return guardada;
  const r = await fetch(peticion);
  if (r.ok && r.type === "basic") await cache.put(peticion, r.clone());
  return r;
}

async function copiaYRefresco(evento) {
  const cache = await caches.open(CACHE);
  const guardada = await cache.match(evento.request, { ignoreSearch: true });
  const red = fetch(evento.request)
    .then(async (r) => {
      if (r.ok && r.type === "basic") await cache.put(evento.request, r.clone());
      return r;
    })
    .catch(() => null);
  if (guardada) {
    evento.waitUntil(red);
    return guardada;
  }
  return (await red) || Response.error();
}

self.addEventListener("fetch", (evento) => {
  const peticion = evento.request;
  if (peticion.method !== "GET") return;
  const url = new URL(peticion.url);
  if (url.origin !== self.location.origin) return;
  if (peticion.mode === "navigate") {
    evento.respondWith(responderPagina(evento));
  } else if (url.pathname.startsWith(`${BASE}_next/static/`)) {
    evento.respondWith(primeroCopia(peticion));
  } else if (url.pathname.startsWith(`${BASE}motor/`)) {
    evento.respondWith(primeroRed(evento));
  } else if (url.pathname !== `${BASE}sw.js`) {
    evento.respondWith(copiaYRefresco(evento));
  }
});

/*
 * Mensajes de la página:
 * - { tipo: "guardar", rutas }: archivos que la página ya cargó (por si se pidieron antes de que el
 *   service worker la controlara, como el puente del motor en la primera visita: R-06).
 * - { tipo: "refrescar-motor" }: el motor guardado no coincide con la interfaz; bajar el nuevo.
 */
self.addEventListener("message", (evento) => {
  const datos = evento.data;
  if (!datos || typeof datos !== "object") return;
  evento.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      if (datos.tipo === "refrescar-motor") return refrescarMotor(cache);
      if (datos.tipo === "guardar" && Array.isArray(datos.rutas)) {
        const rutas = datos.rutas
          .filter((r) => typeof r === "string")
          .map((r) => {
            try {
              const u = new URL(r, self.location.href);
              return u.origin === self.location.origin ? u.pathname : null;
            } catch {
              return null;
            }
          })
          .filter((r) => r && (r.startsWith(`${BASE}_next/static/`) || r.startsWith(`${BASE}motor/`)))
          .slice(0, 300);
        await guardarFaltantes(cache, [...new Set(rutas)]);
      }
    })()
  );
});

/* Al tocar una notificación del hervor se vuelve a la página abierta (o se abre). */
self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const abierta = ventanas.find((v) => new URL(v.url).pathname.startsWith(BASE));
      if (abierta) return abierta.focus();
      return self.clients.openWindow(BASE);
    })()
  );
});
