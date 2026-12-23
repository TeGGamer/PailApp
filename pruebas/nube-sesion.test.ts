/**
 * La sesión (spec `ola2-cliente-nube`, 5c; contrato §6 y §7: 1, 2 y 3) con la librería de verdad y
 * un servidor de mentira. Correr con: npx tsx --test pruebas/nube-sesion.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  avisoDeLargo, crearSesion, ErrorSesion, PAUSA_TRAS_429_MS, type DependenciasSesion,
} from "../lib/nube/sesion";
import { almacenFalso, CODIGO, CONFIG, json, nubeFalsa, vencer, type NubeFalsa } from "./nube-falsa";

const CORREO = "ana@ejemplo.co";
const CLAVE = "taphaus_sesion";

/** La librería sigue reintentando sola: al terminar cada prueba se le devuelve la red. */
const usadas: NubeFalsa[] = [];
afterEach(() => {
  for (const nube of usadas.splice(0)) {
    nube.caida = false;
    nube.interceptar = null;
  }
});

function montar(cambios: Partial<DependenciasSesion> = {}, nube = nubeFalsa()) {
  usadas.push(nube);
  const almacen = almacenFalso();
  const deps = {
    config: CONFIG, almacen, fetch: nube.fetch, limiteMs: 150, limitePeticionMs: 100, pausaMs: 100, ...cambios,
  };
  const otra = () => crearSesion(deps);
  return { nube, almacen, sesion: otra(), otra };
}
async function dentro(cambios: Partial<DependenciasSesion> = {}) {
  const todo = montar(cambios);
  const { llave } = await todo.sesion.confirmarCodigo(CORREO, CODIGO);
  return { ...todo, llave };
}
const esTipo = (tipo: string) => (e: unknown) => e instanceof ErrorSesion && e.tipo === tipo;

/* ───────── Pedir y confirmar ───────── */

test("con la nube apagada no se carga la librería ni sale nada", async () => {
  let cargas = 0;
  const { sesion, nube, almacen } = montar({
    config: null, cargar: async () => { cargas++; return import("@supabase/auth-js"); },
  });
  almacen.setItem(CLAVE, "vieja");
  assert.equal(await sesion.obtenerSesion(), null);
  assert.equal(await sesion.renovar(), null);
  await assert.rejects(() => sesion.pedirCodigo(CORREO), esTipo("apagada"));
  await assert.rejects(() => sesion.confirmarCodigo(CORREO, CODIGO), esTipo("apagada"));
  await sesion.cerrarSesion();
  assert.equal(almacen.getItem(CLAVE), null);
  assert.equal(cargas, 0);
  assert.equal(nube.peticiones.length, 0);
});

test("la librería se carga una sola vez, y solo al usarla", async () => {
  let cargas = 0;
  const { sesion } = montar({ cargar: async () => { cargas++; return import("@supabase/auth-js"); } });
  assert.equal(cargas, 0);
  await Promise.all([sesion.obtenerSesion(), sesion.obtenerSesion()]);
  await sesion.obtenerSesion();
  assert.equal(cargas, 1);
});

test("si la librería no carga es sin_red, y la siguiente vez se intenta otra vez", async () => {
  let cargas = 0;
  const { sesion } = montar({
    cargar: async () => { if (!cargas++) throw new Error("chunk"); return import("@supabase/auth-js"); },
  });
  await assert.rejects(() => sesion.obtenerSesion(), esTipo("sin_red"));
  assert.equal(await sesion.obtenerSesion(), null);
});

test("pide el código y entra: llave, usuario y correo juntos, guardados con nuestro nombre", async () => {
  const { sesion, nube, almacen } = montar();
  await sesion.pedirCodigo(`  ${CORREO} `);
  const [pedido] = nube.a("/otp");
  assert.equal(pedido.cuerpo!.email, CORREO);
  assert.equal(pedido.cabeceras.get("apikey"), CONFIG.llave);
  assert.deepEqual(
    [pedido.opciones.redirect, pedido.opciones.credentials, pedido.opciones.cache], ["error", "omit", "no-store"]);
  assert.ok(pedido.opciones.signal);

  const entrada = await sesion.confirmarCodigo(CORREO, " 123 456\n");
  assert.deepEqual(nube.a("/verify")[0].cuerpo, {
    email: CORREO, token: CODIGO, type: "email", gotrue_meta_security: {},
  });
  assert.deepEqual([entrada.usuarioId, entrada.correo, entrada.aviso], ["u-ana", CORREO, null]);
  assert.deepEqual([...almacen.datos.keys()], [CLAVE]);
  assert.deepEqual(await sesion.obtenerSesion(), { llave: entrada.llave, usuarioId: "u-ana", correo: CORREO });
});

