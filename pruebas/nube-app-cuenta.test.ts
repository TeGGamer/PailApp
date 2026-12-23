/**
 * La cuenta dentro de la app (spec `ola2-7b-cuenta`): orden de los pasos, con la nube de mentira.
 * Tras cada prueba se comprueba que ninguna petición salió con la llave de una persona para la
 * cervecería de otra (criterio 2).
 * Correr con: npx tsx --test pruebas/nube-app-cuenta.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { textoSalida } from "../components/bitacora/cuenta";
import { cambiarBache, registrarBache, type BacheLocal, type EntradaBache } from "../lib/almacen-baches";
import { ErrorAlmacenLocal } from "../lib/db/base-local";
import { asegurarSinCuenta, leerCerveceriaVisible } from "../lib/almacen-cerveceria";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import { salirLocal } from "../lib/cuenta-local";
import type { AjustesLocales, CerveceriaLocal, OperacionCola } from "../lib/db/tipos-bd";
import { CLAVE_ESPERA, crearAppCuenta, type AppCuenta, type Canal, type Vista } from "../lib/nube/app-cuenta";
import { borrarTodoLocal } from "../lib/respaldo-local";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";
import { almacenFalso, CODIGO, CONFIG, nubeFalsa, usuarioDe, vencer, type AlmacenFalso, type NubeFalsa } from "./nube-falsa";

const ANA = "ana@ejemplo.co";
const BETO = "beto@ejemplo.co";
const SESION = "taphaus_sesion";

const nubes: NubeFalsa[] = [];
const apps: AppCuenta[] = [];

/** Criterio 2: el dueño de cada llave es el dueño de toda cervecería que su petición nombra. */
function sinLlavesAjenas(nube: NubeFalsa) {
  for (const p of nube.peticiones.filter((x) => x.ruta.startsWith("/rest/"))) {
    const correo = nube.duenoDe(p.cabeceras.get("Authorization")?.replace("Bearer ", "") ?? "");
    assert.ok(correo, `petición sin llave de persona: ${p.ruta}`);
    const texto = `${p.consulta.toString()} ${JSON.stringify(p.cuerpo)}`;
    for (const c of nube.cervecerias) {
      if (new RegExp(`(?<![\\w-])${c.id}(?![\\w-])`).test(texto)) {
        assert.equal(c.creado_por, usuarioDe(correo), `${p.ruta}: la llave de ${correo} para la cervecería ${c.id}`);
      }
    }
  }
}

afterEach(async () => {
  for (const app of apps.splice(0)) {
    await app.detener();
    await app.sesion.cerrarSesion();
  }
  for (const nube of nubes.splice(0)) sinLlavesAjenas(nube);
});

const reloj = {
  ahora: () => Date.now(),
  programar(ms: number, f: () => void) {
    const id = setTimeout(f, ms);
    return () => clearTimeout(id);
  },
};

/** Un equipo. `abrirApp` es una pestaña nueva sobre lo mismo. */
function equipo(nube = nubeFalsa()) {
  if (!nubes.includes(nube)) nubes.push(nube);
  const base = baseEnMemoria();
  const almacen = almacenFalso();
  function abrirApp(pestana: AlmacenFalso = almacenFalso(), canal?: Canal) {
    let cambios = 0;
    const app = crearAppCuenta({
      base, config: CONFIG, almacen, pestana, fetch: nube.fetch, reloj, canal, limiteMs: 200,
      alCambiarBaches: () => { cambios++; },
    });
    apps.push(app);
    return { app, pestana, cambios: () => cambios, vista: () => app.estado().vista, aviso: () => app.estado().aviso };
  }
  return { nube, base, almacen, abrirApp, ...abrirApp() };
}
type Equipo = ReturnType<typeof equipo>;

function es<Q extends Vista["que"]>(vista: Vista, que: Q) {
  assert.equal(vista.que, que, JSON.stringify(vista));
  return vista as Extract<Vista, { que: Q }>;
}
const paso = (vista: Vista) => es(vista, "falta").paso;

