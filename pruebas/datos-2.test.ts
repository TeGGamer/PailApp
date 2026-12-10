/**
 * Ronda 2 · área «datos»: almacenamiento (cuota, cuarentena, varias pestañas), normalizador
 * (ids peligrosos, planta, surrogates), puente del motor, service worker y exportar/importar.
 * Correr con: npx tsx --test pruebas/datos-2.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  apartarEnCuarentena,
  cargarRecetasIniciales,
  CLAVE_STORAGE_CUARENTENA,
  CLAVE_STORAGE_RECETAS,
  escribir,
  MAX_CUARENTENA,
  SerializadorRecetas,
  SincronizadorRecetas,
  type AlmacenTexto,
} from "../lib/almacen-recetas";
import {
  interpretarArchivoImportado,
  marcarNombresImportados,
  nombreArchivoReceta,
  normalizarReceta,
  sanearJson,
} from "../lib/brewing/normalizar";
import {
  enrutar,
  estadoMotor,
  mismosResultados,
  registrarMotorExterno,
  suscribirMotor,
} from "../lib/brewing/puente-motor";
import { calcularTodo } from "../lib/brewing/calculos";
import { RECETAS_EJEMPLO } from "../lib/brewing/recetas-ejemplo";
import type { RecetaCervecera } from "../lib/brewing/types";

/** localStorage de prueba con cuota en caracteres (como el de Chrome, ~5 M). */
class AlmacenFalso implements AlmacenTexto {
  m = new Map<string, string>();
  constructor(public cuota = Infinity) {}
  getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    let total = k.length + v.length;
    for (const [kk, vv] of this.m) if (kk !== k) total += kk.length + vv.length;
    if (total > this.cuota) throw new Error("QuotaExceededError");
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const ejemplo = (i = 0) => structuredClone(RECETAS_EJEMPLO[i]) as RecetaCervecera;
const nombres = (rs: readonly RecetaCervecera[]) => rs.map((r) => r.nombre).sort();

/* ─────────────────────────── R-01 · cuota llena ─────────────────────────── */

test("R-01: escribir devuelve false con la cuota llena y el sincronizador no da por guardado", () => {
  const a = new AlmacenFalso();
  const inicial = cargarRecetasIniciales(a, RECETAS_EJEMPLO);
  const s = new SincronizadorRecetas(a, inicial);
  assert.equal(s.guardar(inicial.recetas).ok, true);
  a.cuota = (a.getItem(CLAVE_STORAGE_RECETAS) as string).length + 200;

  const editada = inicial.recetas.map((r, i) => (i === 0 ? { ...r, nombre: "CAMBIO IMPORTANTE DEL LOTE", notasCervecero: "x".repeat(5000) } : r));
  const r = s.guardar(editada);
  assert.equal(r.ok, false, "no debe decir que guardó");
  assert.equal(s.pendiente(editada), true, "el cambio sigue pendiente (en memoria)");
  assert.doesNotMatch(a.getItem(CLAVE_STORAGE_RECETAS) as string, /CAMBIO IMPORTANTE/);
  assert.equal(escribir(a, "otra", "y".repeat(1000)), false);

  // Al liberar espacio, el mismo cambio se guarda
  a.cuota = Infinity;
  assert.equal(s.guardar(editada).ok, true);
  assert.equal(s.pendiente(editada), false);
  assert.match(a.getItem(CLAVE_STORAGE_RECETAS) as string, /CAMBIO IMPORTANTE/);
});

/* ─────────────────────────── R-08 · cuarentena ─────────────────────────── */

test("R-08: un guardado dañado se aparta una sola vez y no crece en cada recarga", () => {
  const a = new AlmacenFalso();
  const danado = `[${JSON.stringify(ejemplo())}`.slice(0, 3000); // JSON truncado
  a.setItem(CLAVE_STORAGE_RECETAS, danado);
  const tamanos: number[] = [];
  for (let recarga = 0; recarga < 5; recarga++) {
    const c = cargarRecetasIniciales(a, RECETAS_EJEMPLO);
    assert.equal(c.recetas.length, RECETAS_EJEMPLO.length);
    tamanos.push((a.getItem(CLAVE_STORAGE_CUARENTENA) ?? "").length);
  }
  assert.equal(a.getItem(CLAVE_STORAGE_RECETAS), null, "el crudo apartado sale de la clave de recetas");
  assert.ok(tamanos.every((t) => t === tamanos[0] && t > danado.length), `cuarentena estable: ${tamanos.join(", ")}`);
  assert.deepEqual(JSON.parse(a.getItem(CLAVE_STORAGE_CUARENTENA) as string), [danado]);
});

test("R-08: sin espacio para la cuarentena, el crudo se queda donde estaba (no se pierde)", () => {
  const a = new AlmacenFalso();
  a.setItem(CLAVE_STORAGE_RECETAS, "{roto");
  a.cuota = 10;
  cargarRecetasIniciales(a, RECETAS_EJEMPLO);
  assert.equal(a.getItem(CLAVE_STORAGE_RECETAS), "{roto");
});

test("R-08: la cuarentena no duplica y guarda solo las últimas entradas", () => {
  const a = new AlmacenFalso();
  for (let i = 0; i < 9; i++) apartarEnCuarentena(a, [`dañado ${i}`, `dañado ${i}`]);
  apartarEnCuarentena(a, ["dañado 8"]);
  const c = JSON.parse(a.getItem(CLAVE_STORAGE_CUARENTENA) as string) as string[];
  assert.equal(c.length, MAX_CUARENTENA);
  assert.deepEqual(c, ["dañado 4", "dañado 5", "dañado 6", "dañado 7", "dañado 8"]);
});

/* ─────────────────────────── R-02 · varias pestañas ─────────────────────────── */

function dosPestanas() {
  const a = new AlmacenFalso();
  const pestanaA = new SincronizadorRecetas(a, cargarRecetasIniciales(a, RECETAS_EJEMPLO));
  const pestanaB = new SincronizadorRecetas(a, cargarRecetasIniciales(a, RECETAS_EJEMPLO));
  return { a, pestanaA, pestanaB, listaA: [...RECETAS_EJEMPLO], listaB: [...RECETAS_EJEMPLO] };
}

test("R-02: la receta nueva de una pestaña no desaparece cuando otra guarda su lista vieja", () => {
  const { a, pestanaA, pestanaB, listaB } = dosPestanas();
  const nueva = { ...ejemplo(), id: "lote-a", nombre: "Lote nuevo de la pestaña A", actualizadaEn: "2026-11-22T10:00:00.000Z" };
  assert.equal(pestanaA.guardar([nueva, ...RECETAS_EJEMPLO]).ok, true);

  // B no recargó: edita otra receta con su lista vieja y guarda
  const editadaB = listaB.map((r, i) => (i === 1 ? { ...r, nombre: "Machete editada en B", actualizadaEn: "2026-11-22T10:01:00.000Z" } : r));
  const r = pestanaB.guardar(editadaB);
  assert.equal(r.ok, true);
  assert.ok(r.fusion, "debe avisar que fusionó lo de la otra pestaña");
  const guardadas = JSON.parse(a.getItem(CLAVE_STORAGE_RECETAS) as string) as RecetaCervecera[];
  assert.ok(guardadas.some((x) => x.nombre === "Lote nuevo de la pestaña A"), "lo de A sigue");
  assert.ok(guardadas.some((x) => x.nombre === "Machete editada en B"), "lo de B también");

  // Y A, al recibir el evento storage, ve lo de B sin perder lo suyo
  const f = pestanaA.recibir([nueva, ...RECETAS_EJEMPLO], a.getItem(CLAVE_STORAGE_RECETAS));
  assert.ok(f);
  assert.deepEqual(nombres(f.recetas), nombres(guardadas));
  assert.deepEqual(f.actualizadas, ["Machete editada en B"]);
});

test("R-02: la misma receta editada en las dos pestañas conserva las dos versiones", () => {
  const { a, pestanaA, pestanaB, listaA, listaB } = dosPestanas();
  const id = listaA[0].id;
  const enA = listaA.map((r) => (r.id === id ? { ...r, nombre: "Versión A", actualizadaEn: "2026-11-22T10:00:00.000Z" } : r));
  const enB = listaB.map((r) => (r.id === id ? { ...r, nombre: "Versión B", actualizadaEn: "2026-11-22T10:05:00.000Z" } : r));
  pestanaA.guardar(enA);
  const r = pestanaB.guardar(enB);
  assert.deepEqual(r.fusion?.conflictos, ["Versión B"], "gana la más reciente");
  const guardadas = JSON.parse(a.getItem(CLAVE_STORAGE_RECETAS) as string) as RecetaCervecera[];
  assert.equal(guardadas.find((x) => x.id === id)?.nombre, "Versión B");
  assert.ok(guardadas.some((x) => x.nombre === "Versión A (otra pestaña)"), "la otra versión queda como copia");
  assert.equal(new Set(guardadas.map((x) => x.id)).size, guardadas.length, "ids únicos");
});

test("R-02: borrar en una pestaña se respeta en la otra si allá no se editó", () => {
  const { a, pestanaA, pestanaB, listaA, listaB } = dosPestanas();
  const borrada = listaA[2];
  pestanaA.guardar(listaA.filter((r) => r.id !== borrada.id));
  const f = pestanaB.recibir(listaB, a.getItem(CLAVE_STORAGE_RECETAS));
  assert.deepEqual(f?.borradas, [borrada.nombre]);
  assert.ok(!f?.recetas.some((r) => r.id === borrada.id));
  // Pero si B la había editado, se conserva
  const { a: a2, pestanaA: A2, pestanaB: B2, listaA: lA2, listaB: lB2 } = dosPestanas();
  A2.guardar(lA2.filter((r) => r.id !== borrada.id));
  const editadaB = lB2.map((r) => (r.id === borrada.id ? { ...r, notasCervecero: "medí 1.046" } : r));
  const f2 = B2.recibir(editadaB, a2.getItem(CLAVE_STORAGE_RECETAS));
  assert.ok(f2?.recetas.some((r) => r.id === borrada.id && r.notasCervecero === "medí 1.046"));
});

test("R-02: sin cambios de otra pestaña no hay fusión ni reescritura", () => {
  const { pestanaA, listaA } = dosPestanas();
  assert.equal(pestanaA.guardar(listaA).fusion, null);
  assert.equal(pestanaA.revisar(listaA), null);
});

/* ─────────────────────────── R-11 · serializar solo lo que cambió ─────────────────────────── */

test("R-11: con 500 recetas, una tecla serializa una sola receta", () => {
  const ser = new SerializadorRecetas();
  const lista = Array.from({ length: 500 }, (_, i) => ({ ...ejemplo(), id: `r-${i}` }));
  ser.lista(lista);
  const original = JSON.stringify;
  let llamadas = 0;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    llamadas++;
    return original(...args);
  }) as typeof JSON.stringify;
  try {
    const editada = lista.map((r, i) => (i === 7 ? { ...r, nombre: "otra" } : r));
    const texto = ser.lista(editada);
    assert.equal(llamadas, 1);
    assert.equal(texto, original(editada));
  } finally {
    JSON.stringify = original;
  }
});