test("un código de otro largo se envía entero y lleva el aviso", async () => {
  const { sesion, nube } = montar();
  assert.equal(avisoDeLargo("123456"), null);
  assert.match(avisoDeLargo("1234 5678")!, /6 dígitos y escribiste 8/);
  await assert.rejects(() => sesion.confirmarCodigo(CORREO, "12345678"),
    (e: ErrorSesion) => e.tipo === "codigo" && /escribiste 8/.test(e.aviso!));
  assert.equal(nube.a("/verify")[0].cuerpo!.token, "12345678");
  nube.interceptar = (p) => (p.ruta.endsWith("/verify") ? json(nube.sesionPara(CORREO)) : undefined);
  assert.match((await sesion.confirmarCodigo(CORREO, "12345")).aviso!, /escribiste 5/);
});

for (const [caso, respuesta, tipo] of [
  ["código malo o vencido", () => json({ code: 403, error_code: "otp_expired", msg: "x" }, 403), "codigo"],
  ["demasiados pedidos", () => json({ code: 429, error_code: "over_email_send_rate_limit", msg: "x" }, 429), "espera"],
  ["no pudo mandar el correo", () => json({ code: 500, msg: "Error sending email" }, 500), "otro"],
  ["servidor no disponible", () => json({ msg: "x" }, 503), "sin_red"],
  ["portal de un wifi", () => new Response("<html>entra aquí</html>", { status: 200 }), "sin_red"],
  ["otro rechazo", () => json({ code: 422, error_code: "otp_disabled", msg: "x" }, 422), "otro"],
  ["demasiados pedidos sin JSON", () => new Response("Too Many Requests", { status: 429 }), "otro"],
] as const) {
  test(`pedir y confirmar · ${caso}: ${tipo}, sin el texto del servidor ni el correo`, async () => {
    const { sesion, nube, almacen } = montar();
    nube.interceptar = respuesta;
    for (const paso of [() => sesion.pedirCodigo(CORREO), () => sesion.confirmarCodigo(CORREO, CODIGO)]) {
      await assert.rejects(paso, (e: ErrorSesion) => {
        assert.equal(e.tipo, tipo);
        assert.doesNotMatch(`${e.message} ${e.stack} ${JSON.stringify(e)}`, /ana@|Error sending|sb_publishable/);
        return true;
      });
    }
    assert.equal(almacen.datos.size, 0);
  });
}

test("los mensajes son los de la spec", () => {
  assert.equal(new ErrorSesion("codigo").message, "El código no sirve o ya venció. Pide otro");
  assert.equal(new ErrorSesion("espera").message, "Espera un poco antes de pedir otro");
});

test("una respuesta sin sesión o sin usuario no cuenta como entrada", async () => {
  const { sesion, nube } = montar();
  nube.interceptar = () => json({});
  await assert.rejects(() => sesion.confirmarCodigo(CORREO, CODIGO), esTipo("otro"));
  nube.interceptar = () => json({ ...nube.sesionPara(CORREO), user: undefined });
  await assert.rejects(() => sesion.confirmarCodigo(CORREO, CODIGO), esTipo("otro"));
});

test("nada escribe llaves, códigos ni correos en la consola", async () => {
  const escrito: string[] = [];
  const antes = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...x: unknown[]) => { escrito.push(x.map(String).join(" ")); };
  try {
    const { sesion, nube, almacen, otra } = await dentro();
    vencer(almacen);
    nube.caida = true;
    await assert.rejects(() => otra().obtenerSesion());
    await assert.rejects(() => sesion.pedirCodigo(CORREO));
    await sesion.cerrarSesion();
  } finally {
    Object.assign(console, antes);
  }
  assert.doesNotMatch(escrito.join("\n"), /ana@|acceso-|renovar-|123456|sb_publishable/);
});

/* ───────── Mantener y renovar ───────── */

test("sin haber entrado, obtener y renovar dan null sin pedir nada", async () => {
  const { sesion, nube } = montar();
  assert.equal(await sesion.obtenerSesion(), null);
  assert.equal(await sesion.renovar(), null);
  assert.equal(nube.peticiones.length, 0);
});