let dia = 0;
const entrada = (): EntradaBache => ({
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia" },
  fechaCoccion: new Date(Date.UTC(2026, 0, 1) + 5 * 86_400_000 * ++dia).toISOString().slice(0, 10),
  metricas: { og: 1.05, fg: 1.01, ibuRealAltura: 25, srm: 12 },
});
/** Un bache como lo guarda la pantalla: en la cervecería que se ve. */
async function bache(base: BaseEnMemoria) {
  const cerveceria = (await leerCerveceriaVisible(base)) ?? await asegurarSinCuenta(base, "COP");
  return registrarBache({ base, cerveceria }, entrada());
}

const ajustes = (base: BaseEnMemoria) => base.filas<AjustesLocales>("ajustes")[0];
const duenosDeBaches = (base: BaseEnMemoria) => base.filas<BacheLocal>("baches").map((b) => b.breweryId);
const altas = (nube: NubeFalsa) => nube.a("/registrar_bache").length;

async function entrar(e: Pick<Equipo, "app" | "vista">, correo = ANA) {
  await e.app.abrir();
  await e.app.pedirCodigo(correo);
  await e.app.confirmar(CODIGO);
  await e.app.quieto();
}

/** Ana adentro con su cervecería ya creada en la nube. */
async function conAna(nube = nubeFalsa()) {
  const fila = nube.cerveceria(ANA);
  const e = equipo(nube);
  await entrar(e);
  es(e.vista(), "dentro");
  return { ...e, clave: fila.id };
}

/* ───────── Entrar ───────── */

test("la primera vez: correo, código, nombres y queda dentro", async () => {
  const e = equipo();
  await e.app.abrir();
  es(e.vista(), "fuera");
  const antes = Date.now();
  await e.app.pedirCodigo(`  ${ANA} `);
  const codigo = es(e.vista(), "codigo");
  assert.deepEqual([codigo.correo, codigo.fijo], [ANA, false]);
  assert.ok(codigo.pedirDesde >= antes + 60_000);
  await e.app.confirmar(CODIGO);
  assert.equal(paso(e.vista()).falta, "nombres");
  assert.equal(e.pestana.datos.has(CLAVE_ESPERA), false);
  await e.app.crear({ nombre: "La Olla", nombrePersona: "Ana", pais: "CO", zonaHoraria: "America/Bogota", moneda: "COP" });
  const dentro = es(e.vista(), "dentro");
  assert.deepEqual([dentro.nombre, dentro.correo, dentro.archivada, dentro.sinCuenta], ["La Olla", ANA, false, 0]);
  assert.ok(e.cambios() > 0, "la lista se vuelve a leer");
});

test("al recargar esperando el código se vuelve ahí; el código nunca se guarda", async () => {
  const e = equipo();
  await e.app.abrir();
  await e.app.pedirCodigo(ANA);
  const otra = e.abrirApp(e.pestana);
  await otra.app.abrir();
  assert.equal(es(otra.vista(), "codigo").correo, ANA);
  await otra.app.confirmar("000000");
  assert.equal(otra.aviso(), "El código no sirve o ya venció. Pide otro.");
  es(otra.vista(), "codigo");
  assert.ok(![...e.pestana.datos.values()].some((v) => v.includes("000000")));
  await otra.app.cancelarCodigo();
  es(otra.vista(), "fuera");
  assert.equal(e.pestana.datos.has(CLAVE_ESPERA), false);
});

test("un código de otro largo se envía igual y el aviso lo dice", async () => {
  const e = equipo();
  await e.app.abrir();
  await e.app.pedirCodigo(ANA);
  await e.app.confirmar("12345");
  assert.equal(e.nube.a("/verify").length, 1);
  assert.match(e.aviso()!, /tiene 6 dígitos y escribiste 5/);
});

test("baches de antes: «Sí», con uno nuevo mientras se preguntaba", async () => {
  const nube = nubeFalsa();
  nube.cerveceria(ANA);
  const e = equipo(nube);
  await bache(e.base);
  await bache(e.base);
  await entrar(e);
  const primera = paso(e.vista());
  assert.equal(primera.falta, "son_de_aqui");
  assert.equal(altas(nube), 0, "sin respuesta no sube nada");
  await bache(e.base);
  await e.app.responder(true);
  const segunda = paso(e.vista());
  assert.equal(segunda.falta === "son_de_aqui" && segunda.baches.length, 3);
  await e.app.responder(true);
  await e.app.quieto();
  assert.equal(es(e.vista(), "dentro").sinCuenta, 0);
  assert.equal(altas(nube), 3);
});

