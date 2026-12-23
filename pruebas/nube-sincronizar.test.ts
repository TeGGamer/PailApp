import assert from "node:assert/strict";
import { test } from "node:test";
import { borrarBache, cambiarBache, leerBaches, registrarBache } from "../lib/almacen-baches";
import { leerCola } from "../lib/almacen-insumos-propios";
import type { AjustesLocales, CerveceriaLocal } from "../lib/db/tipos-bd";
import { crearCuenta } from "../lib/nube/cuenta";
import { crearSesion, ErrorSesion } from "../lib/nube/sesion";
import { crearSincronizacion, type Candados } from "../lib/nube/sincronizar";
import { resolver } from "../lib/sync-local";
import { ALTA, BAJA, C1, CLAVE, datos, equipo, entrada, es, OTRA, type Equipo } from "./equipo-sync";
import { CONFIG, json, nubeFalsa, vencer, type Peticion } from "./nube-falsa";

function relojFalso() {
  let t = 0;
  const tareas = new Set<{ cuando: number; f: () => void }>();
  return {
    ahora: () => t,
    programar(ms: number, f: () => void) {
      const tarea = { cuando: t + ms, f };
      tareas.add(tarea);
      return () => { tareas.delete(tarea); };
    },
    /** Cuánto falta para cada reintento programado. */
    faltan: () => [...tareas].map((x) => x.cuando - t),
    /** Pasa el tiempo sin que salte ningún temporizador. */
    adelantar(ms: number) { t += ms; },
    pasar(ms: number) {
      t += ms;
      for (const x of [...tareas]) if (x.cuando <= t) { tareas.delete(x); x.f(); }
    },
  };
}

/** Un candado como `navigator.locks`: uno a la vez por nombre. */
function candado() {
  let cola: Promise<unknown> = Promise.resolve();
  const locks: Candados = {
    request(_nombre, f) {
      const suyo = cola.then(f);
      cola = suyo.catch(() => {});
      return suyo;
    },
  };
  return locks;
}
// `navigator.locks` sirve tal cual.
export const delNavegador = (locks: LockManager): Candados => locks;

function conCiclo(e: Equipo = equipo(), candados?: Candados, sesion = e.sesion) {
  const reloj = relojFalso();
  const ciclo = crearSincronizacion({ base: e.base, sesion, config: CONFIG, fetch: e.nube.fetch, reloj, candados });
  const vistos: string[] = [];
  ciclo.alCambiar((x) => vistos.push(x.que));
  /** Pasa el tiempo y espera la vuelta que eso dispare. */
  const pasar = async (ms: number) => { reloj.pasar(ms); await ciclo.quieto(); };
  const intentos = async () => (await leerCola(e.ctx)).map((o) => o.intentos);
  /** Cuando la vuelta está esperando algo que no llega. */
  const pasarSinEsperar = async (ms: number) => { reloj.pasar(ms); await new Promise((r) => setImmediate(r)); };
  return { ...e, reloj, ciclo, vistos, pasar, pasarSinEsperar, intentos };
}

const dosBaches = async (c: Equipo) => {
  await registrarBache(c.ctx, entrada, ALTA);
  await registrarBache(c.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
};

/** Sin baches en la nube, cada vuelta pide una sola página. */
const principal = (estado: object) =>
  Object.fromEntries(Object.entries(estado).filter(([clave]) => !clave.startsWith("por")));
const misBaches = (c: Equipo) => c.base.filas("baches");
const vueltas = (c: Equipo) => c.nube.peticiones.filter(es("GET", "/baches")).length;
const registros = (c: Equipo) => c.nube.peticiones.filter(es("POST", "/rpc/registrar_bache")).length;
const conTexto = (p: Peticion, texto: string) => JSON.stringify(p.cuerpo ?? "").includes(texto);

/** La primera petición que cumpla `cual` no responde hasta que se abra. */
function detener(c: Equipo, cual: (p: Peticion) => boolean) {
  let abrir = () => {}, llego = () => {};
  const puerta = new Promise<void>((r) => { abrir = r; });
  const llegada = new Promise<void>((r) => { llego = r; });
  let usada = false;
  c.nube.interceptar = (p) => {
    if (usada || !cual(p)) return undefined;
    usada = true;
    llego();
    return puerta.then(() => c.nube.normal(p));
  };
  return { llegada, abrir: () => abrir() };
}

test("sube, después baja, y termina sincronizado", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
  assert.deepEqual(c.vistos, ["subiendo", "sincronizado"]);
  const pedidas = datos(c.nube).map((p) => `${p.metodo} ${p.ruta.replace("/rest/v1/", "")}`);
  assert.ok(pedidas.indexOf("POST rpc/registrar_bache") < pedidas.indexOf("GET cervecerias"));
  assert.ok(!(await c.bache()).releer);
  assert.equal(c.cuenta().completa, true);
  assert.deepEqual(c.reloj.faltan(), []);
});

test("después de bajar relee lo marcado", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  c.base.retocar<{ releer: boolean }>("baches", (f) => { f[0].releer = true; });
  await c.ciclo.cadaMinuto();
  assert.ok(!(await c.bache()).releer);
});

test("sin cuenta abierta no pide nada", async () => {
  const c = conCiclo();
  c.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; });
  await c.ciclo.alAbrir();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_cuenta" });
  assert.equal(c.nube.peticiones.length, 0);
});

test("una vuelta a la vez: los disparadores de en medio hacen una sola más", async () => {
  const c = conCiclo();
  const juntos = [c.ciclo.alGuardar(), c.ciclo.alGuardar(), c.ciclo.alVolverALaVentana(), c.ciclo.cadaMinuto()];
  await Promise.all(juntos);
  assert.equal(vueltas(c), 2);
  await c.ciclo.alGuardar();
  assert.equal(vueltas(c), 3);
});