test("la llave vencida se renueva sola", async () => {
  const { sesion, almacen, nube, llave } = await dentro();
  vencer(almacen);
  const nueva = (await sesion.obtenerSesion())!;
  assert.notEqual(nueva.llave, llave);
  assert.equal(nueva.usuarioId, "u-ana");
  assert.ok(nube.a("/token").length >= 1);
});

test("renovar pide una llave nueva aunque la de ahora no haya vencido", async () => {
  const { sesion, llave, nube } = await dentro();
  const nueva = (await sesion.renovar())!;
  assert.notEqual(nueva.llave, llave);
  assert.equal(nube.a("/token").length, 1);
  assert.equal((await sesion.obtenerSesion())!.llave, nueva.llave);
});

test("2 · días sin internet: no se puede saber, no se borra, y al volver la red sirve", async () => {
  const { sesion, almacen, nube, otra, llave } = await dentro();
  vencer(almacen);
  nube.caida = true;
  const guardada = almacen.getItem(CLAVE);
  await assert.rejects(() => otra().obtenerSesion(), esTipo("sin_red"));
  await assert.rejects(() => sesion.renovar(), esTipo("sin_red"));
  assert.equal(almacen.getItem(CLAVE), guardada);
  nube.caida = false;
  // Se vuelve a abrir la app.
  assert.notEqual((await otra().obtenerSesion())!.llave, llave);
});

test("tiene su propio límite: una petición colgada no deja esperando", async () => {
  const { almacen, nube, otra } = await dentro({ limiteMs: 60, limitePeticionMs: 100 });
  vencer(almacen);
  nube.interceptar = (p) => new Promise<Response>((_, fallar) => {
    p.opciones.signal!.addEventListener("abort", () => fallar(new DOMException("t", "TimeoutError")));
  });
  const antes = Date.now();
  await assert.rejects(() => otra().obtenerSesion(), esTipo("sin_red"));
  assert.ok(Date.now() - antes < 1_000);
});

test("una petición colgada se corta, y no traba las siguientes", async () => {
  // Un solo cliente, con la sesión ya guardada: así las peticiones se pueden contar.
  const { almacen, nube, sesion } = montar({ limiteMs: 2_000, limitePeticionMs: 50 });
  almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(CORREO)));
  vencer(almacen);
  let colgadas = 0;
  nube.interceptar = (p) => (p.ruta.endsWith("/token") && !colgadas++
    ? new Promise<Response>((_, fallar) => {
      p.opciones.signal!.addEventListener("abort", () => fallar(new DOMException("t", "TimeoutError")));
    })
    : undefined);
  assert.equal((await sesion.obtenerSesion())!.usuarioId, "u-ana");
  assert.equal(nube.a("/token").length, 2);
});

test("3 · portal de un wifi con la llave vencida: la sesión sigue guardada", async () => {
  const { almacen, nube, otra } = await dentro();
  vencer(almacen);
  nube.interceptar = () => new Response("<html>entra aquí</html>", { status: 200 });
  await assert.rejects(() => otra().obtenerSesion(), esTipo("sin_red"));
  assert.ok(almacen.getItem(CLAVE));
});

for (const [caso, respuesta] of [
  ["un 429", () => json({ code: 429, error_code: "over_request_rate_limit", msg: "x" }, 429)],
  ["un 408", () => json({ code: 408, error_code: "request_timeout", msg: "x" }, 408)],
  ["un 429 que no es JSON", () => new Response("Too Many Requests", { status: 429 })],
  ["la página 403 de un wifi", () => new Response("<html>entra aquí</html>", { status: 403 })],
  ["un 400 que no es JSON", () => new Response("Bad Request", { status: 400 })],
  ["un 511 que no es JSON", () => new Response("<html></html>", { status: 511 })],
  ["un 505", () => json({ msg: "x" }, 505)],
  ["un 511", () => json({ msg: "x" }, 511)],
  ["un 540 (proyecto en pausa)", () => json({ message: "Project paused" }, 540)],
  ["un 544", () => json({ message: "timeout" }, 544)],
  ["un 200 con JSON de otro", () => json({ ok: true })],
  ["un 200 con una lista", () => json([])],
  ["un 200 con null", () => json(null)],
] as const) {
  test(`3 · ${caso} al renovar es falta de red: la sesión sigue y no se avisa`, async () => {
    const { almacen, nube, otra, llave } = await dentro();
    vencer(almacen);
    const guardada = almacen.getItem(CLAVE);
    nube.interceptar = respuesta;
    const nueva = otra();
    let avisos = 0;
    nueva.alPerderLaSesion(() => { avisos++; });
    await assert.rejects(() => nueva.obtenerSesion(), esTipo("sin_red"));
    assert.equal(almacen.getItem(CLAVE), guardada);
    assert.equal(avisos, 0);
    nube.interceptar = null;
    // Se vuelve a abrir la app.
    assert.notEqual((await otra().obtenerSesion())!.llave, llave);
  });
}