/* ─────────────────────────── R-03 · ids peligrosos ─────────────────────────── */

test("R-03: ids __proto__, constructor y toString se vuelven seguros y el motor TS no falla", () => {
  const base = ejemplo();
  const cruda = JSON.parse(
    JSON.stringify({
      ...base,
      lupulos: base.lupulos.map((l, i) => ({ ...l, id: ["__proto__", "constructor", "toString"][i] ?? l.id })),
      fermentables: base.fermentables.map((f, i) => ({ ...f, id: i === 0 ? "__proto__" : i === 1 ? "valueOf" : f.id })),
      compensacionAltitud: { constructor: 12, toString: 3 },
    }).replace('"compensacionAltitud":{', '"compensacionAltitud":{"__proto__":5,')
  );
  const { receta, avisos } = normalizarReceta(cruda);
  assert.ok(receta);
  for (const l of receta.lupulos) assert.ok(!["__proto__", "constructor", "toString"].includes(l.id), l.id);
  for (const f of receta.fermentables) assert.ok(!["__proto__", "valueOf"].includes(f.id), f.id);
  assert.ok(avisos.some((a) => a.includes("no es seguro")));
  // La compensación sigue a los lúpulos renombrados; la clave __proto__ (sin lúpulo) se quita
  const comp = receta.compensacionAltitud as Record<string, number>;
  assert.equal(Object.getPrototypeOf(comp), Object.prototype);
  assert.deepEqual(Object.keys(comp).sort(), ["lup-constructor", "lup-toString"]);
  const r = calcularTodo(receta);
  for (const l of receta.lupulos) {
    if (l.uso === "hervor") assert.equal(typeof r.metricas.ibusPorAdicion[l.id], "number");
  }
});

