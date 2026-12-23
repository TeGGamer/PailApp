/**
 * Entrar, salir y abrir con cuenta (spec `ola2-cliente-nube` 5c; contrato §2 y §7: 4, 5, 6, 11, 20
 * y 21) con la sesión de verdad y un servidor de mentira.
 * Correr con: npx tsx --test pruebas/nube-cuenta.test.ts
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { leerBaches, registrarBache, type BacheLocal, type EntradaBache } from "../lib/almacen-baches";
import { asegurarSinCuenta, CambioDeCuenta, leerCerveceriaVisible } from "../lib/almacen-cerveceria";
import { leerCola } from "../lib/almacen-insumos-propios";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { BaseLocal } from "../lib/db/base-local";
import { salirLocal, terminarSalida } from "../lib/cuenta-local";
import type { AjustesLocales, CerveceriaLocal, OperacionCola } from "../lib/db/tipos-bd";
import { crearCuenta, ErrorCuenta, LIMITE_EPOCA_MS, type PasoEntrada } from "../lib/nube/cuenta";
import { crearSesion, type Sesion } from "../lib/nube/sesion";
import { baseEnMemoria, type BaseEnMemoria } from "./base-en-memoria";
import { almacenFalso, CODIGO, CONFIG, json, nubeFalsa, usuarioDe, vencer, type NubeFalsa } from "./nube-falsa";

const ANA = "ana@ejemplo.co";
const BETO = "beto@ejemplo.co";
const CLAVE = "taphaus_sesion";

const usadas: NubeFalsa[] = [];
afterEach(() => {
  for (const nube of usadas.splice(0)) {
    nube.caida = false;
    nube.interceptar = null;
  }
});

/** Un equipo: su base, lo que guarda la sesión y el servidor. `abrir` es volver a arrancar la app. */
function equipo(nube = nubeFalsa()) {
  usadas.push(nube);
  const base = baseEnMemoria();
  const almacen = almacenFalso();
  const abrir = (enBase: BaseLocal = base, cambios: Partial<Sesion> = {}, limiteEpocaMs?: number) => {
    const sesion = {
      ...crearSesion({ config: CONFIG, almacen, fetch: nube.fetch, limiteMs: 150, limitePeticionMs: 100 }),
      ...cambios,
    };
    return { sesion, cuenta: crearCuenta({ base: enBase, sesion, config: CONFIG, fetch: nube.fetch, limiteEpocaMs }) };
  };
  const app = abrir();
  const identificarse = (correo: string) => app.sesion.confirmarCodigo(correo, CODIGO);
  return { nube, base, almacen, abrir, identificarse, ...app };
}
type Equipo = ReturnType<typeof equipo>;

let dia = 0;
const entrada = (): EntradaBache => ({
  receta: { ...RECETAS_EJEMPLO[0], id: "receta-propia" },
  fechaCoccion: new Date(Date.UTC(2026, 0, 1) + 5 * 86_400_000 * ++dia).toISOString().slice(0, 10),
  metricas: { og: 1.05, fg: 1.01, ibuRealAltura: 25, srm: 12 },
});
async function bache(base: BaseEnMemoria, clave = "") {
  if (!clave) await asegurarSinCuenta(base, "COP");
  return registrarBache(
    { base, cerveceria: { id: clave, localId: clave || "sin-cuenta", moneda: "COP" } }, entrada());
}

/** Como lo dejará la sincronización: el bache con id y origen, su cola cerrada y la época guardada. */
function subido(e: Equipo, clave: string, localId: string, epoca = "e1") {
  e.base.retocar<BacheLocal>("baches", (f) => {
    for (const b of f) if (b.localId === localId) Object.assign(b, { id: `s-${localId}`, origen: { epoca, revision: "r" } });
  });
  e.base.retocar<OperacionCola>("cola", (f) => {
    for (const o of f) if (o.localId === localId) Object.assign(o, { sincronizacion: { estado: "sincronizado" }, payload: null });
  });
  e.base.retocar<CerveceriaLocal>("cervecerias", (f) => {
    for (const c of f) if (c.clave === clave) Object.assign(c, { epoca });
  });
  e.nube.epocas.set(clave, epoca);
}