test("un 429 al renovar con la llave todavía buena: sin_red, y la sesión sigue sirviendo", async () => {
  const { sesion, almacen, nube, llave } = await dentro();
  nube.interceptar = (p) => (p.ruta.endsWith("/token") ? json({ msg: "x" }, 429) : undefined);
  await assert.rejects(() => sesion.renovar(), esTipo("sin_red"));
  assert.ok(almacen.getItem(CLAVE));
  assert.equal((await sesion.obtenerSesion())!.llave, llave);
});

for (const [caso, estado, cuerpo] of [
  ["revocada", 403, { code: 403, error_code: "session_not_found", msg: "x" }],
  ["con la llave ya usada", 400, { code: 400, error_code: "refresh_token_already_used", msg: "x" }],
  ["que el servidor no conoce", 400, { code: 400, error_code: "refresh_token_not_found", msg: "x" }],
  ["con la llave pública rechazada", 401, { message: "Invalid API key" }],
] as const) {
  test(`una sesión ${caso} sí se cierra: queda en null y se avisa`, async () => {
    const { almacen, nube, otra } = await dentro();
    vencer(almacen);
    nube.interceptar = () => json(cuerpo, estado);
    const nueva = otra();
    let avisos = 0, quitado = 0;
    nueva.alPerderLaSesion(() => { avisos++; });
    nueva.alPerderLaSesion(() => { quitado++; })();
    assert.equal(await nueva.obtenerSesion(), null);
    assert.equal(almacen.getItem(CLAVE), null);
    assert.deepEqual([avisos, quitado], [1, 0]);
  });
}

test("una sesión revocada con la llave todavía buena: renovar falla y no dice que no hay sesión", async () => {
  const { sesion, nube, almacen } = await dentro();
  nube.interceptar = (p) => (p.ruta.endsWith("/token")
    ? json({ code: 400, error_code: "refresh_token_not_found", msg: "x" }, 400) : undefined);
  await assert.rejects(() => sesion.renovar(), esTipo("otro"));
  assert.ok(almacen.getItem(CLAVE));
});

test("1 · dos pestañas renuevan a la vez y ninguna pierde la sesión", async () => {
  const { sesion, almacen, nube, otra, llave } = await dentro({ limiteMs: 2_000 });
  const b = otra();
  await b.obtenerSesion();
  // `entre` separa las dos respuestas: a la vez, o una después de la otra.
  for (const entre of [0, 30]) {
    for (const paso of ["renovar", "obtenerSesion"] as const) {
      const caso = `${paso}, ${entre} ms`;
      if (paso === "obtenerSesion") vencer(almacen);
      // El servidor no contesta hasta tener las dos: así se cruzan de verdad.
      let llegaron = 0, seguir = () => {};
      const lasDos = new Promise<void>((r) => { seguir = r; });
      nube.interceptar = (p) => {
        if (!p.ruta.endsWith("/token")) return undefined;
        const espera = llegaron++ * entre;
        if (llegaron === 2) seguir();
        return lasDos.then(() => new Promise((r) => setTimeout(r, espera))).then(() => json(nube.sesionPara(CORREO)));
      };
      const [x, y] = await Promise.all([sesion[paso](), b[paso]()]);
      assert.ok(x && y, caso);
      assert.notEqual(x.llave, llave, caso);
      // Con una detrás de otra, la segunda se descarta y las dos usan la que quedó guardada.
      if (entre) assert.equal(x.llave, y.llave, caso);
      assert.ok(almacen.getItem(CLAVE), caso);
    }
  }
});

