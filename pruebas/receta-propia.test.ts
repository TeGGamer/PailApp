/**
 * La receta inicial o de ejemplo recibe un id propio sin perder nada de lo que la nombra (spec ola2-7a §3).
 * Los módulos leen `window.localStorage`: se prepara uno de mentira antes de importarlos.
 * Correr con: npx tsx --test pruebas/receta-propia.test.ts
 */
import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { SincronizadorRecetas, cargarRecetasIniciales } from "../lib/almacen-recetas";
import { darIdPropio, mandaLoGuardado } from "../lib/receta-propia";

const VIEJO = "receta-en-blanco";
const NUEVO = "lote-1782000000000";

const datos = new Map<string, string>();
/** La escritura número `falla` no cabe; con `lleno`, ninguna. */
let escrituras = 0, falla = 0, lleno = false;
const almacen = {
  getItem: (k: string) => datos.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (lleno || ++escrituras === falla) throw new Error("QuotaExceededError");
    datos.set(k, v);
  },
  removeItem: (k: string) => { datos.delete(k); },
  key: (i: number) => [...datos.keys()][i] ?? null,
  get length() { return datos.size; },
};
/** Lo que el navegador avisa cuando otra pestaña escribe. */
const alGuardarOtra: ((e: { key: string | null }) => void)[] = [];
(globalThis as unknown as { window: unknown }).window = {
  localStorage: almacen,
  addEventListener: (tipo: string, f: (e: { key: string | null }) => void) => { if (tipo === "storage") alGuardarOtra.push(f); },
};

let h: typeof import("../lib/historial-cocciones");
let hervor: typeof import("../components/bitacora/cronometro-hervor");
let macerado: typeof import("../components/bitacora/reloj-macerado");
let cierres: typeof import("../components/bitacora/cierre-lote-hola");
before(async () => {
  h = await import("../lib/historial-cocciones");
  hervor = await import("../components/bitacora/cronometro-hervor");
  macerado = await import("../components/bitacora/reloj-macerado");
  cierres = await import("../components/bitacora/cierre-lote-hola");
});

const receta = (id: string, nombre: string) => ({ id, nombre, fermentables: [], lupulos: [], deOtraVersion: 7 });
const coccion = (id: string, recetaId: string) => ({ id, recetaId, fecha: "2026-12-22", potencial: 1000 });
const reloj = (recetaId: string) => ({
  recetaId, recetaNombre: "Mi primera", inicioMs: 1_000, arrancadoMs: 1_000, echados: ["l-1"], anunciados: ["l-1"],
  idsNativos: [11, 12], silencio: true,
});
const LOTE = `paila-${VIEJO}-2026-12-22`;
const cierre = {
  loteId: LOTE, fechaProduccion: "2026-12-22", cerradoEn: "x", enviadoEn: "y",
  paquete: {
    loteId: LOTE, cerveza: { recetaId: VIEJO, nombre: "Mi primera" },
    lineasInventario: [{ operacionId: "op-1", notes: `lote ${LOTE}` }],
  },
};

const CLAVE = {
  recetas: "taphaus_bitacora_recetas_v1", activa: "taphaus_bitacora_activa_v1",
  cocciones: "taphaus_bitacora_cocciones_v1", hervor: "taphaus_bitacora_hervor_v2",
  macerado: "taphaus_bitacora_macerado_v1", ph: "taphaus_bitacora_corrector_ph_v1",
  cierres: "taphaus_bitacora_lotes_hola_v1",
};
const json = (clave: string) => JSON.parse(datos.get(clave)!);
const guardar = (clave: string, valor: unknown) => datos.set(clave, JSON.stringify(valor));
const foto = () => JSON.stringify([...datos].sort());
const memorias = () => [h.memoriaCocciones, hervor.memoriaHervor, macerado.memoriaMacerado, cierres.memoriaCierres];
const dar = () => darIdPropio(almacen, VIEJO, NUEVO, memorias());

/** Todo lo guardado que nombra a una receta, y la memoria de cada módulo al día. */
function sembrar() {
  datos.clear();
  escrituras = falla = 0;
  lleno = false;
  guardar(CLAVE.recetas, [receta(VIEJO, "Mi primera"), receta("otra", "Otra")]);
  datos.set(CLAVE.activa, VIEJO);
  guardar(CLAVE.cocciones, [coccion("c-2", VIEJO), coccion(`${VIEJO}|2026-12-01`, VIEJO), coccion("c-3", "otra")]);
  guardar(CLAVE.hervor, reloj(VIEJO));
  guardar(CLAVE.macerado, reloj(VIEJO));
  guardar(CLAVE.ph, { recetaId: VIEJO, kgGrano: 5 });
  guardar(CLAVE.cierres, [cierre]);
  memorias().forEach((m) => m.recargar());
  h.obtenerCocciones();
  hervor.obtenerHervor();
  macerado.obtenerMacerado();
}
beforeEach(sembrar);