test("baches de antes: «No» los deja sin cuenta, y se puede volver a preguntar", async () => {
  const nube = nubeFalsa();
  const fila = nube.cerveceria(ANA);
  const e = equipo(nube);
  await bache(e.base);
  await entrar(e);
  await e.app.responder(false);
  await e.app.quieto();
  assert.equal(es(e.vista(), "dentro").sinCuenta, 1);
  assert.equal(altas(nube), 0);
  await e.app.volverAPreguntar();
  assert.equal(paso(e.vista()).falta, "son_de_aqui");
  await e.app.responder(true);
  await e.app.quieto();
  assert.equal(es(e.vista(), "dentro").sinCuenta, 0);
  assert.deepEqual(duenosDeBaches(e.base), [fila.id]);
});

test("con varias cervecerías se elige", async () => {
  const nube = nubeFalsa();
  nube.cerveceria(ANA);
  const segunda = nube.cerveceria(ANA, { local_id: "otra", nombre: "La Segunda" });
  const e = equipo(nube);
  await entrar(e);
  const p = paso(e.vista());
  assert.equal(p.falta, "elegir");
  if (p.falta === "elegir") await e.app.elegir(p.cervecerias[1]);
  assert.equal(es(e.vista(), "dentro").nombre, "La Segunda");
  assert.equal(ajustes(e.base).activa, segunda.id);
});

test("si la única está archivada se abre igual y lo dice", async () => {
  const nube = nubeFalsa();
  nube.cerveceria(ANA, { archivada_en: "2026-11-01" });
  const e = equipo(nube);
  await entrar(e);
  assert.equal(es(e.vista(), "dentro").archivada, true);
});

test("dos toques hacen un solo paso", async () => {
  const e = equipo();
  await e.app.abrir();
  await Promise.all([e.app.pedirCodigo(ANA), e.app.pedirCodigo(ANA)]);
  assert.equal(e.nube.a("/otp").length, 1);
  await Promise.all([e.app.confirmar(CODIGO), e.app.confirmar(CODIGO)]);
  assert.equal(e.nube.a("/verify").length, 1);
  const datos = { nombre: "x", nombrePersona: "y" };
  await Promise.all([e.app.crear(datos), e.app.crear(datos)]);
  assert.equal(e.nube.a("/crear_cerveceria").length, 1);
});

test("mientras corre un paso está ocupado", async () => {
  const e = equipo();
  await e.app.abrir();
  const vistos: boolean[] = [];
  e.app.alCambiar(() => vistos.push(e.app.estado().ocupado));
  await e.app.pedirCodigo(ANA);
  assert.equal(vistos[0], true);
  assert.equal(e.app.estado().ocupado, false);
});

test("sin red después del código: queda a medias y se reintenta sin pedir otro", async () => {
  const nube = nubeFalsa();
  nube.cerveceria(ANA);
  const e = equipo(nube);
  await e.app.abrir();
  await e.app.pedirCodigo(ANA);
  nube.interceptar = (p) => {
    if (p.ruta.startsWith("/rest/")) throw new TypeError("fetch failed");
    return undefined;
  };
  await e.app.confirmar(CODIGO);
  es(e.vista(), "a_medias");
  assert.equal(e.aviso(), "No se pudo conectar con la nube. Inténtalo de nuevo.");
  nube.interceptar = null;
  await e.app.reintentar();
  es(e.vista(), "dentro");
  assert.equal(nube.a("/otp").length, 1);
});

test("«Cancelar» antes de abrir una cervecería cierra la sesión sin tocar los baches", async () => {
  const e = equipo();
  await bache(e.base);
  await entrar(e);
  assert.equal(paso(e.vista()).falta, "nombres");
  await e.app.cancelarEntrada();
  es(e.vista(), "fuera");
  assert.equal(e.almacen.datos.has(SESION), false);
  assert.equal(duenosDeBaches(e.base).length, 1);
});

/* ───────── Sesión ───────── */