test("una salida que quedó colgada no cierra la sesión que se abrió después", async () => {
  const { sesion, nube, almacen } = await dentro({ limiteMs: 80, limitePeticionMs: 5_000 });
  vencer(almacen);
  let seguir = () => {}, retenidas = 0;
  const retenida = new Promise<void>((r) => { seguir = r; });
  nube.interceptar = (p) => (p.ruta.endsWith("/token") && !retenidas++
    ? retenida.then(() => json(nube.sesionPara(CORREO))) : undefined);
  await sesion.cerrarSesion();
  const nueva = await sesion.confirmarCodigo("beto@ejemplo.co", CODIGO);
  // Ahora contesta la renovación que la salida vieja seguía esperando.
  seguir();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await sesion.obtenerSesion())!.llave, nueva.llave);
  assert.equal(nube.a("/logout").length, 0);
});

test("una entrada que llega después de cerrar no deja sesión guardada", async () => {
  const { sesion, nube, almacen } = montar({ limiteMs: 2_000, limitePeticionMs: 5_000 });
  let seguir = () => {}, llego = () => {};
  const retenida = new Promise<void>((r) => { seguir = r; });
  const enCamino = new Promise<void>((r) => { llego = r; });
  nube.interceptar = (p) => {
    if (!p.ruta.endsWith("/verify")) return undefined;
    llego();
    return retenida.then(() => json(nube.sesionPara(CORREO)));
  };
  const entrando = sesion.confirmarCodigo(CORREO, CODIGO);
  await enCamino;
  await sesion.cerrarSesion();
  seguir();
  await entrando;
  assert.equal(almacen.datos.size, 0);
});

/* ───────── La pausa tras un 429 ───────── */

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Una sola instancia, con la llave ya vencida: cada pestaña lleva su propia cuenta de pedidos. */
function conVencida(cambios: Partial<DependenciasSesion>) {
  const todo = montar(cambios);
  const sesion = todo.nube.sesionPara(CORREO);
  todo.almacen.setItem(CLAVE, JSON.stringify(sesion));
  vencer(todo.almacen);
  return { ...todo, llave: sesion.access_token };
}
/** Solo renovar responde 429; lo demás, como siempre. */
const saturado: NonNullable<NubeFalsa["interceptar"]> = (p) => (p.ruta.endsWith("/token")
  ? json({ code: 429, error_code: "over_request_rate_limit", msg: "x" }, 429) : undefined);

test("la pausa es de 30 s y vale sin pedirla", async (t) => {
  assert.equal(PAUSA_TRAS_429_MS, 30_000);
  const { sesion, nube } = await dentro({ pausaMs: undefined, limiteMs: 500 });
  nube.interceptar = saturado;
  await assert.rejects(() => sesion.renovar(), esTipo("sin_red"));
  assert.equal(nube.a("/token").length, 1);
  // Se adelanta el reloj para que la librería deje de reintentar.
  const ahora = Date.now.bind(Date);
  t.mock.method(Date, "now", () => ahora() + 60_000);
  await pausa(900);
});

test("con un 429 sostenido sale un solo pedido, y la sesión sigue guardada", async () => {
  const { almacen, nube, sesion } = conVencida({ pausaMs: 2_000, limiteMs: 800 });
  const guardada = almacen.getItem(CLAVE);
  nube.interceptar = saturado;
  await assert.rejects(() => sesion.obtenerSesion(), esTipo("sin_red"));
  await assert.rejects(() => sesion.renovar(), esTipo("sin_red"));
  assert.equal(nube.a("/token").length, 1);
  assert.equal(almacen.getItem(CLAVE), guardada);
});

test("pasada la pausa vuelve a pedir y entra", async () => {
  const { nube, sesion, llave } = conVencida({ pausaMs: 300, limiteMs: 2_000 });
  let veces = 0;
  nube.interceptar = (p) => (p.ruta.endsWith("/token") && !veces++ ? saturado(p) : undefined);
  const antes = Date.now();
  assert.notEqual((await sesion.obtenerSesion())!.llave, llave);
  assert.ok(Date.now() - antes >= 300);
  assert.equal(nube.a("/token").length, 2);
});

for (const [caso, respuesta] of [
  ["un 408", () => json({ code: 408, error_code: "request_timeout", msg: "x" }, 408)],
  ["la página de un wifi", () => new Response("<html>entra aquí</html>", { status: 403 })],
] as const) {
  test(`${caso} no frena: el reintento siguiente sale y entra`, async () => {
    const { nube, sesion, llave } = conVencida({ pausaMs: 2_000, limiteMs: 1_000 });
    let veces = 0;
    nube.interceptar = (p) => (p.ruta.endsWith("/token") && !veces++ ? respuesta() : undefined);
    assert.notEqual((await sesion.obtenerSesion())!.llave, llave);
    assert.equal(nube.a("/token").length, 2);
  });
}