test("lo que se guarda durante una vuelta sale en la siguiente, sin otro disparador", async () => {
  const c = conCiclo();
  const { llegada, abrir } = detener(c, es("GET", "/cerveceria_cambios"));
  const primera = c.ciclo.alGuardar();
  await llegada;
  await registrarBache(c.ctx, entrada, ALTA);
  void c.ciclo.alGuardar();
  abrir();
  await primera;
  assert.equal(c.nube.baches.length, 1);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

for (const [nombre, locks] of [["con candado", candado()], ["sin candado", undefined]] as const) {
  test(`dos pestañas a la vez, ${nombre}: el bache sube una vez`, async () => {
    const e = equipo();
    const a = conCiclo(e, locks), b = conCiclo(e, locks);
    let dentro = 0, maximo = 0;
    e.nube.interceptar = async (p) => {
      maximo = Math.max(maximo, ++dentro);
      await new Promise((r) => setImmediate(r));
      dentro--;
      return e.nube.normal(p);
    };
    await registrarBache(e.ctx, entrada, ALTA);
    await Promise.all([a.ciclo.alGuardar(), b.ciclo.alGuardar()]);
    assert.equal(e.nube.baches.length, 1);
    assert.equal(maximo, locks ? 1 : 2);
    await a.ciclo.cadaMinuto();
    assert.deepEqual(principal(a.ciclo.estado()), { que: "sincronizado" });
  });
}

test("sin red reintenta a los 5 s, 30 s, 2 min y después cada 10 min", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
  for (const [n, ms] of [5_000, 30_000, 120_000, 600_000, 600_000].entries()) {
    assert.deepEqual(c.reloj.faltan(), [ms]);
    await c.pasar(ms - 1);
    await c.ciclo.cadaMinuto();
    await c.ciclo.alVolverALaVentana();
    assert.deepEqual(await c.intentos(), [n + 1]);
    await c.pasar(1);
    assert.deepEqual(await c.intentos(), [n + 2]);
  }
  // Mientras prueba otra vez se sigue viendo «sin red».
  assert.deepEqual(c.vistos, ["subiendo", "sin_red"]);
});

test("al reabrir prueba una vez y sigue contando por intentos", async () => {
  const e = equipo();
  const antes = conCiclo(e);
  e.nube.caida = true;
  await registrarBache(e.ctx, entrada, ALTA);
  await antes.ciclo.alGuardar();
  await antes.pasar(5_000);
  await antes.ciclo.detener();
  assert.deepEqual(antes.reloj.faltan(), []);
  const despues = conCiclo(e);
  await despues.ciclo.alAbrir();
  assert.deepEqual(await despues.intentos(), [3]);
  assert.deepEqual(despues.reloj.faltan(), [120_000]);
});

for (const disparador of ["alVolverLaRed", "alAbrir"] as const) {
  test(`${disparador} no espera: prueba ya`, async () => {
    const c = conCiclo();
    c.nube.caida = true;
    await registrarBache(c.ctx, entrada, ALTA);
    await c.ciclo.alGuardar();
    c.nube.caida = false;
    await c.ciclo[disparador]();
    assert.equal(c.nube.baches.length, 1);
    assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
    assert.deepEqual(c.reloj.faltan(), []);
  });
}

test("la red vuelve mientras un envío aún está fallando: la vuelta siguiente no espera", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  let fallar = () => {}, llego = () => {};
  const llegada = new Promise<void>((r) => { llego = r; });
  const puerta = new Promise<void>((r) => { fallar = r; });
  let primera = true;
  c.nube.interceptar = (p) => {
    if (!primera || !p.ruta.startsWith("/rest/")) return undefined;
    primera = false;
    llego();
    return puerta.then(() => { throw new TypeError("fetch failed"); });
  };
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  void c.ciclo.alVolverLaRed();
  fallar();
  await vuelta;
  assert.equal(c.nube.baches.length, 1);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

test("una que espera no frena a los demás baches", async () => {
  const c = conCiclo();
  await dosBaches(c);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") && conTexto(p, ALTA) ? json({}, 503) : undefined);
  await c.ciclo.alGuardar();
  assert.equal(c.nube.baches.length, 1);
  // Un fallo pasajero no es un error: está pendiente.
  assert.deepEqual(principal(c.ciclo.estado()), { que: "subiendo" });
  assert.deepEqual(c.reloj.faltan(), [5_000]);
  await cambiarBache(c.ctx, (await leerBaches(c.ctx, true)).find((b) => b.id)!.localId, { notasCata: "x" }, C1);
  const antes = registros(c);
  await c.ciclo.alGuardar();
  assert.equal(registros(c), antes);
  assert.equal(c.nube.baches.find((b) => b.notas_cata === "x") !== undefined, true);
});

test("sin red la vuelta se corta en la primera, y la siguiente prueba con otra", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await dosBaches(c);
  await c.ciclo.alGuardar();
  assert.deepEqual(await c.intentos(), [1, 0]);
  // Sin subir no se baja.
  assert.equal(vueltas(c), 0);
  await c.ciclo.cadaMinuto();
  assert.deepEqual(await c.intentos(), [1, 1]);
});

test("si la cuenta cambia entre un envío y el siguiente, no se sigue con la otra", async () => {
  const c = conCiclo();
  await dosBaches(c);
  const otra = c.nube.cerveceria("ana@ejemplo.co").id;
  c.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f.push({ ...f[0], clave: otra, id: otra }); });
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 503) : undefined);
  const ahora = c.reloj.ahora;
  let n = 0;
  // La segunda vez que se mira la hora, el primer envío ya volvió.
  c.reloj.ahora = () => {
    if (++n === 2) c.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = otra; });
    return ahora();
  };
  await c.ciclo.alGuardar();
  assert.equal(c.nube.peticiones.filter(es("GET", "/cervecerias")).length, 0);
});

test("una espera vencida que la vuelta no alcanzó se prueba a los 5 s", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await dosBaches(c);
  await c.ciclo.alGuardar();
  await c.ciclo.cadaMinuto();
  assert.deepEqual(await c.intentos(), [1, 1]);
  c.reloj.adelantar(10_000);
  // Falla la primera y corta; la segunda ya podía: no espera a otro disparador ni sale al instante.
  await c.ciclo.cadaMinuto();
  assert.deepEqual(await c.intentos(), [2, 1]);
  assert.deepEqual(c.reloj.faltan(), [5_000]);
});