/** ¿Queda el id viejo como valor en alguna parte? `loteId` y las notas lo llevan dentro y no se tocan. */
function quedaElViejo(x: unknown): boolean {
  if (typeof x === "string") return x === VIEJO || x.startsWith(`${VIEJO}|`);
  return !!x && typeof x === "object" && Object.values(x).some(quedaElViejo);
}

test("todo lo que la nombraba pasa al id nuevo y lo demás queda igual", () => {
  assert.equal(dar(), true);
  for (const [clave, texto] of datos) {
    assert.ok(!quedaElViejo(clave === CLAVE.activa ? texto : JSON.parse(texto)), clave);
  }
  assert.deepEqual(json(CLAVE.recetas), [receta(NUEVO, "Mi primera"), receta("otra", "Otra")]);
  assert.equal(datos.get(CLAVE.activa), NUEVO);
  assert.deepEqual(json(CLAVE.cocciones), [coccion("c-2", NUEVO), coccion(`${NUEVO}|2026-12-01`, NUEVO), coccion("c-3", "otra")]);
  // El reloj en marcha sigue, con sus echados y sus alarmas.
  assert.deepEqual(json(CLAVE.hervor), reloj(NUEVO));
  assert.deepEqual(json(CLAVE.macerado), reloj(NUEVO));
  assert.deepEqual(json(CLAVE.ph), { recetaId: NUEVO, kgGrano: 5 });
  const [c] = json(CLAVE.cierres);
  assert.deepEqual(c, { ...cierre, paquete: { ...cierre.paquete, cerveza: { recetaId: NUEVO, nombre: "Mi primera" } } });
  assert.equal(c.loteId, LOTE);
});

test("la memoria de cada módulo queda como el disco", () => {
  assert.equal(dar(), true);
  assert.deepEqual(h.obtenerCocciones().map((c) => c.recetaId), [NUEVO, NUEVO, "otra"]);
  assert.equal(hervor.obtenerHervor().recetaId, NUEVO);
  assert.deepEqual(hervor.obtenerHervor().idsNativos, [11, 12]);
  assert.equal(macerado.obtenerMacerado().recetaId, NUEVO);
});

test("si no cabe en cualquiera de las escrituras, todo queda como antes", () => {
  // Cuántas son.
  assert.equal(dar(), true);
  const total = escrituras;
  assert.equal(total, 7);
  for (let n = 1; n <= total; n++) {
    sembrar();
    const antes = foto();
    falla = n;
    assert.equal(dar(), false, `escritura ${n}`);
    assert.equal(foto(), antes, `escritura ${n}`);
    assert.equal(hervor.obtenerHervor().recetaId, VIEJO);
    assert.deepEqual(h.obtenerCocciones().map((c) => c.recetaId), [VIEJO, VIEJO, "otra"]);
  }
});

test("sin la receta guardada no se cambia nada", () => {
  guardar(CLAVE.recetas, [receta("otra", "Otra")]);
  const antes = foto();
  assert.equal(dar(), false);
  assert.equal(foto(), antes);
});

test("una clave ilegible se deja como está", () => {
  datos.set(CLAVE.ph, "{roto");
  assert.equal(dar(), true);
  assert.equal(datos.get(CLAVE.ph), "{roto");
});

test("lo que un módulo no había podido guardar entra antes de cambiar el id", () => {
  lleno = true;
  assert.equal(h.restaurarCoccion({ ...h.obtenerCocciones()[0], id: "c-nueva" }), false);
  // Sigue sin caber: no se hace nada.
  const antes = foto();
  assert.equal(dar(), false);
  assert.equal(foto(), antes);
  lleno = false;
  assert.equal(dar(), true);
  assert.equal(json(CLAVE.cocciones).find((c: { id: string }) => c.id === "c-nueva").recetaId, NUEVO);
});

/* ───────── Otra pestaña (punto 4) ───────── */

for (const [nombre, clave, tomar, obtener] of [
  ["el hervor", CLAVE.hervor, () => hervor.hervorDeOtraPestana(), () => hervor.obtenerHervor()],
  ["el macerado", CLAVE.macerado, () => macerado.maceradoDeOtraPestana(), () => macerado.obtenerMacerado()],
] as const) {
  test(`antes de cerrar ${nombre}, se toma lo que otra pestaña guardó con otro id`, () => {
    // Nadie tocó el disco: la receta se borró de verdad, hay que cerrar.
    assert.equal(tomar(), false);
    guardar(clave, reloj(NUEVO));
    assert.equal(tomar(), true);
    assert.equal(obtener().recetaId, NUEVO);
    assert.equal(obtener().inicioMs, 1_000);
  });

  test(`si la otra pestaña ya cerró ${nombre}, se cierra también aquí`, () => {
    guardar(clave, { ...reloj(NUEVO), recetaId: null });
    assert.equal(tomar(), false);
    assert.equal(obtener().recetaId, VIEJO);
  });
}