test("durante la pausa se puede pedir el código y entrar", async () => {
  const { almacen, nube, otra } = await dentro({ pausaMs: 2_000, limiteMs: 300 });
  vencer(almacen);
  nube.interceptar = saturado;
  const nueva = otra();
  await assert.rejects(() => nueva.obtenerSesion(), esTipo("sin_red"));
  const antes = Date.now();
  await nueva.pedirCodigo(CORREO);
  assert.equal((await nueva.confirmarCodigo(CORREO, CODIGO)).usuarioId, "u-ana");
  assert.ok(Date.now() - antes < 250);
});

for (const cerrando of [true, false]) {
  test(`la pausa no pasa a otra cuenta${cerrando ? " tras cerrar sesión" : " que entra sin cerrar"}`, async () => {
    const { sesion, nube } = await dentro({ pausaMs: 2_000, limiteMs: 3_000 });
    nube.interceptar = saturado;
    // La renovación de Ana queda frenada.
    void sesion.renovar().catch(() => {});
    await pausa(50);
    nube.interceptar = null;
    if (cerrando) await sesion.cerrarSesion();
    const beto = await sesion.confirmarCodigo("beto@ejemplo.co", CODIGO);
    const nueva = (await sesion.renovar())!;
    assert.equal(nueva.usuarioId, "u-beto");
    assert.notEqual(nueva.llave, beto.llave);
    assert.equal(nube.a("/token").at(-1)!.cuerpo!.refresh_token, beto.llave.replace("acceso", "renovar"));
  });
}

/* ───────── Salir ───────── */

test("cerrar sesión es solo de este equipo, y no avisa de sesión perdida", async () => {
  const { sesion, nube, almacen } = await dentro();
  let avisos = 0;
  sesion.alPerderLaSesion(() => { avisos++; });
  almacen.setItem(`${CLAVE}-user`, "de una versión vieja");
  await sesion.cerrarSesion();
  assert.deepEqual(nube.a("/logout").map((p) => p.consulta.get("scope")), ["local"]);
  assert.equal(almacen.datos.size, 0);
  assert.equal(await sesion.obtenerSesion(), null);
  assert.equal(avisos, 0);
  // Y se puede volver a entrar con el mismo objeto.
  assert.equal((await sesion.confirmarCodigo(CORREO, CODIGO)).usuarioId, "u-ana");
  assert.equal(almacen.datos.size, 1);
});

for (const [caso, preparar] of [
  ["la red caída", (n: NubeFalsa) => { n.caida = true; }],
  ["la red caída y la llave vencida", (n: NubeFalsa, v: () => void) => { v(); n.caida = true; }],
  ["el servidor sin responder", (n: NubeFalsa) => {
    n.interceptar = () => new Promise<Response>(() => {});
  }],
  ["la librería que no carga", null],
] as const) {
  test(`cerrar sesión con ${caso}: no queda sesión guardada`, async () => {
    const { sesion, nube, almacen, otra } = await dentro();
    let cerrar = sesion;
    if (preparar) preparar(nube, () => vencer(almacen));
    else {
      cerrar = crearSesion({
        config: CONFIG, almacen, fetch: nube.fetch, cargar: async () => { throw new Error("chunk"); },
      });
    }
    almacen.setItem(`${CLAVE}-user`, "de una versión vieja");
    const antes = Date.now();
    await cerrar.cerrarSesion();
    assert.ok(Date.now() - antes < 1_500);
    assert.equal(almacen.datos.size, 0);
    nube.caida = false;
    nube.interceptar = null;
    // Lo que la librería tuviera en vuelo no vuelve a escribirla.
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(almacen.datos.size, 0);
    assert.equal(await otra().obtenerSesion(), null);
  });
}

/* ───────── La librería que no termina de cargar ───────── */

/** Una carga que no llega hasta llamar `soltar`; las siguientes llegan bien. */
function cargaColgada() {
  let soltar = () => {};
  const espera = new Promise<void>((r) => { soltar = r; });
  const cuenta = { cargas: 0 };
  const cargar = async () => {
    if (!cuenta.cargas++) await espera;
    return import("@supabase/auth-js");
  };
  return { cargar, cuenta, soltar: () => soltar() };
}