test("una vuelta cortada no cambia lo que se ve", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  c.nube.caida = false;
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alVolverLaRed();
  await llegada;
  let visto: unknown;
  const salida = c.ciclo.sinVueltas(async () => { visto = principal(c.ciclo.estado()); });
  abrir();
  await Promise.all([salida, vuelta]);
  assert.deepEqual(visto, { que: "sin_red" });
  await c.ciclo.quieto();
});

test("sin nada por subir, la bajada también pide volver a entrar", async () => {
  for (const sesionDe of [null, "beto@ejemplo.co"]) {
    const c = conCiclo();
    if (sesionDe) c.almacen.setItem(CLAVE, JSON.stringify(c.nube.sesionPara(sesionDe)));
    else c.almacen.removeItem(CLAVE);
    await c.ciclo.alAbrir();
    assert.deepEqual(principal(c.ciclo.estado()), { que: "vuelve_a_entrar" });
  }
});

test("con un 429 no se pide nada más en esa vuelta", async () => {
  const c = conCiclo();
  await dosBaches(c);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 429) : undefined);
  await c.ciclo.alGuardar();
  assert.deepEqual(await c.intentos(), [1, 0]);
  assert.equal(vueltas(c), 0);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "subiendo" });
});

test("un código que no se conoce se muestra hasta que la operación salga, y no traba a las demás", async () => {
  const c = conCiclo();
  await dosBaches(c);
  let rota = true;
  c.nube.interceptar = (p) =>
    (rota && p.ruta.endsWith("/registrar_bache") && conTexto(p, ALTA) ? json({ code: "XYZ01", message: "x" }, 400) : undefined);
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "XYZ01" });
  // Para la cola: en esta vuelta no sale la otra ni se baja.
  assert.deepEqual(await c.intentos(), [1, 0]);
  assert.equal(vueltas(c), 0);
  await c.ciclo.cadaMinuto();
  assert.equal(c.nube.baches.length, 1);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "XYZ01" });
  rota = false;
  await c.pasar(5_000);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

test("si la bajada falla y es pasajero se ve «sin red»; si no, el código", async () => {
  const c = conCiclo();
  c.nube.interceptar = (p) => (p.ruta.endsWith("/cervecerias") ? json({}, 500) : undefined);
  await c.ciclo.alAbrir();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
  c.nube.interceptar = (p) => (p.ruta.endsWith("/cervecerias") ? json({ code: "42P01" }, 400) : undefined);
  await c.ciclo.cadaMinuto();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "42P01" });
  c.nube.interceptar = null;
  await c.ciclo.cadaMinuto();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

test("quien ya no es miembro lo ve como un fallo", async () => {
  const c = conCiclo();
  c.nube.roles.set(`${c.cerveceria} u-ana`, null);
  await c.ciclo.alAbrir();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "sin_acceso" });
});

test("«decide» cuenta baches, no operaciones", async () => {
  const c = conCiclo();
  await dosBaches(c);
  const estados: unknown[] = [
    { estado: "conflicto", nube: {} }, { estado: "rechazada", motivo: "invalida", mensaje: "x" },
    { estado: "posible_duplicado", candidatos: [] }, { estado: "error", mensaje: "Ya no está en la nube" },
  ];
  for (const sincronizacion of estados) {
    c.base.retocar<{ sincronizacion: unknown }>("cola", (f) => { f[0].sincronizacion = sincronizacion; f[1].sincronizacion = { estado: "sincronizado" }; });
    c.nube.caida = false;
    c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") || p.metodo === "PATCH" ? json({}, 503) : undefined);
    await c.ciclo.cadaMinuto();
    if ((sincronizacion as { estado: string }).estado !== "error") assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 1, porSubir: 0 });
  }
  await cambiarBache(c.ctx, (await leerBaches(c.ctx, true))[0].localId, { notasCata: "x" }, C1);
  c.base.retocar<{ sincronizacion: unknown }>("cola", (f) => {
    assert.equal(f.length, 3);
    for (const o of f) o.sincronizacion = estados[1];
  });
  await c.ciclo.cadaMinuto();
  assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 2, porSubir: 0 });
});

test("«ya no está en la nube» también pide decidir", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  await cambiarBache(c.ctx, (await c.bache()).localId, { notasCata: "x" }, C1);
  c.nube.baches.length = 0;
  await c.ciclo.alGuardar();
  assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 1, porSubir: 0 });
});

test("sin sesión pide volver a entrar y no quita nada", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.almacen.removeItem(CLAVE);
  await c.ciclo.alAbrir();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "vuelve_a_entrar" });
  assert.deepEqual(await c.intentos(), [0]);
  assert.equal((await leerBaches(c.ctx)).length, 1);
});

test("con un 401 que no se arregla renovando, pide volver a entrar", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => (p.ruta.startsWith("/rest/") ? json({ code: "PGRST301" }, 401) : undefined);
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "vuelve_a_entrar" });
  assert.equal((await c.estados())[0][1], "pendiente");
});

test("si la base del equipo falla se avisa y la vuelta siguiente sigue", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.base.fallarAlPoner("cola");
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "almacen" });
  c.base.fallarAlPoner(null);
  await c.ciclo.cadaMinuto();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

test("un candado que falla no deja el ciclo trabado", async () => {
  const e = equipo();
  let rota = true;
  const c = conCiclo(e, { request: (_n, f) => { if (rota) throw new Error("x"); return f(); } });
  await c.ciclo.alAbrir();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "inesperado" });
  rota = false;
  await c.ciclo.cadaMinuto();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

/* ───────── Parar ───────── */