const ajustes = (base: BaseEnMemoria) => base.filas<AjustesLocales>("ajustes")[0];
const foto = (base: BaseEnMemoria) => JSON.stringify((["insumos", "baches", "cola", "cervecerias", "ajustes"] as const)
  .map((t) => base.filas(t)));
const enBase = (base: BaseEnMemoria) => base.filas<BacheLocal>("baches").map((b) => [b.localId, b.breweryId]);
const visibles = async (base: BaseEnMemoria) => {
  const c = (await leerCerveceriaVisible(base))!;
  return (await leerBaches({ base, cerveceria: c })).map((b) => b.localId).sort();
};
const esCuenta = (tipo: string) => (e: unknown) => e instanceof ErrorCuenta && e.tipo === tipo;

function falta<F extends PasoEntrada["falta"]>(paso: PasoEntrada, que: F) {
  assert.equal(paso.falta, que);
  return paso as Extract<PasoEntrada, { falta: F }>;
}

/** Ana adentro, con su cervecería ya creada en el servidor. */
async function conAna(nube?: NubeFalsa) {
  const e = equipo(nube);
  const fila = e.nube.cerveceria(ANA);
  await e.identificarse(ANA);
  falta(await e.cuenta.entrar(), "nada");
  return { ...e, clave: fila.id };
}

/* ───────── Entrar ───────── */

test("entrar sin sesión o sin red no escribe nada", async () => {
  const e = equipo();
  await assert.rejects(() => e.cuenta.entrar(), esCuenta("sin_sesion"));
  await e.identificarse(ANA);
  e.nube.caida = true;
  await assert.rejects(() => e.cuenta.entrar(), esCuenta("sin_red"));
  assert.equal(foto(e.base), "[[],[],[],[],[]]");
});

test("sin cervecería pide los nombres; crear la deja abierta, con id fijo y los valores de la base", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  const { usuario } = falta(await e.cuenta.entrar(), "nombres");
  assert.deepEqual(usuario, { id: usuarioDe(ANA), correo: ANA });
  assert.equal(foto(e.base), "[[],[],[],[],[]]");

  const { clave } = falta(await e.cuenta.crear(usuario, { nombre: "La Olla", nombrePersona: "Ana" }), "nada");
  assert.deepEqual(e.nube.a("/crear_cerveceria")[0].cuerpo, {
    p_local_id: "principal", p_nombre: "La Olla", p_pais: null, p_zona_horaria: null, p_moneda: null,
    p_nombre_mostrado: "Ana",
  });
  assert.equal(ajustes(e.base).activa, clave);
  const c = (await leerCerveceriaVisible(e.base))!;
  assert.deepEqual([c.nombre, c.usuarioId, c.correo], ["La Olla", usuarioDe(ANA), ANA]);
});

test("país, zona y moneda se mandan si se dan", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  const { usuario } = falta(await e.cuenta.entrar(), "nombres");
  await e.cuenta.crear(usuario, {
    nombre: "x", nombrePersona: "y", pais: "MX", zonaHoraria: "America/Mexico_City", moneda: "MXN",
  });
  const c = e.nube.a("/crear_cerveceria")[0].cuerpo!;
  assert.deepEqual([c.p_pais, c.p_zona_horaria, c.p_moneda], ["MX", "America/Mexico_City", "MXN"]);
});

test("20 · dos equipos crean la primera a la vez: con 23505 se llama una vez más y queda una", async () => {
  const nube = nubeFalsa();
  const a = equipo(nube), b = equipo(nube);
  await a.identificarse(ANA);
  await b.identificarse(ANA);
  const enA = falta(await a.cuenta.entrar(), "nombres");
  const enB = falta(await b.cuenta.entrar(), "nombres");
  const unA = falta(await a.cuenta.crear(enA.usuario, { nombre: "Una", nombrePersona: "Ana" }), "nada");

  // El segundo se cruza con el primero: su alta choca y al repetir ya está.
  let choques = 0;
  nube.interceptar = (p) => (p.ruta.endsWith("/crear_cerveceria") && !choques++
    ? json({ code: "23505", message: "duplicate key" }, 409) : undefined);
  const deB = falta(await b.cuenta.crear(enB.usuario, { nombre: "Otra", nombrePersona: "Ana" }), "nada");
  assert.equal(deB.clave, unA.clave);
  assert.equal(nube.a("/crear_cerveceria").length, 3);
  assert.equal(nube.cervecerias.length, 1);
});