test("lo guardado manda solo si es otro reloj en marcha y aquí no queda nada sin guardar", () => {
  assert.equal(mandaLoGuardado(VIEJO, NUEVO, false), true);
  assert.equal(mandaLoGuardado(VIEJO, VIEJO, false), false);
  assert.equal(mandaLoGuardado(VIEJO, null, false), false);
  // La memoria es más nueva que el disco.
  assert.equal(mandaLoGuardado(VIEJO, NUEVO, true), false);
});

test("la otra pestaña relee las cocciones antes de anotar: no repone el id viejo", () => {
  for (const key of [CLAVE.cocciones, null]) {
    sembrar();
    h.memoriaCocciones.recargar();
    h.obtenerCocciones(); // ya las tenía leídas
    darIdPropio(almacen, VIEJO, NUEVO); // lo hizo la primera: aquí no se enteró ninguna memoria
    alGuardarOtra.forEach((f) => f({ key }));
    h.borrarCoccion("c-3");
    assert.deepEqual(json(CLAVE.cocciones).map((c: { recetaId: string }) => c.recetaId), [NUEVO, NUEVO], String(key));
  }
});

test("si otra pestaña escribe otra clave, o aquí queda algo sin guardar, la memoria no se toca", () => {
  sembrar();
  h.memoriaCocciones.recargar();
  const leidas = h.obtenerCocciones();
  alGuardarOtra.forEach((f) => f({ key: CLAVE.hervor }));
  assert.equal(h.obtenerCocciones(), leidas);
  lleno = true;
  assert.equal(h.borrarCoccion("c-3"), false);
  lleno = false;
  alGuardarOtra.forEach((f) => f({ key: CLAVE.cocciones }));
  assert.equal(h.obtenerCocciones().length, 2, "lo de aquí es lo último");
  assert.equal(h.memoriaCocciones.asentar(), true);
  assert.equal(alGuardarOtra.length, 1, "se escucha una sola vez");
});

/* ───────── La lista de recetas en memoria ───────── */

test("el sincronizador toma lo escrito como su base, sin fusionar ni duplicar", () => {
  const inicial = cargarRecetasIniciales(almacen, []);
  const sinc = new SincronizadorRecetas(almacen, inicial);
  assert.equal(dar(), true);
  const lista = sinc.releer();
  assert.deepEqual(lista?.map((r) => r.id), [NUEVO, "otra"]);
  const guardado = sinc.guardar(lista!);
  assert.equal(guardado.fusion, null);
  assert.deepEqual(guardado.recetas.map((r) => r.id), [NUEVO, "otra"]);
});

test("la lista de recetas se escribe la última: la otra pestaña la recibe con lo demás ya cambiado", () => {
  const orden: string[] = [];
  const escribir = almacen.setItem;
  almacen.setItem = (k, v) => { orden.push(k); escribir(k, v); };
  try {
    assert.equal(dar(), true);
  } finally {
    almacen.setItem = escribir;
  }
  assert.ok(orden.length > 2);
  assert.equal(orden.at(-1), "taphaus_bitacora_recetas_v1");
});

test("en la otra pestaña un cambio de id no se cuenta como una receta borrada y otra nueva", () => {
  const inicial = cargarRecetasIniciales(almacen, []);
  const otraPestana = new SincronizadorRecetas(almacen, inicial);
  assert.equal(dar(), true);
  const f = otraPestana.recibir(inicial.recetas, almacen.getItem("taphaus_bitacora_recetas_v1"))!;
  assert.deepEqual([f.borradas, f.actualizadas, f.conflictos], [[], [], []]);
  // En su sitio, no al principio.
  assert.deepEqual(f.recetas.map((r) => r.id), [NUEVO, "otra"]);
});

test("una receta borrada en la otra pestaña se sigue diciendo, aunque llegue otra con el mismo nombre", () => {
  const inicial = cargarRecetasIniciales(almacen, []);
  const otraPestana = new SincronizadorRecetas(almacen, inicial);
  const [primera, segunda] = JSON.parse(almacen.getItem("taphaus_bitacora_recetas_v1")!);
  const nueva = { ...primera, id: "lote-nuevo", notasCervecero: "no es la misma" };
  const f = otraPestana.recibir(inicial.recetas, JSON.stringify([nueva, segunda]))!;
  assert.deepEqual([f.borradas, f.actualizadas], [[primera.nombre], [primera.nombre]]);
});