/* ─────────────────────────── R-04 / R-05 / PP5 · planta y rangos ─────────────────────────── */

test("R-04: opciones de planta desconocidas vuelven al defecto (no tumban la app)", () => {
  const { receta, avisos } = normalizarReceta({
    ...ejemplo(),
    planta: { azucarPriming: "melaza", tuboChopera: "manguera", formatoLevadura: 3, modoCostosOperativos: "mes", presentacionCaCl2: "liquido" },
  });
  const p = receta?.planta ?? {};
  for (const k of ["azucarPriming", "tuboChopera", "formatoLevadura", "modoCostosOperativos", "presentacionCaCl2"]) {
    assert.equal((p as Record<string, unknown>)[k], undefined, k);
  }
  assert.ok(avisos.some((a) => a.includes("azucarPriming")));
  const bien = normalizarReceta({ ...ejemplo(), planta: { azucarPriming: "panela", tuboChopera: "vinilo-1-4" } }).receta?.planta;
  assert.equal(bien?.azucarPriming, "panela");
  assert.equal(bien?.tuboChopera, "vinilo-1-4");
});

test("R-05: números de planta como texto se convierten y los absurdos se acotan", () => {
  const { receta } = normalizarReceta({
    ...ejemplo(),
    planta: {
      alturaGrifoM: "1,5",
      ivaPct: 1e9,
      impuestoConsumoPct: -100,
      precioCo2KgCop: "abc",
      litrosEmbotellar: -10,
      tempBotellaC: null,
      usosLevadura: "3.6",
      precioPintaPublicoCop: "9000",
      impuestoBarPct: "8,5",
      canalVenta: "tienda",
    },
  });
  const p = receta?.planta ?? {};
  assert.equal(p.alturaGrifoM, 1.5);
  assert.equal(p.ivaPct, 50);
  assert.equal(p.impuestoConsumoPct, 0);
  assert.equal(p.precioCo2KgCop, undefined, "ilegible → defecto");
  assert.equal(p.litrosEmbotellar, 0.5);
  assert.equal(p.tempBotellaC, null);
  assert.equal(p.usosLevadura, 4);
  assert.equal(p.precioPintaPublicoCop, 9000);
  assert.equal(p.impuestoBarPct, 8.5);
  assert.equal(p.canalVenta, undefined, "canal desconocido → defecto");
  const bar = normalizarReceta({ ...ejemplo(), planta: { canalVenta: "bar", impuestoBarPct: 250 } }).receta?.planta;
  assert.equal(bar?.canalVenta, "bar");
  assert.equal(bar?.impuestoBarPct, 100);
  // Ya no hay NaN ni texto que haga fallar al motor
  assert.doesNotThrow(() => calcularTodo(receta as RecetaCervecera));
});