test("si sigue chocando no se insiste: error y no se escribe", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  const { usuario } = falta(await e.cuenta.entrar(), "nombres");
  e.nube.interceptar = () => json({ code: "23505", message: "duplicate key" }, 409);
  await assert.rejects(() => e.cuenta.crear(usuario, { nombre: "x", nombrePersona: "y" }),
    (x: ErrorCuenta) => x.tipo === "sin_red" && x.codigo === "23505");
  assert.equal(e.nube.a("/crear_cerveceria").length, 2);
  assert.equal(e.base.filas("cervecerias").length, 0);
});

test("un rechazo de la nube sale con su código, sin su mensaje", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  e.nube.interceptar = () => json({ code: "42501", message: `permiso denegado a ${ANA}` }, 403);
  await assert.rejects(() => e.cuenta.entrar(), (x: ErrorCuenta) => {
    assert.deepEqual([x.tipo, x.codigo], ["nube", "42501"]);
    assert.doesNotMatch(`${x.message} ${x.stack} ${JSON.stringify(x)}`, /ana@|denegado/);
    return true;
  });
});

test("con más de una no elige; elegir abre esa", async () => {
  const e = equipo();
  const primera = e.nube.cerveceria(ANA), segunda = e.nube.cerveceria(ANA, { local_id: "otra" });
  await e.identificarse(ANA);
  const paso = falta(await e.cuenta.entrar(), "elegir");
  assert.deepEqual(paso.cervecerias.map((c) => c.id), [primera.id, segunda.id]);
  assert.equal(e.nube.a("/cervecerias")[0].consulta.get("order"), "creado_en");
  assert.equal(foto(e.base), "[[],[],[],[],[]]");
  falta(await e.cuenta.elegir(paso.usuario, paso.cervecerias[1]), "nada");
  assert.equal(ajustes(e.base).activa, segunda.id);
});

test("con una respuesta que no es la esperada no se guarda nada", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  e.nube.interceptar = () => json([{ id: "c-1" }]);
  await assert.rejects(() => e.cuenta.entrar(), esCuenta("sin_red"));
  assert.equal(e.base.filas("cervecerias").length, 0);
});

test("la llave rechazada se renueva una vez y se repite", async () => {
  const e = equipo();
  e.nube.cerveceria(ANA);
  const { llave } = await e.identificarse(ANA);
  e.nube.revocar(llave);
  falta(await e.cuenta.entrar(), "nada");
  assert.equal(e.nube.a("/token").length, 1);
  assert.equal(e.nube.a("/cervecerias").length, 2);
});

test("si la rechaza también recién renovada, no hay tercer intento", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  e.nube.interceptar = (p) => (p.ruta.startsWith("/rest") ? json({ code: "PGRST301" }, 401) : undefined);
  await assert.rejects(() => e.cuenta.entrar(), esCuenta("nube"));
  assert.equal(e.nube.a("/token").length, 1);
  assert.equal(e.nube.a("/cervecerias").length, 2);
});

/* ───────── Lo «sin cuenta» ───────── */

async function preguntando() {
  const e = equipo();
  const uno = await bache(e.base), dos = await bache(e.base);
  const fila = e.nube.cerveceria(ANA);
  await e.identificarse(ANA);
  const paso = falta(await e.cuenta.entrar(), "son_de_aqui");
  return { ...e, paso, clave: fila.id, localIds: [uno.localId, dos.localId].sort() };
}

test("con baches sin cuenta pregunta, con la lista, y no abre hasta que se responda", async () => {
  const e = await preguntando();
  assert.deepEqual([e.paso.clave, e.paso.nombre], [e.clave, "La Prueba"]);
  assert.deepEqual(e.paso.baches.map((b) => b.localId).sort(), e.localIds);
  assert.equal(ajustes(e.base), undefined);
});

test("«sí, son de aquí»: pasan a la cervecería y queda abierta", async () => {
  const e = await preguntando();
  assert.deepEqual(await e.cuenta.responder(e.paso, true), { falta: "nada", clave: e.clave, quedaron: [] });
  assert.equal(ajustes(e.base).activa, e.clave);
  assert.deepEqual(await visibles(e.base), e.localIds);
});