test("sinVueltas espera lo que ya salió, corta el resto y corre sin ninguna vuelta", async () => {
  const c = conCiclo();
  await dosBaches(c);
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  let alEntrar = -1;
  const salida = c.ciclo.sinVueltas(async () => {
    alEntrar = c.nube.peticiones.length;
    await c.ciclo.cadaMinuto();
    await c.ciclo.alVolverLaRed();
    assert.equal(c.nube.peticiones.length, alEntrar);
    return "listo";
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(alEntrar, -1);
  const antes = c.nube.peticiones.length;
  abrir();
  assert.equal(await salida, "listo");
  await vuelta;
  // Lo que ya había salido se guardó; no se pidió nada más antes de entrar.
  assert.equal(alEntrar, antes);
  assert.equal((await c.estados())[0][1], "sincronizado");
  // Y después sigue: el otro bache sale.
  await c.ciclo.quieto();
  assert.equal(c.nube.baches.length, 2);
});

test("sinVueltas corta la bajada entre páginas", async () => {
  const c = conCiclo();
  const { llegada, abrir } = detener(c, es("GET", "/baches"));
  const vuelta = c.ciclo.alAbrir();
  await llegada;
  let despues = -1;
  const salida = c.ciclo.sinVueltas(async () => { despues = c.nube.peticiones.length; });
  const antes = c.nube.peticiones.length;
  abrir();
  await Promise.all([salida, vuelta]);
  assert.equal(despues, antes);
  await c.ciclo.quieto();
});

test("salir por sinVueltas a mitad de una vuelta: después nada queda escribiendo", async () => {
  const c = conCiclo();
  await dosBaches(c);
  const cuenta = crearCuenta({ base: c.base, sesion: c.sesion, config: CONFIG, fetch: c.nube.fetch });
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  const salida = c.ciclo.sinVueltas(() => cuenta.salir(c.cerveceria));
  abrir();
  await Promise.all([salida, vuelta]);
  await c.ciclo.quieto();
  assert.equal(c.base.filas<AjustesLocales>("ajustes")[0].activa, null);
  assert.equal(c.nube.baches.length, 1);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_cuenta" });
  assert.deepEqual(c.reloj.faltan(), []);
});

test("con candado, sinVueltas espera la vuelta de la otra pestaña", async () => {
  const e = equipo(), locks = candado();
  const a = conCiclo(e, locks), b = conCiclo(e, locks);
  const { llegada, abrir } = detener(e, es("GET", "/cervecerias"));
  const otra = a.ciclo.alAbrir();
  await llegada;
  let entro = false;
  const salida = b.ciclo.sinVueltas(async () => { entro = true; });
  await new Promise((r) => setImmediate(r));
  assert.equal(entro, false);
  abrir();
  await Promise.all([otra, salida]);
  assert.equal(entro, true);
});

test("sinVueltas deja seguir aunque lo suyo falle", async () => {
  const c = conCiclo();
  await assert.rejects(c.ciclo.sinVueltas(async () => { throw new Error("no salió"); }), /no salió/);
  await c.ciclo.quieto();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

/** Contrato §7, prueba 11. */
test("11 · otra pestaña cambia de cuenta a mitad de vuelta: no se escribe ni se pide nada más", async () => {
  for (const cual of [es("POST", "/rpc/registrar_bache"), es("GET", "/baches")]) {
    const c = conCiclo();
    await dosBaches(c);
    if (cual({ metodo: "GET", ruta: "/baches" } as Peticion)) await c.ciclo.alGuardar();
    const { llegada, abrir } = detener(c, cual);
    const vuelta = c.ciclo.alGuardar();
    await llegada;
    const otra = c.nube.cerveceria("ana@ejemplo.co").id;
    c.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f.push({ ...f[0], clave: otra, id: otra }); });
    c.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = otra; });
    const tablas = () => JSON.stringify((["baches", "cola", "cervecerias"] as const).map((t) => c.base.filas(t)));
    const antes = tablas(), pedidas = c.nube.peticiones.length;
    abrir();
    await vuelta;
    assert.equal(tablas(), antes);
    assert.equal(c.nube.peticiones.length, pedidas);
  }
});

/** Contrato §7, prueba 2. */
test("2 · volver después de días sin internet no borra nada: se ve, se guarda y al volver la red sube", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  c.nube.caida = true;
  vencer(c.almacen);
  await c.ciclo.alAbrir();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
  assert.equal((await leerBaches(c.ctx)).length, 1);
  await cambiarBache(c.ctx, (await c.bache()).localId, { notasCata: "en la finca" }, C1);
  await registrarBache(c.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, BAJA);
  await c.ciclo.alGuardar();
  await c.pasar(600_000);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
  assert.equal((await leerBaches(c.ctx)).length, 2);
  c.nube.caida = false;
  // La librería recuerda un rato que no pudo renovar; una sesión nueva es la app reabierta.
  const sesion = crearSesion({ config: CONFIG, almacen: c.almacen, fetch: c.nube.fetch, limiteMs: 2_000 });
  const despues = conCiclo(c, undefined, sesion);
  await despues.ciclo.alVolverLaRed();
  assert.deepEqual(principal(despues.ciclo.estado()), { que: "sincronizado" });
  assert.equal(c.nube.baches.length, 2);
  assert.ok(c.nube.baches.some((b) => b.notas_cata === "en la finca"));
  await sesion.cerrarSesion();
});

/** Contrato §7, prueba 3, y spec 6d punto 5. */
// Tras un 429 la renovación queda frenada un rato; tras el portal, la siguiente ya prueba.
for (const [nombre, respuesta, despues] of [
  ["un 429", () => json({ code: 429, msg: "x" }, 429), "sin_red"],
  ["el portal de un wifi", () => new Response("<html>", { status: 200 }), "sincronizado"],
] as const) {
  test(`3 · ${nombre} con la llave vencida no quita ni oculta datos`, async () => {
    const nube = nubeFalsa();
    const c = conCiclo(equipo(nube));
    await registrarBache(c.ctx, entrada, ALTA);
    vencer(c.almacen);
    nube.interceptar = () => respuesta();
    await c.ciclo.alGuardar();
    assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
    assert.equal((await leerBaches(c.ctx)).length, 1);
    assert.ok(c.almacen.getItem(CLAVE));
    nube.interceptar = null;
    await c.ciclo.cadaMinuto();
    assert.deepEqual(principal(c.ciclo.estado()), { que: despues });
    assert.equal((await leerBaches(c.ctx)).length, 1);
  });
}

test("cada uno recibe lo suyo: dejar de escuchar y detener", async () => {
  const c = conCiclo();
  const otros: string[] = [];
  const dejar = c.ciclo.alCambiar((x) => otros.push(x.que));
  dejar();
  await c.ciclo.alAbrir();
  assert.deepEqual(otros, []);
  await c.ciclo.detener();
  const pedidas = c.nube.peticiones.length;
  await c.ciclo.alVolverLaRed();
  assert.equal(c.nube.peticiones.length, pedidas);
});