test("PP5: la masa del macerador de una planta grande no se recorta al recargar", () => {
  assert.equal(normalizarReceta({ ...ejemplo(), masaMaceradorKg: 1500 }).receta?.masaMaceradorKg, 1500);
  const r = normalizarReceta({ ...ejemplo(), masaMaceradorKg: 30000 });
  assert.equal(r.receta?.masaMaceradorKg, 20000);
  assert.ok(r.avisos.some((a) => a.includes("masaMaceradorKg")), "el recorte se avisa");
});

/* ─────────────────────────── R-09 · surrogates y motor que se apaga ─────────────────────────── */

test("R-09: los surrogates sueltos se limpian (Rust los rechazaba)", () => {
  const { receta } = normalizarReceta({ ...ejemplo(), nombre: "Lote \ud83c roto", notasCervecero: "ok 🍺" });
  assert.equal(receta?.nombre, "Lote � roto");
  assert.equal(receta?.notasCervecero, "ok 🍺", "los pares bien formados se conservan");
  assert.equal(sanearJson({ a: ["\udc00x"] }) instanceof Object, true);
  assert.deepEqual(sanearJson({ a: ["\udc00x"] }), { a: ["�x"] });
});

test("R-09: un error de datos no apaga Rust; cinco fallos del motor sí, y se avisa", () => {
  let cambios = 0;
  const dejar = suscribirMotor(() => cambios++);
  const sumar = enrutar("sumar", ["a"], (a: number) => a + 1);
  let modo: "datos" | "motor" | "bien" = "datos";
  registrarMotorExterno(() => {
    if (modo === "datos") throw new Error("argumento «receta»: invalid type: string \"1,5\", expected f64");
    if (modo === "motor") throw new Error("RuntimeError: unreachable");
    return 100;
  }, "0.3.0");
  assert.equal(estadoMotor().motor, "rust");
  for (let i = 0; i < 10; i++) assert.equal(sumar(1), 2, "usa TS ante un dato raro");
  assert.equal(estadoMotor().motor, "rust", "un dato raro no apaga el motor");
  modo = "bien";
  assert.equal(sumar(1), 100);
  modo = "motor";
  for (let i = 0; i < 5; i++) sumar(1);
  const e = estadoMotor();
  assert.equal(e.motor, "ts");
  assert.equal(e.motor === "ts" && e.motivo, "fallos");
  assert.ok(cambios >= 2, "los suscriptores (el pie) se enteran");
  dejar();
  registrarMotorExterno(null);
});