for (const paso of ["obtenerSesion", "renovar", "pedirCodigo", "confirmarCodigo"] as const) {
  test(`con la librería sin cargar, ${paso} no se queda esperando, y la que llega tarde no hace nada`,
    { timeout: 3_000 }, async () => {
      const { cargar, cuenta, soltar } = cargaColgada();
      const { sesion, almacen, nube } = montar({ cargar });
      almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(CORREO)));
      vencer(almacen);
      const llamar = async () => {
        if (paso === "obtenerSesion") await sesion.obtenerSesion();
        else if (paso === "renovar") await sesion.renovar();
        else if (paso === "pedirCodigo") await sesion.pedirCodigo(CORREO);
        else await sesion.confirmarCodigo(CORREO, CODIGO);
      };
      const antes = Date.now();
      await assert.rejects(llamar, esTipo("sin_red"));
      assert.ok(Date.now() - antes < 1_000);
      let usos = 0;
      const { getItem, setItem, removeItem } = almacen;
      Object.assign(almacen, {
        getItem: (c: string) => { usos++; return getItem(c); },
        setItem: (c: string, v: string) => { usos++; setItem(c, v); },
        removeItem: (c: string) => { usos++; removeItem(c); },
      });
      soltar();
      await pausa(80);
      assert.deepEqual([usos, nube.peticiones.length], [0, 0]);
      // El siguiente intento vuelve a cargar.
      await llamar();
      assert.equal(cuenta.cargas, 2);
    });
}

for (const [caso, ahora, queda] of [
  ["no cambió nada", null, false],
  ["entró otra persona", "beto@ejemplo.co", true],
  ["lo guardado no se puede leer", "{roto", false],
] as const) {
  test(`cerrar con la librería colgada, y mientras tanto ${caso}: ${queda ? "se conserva" : "se quita"}`,
    { timeout: 3_000 }, async () => {
      const { cargar } = cargaColgada();
      const { sesion, almacen, nube } = montar({ cargar });
      almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(CORREO)));
      const antes = Date.now();
      const cerrando = sesion.cerrarSesion();
      if (ahora) almacen.setItem(CLAVE, ahora === "{roto" ? ahora : JSON.stringify(nube.sesionPara(ahora)));
      const esperado = queda ? almacen.getItem(CLAVE) : null;
      await cerrando;
      assert.ok(Date.now() - antes < 1_000);
      assert.equal(almacen.getItem(CLAVE), esperado);
    });
}

test("la sesión que aparece mientras se cierra sin ninguna guardada se conserva", { timeout: 3_000 }, async () => {
  const { cargar } = cargaColgada();
  const { sesion, almacen, nube } = montar({ cargar });
  const cerrando = sesion.cerrarSesion();
  almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(CORREO)));
  await cerrando;
  assert.ok(almacen.getItem(CLAVE));
});

test("la salida de Ana no borra la sesión con la que Beto entró mientras tanto", async () => {
  const { sesion, nube, almacen, otra } = await dentro({ limiteMs: 300 });
  nube.interceptar = (p) => (p.ruta.endsWith("/logout") ? new Promise<Response>(() => {}) : undefined);
  const cerrando = sesion.cerrarSesion();
  await pausa(60);
  assert.equal(almacen.datos.size, 0);
  const beto = await otra().confirmarCodigo("beto@ejemplo.co", CODIGO);
  await cerrando;
  assert.equal((await otra().obtenerSesion())!.llave, beto.llave);
});

for (const paso of ["obtenerSesion", "renovar", "cerrarSesion"] as const) {
  test(`cargar la librería y ${paso} comparten un solo límite`, { timeout: 3_000 }, async () => {
    const { sesion, almacen, nube } = montar({
      limiteMs: 400, limitePeticionMs: 5_000,
      cargar: async () => { await pausa(300); return import("@supabase/auth-js"); },
    });
    almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(CORREO)));
    if (paso !== "cerrarSesion") vencer(almacen);
    nube.interceptar = () => new Promise<Response>(() => {});
    const antes = Date.now();
    await sesion[paso]().catch(() => {});
    assert.ok(Date.now() - antes < 600, String(Date.now() - antes));
  });
}

/* ───────── La dirección de la página ───────── */