test("sesión perdida: se sigue viendo todo y se vuelve a entrar con el mismo correo", async () => {
  const e = await conAna();
  await bache(e.base);
  await e.app.alGuardar();
  vencer(e.almacen);
  e.nube.interceptar = (p) => (p.ruta === "/auth/v1/token"
    ? new Response(JSON.stringify({ error_code: "refresh_token_not_found", msg: "x" }), { status: 400 }) : undefined);
  await e.app.alVolverALaVentana();
  const perdida = es(e.vista(), "perdida");
  assert.deepEqual([perdida.correo, perdida.clave], [ANA, e.clave]);
  assert.equal((await leerCerveceriaVisible(e.base))!.clave, e.clave);
  e.nube.interceptar = null;
  await e.app.pedirCodigo(BETO);
  assert.equal(e.nube.a("/otp").at(-1)!.cuerpo!.email, ANA);
  assert.equal(es(e.vista(), "codigo").fijo, true);
  await e.app.confirmar(CODIGO);
  es(e.vista(), "dentro");
});

test("sin red y con la llave vencida no se pide volver a entrar", async () => {
  const e = await conAna();
  vencer(e.almacen);
  e.nube.caida = true;
  await e.app.alVolverALaVentana();
  es(e.vista(), "dentro");
  e.nube.caida = false;
});

test("si entra otro usuario, primero se guarda y se oculta lo del anterior", async () => {
  const e = await conAna();
  e.nube.caida = true;
  await bache(e.base);
  await e.app.alGuardar();
  await e.app.detener();
  e.nube.caida = false;
  e.almacen.setItem(SESION, JSON.stringify(e.nube.sesionPara(BETO)));
  const nueva = e.abrirApp();
  await nueva.app.abrir();
  await nueva.app.quieto();
  assert.equal(paso(nueva.vista()).falta, "nombres");
  assert.deepEqual(duenosDeBaches(e.base), [e.clave]);
  assert.equal(await leerCerveceriaVisible(e.base), null);
});

/* ───────── Salir ───────── */

test("salir sin red con cosas por subir: se cuentan, quedan ocultas y suben al volver", async () => {
  const e = await conAna();
  e.nube.caida = true;
  await bache(e.base);
  await e.app.alGuardar();
  assert.equal(await e.app.faltanPorSubir(), 1);
  assert.equal(await e.app.intentarSubir(), 1);
  const antes = e.cambios();
  await e.app.salir();
  es(e.vista(), "fuera");
  assert.equal(e.aviso(), "Saliste. 1 bache quedó guardado y oculto en este equipo.");
  assert.equal(e.almacen.datos.has(SESION), false);
  assert.ok(e.cambios() > antes);
  e.nube.caida = false;
  await e.app.pedirCodigo(ANA);
  await e.app.confirmar(CODIGO);
  await e.app.quieto();
  es(e.vista(), "dentro");
  assert.equal(await e.app.faltanPorSubir(), 0);
});

test("salir cortado a la mitad se termina al abrir", async () => {
  const e = await conAna();
  await salirLocal(e.base, e.clave, undefined);
  await e.app.detener();
  const nueva = e.abrirApp();
  await nueva.app.abrir();
  es(nueva.vista(), "fuera");
  assert.equal(ajustes(e.base).saliendo, false);
  assert.equal(e.almacen.datos.has(SESION), false);
});

/* ───────── Dos pestañas y borrar todo ───────── */

function canales(): [Canal, Canal] {
  const a: Canal = { onmessage: null, postMessage: (data) => queueMicrotask(() => b.onmessage?.({ data })) };
  const b: Canal = { onmessage: null, postMessage: (data) => queueMicrotask(() => a.onmessage?.({ data })) };
  return [a, b];
}
const espera = (ms = 50) => new Promise((r) => setTimeout(r, ms));

test("otra pestaña se entera de que salieron, con canal y sin él", async () => {
  const [uno, dos] = canales();
  const nube = nubeFalsa();
  nube.cerveceria(ANA);
  const e = equipo(nube);
  const a = e.abrirApp(almacenFalso(), uno);
  await entrar(a);
  const conCanal = e.abrirApp(almacenFalso(), dos);
  await conCanal.app.abrir();
  const sinCanal = e.abrirApp();
  await sinCanal.app.abrir();
  es(conCanal.vista(), "dentro");
  const antes = conCanal.cambios();
  await a.app.salir();
  await espera();
  es(conCanal.vista(), "fuera");
  assert.ok(conCanal.cambios() > antes);
  es(sinCanal.vista(), "dentro");
  await sinCanal.app.alVolverALaVentana();
  es(sinCanal.vista(), "fuera");
});