test("R-07: la prueba de coherencia Rust/TS tolera redondeos y NaN→null, pero no diferencias reales", () => {
  const ts = { og: 1.0551234567, ibu: NaN, lista: [1.25, 2], txt: "a", opc: undefined };
  const rust = JSON.parse(JSON.stringify({ og: 1.0551234568, ibu: null, lista: [1.25, 2], txt: "a" }));
  assert.equal(mismosResultados(ts, rust), true);
  assert.equal(mismosResultados({ x: 0.1 }, { x: 0.2 }), true, "un paso del último decimal (toFixed)");
  assert.equal(mismosResultados({ og: 1.055 }, { og: 1.062 }), false);
  assert.equal(mismosResultados({ a: [1, 2] }, { a: [1] }), false);
  assert.equal(mismosResultados({ a: "x" }, { a: "y" }), false);
  const r = calcularTodo(ejemplo());
  assert.equal(mismosResultados(r, JSON.parse(JSON.stringify(r))), true);
});

/* ─────────────────────────── N11 · exportar e importar ─────────────────────────── */

test("N11: el archivo exportado lleva el nombre de la receta", () => {
  assert.equal(nombreArchivoReceta("Pale de Sábado", "2026-11-22"), "pale-de-sabado-2026-11-22.json");
  assert.equal(nombreArchivoReceta("¡¡!!", "2026-11-22"), "receta-2026-11-22.json");
  assert.equal(nombreArchivoReceta("Ñandú Stout 3.0 (copia)", "2026-11-22"), "nandu-stout-3-0-copia-2026-11-22.json");
});