test("5 · «no son de aquí»: siguen sin cuenta y con su cola, se ven al salir y no se repite", async () => {
  const e = await preguntando();
  const cola = async () => (await leerCola(
    { base: e.base, cerveceria: (await leerCerveceriaVisible(e.base))! })).map((o) => o.localId).sort();
  falta(await e.cuenta.responder(e.paso, false), "nada");
  assert.deepEqual(await visibles(e.base), []);
  await e.cuenta.salir(e.clave);
  assert.deepEqual(await visibles(e.base), e.localIds);
  assert.deepEqual(await cola(), e.localIds);
  await e.identificarse(ANA);
  falta(await e.cuenta.entrar(), "nada");
});

test("si cambiaron los baches entre la pregunta y la respuesta, vuelve a preguntar", async () => {
  const e = await preguntando();
  const tres = await bache(e.base);
  const otra = falta(await e.cuenta.responder(e.paso, true), "son_de_aqui");
  assert.deepEqual(otra.baches.map((b) => b.localId).sort(), [...e.localIds, tres.localId].sort());
  assert.equal(ajustes(e.base), undefined);
  falta(await e.cuenta.responder(otra, true), "nada");
  assert.equal((await visibles(e.base)).length, 3);
});

/* ───────── Otra cuenta a mitad de camino ───────── */

for (const sonDeAqui of [true, false]) {
  test(`si entró otra cuenta, responder «${sonDeAqui ? "sí" : "no"}» no cambia nada`, async () => {
    const e = await preguntando();
    const antes = foto(e.base);
    await e.identificarse(BETO);
    await assert.rejects(() => e.cuenta.responder(e.paso, sonDeAqui), esCuenta("otro_usuario"));
    assert.equal(foto(e.base), antes);
  });
}

test("si entró otra cuenta, crear no pide nada con su llave", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  const { usuario } = falta(await e.cuenta.entrar(), "nombres");
  await e.identificarse(BETO);
  await assert.rejects(() => e.cuenta.crear(usuario, { nombre: "x", nombrePersona: "y" }), esCuenta("otro_usuario"));
  assert.equal(e.nube.a("/crear_cerveceria").length, 0);
});

test("si la cuenta cambia mientras se busca la cervecería, no se abre", async () => {
  const e = equipo();
  e.nube.cerveceria(ANA);
  await e.identificarse(ANA);
  // Otra pestaña entra con otra cuenta mientras llega la respuesta.
  e.nube.interceptar = (p) => {
    if (p.ruta.endsWith("/cervecerias")) e.almacen.setItem(CLAVE, JSON.stringify(e.nube.sesionPara(BETO)));
    return undefined;
  };
  await assert.rejects(() => e.cuenta.entrar(), esCuenta("otro_usuario"));
  assert.equal(ajustes(e.base), undefined);
});

test("sin sesión, responder dice que vuelva a entrar y no cambia nada", async () => {
  const e = await preguntando();
  const antes = foto(e.base);
  e.almacen.removeItem(CLAVE);
  await assert.rejects(() => e.cuenta.responder(e.paso, true), esCuenta("sin_sesion"));
  assert.equal(foto(e.base), antes);
});

test("la petición va con la llave comprobada, aunque otra pestaña entre justo antes de enviarla", async () => {
  const e = equipo();
  e.nube.cerveceria(ANA);
  const { llave } = await e.identificarse(ANA);
  let veces = 0;
  // La segunda vez que se mira la sesión es la de la petición: justo después entra Beto.
  const app = e.abrir(e.base, {
    obtenerSesion: async () => {
      const vista = await e.sesion.obtenerSesion();
      if (++veces === 2) e.almacen.setItem(CLAVE, JSON.stringify(e.nube.sesionPara(BETO)));
      return vista;
    },
  });
  await assert.rejects(() => app.cuenta.entrar(), esCuenta("otro_usuario"));
  assert.equal(e.nube.a("/cervecerias")[0].cabeceras.get("Authorization"), `Bearer ${llave}`);
});

/* ───────── Salir ───────── */