/* ───────── Las cuentas ───────── */

test("lo que falta decidir y lo que falta subir van aparte, aunque no haya red", async () => {
  const c = conCiclo();
  await dosBaches(c);
  await c.ciclo.alGuardar();
  const [uno, otro] = await leerBaches(c.ctx, true);
  await cambiarBache(c.ctx, uno.localId, { notasCata: "mía" }, C1);
  c.nube.tocar(uno.id, { notas_cata: "suya" });
  await c.ciclo.alGuardar();
  assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 1, porSubir: 0 });
  c.nube.caida = true;
  await cambiarBache(c.ctx, otro.localId, { notasCata: "en la finca" }, BAJA);
  await c.ciclo.alGuardar();
  assert.deepEqual(c.ciclo.estado(), { que: "sin_red", porDecidir: 1, porSubir: 1 });
  // Resuelto sin red: la cuenta baja ya, antes de que la nube conteste.
  const vistos: unknown[] = [];
  c.ciclo.alCambiar((x) => vistos.push([x.que, x.porDecidir, x.porSubir]));
  const [op] = (await leerCola(c.ctx)).filter((o) => o.sincronizacion.estado === "conflicto");
  const nube = (op.sincronizacion as { nube: { origen: { revision: string } } }).nube;
  await resolver(c.base, { localId: uno.localId, operaciones: [op.operacionId], revision: nube.origen.revision }, "nube");
  await c.ciclo.alGuardar();
  assert.deepEqual(vistos, [["sin_red", 0, 1]]);
});

test("al empezar la vuelta ya se ve lo que hay que decidir", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.base.retocar<{ sincronizacion: unknown }>("cola", (f) => {
    f[0].sincronizacion = { estado: "rechazada", motivo: "invalida", mensaje: "x" };
  });
  const { llegada, abrir } = detener(c, es("GET", "/cervecerias"));
  const vuelta = c.ciclo.alAbrir();
  await llegada;
  assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 1, porSubir: 0 });
  abrir();
  await vuelta;
});

/* ───────── El tope al salir ───────── */

/** Lo que se ha escrito hasta ahora en el equipo. */
const escrito = (c: Equipo) => JSON.stringify((["baches", "cola", "cervecerias", "ajustes"] as const).map((t) => c.base.filas(t)));
const unMomento = () => new Promise((r) => setImmediate(r));

test("el candado lo tiene otra pestaña que no lo suelta: salir termina, sin perder nada", async () => {
  const e = equipo(), locks = candado();
  const c = conCiclo(e, locks);
  await registrarBache(e.ctx, entrada, ALTA);
  let soltar = () => {};
  void locks.request("x", () => new Promise<void>((r) => { soltar = r; }));
  const vuelta = c.ciclo.alGuardar();
  const cuenta = crearCuenta({ base: c.base, sesion: c.sesion, config: CONFIG, fetch: c.nube.fetch });
  let veces = 0, salio = false;
  const salida = c.ciclo.sinVueltas(() => { veces++; return cuenta.salir(c.cerveceria); })
    .then((r) => { salio = true; return r; });
  await unMomento();
  await c.pasarSinEsperar(4_999);
  assert.equal(salio, false);
  await c.pasarSinEsperar(1);
  // El alta sin subir se queda, oculta.
  assert.deepEqual(await salida, { quitados: 0, ocultos: 1 });
  const despues = escrito(c), pedidas = c.nube.peticiones.length;
  soltar();
  await vuelta;
  await c.ciclo.quieto();
  // Cuando por fin llega el candado, no vuelve a salir.
  await unMomento();
  assert.equal(veces, 1);
  assert.equal(escrito(c), despues);
  assert.equal(c.nube.peticiones.length, pedidas);
});

test("una petición colgada no retiene la salida, y su respuesta tardía no escribe", async () => {
  const c = conCiclo();
  await dosBaches(c);
  const cuenta = crearCuenta({ base: c.base, sesion: c.sesion, config: CONFIG, fetch: c.nube.fetch });
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  const salida = c.ciclo.sinVueltas(() => cuenta.salir(c.cerveceria));
  await unMomento();
  await c.pasarSinEsperar(5_000);
  await salida;
  const despues = escrito(c), pedidas = c.nube.peticiones.length;
  abrir();
  await vuelta;
  await c.ciclo.quieto();
  assert.equal(escrito(c), despues);
  assert.equal(c.nube.peticiones.length, pedidas);
  // Los dos siguen aquí: ninguno se sabía subido.
  assert.equal(misBaches(c).length, 2);
});

test("la vuelta que se pasó del tope queda cortada; la siguiente es nueva", async () => {
  const c = conCiclo();
  await dosBaches(c);
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  const salida = c.ciclo.sinVueltas(async () => {});
  await unMomento();
  await c.pasarSinEsperar(5_000);
  await salida;
  abrir();
  await vuelta;
  await c.ciclo.quieto();
  assert.equal(c.nube.baches.length, 2);
  // Una sola bajada: la de la vuelta nueva (la página con los dos y la vacía).
  assert.equal(vueltas(c), 2);
});

test("si termina a tiempo, el tope no deja nada programado", async () => {
  const c = conCiclo();
  await c.ciclo.sinVueltas(async () => {});
  await c.ciclo.quieto();
  assert.deepEqual(c.reloj.faltan(), []);
});

test("mientras se prueba otra vez, las cuentas ya son las de ahora", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  await registrarBache(c.ctx, { ...entrada, fechaCoccion: "2026-12-20" }, OTRA);
  c.nube.caida = false;
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  assert.deepEqual(c.ciclo.estado(), { que: "sin_red", porDecidir: 0, porSubir: 2 });
  abrir();
  await vuelta;
});

test("un candado que falla no retiene la salida", async () => {
  const c = conCiclo(equipo(), { request: async () => { throw new Error("x"); } });
  assert.equal(await c.ciclo.sinVueltas(async () => "listo"), "listo");
  await c.ciclo.quieto();
});