test("N11: importar una receta con el mismo nombre la marca «(importada)»", () => {
  const actual = { ...ejemplo(), id: "x", nombre: "Pale de Sábado" };
  const { recetas: leidas } = interpretarArchivoImportado({ formato: "TapHaus-Bitacora-de-Olla-v2", receta: actual });
  const r1 = marcarNombresImportados(leidas, [actual]);
  assert.equal(r1.recetas[0].nombre, "Pale de Sábado (importada)");
  assert.deepEqual(r1.renombradas, ["Pale de Sábado"]);
  const r2 = marcarNombresImportados(leidas, [actual, r1.recetas[0]]);
  assert.equal(r2.recetas[0].nombre, "Pale de Sábado (importada 2)");
  const r3 = marcarNombresImportados(leidas, [{ ...actual, nombre: "Otra" }]);
  assert.equal(r3.recetas[0].nombre, "Pale de Sábado");
  assert.deepEqual(r3.renombradas, []);
});

/* ─────────────────────────── R-06 / R-07 · service worker ─────────────────────────── */

/** Carga public/sw.js en un contexto aislado con caché y red falsas. */
function cargarSw(red: (url: string) => Promise<Response>) {
  const caches = new Map<string, Response>();
  const cache = {
    match: async (p: string | Request, o?: { ignoreSearch?: boolean }) => {
      let u = new URL(typeof p === "string" ? p : p.url, "https://olla.test/");
      if (o?.ignoreSearch) u = new URL(u.pathname, u.origin);
      const r = caches.get(u.pathname + (o?.ignoreSearch ? "" : u.search));
      return r ? r.clone() : undefined;
    },
    put: async (p: string | Request, r: Response) => {
      const u = new URL(typeof p === "string" ? p : p.url, "https://olla.test/");
      caches.set(u.pathname + u.search, r);
    },
    keys: async () => [...caches.keys()].map((k) => new Request(`https://olla.test${k}`)),
    delete: async (p: Request) => caches.delete(new URL(p.url).pathname),
  };
  const oyentes: Record<string, (e: unknown) => void> = {};
  const contexto = vm.createContext({
    self: {
      location: { href: "https://olla.test/sw.js", origin: "https://olla.test" },
      addEventListener: (t: string, f: (e: unknown) => void) => (oyentes[t] = f),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: { open: async () => cache, keys: async () => [] },
    fetch: (p: string | Request) => red(new URL(typeof p === "string" ? p : p.url, "https://olla.test/").pathname),
    URL,
    Request,
    Response,
    Promise,
    Set,
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), contexto);
  const pedir = (ruta: string) =>
    new Promise<Response>((resolver, rechazar) => {
      const evento = {
        request: new Request(`https://olla.test${ruta}`),
        respondWith: (p: Promise<Response>) => p.then(resolver, rechazar),
        waitUntil: () => {},
      };
      oyentes.fetch(evento);
    });
  return { contexto, cache, caches, pedir };
}

test("R-06: el service worker encuentra los chunks que un JS carga con import() (el puente del motor)", () => {
  const { contexto } = cargarSw(async () => new Response(""));
  const js = 'x.v(t=>Promise.all(["static/chunks/2m1smcwaqp6by.js"].map(t=>s.l(t))))';
  const rutas = vm.runInContext(`recursosDe(${JSON.stringify(js)}, "https://olla.test/_next/static/chunks/a.js")`, contexto) as string[];
  assert.ok(rutas.includes("/_next/static/chunks/2m1smcwaqp6by.js"), rutas.join(", "));
});

test("R-07: el .wasm va primero por la red (tras un despliegue no queda el motor viejo)", async () => {
  let hayRed = true;
  const { cache, pedir } = cargarSw(async (ruta) => {
    if (!hayRed) throw new TypeError("sin red");
    const r = new Response(ruta === "/motor/motor_bg.wasm" ? "wasm-nuevo" : "otro", { status: 200 });
    return Object.defineProperty(r, "type", { value: "basic" }); // como una respuesta del mismo sitio
  });
  await cache.put("/motor/motor_bg.wasm", new Response("wasm-viejo"));
  const r = await pedir("/motor/motor_bg.wasm");
  assert.equal(await r.text(), "wasm-nuevo");
  // Sin red se usa la copia, que ya quedó actualizada
  hayRed = false;
  const r2 = await pedir("/motor/motor_bg.wasm");
  assert.equal(await r2.text(), "wasm-nuevo");
});