async function conDosBaches() {
  const e = await conAna();
  const enviado = await bache(e.base, e.clave), pendiente = await bache(e.base, e.clave);
  subido(e, e.clave, enviado.localId);
  return { ...e, enviado: enviado.localId, pendiente: pendiente.localId };
}
const quedan = (e: { base: BaseEnMemoria }) => enBase(e.base).map(([id]) => id).sort();

test("salir con red lee la época, quita lo subido, oculta lo pendiente y cierra solo este equipo", async () => {
  const e = await conDosBaches();
  assert.deepEqual(await e.cuenta.salir(e.clave), { quitados: 1, ocultos: 1 });
  assert.equal(e.nube.a("/cerveceria_cambios")[0].consulta.get("brewery_id"), `eq.${e.clave}`);
  assert.deepEqual(quedan(e), [e.pendiente]);
  assert.deepEqual(await visibles(e.base).catch(() => []), []);
  assert.deepEqual([ajustes(e.base).activa, ajustes(e.base).saliendo], [null, false]);
  assert.equal(e.almacen.datos.size, 0);
  assert.equal(e.nube.a("/logout")[0].consulta.get("scope"), "local");
});

for (const [caso, preparar, esperado] of [
  ["la nube restaurada (otra época)", (e: Equipo & { clave: string }) => { e.nube.epocas.set(e.clave, "e2"); }, 0],
  ["sin época en la nube", (e: Equipo & { clave: string }) => { e.nube.epocas.delete(e.clave); }, 0],
  ["sin red", (e: Equipo) => { e.nube.caida = true; }, 1],
  ["la llave vencida y sin red", (e: Equipo) => { vencer(e.almacen); e.nube.caida = true; }, 1],
  ["la lectura fallando con 500", (e: Equipo) => {
    e.nube.interceptar = (p) => (p.ruta.endsWith("/cerveceria_cambios") ? json({}, 500) : undefined);
  }, 1],
] as const) {
  test(`salir con ${caso}: quita ${esperado} y cierra la sesión`, async () => {
    const e = await conDosBaches();
    preparar(e);
    assert.equal((await e.cuenta.salir(e.clave)).quitados, esperado);
    assert.equal(quedan(e).length, 2 - esperado);
    assert.equal(ajustes(e.base).activa, null);
    assert.equal(e.almacen.datos.size, 0);
  });
}

/** Una respuesta que no llega hasta llamar `soltar`. */
function retenida(respuesta: () => Response) {
  let soltar = () => {};
  const espera = new Promise<void>((r) => { soltar = r; });
  return { soltar, respuesta: () => espera.then(respuesta) };
}
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("leer la época tiene un límite de 10 s", () => {
  assert.equal(LIMITE_EPOCA_MS, 10_000);
});

for (const [caso, ruta, tarde] of [
  ["la época no llega", "/cerveceria_cambios", () => json([{ brewery_id: "x", ultimo: 1, epoca: "e2" }])],
  ["llega tarde un 401", "/cerveceria_cambios", () => json({ code: "PGRST301" }, 401)],
  ["la renovación no llega", "/token", () => json({ msg: "x" }, 400)],
] as const) {
  test(`si ${caso}, se sale sin época, y lo que llegue después no hace nada`, { timeout: 3_000 }, async () => {
    const e = await conDosBaches();
    const { soltar, respuesta } = retenida(tarde);
    e.nube.interceptar = (p) => {
      if (p.ruta.endsWith(ruta)) return respuesta();
      // Para llegar a renovar, la lectura tiene que rechazar la llave.
      return ruta === "/token" && p.ruta.endsWith("/cerveceria_cambios") ? json({ code: "PGRST301" }, 401) : undefined;
    };
    const antes = Date.now();
    const resultado = await e.abrir(e.base, {}, 40).cuenta.salir(e.clave);
    assert.ok(Date.now() - antes < 1_000);
    assert.equal(resultado.quitados, 1);
    assert.equal(e.almacen.datos.size, 0);
    // Antes de que llegue, entra otra cuenta: su sesión no se toca.
    await e.identificarse(BETO);
    const hechas = e.nube.peticiones.length, quedo = foto(e.base), suya = e.almacen.getItem(CLAVE);
    soltar();
    await pausa(150);
    assert.equal(e.nube.peticiones.length, hechas);
    assert.equal(foto(e.base), quedo);
    assert.equal(e.almacen.getItem(CLAVE), suya);
  });
}