test("borrar todo con una vuelta en marcha: la respuesta tardía no escribe nada", async () => {
  const e = await conAna();
  let soltar = () => {};
  const llego = new Promise<void>((avisar) => {
    e.nube.interceptar = (p) => {
      if (!p.ruta.endsWith("/registrar_bache")) return undefined;
      e.nube.interceptar = null;
      avisar();
      return new Promise<Response>((responder) => { soltar = () => responder(e.nube.normal(p)); });
    };
  });
  await bache(e.base);
  const vuelta = e.app.alGuardar();
  await llego;
  const claves = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  let borrando = false;
  const borrado = e.app.sinVueltas(() => {
    borrando = true;
    return borrarTodoLocal(e.base, claves);
  });
  await espera(20);
  assert.equal(borrando, false, "espera a que termine lo que ya salió");
  soltar();
  await borrado;
  await vuelta;
  await e.app.quieto();
  assert.equal(e.base.filas("baches").length + e.base.filas<OperacionCola>("cola").length
    + e.base.filas<CerveceriaLocal>("cervecerias").length, 0);
});

/* ───────── Lista de arreglos de la 7b (spec 7c §3, puntos 1 a 4) ───────── */

test("al salir, si no se pudo contar no se dice que no hay nada por subir", () => {
  assert.match(textoSalida("sin_contar"), /^No se pudo revisar si falta algo por subir\./);
  assert.equal(textoSalida(0), "No hay baches por subir.");
  assert.match(textoSalida(1), /^1 bache no ha subido\. Queda guardado/);
  assert.match(textoSalida(2), /^2 baches no han subido\. Quedan guardados/);
});

test("si el almacén falla una vez al abrir, se reintenta al volver a la ventana y con «Reintentar»", async () => {
  for (const como of ["alVolverALaVentana", "reintentar"] as const) {
    const e = equipo();
    let falla = true;
    const ejecutar = e.base.ejecutar.bind(e.base);
    e.base.ejecutar = (...a: Parameters<typeof ejecutar>) => {
      if (!falla) return ejecutar(...a);
      falla = false;
      return Promise.reject(new ErrorAlmacenLocal("otro"));
    };
    await e.app.abrir();
    es(e.vista(), "cargando");
    assert.ok(e.aviso(), "se dice que falló");
    await e.app[como]();
    es(e.vista(), "fuera");
  }
});

test("los que ya estaban en la cervecería «siguen» sin cuenta", async () => {
  for (const [n, frase] of [[1, "1 bache ya estaba en la cervecería y sigue sin cuenta."],
    [2, "2 baches ya estaban en la cervecería y siguen sin cuenta."]] as const) {
    const nube = nubeFalsa();
    const fila = nube.cerveceria(ANA);
    const e = equipo(nube);
    for (let i = 0; i < n; i++) await bache(e.base);
    await entrar(e);
    e.base.retocar<BacheLocal>("baches", (f) => { f.push(...f.map((b) => ({ ...b, breweryId: String(fila.id) }))); });
    await e.app.responder(true);
    await e.app.quieto();
    assert.equal(e.aviso(), frase);
  }
});

/* ───────── Reglas que no tenían prueba (spec 7c §3, punto 5) ───────── */

const sinRenovar = (nube: NubeFalsa) => {
  nube.interceptar = (p) => (p.ruta === "/auth/v1/token"
    ? new Response(JSON.stringify({ error_code: "refresh_token_not_found", msg: "x" }), { status: 400 }) : undefined);
};

test("volver del correo no quita la pantalla del código, y con la sesión perdida el correo no se cambia", async () => {
  const e = equipo();
  await e.app.abrir();
  await e.app.pedirCodigo(`  ${ANA} `);
  assert.equal(es(e.vista(), "codigo").correo, ANA);
  await e.app.alVolverALaVentana();
  es(e.vista(), "codigo");
  const otra = e.abrirApp(e.pestana);
  await otra.app.abrir();
  assert.equal(es(otra.vista(), "codigo").fijo, false);

  const p = await conAna();
  vencer(p.almacen);
  sinRenovar(p.nube);
  await p.app.alVolverALaVentana();
  await p.app.pedirCodigo(ANA);
  const recargada = p.abrirApp(p.pestana);
  await recargada.app.abrir();
  assert.equal(es(recargada.vista(), "codigo").fijo, true);
  // Con el código fijo también se puede salir, y la espera se olvida.
  p.nube.interceptar = null;
  await recargada.app.salir();
  es(recargada.vista(), "fuera");
  assert.equal(p.pestana.datos.has(CLAVE_ESPERA), false);
});