test("un bache que la nube restaurada ya no tiene pide decidir; el dado de baja no", async () => {
  const c = conCiclo();
  await dosBaches(c);
  await c.ciclo.alGuardar();
  const [uno, otro] = await leerBaches(c.ctx, true);
  await borrarBache(c.ctx, otro.localId, BAJA);
  await c.ciclo.alGuardar();
  c.nube.baches.length = 0;
  c.nube.epocas.set(c.cerveceria, "e2");
  await c.ciclo.cadaMinuto();
  assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 1, porSubir: 0 });
  // Con un cambio encima sigue siendo un solo bache.
  await cambiarBache(c.ctx, uno.localId, { notasCata: "x" }, C1);
  await c.ciclo.alGuardar();
  assert.deepEqual(c.ciclo.estado(), { que: "decidir", porDecidir: 1, porSubir: 0 });
});

/* ───────── Lo que se ve mientras la vuelta todavía no llegó ───────── */

const reposo = async () => { for (let i = 0; i < 30; i++) await unMomento(); };
const SUBIENDO_UNO = { que: "subiendo", porDecidir: 0, porSubir: 1 };

test("guardado con el candado en otra pestaña: se ve por subir, no «sincronizado»", async () => {
  const locks = candado();
  const c = conCiclo(equipo(), locks);
  await c.ciclo.alAbrir();
  let soltar = () => {};
  void locks.request("x", () => new Promise<void>((r) => { soltar = r; }));
  await registrarBache(c.ctx, entrada, ALTA);
  const vuelta = c.ciclo.alGuardar();
  await reposo();
  assert.deepEqual(c.ciclo.estado(), SUBIENDO_UNO);
  soltar();
  await vuelta;
});

test("guardado mientras la misma pestaña baja: se ve por subir sin esperar esa vuelta", async () => {
  const c = conCiclo();
  await c.ciclo.alAbrir();
  const { llegada, abrir } = detener(c, es("GET", "/baches"));
  const vuelta = c.ciclo.cadaMinuto();
  await llegada;
  await registrarBache(c.ctx, entrada, ALTA);
  void c.ciclo.alGuardar();
  await reposo();
  assert.deepEqual(c.ciclo.estado(), SUBIENDO_UNO);
  abrir();
  await vuelta;
});

/** Cambia la cuenta abierta del equipo a otra, que todavía no bajó nada. */
function entrarAOtra(c: Equipo) {
  const otra = c.nube.cerveceria("ana@ejemplo.co").id;
  c.base.retocar<CerveceriaLocal>("cervecerias", (f) => {
    f.push({ ...f[0], clave: otra, id: otra, completa: false, marca: 0, epoca: null });
  });
  c.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = otra; });
}

for (const [antes, caida] of [["sincronizado", false], ["sin_red", true]] as const) {
  test(`al entrar a otra cuenta no se hereda «${antes}» de la anterior`, async () => {
    const c = conCiclo();
    c.nube.caida = caida;
    await c.ciclo.alAbrir();
    assert.equal(c.ciclo.estado().que, antes);
    c.nube.caida = false;
    const { llegada, abrir } = detener(c, es("GET", "/baches"));
    await c.ciclo.sinVueltas(async () => entrarAOtra(c));
    await llegada;
    assert.deepEqual(principal(c.ciclo.estado()), { que: "subiendo" });
    abrir();
    await c.ciclo.quieto();
    assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
  });
}

test("si en otra pestaña salen y entran a la misma cuenta, «sincronizado» no se conserva sin bajar", async () => {
  const c = conCiclo();
  await c.ciclo.alAbrir();
  assert.equal(c.ciclo.estado().que, "sincronizado");
  // Lo que deja la otra pestaña: la misma cuenta, todavía sin bajar.
  c.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].completa = false; f[0].marca = 0; });
  const { llegada, abrir } = detener(c, es("GET", "/baches"));
  const vuelta = c.ciclo.cadaMinuto();
  await llegada;
  assert.deepEqual(principal(c.ciclo.estado()), { que: "subiendo" });
  abrir();
  await vuelta;
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

test("al salir con una petición colgada se ve «sin cuenta» sin esperar la vuelta vieja", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  const { llegada, abrir } = detener(c, es("POST", "/rpc/registrar_bache"));
  const vuelta = c.ciclo.alGuardar();
  await llegada;
  const salida = c.ciclo.sinVueltas(async () => {
    c.base.retocar<AjustesLocales>("ajustes", (f) => { f[0].activa = null; });
  });
  await c.pasarSinEsperar(5_000);
  await salida;
  await reposo();
  assert.deepEqual(c.ciclo.estado(), { que: "sin_cuenta", porDecidir: 0, porSubir: 0 });
  abrir();
  await vuelta;
});

test("una lectura que llega tarde no pisa a una más nueva", async () => {
  const c = conCiclo();
  await c.ciclo.alAbrir();
  await registrarBache(c.ctx, entrada, ALTA);
  const ejecutar = c.base.ejecutar;
  let entregar = () => {}, primera = true;
  const tarde = new Promise<void>((r) => { entregar = r; });
  // La primera lectura de las cuentas lee ya, pero entrega al final.
  c.base.ejecutar = async (tablas, modo, trabajo) => {
    const lenta = primera && modo === "readonly" && tablas.includes("baches") && tablas.includes("cola");
    if (lenta) primera = false;
    await ejecutar(tablas, modo, trabajo);
    if (lenta) await tarde;
  };
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
  entregar();
  await reposo();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sincronizado" });
});

/** Una vuelta en la que `hacer` pasa justo antes de la lectura de las cuentas número `antesDe`. */
async function conCambioEnLectura(hacer: (c: Equipo) => void) {
  const vuelta = async (antesDe: number) => {
    const c = conCiclo();
    await c.ciclo.alAbrir();
    const ejecutar = c.base.ejecutar;
    let n = 0;
    c.base.ejecutar = (tablas, modo, trabajo) => {
      if (tablas.includes("baches") && tablas.includes("cola") && ++n === antesDe) hacer(c);
      return ejecutar(tablas, modo, trabajo);
    };
    await c.ciclo.cadaMinuto();
    return { n, estado: c.ciclo.estado().que };
  };
  // La última lectura de una vuelta es la que publica cómo terminó.
  const { n } = await vuelta(0);
  return (await vuelta(n)).estado;
}