test("si la sesión llega después del límite, no se pide la época con ella", { timeout: 3_000 }, async () => {
  const e = await conDosBaches();
  const vista = await e.sesion.obtenerSesion();
  let soltar = () => {};
  const espera = new Promise<void>((r) => { soltar = r; });
  await e.abrir(e.base, { obtenerSesion: () => espera.then(() => vista) }, 40).cuenta.salir(e.clave);
  soltar();
  await pausa(50);
  assert.equal(e.nube.a("/cerveceria_cambios").length, 0);
});

test("11 · si otra pestaña cambió de cervecería, ni se sale ni se cierra la sesión", async () => {
  const e = await conDosBaches();
  const antes = foto(e.base);
  for (const clave of ["c-de-otra", null]) {
    await assert.rejects(() => e.cuenta.salir(clave), CambioDeCuenta);
  }
  assert.equal(foto(e.base), antes);
  assert.equal(e.almacen.datos.size, 1);
  assert.equal(e.nube.a("/logout").length, 0);
  assert.equal(e.nube.a("/cerveceria_cambios").length, 0);
});

test("sin ninguna abierta, salir solo cierra la sesión", async () => {
  const e = equipo();
  await e.identificarse(ANA);
  assert.deepEqual(await e.cuenta.salir(null), { quitados: 0, ocultos: 0 });
  assert.equal(e.almacen.datos.size, 0);
  assert.equal(e.nube.a("/cerveceria_cambios").length, 0);
});

/* ───────── Dos cuentas y al abrir ───────── */

test("4 · dos cuentas: B no ve lo de A ni se lo ofrecen, y al volver A está", async () => {
  const e = await conDosBaches();
  await e.cuenta.salir(e.clave);
  e.nube.cerveceria(BETO);
  await e.identificarse(BETO);
  const { clave: deBeto } = falta(await e.cuenta.entrar(), "nada");
  assert.notEqual(deBeto, e.clave);
  assert.deepEqual(await visibles(e.base), []);
  await e.cuenta.salir(deBeto);
  await e.identificarse(ANA);
  falta(await e.cuenta.entrar(), "nada");
  assert.deepEqual(await visibles(e.base), [e.pendiente]);
});

test("21 · sesión sí y ninguna abierta: entrada a medias, y entrar la termina", async () => {
  const e = equipo();
  e.nube.cerveceria(ANA);
  await e.identificarse(ANA);
  const app = e.abrir();
  assert.deepEqual(await app.cuenta.alAbrir(), { que: "entrada_a_medias" });
  falta(await app.cuenta.entrar(), "nada");
  assert.deepEqual(await e.abrir().cuenta.alAbrir(), { que: "normal" });
});

test("21 · sin sesión y con una abierta: se avisa y no se toca nada", async () => {
  const e = await conDosBaches();
  e.almacen.removeItem(CLAVE);
  const antes = foto(e.base);
  assert.deepEqual(await e.abrir().cuenta.alAbrir(), { que: "sesion_perdida", clave: e.clave });
  assert.equal(foto(e.base), antes);
});

test("sin red no se sabe si hay sesión: no se avisa de perdida ni se toca nada", async () => {
  const e = await conDosBaches();
  vencer(e.almacen);
  e.nube.caida = true;
  const antes = foto(e.base), guardada = e.almacen.getItem(CLAVE);
  assert.deepEqual(await e.abrir().cuenta.alAbrir(), { que: "sin_saber", clave: e.clave });
  assert.equal(foto(e.base), antes);
  assert.equal(e.almacen.getItem(CLAVE), guardada);
});

test("sin sesión ni cuenta no pasa nada", async () => {
  assert.deepEqual(await equipo().cuenta.alAbrir(), { que: "sin_cuenta" });
});