test("un error de otro origen no se muestra, y un paso bueno borra el aviso", async () => {
  const e = equipo();
  let roto = false;
  const app = e.abrirApp(almacenFalso(), {
    onmessage: null,
    postMessage: () => { if (roto) throw new Error("ana@ejemplo.co llave-secreta"); },
  });
  await entrar(app);
  roto = true;
  await app.app.cancelarEntrada();
  assert.equal(app.aviso(), "No se pudo completar. Inténtalo de nuevo.");
  roto = false;
  await app.app.pedirCodigo(ANA);
  assert.equal(app.aviso(), null);
});

test("la sesión que se pierde fuera de una vuelta, o que ya no está al subir, pide volver a entrar", async () => {
  const oida = await conAna();
  vencer(oida.almacen);
  sinRenovar(oida.nube);
  await oida.app.sesion.obtenerSesion().catch(() => {});
  await espera();
  es(oida.vista(), "perdida");
  oida.nube.interceptar = null;

  const callada = await conAna();
  callada.almacen.removeItem(SESION);
  await bache(callada.base);
  await callada.app.alGuardar();
  await espera();
  es(callada.vista(), "perdida");
});

test("a medias tras recargar sin red se dice que falta, y la pregunta en pantalla no se pisa", async () => {
  const e = equipo();
  await e.app.abrir();
  await e.app.pedirCodigo(ANA);
  await e.app.confirmar(CODIGO);
  assert.equal(paso(e.vista()).falta, "nombres");
  await e.app.alVolverALaVentana();
  assert.equal(paso(e.vista()).falta, "nombres");
  e.nube.caida = true;
  const nueva = e.abrirApp();
  await nueva.app.abrir();
  es(nueva.vista(), "a_medias");
  e.nube.caida = false;
});

test("la lista se vuelve a leer tras subir y tras «Intentar subir»; después de detener, no", async () => {
  const e = await conAna();
  await bache(e.base);
  let antes = e.cambios();
  await e.app.alGuardar();
  assert.equal(e.cambios(), antes + 1);
  antes = e.cambios();
  await e.app.intentarSubir();
  assert.equal(e.cambios(), antes + 1);
  antes = e.cambios();
  const vuelta = e.app.alVolverLaRed();
  await e.app.detener();
  await vuelta;
  assert.equal(e.cambios(), antes);
});

test("al avisar otra pestaña se sube lo pendiente, y «Cancelar» también le avisa", async () => {
  const dos: Canal = { onmessage: null, postMessage: () => {} };
  const e = await conAna();
  const oyente = e.abrirApp(almacenFalso(), dos);
  await oyente.app.abrir();
  await oyente.app.quieto();
  await bache(e.base);
  dos.onmessage!({ data: "cuenta" });
  await espera();
  assert.equal(altas(e.nube), 1);

  const otro = equipo();
  const avisados: unknown[] = [];
  const conCanal = otro.abrirApp(almacenFalso(), { onmessage: null, postMessage: (m) => { avisados.push(m); } });
  await entrar(conCanal);
  await conCanal.app.cancelarEntrada();
  assert.equal(avisados.length, 1);
  assert.ok(conCanal.cambios() > 0);
});

test("faltan por subir: se cuentan baches y no operaciones, también el que ya no está en la nube", async () => {
  const e = await conAna();
  e.nube.caida = true;
  const b = await bache(e.base);
  const ctx = { base: e.base, cerveceria: (await leerCerveceriaVisible(e.base))! };
  await cambiarBache(ctx, b.localId, { notasCata: "x" });
  assert.equal(await e.app.faltanPorSubir(), 1);
  e.nube.caida = false;
  await e.app.intentarSubir();
  e.nube.baches.splice(0, 1);
  e.nube.epocas.set(String(e.clave), "restaurada");
  assert.equal(await e.app.intentarSubir(), 1);
});

test("«volver a preguntar» sin nada que preguntar no abre una pregunta vacía", async () => {
  const e = await conAna();
  await e.app.volverAPreguntar();
  assert.equal(es(e.vista(), "dentro").sinCuenta, 0);
});