test("si otra pestaña cambia de cuenta justo al final, no se dice «sincronizado» de la nueva", async () => {
  assert.equal(await conCambioEnLectura(entrarAOtra), "subiendo");
});

test("si al final la bajada ya no está completa, tampoco se dice «sincronizado»", async () => {
  // Otra pestaña salió y volvió a entrar a la misma cuenta entre la bajada y la última lectura.
  const aMedias = (c: Equipo) => c.base.retocar<CerveceriaLocal>("cervecerias", (f) => { f[0].completa = false; });
  assert.equal(await conCambioEnLectura(aMedias), "subiendo");
});

/* ───────── Disparadores, reloj y esperas ───────── */

test("un disparador en medio de una vuelta que falla no se pierde, y no gira sin parar", async () => {
  let fallar = () => {}, pedidos = 0, sigueRoto = false;
  const c = conCiclo(equipo(), {
    request: (_n, f) => {
      pedidos++;
      if (pedidos === 1) return new Promise((_, mal) => { fallar = () => mal(new Error("x")); });
      return sigueRoto ? Promise.reject(new Error("x")) : f();
    },
  });
  const vuelta = c.ciclo.cadaMinuto();
  await registrarBache(c.ctx, entrada, ALTA);
  void c.ciclo.alGuardar();
  fallar();
  await vuelta;
  assert.deepEqual(c.reloj.faltan(), [5_000]);
  await c.pasar(5_000);
  assert.equal(c.nube.baches.length, 1);
  assert.deepEqual(c.reloj.faltan(), []);
  // El reintento que también falla, sin otro disparador en medio, no programa otro.
  sigueRoto = true;
  pedidos = 0;
  const otraVez = c.ciclo.cadaMinuto();
  void c.ciclo.alGuardar();
  fallar();
  await otraVez;
  await c.pasar(5_000);
  assert.equal(pedidos, 2);
  assert.deepEqual(c.reloj.faltan(), []);
});

test("con el reloj corregido hacia atrás no se espera más que la última espera", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alGuardar();
  // Faltan 5 s. Con el reloj atrás hasta que falten justo 10 min, todavía espera.
  c.reloj.adelantar(-595_000);
  await c.ciclo.cadaMinuto();
  assert.deepEqual(await c.intentos(), [1]);
  c.reloj.adelantar(-1);
  await c.ciclo.cadaMinuto();
  assert.deepEqual(await c.intentos(), [2]);
});

test("abrir olvida las esperas una sola vez: después se respetan", async () => {
  const c = conCiclo();
  c.nube.caida = true;
  await registrarBache(c.ctx, entrada, ALTA);
  await c.ciclo.alAbrir();
  await c.ciclo.cadaMinuto();
  await c.ciclo.alGuardar();
  assert.deepEqual(await c.intentos(), [1]);
});

test("un código desconocido deja de mostrarse cuando el reintento falla por otra cosa", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  let respuesta = () => json({ code: "XYZ01", message: "x" }, 400);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? respuesta() : undefined);
  await c.ciclo.alGuardar();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "fallo", codigo: "XYZ01" });
  respuesta = () => json({}, 503);
  await c.pasar(5_000);
  assert.deepEqual(await c.intentos(), [2]);
  assert.notEqual(c.ciclo.estado().que, "fallo");
});

for (const antes of ["avisado y después borrado", "editado y después borrado", "borrado antes de saberlo"]) {
  test(`${antes}: uno que la nube ya no tiene no deja nada por decidir, y la baja se guarda`, async () => {
    const c = conCiclo();
    await registrarBache(c.ctx, entrada, ALTA);
    await c.ciclo.alGuardar();
    const conElBache = c.nube.respaldo();
    const { localId } = await c.bache();
    if (antes === "borrado antes de saberlo") await borrarBache(c.ctx, localId, BAJA);
    c.nube.baches.length = 0;
    c.nube.epocas.set(c.cerveceria, "e2");
    await c.ciclo.cadaMinuto();
    if (antes === "editado y después borrado") {
      await cambiarBache(c.ctx, localId, { notasCata: "x" }, C1);
      await c.ciclo.alGuardar();
    }
    if (antes !== "borrado antes de saberlo") {
      await borrarBache(c.ctx, localId, BAJA);
      await c.ciclo.alGuardar();
    }
    assert.deepEqual(c.ciclo.estado(), { que: "sincronizado", porDecidir: 0, porSubir: 0 });
    assert.ok((await c.estados()).some(([, estado]) => estado !== "sincronizado"));
    // Si restauran una copia que sí lo tiene, el borrado llega.
    c.nube.restaurar(conElBache);
    c.nube.epocas.set(c.cerveceria, "e3");
    await c.ciclo.alVolverLaRed();
    await c.ciclo.cadaMinuto();
    assert.ok((c.nube.baches[0] as { deleted_at: string | null }).deleted_at);
  });
}

/* ───────── Una espera que vence durante la vuelta ───────── */

/** El alta da 503 y la bajada tarda `demora`. */
async function altaFallaYBajadaLenta(demora: number) {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => {
    if (p.ruta.endsWith("/registrar_bache")) return json({}, 503);
    if (es("GET", "/cervecerias")(p)) c.reloj.adelantar(demora);
    return undefined;
  };
  await c.ciclo.alGuardar();
  return c;
}

for (const [demora, falta] of [[4_999, 1], [5_000, 5_000], [5_001, 5_000]] as const) {
  test(`con una bajada de ${demora} ms queda un reintento, y sube`, async () => {
    const c = await altaFallaYBajadaLenta(demora);
    assert.deepEqual(c.reloj.faltan(), [falta]);
    c.nube.interceptar = null;
    await c.pasar(falta);
    assert.equal(c.nube.baches.length, 1);
    assert.deepEqual(c.reloj.faltan(), []);
  });
}

test("si otra pestaña la subió mientras se bajaba, no queda ningún reintento", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => {
    if (p.ruta.endsWith("/registrar_bache")) return json({}, 503);
    if (!es("GET", "/cervecerias")(p)) return undefined;
    c.nube.interceptar = null;
    c.reloj.adelantar(6_000);
    return c.subida.subir(ALTA).then(() => c.nube.normal(p));
  };
  await c.ciclo.alGuardar();
  assert.equal(c.nube.baches.length, 1);
  assert.deepEqual(c.reloj.faltan(), []);
});