for (const paso of ["alAbrir", "entrar"] as const) {
  test(`21 · con la sesión de otro, ${paso} termina primero la salida, sin leer la época`, async () => {
    const e = await conDosBaches();
    e.nube.epocas.set(e.clave, "e2");       // con la de Beto no se vería de todos modos
    e.nube.cerveceria(BETO);
    await e.identificarse(BETO);
    if (paso === "alAbrir") {
      assert.deepEqual(await e.abrir().cuenta.alAbrir(), { que: "entrada_a_medias" });
      assert.deepEqual([ajustes(e.base).activa, ajustes(e.base).saliendo], [null, false]);
    }
    falta(await e.cuenta.entrar(), "nada");
    assert.equal(e.nube.a("/cerveceria_cambios").length, 0);
    assert.equal(e.nube.a("/logout").length, 0);
    assert.equal(ajustes(e.base).saliendo, false);
    assert.deepEqual(quedan(e), [e.pendiente]);
    assert.deepEqual(await visibles(e.base), []);
  });
}

/* ───────── Cortes (§7: 6) ───────── */

/** La app muere en la transacción `en`: esa y las siguientes no ocurren. */
function conCorte(base: BaseEnMemoria, en: number) {
  let n = 0, corto = false;
  return {
    hubo: () => corto,
    base: {
      ejecutar: (...x: Parameters<BaseLocal["ejecutar"]>) => {
        if (++n < en) return base.ejecutar(...x);
        corto = true;
        return Promise.reject(new Error("corte"));
      },
    } as BaseLocal,
  };
}

/** Vuelve a arrancar y sigue lo que diga `alAbrir`, respondiendo que sí. */
async function reabrirYEntrar(e: Equipo) {
  const app = e.abrir();
  const que = await app.cuenta.alAbrir();
  if (que.que === "sin_cuenta") await app.sesion.confirmarCodigo(ANA, CODIGO);
  if (que.que === "normal") return;
  let paso = await app.cuenta.entrar();
  if (paso.falta === "son_de_aqui") paso = await app.cuenta.responder(paso, true);
  falta(paso, "nada");
}

for (const sonDeAqui of [true, false]) {
  test(`6 · un corte en cualquier paso de entrar («${sonDeAqui ? "sí" : "no"}») se termina al volver`, async () => {
    let cortes = 0;
    for (let en = 1; ; en++) {
      const e = equipo();
      const suyo = await bache(e.base);
      const fila = e.nube.cerveceria(ANA);
      await e.identificarse(ANA);
      const corte = conCorte(e.base, en);
      const app = e.abrir(corte.base);
      const entrando = async () => {
        const paso = await app.cuenta.entrar();
        await app.cuenta.responder(falta(paso, "son_de_aqui"), sonDeAqui);
      };
      await entrando().catch(() => {});
      if (!corte.hubo()) break;
      cortes++;
      // Antes de volver, el bache está entero en un lado o en el otro.
      assert.equal(enBase(e.base).length, 1);
      await reabrirYEntrar(e);
      assert.equal(ajustes(e.base).activa, fila.id, `corte ${en}`);
      const [[id, donde]] = enBase(e.base);
      assert.equal(id, suyo.localId);
      assert.ok(donde === fila.id || (!sonDeAqui && donde === "sin-cuenta"), `corte ${en}: ${donde}`);
    }
    assert.ok(cortes >= 4, `solo ${cortes} cortes`);
  });
}

test("6 · un corte en cualquier paso de salir se termina al volver, sin perder lo pendiente", async () => {
  const casos: string[] = [];
  for (let en = 1; ; en++) {
    const e = await conDosBaches();
    const corte = conCorte(e.base, en);
    await e.abrir(corte.base).cuenta.salir(e.clave).catch(() => {});
    if (!corte.hubo()) break;
    const app = e.abrir();
    const { que } = await app.cuenta.alAbrir();
    casos.push(que);
    assert.ok(quedan(e).includes(e.pendiente), `corte ${en}`);
    // O no empezó a salir, o quedó del todo afuera.
    if (que === "normal") assert.equal(quedan(e).length, 2);
    else {
      assert.deepEqual(quedan(e), [e.pendiente]);
      assert.deepEqual([ajustes(e.base).activa, ajustes(e.base).saliendo, e.almacen.datos.size], [null, false, 0]);
    }
  }
  assert.ok(casos.includes("normal") && casos.includes("sin_cuenta"), casos.join());
});