test("la sesión que viene en la dirección no se usa", async () => {
  const { sesion, nube, almacen } = montar();
  const ajena = nube.sesionPara("otro@ejemplo.co");
  const antes = Object.getOwnPropertyDescriptor(globalThis, "window");
  const hash = `#access_token=${ajena.access_token}&refresh_token=${ajena.refresh_token}&expires_in=3600&token_type=bearer`;
  const ventana = Object.assign(new EventTarget(), {
    location: { hash: "", href: `https://app.local/${hash}` }, history: { replaceState() {}, state: null },
  });
  Object.assign(globalThis, { window: ventana, document: { visibilityState: "hidden" } });
  try {
    nube.interceptar = (p) => (p.ruta.endsWith("/user") ? json(ajena.user) : undefined);
    assert.equal(await sesion.obtenerSesion(), null);
    assert.equal(almacen.datos.size, 0);
    await sesion.cerrarSesion();
  } finally {
    if (antes) Object.defineProperty(globalThis, "window", antes);
    else delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { document?: unknown }).document;
  }
});

/* ───────── Entra otra persona mientras se cierra ───────── */

const BETO = "beto@ejemplo.co";

/** Como en un navegador: la librería avisa a las demás pestañas. */
async function conVentana(prueba: () => Promise<void>) {
  const ventana = Object.assign(new EventTarget(), {
    location: { hash: "", href: "https://app.local/" }, history: { replaceState() {}, state: null },
  });
  Object.assign(globalThis, { window: ventana, document: { visibilityState: "hidden" } });
  try {
    await prueba();
  } finally {
    delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { document?: unknown }).document;
  }
}

for (const cuando of ["carga la librería", "la librería termina de arrancar"] as const) {
  test(`Beto entra mientras ${cuando}: su sesión se queda, sin /logout y sin aviso en su pestaña`,
    { timeout: 6_000 }, async (t) => conVentana(async () => {
      let soltar = () => {};
      const espera = new Promise<void>((r) => { soltar = r; });
      const lenta = cuando === "carga la librería";
      const { nube, almacen, sesion, otra } = montar({ limiteMs: 2_000, limitePeticionMs: 5_000 });
      almacen.setItem(CLAVE, JSON.stringify(nube.sesionPara(CORREO)));
      const deAna = lenta
        ? crearSesion({
          config: CONFIG, almacen, fetch: nube.fetch, limiteMs: 2_000,
          cargar: async () => { await espera; return import("@supabase/auth-js"); },
        })
        : sesion;
      if (!lenta) {
        // La llave vencida: antes de salir, la librería intenta renovarla y el servidor tarda.
        vencer(almacen);
        nube.interceptar = (p) => (p.ruta.endsWith("/token")
          ? espera.then(() => json({ code: 400, error_code: "refresh_token_not_found", msg: "x" }, 400))
          : undefined);
      }
      const cerrando = deAna.cerrarSesion();
      await pausa(60);
      const pestana = otra();
      // Su canal entre pestañas deja vivo el proceso si la prueba falla antes de cerrar.
      t.after(() => pestana.cerrarSesion());
      let avisos = 0;
      pestana.alPerderLaSesion(() => { avisos++; });
      const beto = await pestana.confirmarCodigo(BETO, CODIGO);
      const guardada = almacen.getItem(CLAVE);
      soltar();
      await cerrando;
      await pausa(100);
      assert.equal(almacen.getItem(CLAVE), guardada);
      assert.equal(nube.a("/logout").length, 0);
      assert.equal(avisos, 0);
      assert.equal((await pestana.obtenerSesion())!.llave, beto.llave);
    }));
}

test("si la librería no trae sesión pero hay una guardada, es sin_red y no null", { timeout: 6_000 }, async () => {
  const { nube, sesion } = conVencida({ pausaMs: 600, limiteMs: 4_000 });
  nube.interceptar = saturado;
  // Pregunta antes de que Beto entre, y su cliente se desecha a mitad.
  const antes = sesion.obtenerSesion();
  const visto = assert.rejects(() => antes, esTipo("sin_red"));
  await pausa(60);
  nube.interceptar = null;
  await sesion.confirmarCodigo(BETO, CODIGO);
  await visto;
  assert.equal((await sesion.obtenerSesion())!.usuarioId, "u-beto");
});

test("si al empezar a cerrar no se pudo leer lo guardado, al final se quita", async () => {
  const { nube, almacen, sesion } = conVencida({});
  nube.caida = true;
  const leer = almacen.getItem;
  let fallas = 1;
  almacen.getItem = (clave) => {
    if (fallas-- > 0) throw new Error("el almacén no contesta");
    return leer(clave);
  };
  await sesion.cerrarSesion();
  assert.equal(almacen.datos.size, 0);
});