test("si después se rompe el candado, la espera vencida no deja un reintento cada 5 s", async () => {
  let roto = false;
  const c = conCiclo(equipo(), { request: (_n, f) => (roto ? Promise.reject(new Error("x")) : f()) });
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 503) : undefined);
  await c.ciclo.alGuardar();
  roto = true;
  await c.pasar(5_000);
  assert.deepEqual(c.reloj.faltan(), []);
});

/* ───────── Sin sesión no se reintenta solo (6e, punto 6) ───────── */

/** El alta da 503, se pierde la sesión y vence la espera. */
async function fallaYSePierdeLaSesion() {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 503) : undefined);
  await c.ciclo.alGuardar();
  assert.deepEqual(c.reloj.faltan(), [5_000]);
  const llave = c.almacen.getItem(CLAVE)!;
  c.almacen.removeItem(CLAVE);
  c.nube.interceptar = null;
  await c.pasar(5_000);
  const entrar = async () => {
    c.almacen.setItem(CLAVE, llave);
    await c.ciclo.sinVueltas(async () => {});
    await c.ciclo.quieto();
  };
  return { ...c, entrar };
}

test("sin sesión no queda ningún temporizador ni se pide nada en diez minutos", async () => {
  const c = await fallaYSePierdeLaSesion();
  assert.deepEqual(principal(c.ciclo.estado()), { que: "vuelve_a_entrar" });
  assert.deepEqual(c.reloj.faltan(), []);
  const antes = c.nube.peticiones.length;
  await c.pasar(600_000);
  assert.equal(c.nube.peticiones.length, antes);
  await c.entrar();
  assert.equal(c.nube.baches.length, 1);
});

test("al volver a entrar enseguida, la que falló se prueba sin esperar", async () => {
  const c = await fallaYSePierdeLaSesion();
  await c.entrar();
  assert.equal(c.nube.baches.length, 1);
});

test("sin red sigue reintentando", async () => {
  const c = conCiclo();
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 503) : undefined);
  await c.ciclo.alGuardar();
  c.nube.interceptar = null;
  c.nube.caida = true;
  await c.pasar(5_000);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
  assert.equal(c.reloj.faltan().length, 1);
});

test("una vuelta que falla después de una sin sesión conserva el disparador que llegó", async () => {
  let roto = false;
  const c = conCiclo(equipo(), { request: (_n, f) => (roto ? Promise.reject(new Error("x")) : f()) });
  await registrarBache(c.ctx, entrada, ALTA);
  c.almacen.removeItem(CLAVE);
  await c.ciclo.alGuardar();
  assert.deepEqual(c.reloj.faltan(), []);
  roto = true;
  const primera = c.ciclo.alGuardar();
  void c.ciclo.cadaMinuto();
  await primera;
  assert.deepEqual(c.reloj.faltan(), [5_000]);
});

/* ───────── Una parada que no toca la operación también alarga la espera (6e, punto 6) ───────── */

/** Sigue solo los temporizadores del ciclo durante una hora. */
async function unaHora(c: ReturnType<typeof conCiclo>) {
  const esperadas: number[] = [];
  for (let t = 0; c.reloj.faltan().length && esperadas.length < 30;) {
    const ms = Math.min(...c.reloj.faltan());
    if ((t += ms) > 3_600_000) break;
    esperadas.push(ms);
    await c.pasar(ms);
  }
  return esperadas;
}

test("llave vencida y sin red: la espera crece y la operación no suma intentos", async () => {
  const e = equipo();
  // Con poca paciencia: la librería reintenta la renovación en tiempo real.
  const sesion = crearSesion({ config: CONFIG, almacen: e.almacen, fetch: e.nube.fetch, limiteMs: 200 });
  const c = conCiclo(e, undefined, sesion);
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 503) : undefined);
  await c.ciclo.alGuardar();
  c.nube.interceptar = null;
  vencer(c.almacen);
  c.nube.caida = true;
  const esperadas = await unaHora(c);
  assert.deepEqual(principal(c.ciclo.estado()), { que: "sin_red" });
  assert.deepEqual(esperadas.slice(0, 4), [5_000, 30_000, 120_000, 600_000]);
  assert.ok(esperadas.length <= 10, String(esperadas.length));
  assert.deepEqual(await c.intentos(), [1]);
  await sesion.cerrarSesion();
});

/** Un ciclo cuya llave se puede pedir sin red, sin pasar por la librería. */
function conLlaveSinRed() {
  const e = equipo();
  const red = { falta: false };
  const sesion = {
    ...e.sesion,
    obtenerSesion: async () => {
      if (red.falta) throw new ErrorSesion("sin_red");
      return e.sesion.obtenerSesion();
    },
  };
  return { ...conCiclo(e, undefined, sesion), red };
}

/** Tras un 503 y dos paradas sin probarse, la siguiente espera es de 2 minutos. */
async function dosParadas() {
  const c = conLlaveSinRed();
  await registrarBache(c.ctx, entrada, ALTA);
  c.nube.interceptar = (p) => (p.ruta.endsWith("/registrar_bache") ? json({}, 503) : undefined);
  await c.ciclo.alGuardar();
  c.red.falta = true;
  await c.pasar(5_000);
  await c.pasar(30_000);
  assert.deepEqual(c.reloj.faltan(), [120_000]);
  return c;
}

test("al volver la red se olvida la cuenta de paradas", async () => {
  const c = await dosParadas();
  await c.ciclo.alVolverLaRed();
  assert.deepEqual(c.reloj.faltan(), [30_000]);
});

test("cuando la operación cambia, la cuenta de paradas vuelve a cero", async () => {
  const c = await dosParadas();
  c.red.falta = false;
  await c.pasar(120_000);
  assert.deepEqual(await c.intentos(), [2]);
  assert.deepEqual(c.reloj.faltan(), [30_000]);
  c.red.falta = true;
  await c.pasar(30_000);
  assert.deepEqual(c.reloj.faltan(), [120_000]);
});