test("6 · un corte al cerrar la sesión: queda saliendo y al abrir se cierra", async () => {
  const e = await conDosBaches();
  await assert.rejects(() => e.abrir(e.base, { cerrarSesion: async () => { throw new Error("corte"); } })
    .cuenta.salir(e.clave), /corte/);
  assert.equal(ajustes(e.base).saliendo, true);
  assert.equal(e.almacen.datos.size, 1);
  assert.deepEqual(await e.abrir().cuenta.alAbrir(), { que: "sin_cuenta" });
  assert.equal(ajustes(e.base).saliendo, false);
  assert.equal(e.almacen.datos.size, 0);
});

test("si al abrir se corta antes de cerrar la sesión, la salida no se da por terminada", async () => {
  const e = await conDosBaches();
  const roto = { cerrarSesion: async () => { throw new Error("corte"); } };
  await e.abrir(e.base, roto).cuenta.salir(e.clave).catch(() => {});
  await e.abrir(e.base, roto).cuenta.alAbrir().catch(() => {});
  assert.equal(ajustes(e.base).saliendo, true);
});

test("entrar con una salida a medias la termina sin cerrar la sesión nueva", async () => {
  const e = await conDosBaches();
  await e.abrir(e.base, { cerrarSesion: async () => { throw new Error("corte"); } })
    .cuenta.salir(e.clave).catch(() => {});
  await e.identificarse(ANA);
  falta(await e.cuenta.entrar(), "nada");
  assert.equal(e.nube.a("/logout").length, 0);
  assert.deepEqual(await visibles(e.base), [e.pendiente]);
});

/* ───────── Una pestaña atrasada ───────── */

for (const donde of ["la pregunta de los baches", "los nombres de su cervecería"]) {
  test(`una pestaña vieja de Ana no cierra la sesión de Beto, que está en ${donde}`, async () => {
    const e = equipo();
    const deAna = e.nube.cerveceria(ANA);
    if (donde.startsWith("la pregunta")) e.nube.cerveceria(BETO);
    await bache(e.base);
    await e.identificarse(ANA);
    falta(await e.cuenta.responder(falta(await e.cuenta.entrar(), "son_de_aqui"), false), "nada");

    const nueva = e.abrir();
    await nueva.sesion.confirmarCodigo(BETO, CODIGO);
    const paso = await nueva.cuenta.entrar();
    assert.notEqual(paso.falta, "nada");
    const guardada = e.almacen.getItem(CLAVE);

    await assert.rejects(() => e.cuenta.salir(deAna.id), CambioDeCuenta);
    assert.equal(e.almacen.getItem(CLAVE), guardada);
    assert.equal(e.nube.a("/logout").length, 0);
    // Beto sigue donde estaba.
    const sigue = paso.falta === "nombres"
      ? await nueva.cuenta.crear(paso.usuario, { nombre: "B", nombrePersona: "Beto" })
      : paso;
    falta(await nueva.cuenta.responder(falta(sigue, "son_de_aqui"), true), "nada");
  });
}

test("volver a pulsar «Salir» termina una salida a medias", async () => {
  const e = await conDosBaches();
  await e.abrir(e.base, { cerrarSesion: async () => { throw new Error("corte"); } })
    .cuenta.salir(e.clave).catch(() => {});
  assert.equal(ajustes(e.base).saliendo, true);
  assert.deepEqual(await e.cuenta.salir(e.clave), { quitados: 0, ocultos: 0 });
  assert.deepEqual([ajustes(e.base).saliendo, e.almacen.datos.size], [false, 0]);
});

for (const paso of ["entrar", "alAbrir"] as const) {
  test(`si otra pestaña termina la salida anterior cuando ${paso} la iba a hacer, no es un error`, async () => {
    const e = await conDosBaches();
    e.nube.cerveceria(BETO);
    await e.identificarse(BETO);
    let n = 0;
    const base: BaseLocal = {
      ejecutar: async (...x: Parameters<BaseLocal["ejecutar"]>) => {
        const resultado = await e.base.ejecutar(...x);
        // Entre mirar qué quedó a medias y terminarlo.
        if (++n === 1) {
          await salirLocal(e.base, e.clave, undefined);
          await terminarSalida(e.base);
        }
        return resultado;
      },
    };
    const app = e.abrir(base);
    if (paso === "entrar") falta(await app.cuenta.entrar(), "nada");
    else assert.deepEqual(await app.cuenta.alAbrir(), { que: "entrada_a_medias" });
  });
}
